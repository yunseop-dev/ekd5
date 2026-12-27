// 헤드리스 자동 플레이용 "플레이어 AI"(과제 6 → 균형 조사에서 다시 씀). 전투 화면에 사람이 없을 때 아군 출진
// 슬롯(aiMode===7)을 대신 조작한다 — 강제 승패(controls.forceOutcome)는 안전망에서만 쓴다.
//
// 전략(목표 인식 + 위험 계산, tests/vm/battleScript.ts 가 S 파일 戦中処理 트리거에서 목표를 뽑는다):
// 1. 목표: (a) 승리 트리거의 COND_UNIT_IN_AREA/AT → 그 유닛을 그 구역으로, (b) COND_ADJACENT → 두 유닛을 붙인다,
//    (c) 적 총대장(BATTLE_SETUP)·승리 트리거의 "HP 0" 대상 → 집중 공격, (d) 패배 트리거의 "적이 이 칸에 들어오면"
//    → 그 칸을 막는다.
// 2. 위협 지도: 페이즈 시작(그리고 적이 쓰러질 때마다) 적마다 이동 범위 × 공격 범위로 "다음 적군 페이즈에 맞을 수
//    있는 칸"을 만든다. 칸마다 예상 피해 합(명중률 반영)을 그 유닛의 HP 와 비교한다.
// 3. 유닛 하나하나: 이동 가능한 칸 × (공격 / 책략 / 회복 도구 / 대기) 를 점수로 매긴다 —
//    점수 = 행동 가치(예상 피해 비율 + 처치 가치, 목표 대상이면 가중) − 위험(예상 피해/HP, 죽을 수 있으면 큰 감점,
//    조조·총대장·호위 대상은 사실상 금지) + 목표 쪽으로 다가가는 가치 + 지형 효과.
//    매번 "지금 가장 점수가 높은 유닛"부터 움직인다(처치 가능한 유닛이 먼저 움직여 위협을 줄이도록).
// 4. 책략: ai.ts 의 책략 목록(usableTacticsOf)을 그대로 쓰되, 점수는 위와 같은 가치 단위로 다시 매긴다(피해·회복).
// 5. HP 가 낮으면 가장 안전한 칸으로 물러나 회복 도구(콩·쌀·복숭아)를 쓴다.
import { areaDirection, attackCells, effectAreaOffsets } from '../../src/battle/attackRange.js';
import { usableTacticsOf } from '../../src/battle/ai.js';
import { castAt, resolveItemUse } from '../../src/battle/battleActions.js';
import { critChance, physDamage, physHitChance, attackCommand } from '../../src/battle/combat.js';
import { type CombatStats, computeCombatStats, terrainEffect } from '../../src/battle/combatStats.js';
import { familyOf, isRangedFamily } from '../../src/battle/family.js';
import { IMPASSABLE, moveCostRow } from '../../src/battle/move.js';
import { equipEffectValue, hasEquipEffect, resolveConsumable } from '../../src/battle/items.js';
import type { Rng } from '../../src/battle/rng.js';
import type { BattleSession } from '../../src/battle/session.js';
import { HP_DAMAGE_TACTIC_IDS, tacticDamage, tacticHeal, tacticHitChance, terrainAllowsTarget } from '../../src/battle/tactics.js';
import { Ailment, type BattleUnit, DIR_OFFSETS, NO_PERSON, UnitStatus, isAllySide } from '../../src/battle/types.js';
import { isDefeat, type Rect } from '../../src/battle/victory.js';
import type { BattlePhaseControls } from '../../src/vm/executor.js';
import type { GameState } from '../../src/vm/state.js';
import { UNIT_ANY_ALLY, allTrue, loadBattleScript, lossImminent } from './battleScript.js';

interface Cell {
  x: number;
  y: number;
}

function inRect(x: number, y: number, r: Rect): boolean {
  const [xa, xb] = r.x1 <= r.x2 ? [r.x1, r.x2] : [r.x2, r.x1];
  const [ya, yb] = r.y1 <= r.y2 ? [r.y1, r.y2] : [r.y2, r.y1];
  return x >= xa && x <= xb && y >= ya && y <= yb;
}

function nearestPointInRect(from: Cell, r: Rect): Cell {
  const [xa, xb] = r.x1 <= r.x2 ? [r.x1, r.x2] : [r.x2, r.x1];
  const [ya, yb] = r.y1 <= r.y2 ? [r.y1, r.y2] : [r.y2, r.y1];
  return { x: Math.min(Math.max(from.x, xa), xb), y: Math.min(Math.max(from.y, ya), yb) };
}

const dist = (a: Cell, b: Cell): number => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

const NO_RNG = { below: () => 0, percent: () => true, rand15: () => 0, getSeed: () => 0, setSeed: () => {} } as unknown as Rng;

// ---------------------------------------------------------------------------------------------
// 강제 승리 안전망
// ---------------------------------------------------------------------------------------------

export interface ForcedWinSafetyOptions {
  /** 발동했을 때 알림(캠페인 결과표 기록용). reason: defeat / escort / scriptLoss / turnLimit. */
  onForcedWin?: (session: BattleSession, reason: string) => void;
  /**
   * 지금 강제 승리 대신 "지게 둔다"를 고를지(캠페인의 재시도 — 원작 플레이어가 세이브를 불러 다시 하는 것과 같다).
   * true 를 돌려주면 안전망은 아무것도 하지 않고, 전투는 실제로 패배(게임 오버)로 끝난다.
   */
  allowLoss?: (session: BattleSession) => boolean;
}

export interface ForcedWinSafetyNet {
  /**
   * 지금 강제 승리로 끝내야 하면 controls.forceOutcome('win')을 걸고 true. project 를 주면 "그 페이즈가 시작될 때
   * 검사될 패배 조건"까지 미리 본다(battleScript.lossImminent).
   */
  check(session: BattleSession, controls: BattlePhaseControls, project?: { phase: 0 | 1 | 2; turn: number }): Promise<boolean>;
}

/**
 * 강제 승리 안전망(단순 전략이 못 깨면 강제 승리로 때우고 분명히 표시) — 조건:
 * (1) defeat: victory.ts isDefeat 를 "HP 0 인데 아직 퇴장 처리 전" 유닛까지 퇴장으로 쳐서 본다(총대장 사망·전멸).
 * (2) escort/scriptLoss: S 파일의 패배 트리거(GAME_OVER 본문) 조건이 모두 참 — 헌제 HP 0(S_09), 적이 번성(S_38)·
 *     요새(S_34)에 들어옴, 20턴 폭동(S_38) 등. 예전에는 STORY_CRITICAL 표(3개 전투)만 봐서 S_38 이 게임 오버로 끝났다.
 * (3) turnLimit: 마지막 턴인데 아직 안 끝났다.
 */
export function createForcedWinSafetyNet(opts: ForcedWinSafetyOptions = {}): ForcedWinSafetyNet {
  return {
    async check(session, controls, project) {
      if (controls.ended) return false;
      const state = currentState;
      const lastTurn = session.turn >= session.setup.turnLimit - 1;
      const alreadyWinning = session.isVictory();
      const projected = session.units.map((u) => (u.status === UnitStatus.OnMap && u.hp <= 0 ? { ...u, status: UnitStatus.Dead } : u));
      const aboutToLose = !alreadyWinning && isDefeat(projected, session.setup.allyLeader);
      let scriptLoss = false;
      if (!aboutToLose && state) {
        // HP 0 이지만 아직 맵 위인 유닛은 COND_PERSON_STAT(HP==0) 로 이미 잡힌다(호위 대상 사망 직전).
        scriptLoss = (await lossImminent(session, state)) || (project !== undefined && (await lossImminent(session, state, project)));
      }
      const lastTurnEnding = lastTurn && (project === undefined || project.turn >= session.setup.turnLimit);
      if (!(aboutToLose || scriptLoss || lastTurnEnding)) return false;
      if (opts.allowLoss?.(session)) return false;
      const reason = aboutToLose ? 'defeat' : scriptLoss ? 'scriptLoss' : 'turnLimit';
      if (process.env['SAFETY_DEBUG']) process.stdout.write(`safetyNet map=${session.mapIndex} turn=${session.turn} ${reason}\n`);
      opts.onForcedWin?.(session, reason);
      controls.forceOutcome('win');
      return true;
    },
  };
}

/** 안전망·전략이 S 파일 조건을 평가할 때 쓰는 GameState(드라이버가 만들어질 때 묶는다 — 캠페인 하나에 하나). */
let currentState: GameState | null = null;

// ---------------------------------------------------------------------------------------------
// 전투 평가 도우미
// ---------------------------------------------------------------------------------------------

interface EvalCache {
  stats: Map<number, CombatStats>;
}

function statsOf(session: BattleSession, u: BattleUnit, c: EvalCache): CombatStats {
  let s = c.stats.get(u.slot);
  if (!s) {
    s = computeCombatStats(u, session.getClasses(), session.getItems());
    c.stats.set(u.slot, s);
  }
  return s;
}

function terrEff(session: BattleSession, u: BattleUnit, at: Cell): number {
  const t = session.terrainAt(at.x, at.y);
  return t === null ? 10 : terrainEffect(u.classId, t, session.getMoveTable());
}

function attackPattern(session: BattleSession, u: BattleUnit, s: CombatStats): number {
  const v = equipEffectValue(0x2a, s.equipment);
  return v ?? session.getClasses()[u.classId]?.attackRange ?? 11;
}

/** A 가 aAt 에서 T(tAt)를 칠 때 기대 피해(명중률·필살 반영)와 맞으면 들어갈 피해. */
function expectedHit(session: BattleSession, A: BattleUnit, aAt: Cell, T: BattleUnit, tAt: Cell, counter: boolean, c: EvalCache): { exp: number; raw: number; hit: number } {
  const sa = statsOf(session, A, c);
  const st = statsOf(session, T, c);
  const raw = physDamage(
    { level: A.level, classId: A.classId, stats: sa, terrainEff: terrEff(session, A, aAt) },
    { hp: 9999, classId: T.classId, stats: st, terrainEff: terrEff(session, T, tAt) },
    NO_RNG,
    false,
    counter,
  ).value;
  const confused = (T.ailments & Ailment.Confusion) !== 0;
  const hit = confused
    ? 100
    : physHitChance(sa.agi, st.agi, isRangedFamily(familyOf(A.classId)), hasEquipEffect(0x38, st.equipment), false, equipEffectValue(0x27, sa.equipment), equipEffectValue(0x35, st.equipment), equipEffectValue(0x37, st.equipment));
  const crit = counter ? 0 : critChance({ mor: sa.mor, alwaysCrit: hasEquipEffect(0x29, sa.equipment) }, { mor: st.mor });
  const exp = (raw * hit) / 100 * (1 + (crit / 100) * 0.5);
  return { exp, raw, hit };
}

interface Threat {
  slot: number;
  /** [y*w+x] = 1 이면 다음 적군 페이즈에 이 적이 그 칸을 칠 수 있다. */
  cells: Uint8Array;
  /** 피해 책략(이동 범위 × 사정 범위 × 효과 범위)이 닿는 칸과 그 책략 id. 책략이 없으면 null. */
  tcells: Uint8Array | null;
  tacIds: number[];
}

/** 적마다 "다음 페이즈에 칠 수 있는 칸" 지도. AI 모드 4(공격 안 함)는 빼고, 모드 2(제자리)는 현재 칸에서만. */
function buildThreats(session: BattleSession, c: EvalCache): Threat[] {
  const g = session.grid;
  if (!g) return [];
  const out: Threat[] = [];
  for (const e of session.units) {
    if (e.status !== UnitStatus.OnMap || isAllySide(e.slot) || e.personId === NO_PERSON) continue;
    if (e.aiMode === 4) continue;
    if ((e.ailments & Ailment.Confusion) !== 0) continue;
    const s = statsOf(session, e, c);
    const pattern = attackPattern(session, e, s);
    const cells = new Uint8Array(g.w * g.h);
    const from = e.aiMode === 2 ? [{ x: e.x, y: e.y }] : (session.moveRangeOf(e.slot)?.reachable ?? [{ x: e.x, y: e.y }]);
    for (const f of from) for (const a of attackCells(pattern, f.x, f.y, g.w, g.h)) cells[a.y * g.w + a.x] = 1;
    // 적도 책략을 쓴다(ai.ts) — 피해 책략이 닿는 칸을 따로 둔다(그 적은 한 번만 행동하므로 riskAt 이 둘 중 큰 쪽만 센다).
    const tacIds = usableTacticsOf(session, e).filter((id) => HP_DAMAGE_TACTIC_IDS.has(id) && session.getTactics()[id]!.targetFaction === 0);
    let tcells: Uint8Array | null = null;
    if (tacIds.length > 0) {
      tcells = new Uint8Array(g.w * g.h);
      const centers = new Uint8Array(g.w * g.h);
      for (const id of tacIds) {
        const t = session.getTactics()[id]!;
        centers.fill(0);
        for (const f of from) for (const c of t.rangePattern === 11 ? [f] : attackCells(t.rangePattern, f.x, f.y, g.w, g.h)) centers[c.y * g.w + c.x] = 1;
        const area = effectAreaOffsets(t.areaPattern);
        for (let i = 0; i < centers.length; i++) {
          if (!centers[i]) continue;
          const cx = i % g.w;
          const cy = (i / g.w) | 0;
          for (const [dx, dy] of area) {
            const x = cx + dx;
            const y = cy + dy;
            if (x >= 0 && y >= 0 && x < g.w && y < g.h) tcells[y * g.w + x] = 1;
          }
        }
      }
    }
    out.push({ slot: e.slot, cells, tcells, tacIds });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// 목표
// ---------------------------------------------------------------------------------------------

interface Goals {
  /** personId → 도달 구역(그 유닛 전용). UNIT_ANY_ALLY 키는 "아무나". */
  reach: Map<number, Rect>;
  /** 붙여야 할 쌍(조조-장노 등). */
  adjacent: { a: number; b: number }[];
  /** 집중 공격 대상 장수. */
  kill: Set<number>;
  /** 적이 들어오면 지는 칸(막기). */
  defend: Cell[];
  /** 잃으면 지는 아군 쪽 장수(조조·총대장·호위 대상). */
  protect: Set<number>;
}

async function currentGoals(session: BattleSession, state: GameState): Promise<Goals> {
  const script = loadBattleScript(session.mapIndex);
  const goals: Goals = { reach: new Map(), adjacent: [], kill: new Set(), defend: [], protect: new Set() };
  for (const r of script.reach) if (await allTrue(r.gate, state)) goals.reach.set(r.unit, r.rect);
  for (const a of script.adjacent) if (await allTrue(a.gate, state)) goals.adjacent.push({ a: a.a, b: a.b });
  for (const k of script.killTargets) goals.kill.add(k);
  if (session.setup.enemyLeader !== null) goals.kill.add(session.setup.enemyLeader);
  for (const d of script.defend) if (await allTrue(d.gate, state)) goals.defend.push({ x: Math.round((d.rect.x1 + d.rect.x2) / 2), y: Math.round((d.rect.y1 + d.rect.y2) / 2) });
  // 보호 대상: 아군 총대장(없으면 조조) + 패배 트리거의 "HP 0" 장수.
  goals.protect.add(session.setup.allyLeader ?? 0);
  goals.protect.add(0);
  for (const t of script.loss) {
    for (const c of t.conds) {
      if (c[1] === 0x36) {
        const v = c[2][0];
        const p = Array.isArray(v) && typeof v[1] === 'number' ? (v[1] as number) : null;
        if (p !== null && p < 0x400) goals.protect.add(p);
      }
    }
  }
  // 붙이기 목표의 상대(b)가 적이면 집중 대상에서 빼지 않는다(포박 대상은 HP 0 으로 만들면 안 될 수도 있다 —
  // S_32 장노는 "포박"(인접), S_41 유선은 "쓰러뜨림 또는 인접"). 둘 다 다가가는 게 우선이라 kill 에도 넣어 둔다.
  for (const a of goals.adjacent) if (a.b >= 26) goals.kill.add(a.b);
  // 구역에 데려가야 하는 장수(S_24 곽가 등)도 보호 대상이다 — 패배 트리거에 없어도(S_24 는 곽가가 쓰러지면 목표가
  // "원상 격파"로 바뀔 뿐) 그 장수를 잃으면 승리 조건이 사라진다.
  for (const p of goals.reach.keys()) if (p < 0x400) goals.protect.add(p);
  return goals;
}

// ---------------------------------------------------------------------------------------------
// 유닛 계획
// ---------------------------------------------------------------------------------------------

type Plan =
  | { kind: 'attack'; cell: Cell; target: number; score: number }
  | { kind: 'tactic'; cell: Cell; tacticId: number; center: Cell; score: number }
  | { kind: 'item'; cell: Cell; itemId: number; target: number; score: number }
  | { kind: 'move'; cell: Cell; score: number };

interface PhaseCtx {
  session: BattleSession;
  goals: Goals;
  threats: Threat[];
  cache: EvalCache;
  /** 0(초반)~1(마지막 턴) — 위험 가중을 줄여 끝으로 갈수록 과감해진다. */
  urgency: number;
  /** riskAt 메모(유닛 하나가 행동할 때마다 비운다). */
  riskMemo: Map<string, number>;
  /** 목표 칸까지 지형 거리장(병과 계열·목표 칸별, 페이즈 하나 동안 유지). */
  fieldMemo?: Map<string, Uint16Array>;
}

/**
 * 목표 칸까지 "실제로 걸어서" 드는 이동 비용(유닛은 무시, 지형 비용만 — 다익스트라). 맨해튼 거리로 다가가면
 * 강·절벽 너머 목표 앞에서 멈춘다 — S_24 에서 원상(22,1)을 향하던 아군이 남동쪽 (22,18) 막다른 곳에 모여
 * 25턴을 다 보냈다(lab 추적). 못 가는 칸은 맨해튼×4 로 둔다.
 */
function walkDist(ctx: PhaseCtx, U: BattleUnit, from: Cell, goal: Cell): number {
  const g = ctx.session.grid;
  if (!g) return dist(from, goal);
  const costs = moveCostRow(ctx.session.getMoveTable(), U.classId);
  const key = `${familyOf(U.classId)}:${goal.x},${goal.y}`;
  ctx.fieldMemo ??= new Map();
  let field = ctx.fieldMemo.get(key);
  if (!field) {
    const n = g.w * g.h;
    field = new Uint16Array(n).fill(0xffff);
    const gi = goal.y * g.w + goal.x;
    field[gi] = 0;
    // 작은 맵(수백 칸)이라 단순 버킷 큐로 충분하다.
    const buckets: number[][] = [[gi]];
    for (let d = 0; d < buckets.length; d++) {
      const b = buckets[d];
      if (!b) continue;
      for (const c of b) {
        if (field[c] !== d) continue;
        const cx = c % g.w;
        const cy = (c - cx) / g.w;
        // 들어가는 칸이 아니라 나오는 칸 비용으로 센다(목표에서 거꾸로 퍼지므로 — 대칭에 가깝게 보고 충분).
        const k0 = costs[g.terrain[c]!] ?? IMPASSABLE;
        const k = c === gi ? 1 : k0;
        if (k >= IMPASSABLE) continue;
        for (const [dx, dy] of DIR_OFFSETS) {
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
          const ni = ny * g.w + nx;
          const nk = costs[g.terrain[ni]!] ?? IMPASSABLE;
          if (nk >= IMPASSABLE) continue;
          const nd = d + k;
          if (nd < field[ni]!) {
            field[ni] = nd;
            (buckets[nd] ??= []).push(ni);
          }
        }
      }
    }
    ctx.fieldMemo.set(key, field);
  }
  const v = field[from.y * g.w + from.x]!;
  return v === 0xffff ? dist(from, goal) * 4 : v;
}

function unitValue(ctx: PhaseCtx, T: BattleUnit): number {
  let v = 1;
  if (ctx.goals.kill.has(T.personId)) v = 3;
  return v;
}

/** 적 T 를 dmg(기대)·raw(맞으면)·hit 로 칠 때의 가치. */
function damageValue(ctx: PhaseCtx, T: BattleUnit, exp: number, raw: number, hit: number): number {
  const frac = Math.min(exp, T.hp) / Math.max(T.maxHp, 1);
  const killP = raw >= T.hp ? hit / 100 : 0;
  const w = unitValue(ctx, T);
  return w * (50 * frac + killP * (45 + Math.min(T.level, 50))) + (w > 1 ? 10 : 0);
}

function riskAt(ctx: PhaseCtx, U: BattleUnit, cell: Cell, exclude: number | null): number {
  const key = `${U.slot}:${cell.x},${cell.y}:${exclude ?? -1}:${U.hp}`;
  const memo = ctx.riskMemo.get(key);
  if (memo !== undefined) return memo;
  const g = ctx.session.grid!;
  let r = 0;
  for (const t of ctx.threats) {
    if (t.slot === exclude) continue;
    const i = cell.y * g.w + cell.x;
    const physIn = t.cells[i] === 1;
    const tacIn = t.tcells !== null && t.tcells[i] === 1;
    if (!physIn && !tacIn) continue;
    const E = ctx.session.units[t.slot]!;
    if (E.status !== UnitStatus.OnMap) continue;
    const phys = physIn ? expectedHit(ctx.session, E, E, U, cell, false, ctx.cache).exp : 0;
    let tac = 0;
    if (tacIn) {
      const se = statsOf(ctx.session, E, ctx.cache);
      const su = statsOf(ctx.session, U, ctx.cache);
      for (const id of t.tacIds) {
        const terr = ctx.session.terrainAt(cell.x, cell.y);
        const tt = ctx.session.getTactics()[id]!;
        if (tt.effectType <= 3 && terr !== null && !terrainAllowsTarget(tt.effectType, terr)) continue;
        const d = (tacticDamage(id, E, U, se, su, NO_RNG, false, false).value * tacticHitChance(id, E, U, se, su, false)) / 100;
        if (d > tac) tac = d;
      }
    }
    r += Math.max(phys, tac);
  }
  ctx.riskMemo.set(key, r);
  return r;
}

function goalCellFor(ctx: PhaseCtx, U: BattleUnit): { goal: Cell | null; weight: number } {
  const own = ctx.goals.reach.get(U.personId) ?? null;
  if (own) return { goal: nearestPointInRect(U, own), weight: 12 };
  for (const a of ctx.goals.adjacent) {
    if (a.a === U.personId || a.b === U.personId) {
      const other = ctx.session.unitOfPerson(a.a === U.personId ? a.b : a.a);
      if (other && other.status === UnitStatus.OnMap) return { goal: { x: other.x, y: other.y }, weight: 8 };
    }
  }
  const anyRect = ctx.goals.reach.get(UNIT_ANY_ALLY);
  if (anyRect) return { goal: nearestPointInRect(U, anyRect), weight: 6 };
  const enemies = ctx.session.units.filter((e) => e.status === UnitStatus.OnMap && !isAllySide(e.slot) && e.personId !== NO_PERSON);
  // 호위: 데려가야 할 장수가 맵 위에 있으면 나머지는 그 장수에게 가장 가까운 적부터 친다(길을 연다).
  for (const p of ctx.goals.reach.keys()) {
    if (p >= 0x400 || p === U.personId) continue;
    const esc = ctx.session.unitOfPerson(p);
    if (!esc || esc.status !== UnitStatus.OnMap || ctx.goals.protect.has(U.personId)) continue;
    const foe = enemies.reduce<BattleUnit | null>((b, e) => (!b || dist(e, esc) < dist(b, esc) ? e : b), null);
    if (foe && dist(foe, esc) <= 8) return { goal: { x: foe.x, y: foe.y }, weight: 4 };
    return { goal: nearestPointInRect(esc, ctx.goals.reach.get(p)!), weight: 4 };
  }
  if (ctx.goals.defend.length > 0) {
    // 막을 칸에 가장 가까운 적을 노린다(그 적이 칸에 닿기 전에).
    const d = ctx.goals.defend[0]!;
    const near = enemies.reduce<BattleUnit | null>((b, e) => (!b || dist(e, d) < dist(b, d) ? e : b), null);
    if (near) return { goal: { x: near.x, y: near.y }, weight: 3 };
    return { goal: d, weight: 3 };
  }
  const targets = enemies.filter((e) => ctx.goals.kill.has(e.personId));
  const pool = targets.length > 0 ? targets : enemies;
  const near = pool.reduce<BattleUnit | null>((b, e) => (!b || dist(e, U) < dist(b, U) ? e : b), null);
  return { goal: near ? { x: near.x, y: near.y } : null, weight: targets.length > 0 ? 2.5 : 2 };
}

function positionScore(ctx: PhaseCtx, U: BattleUnit, cell: Cell, extraRisk: number, protectedUnit: boolean, killedSlot: number | null): number {
  const risk = riskAt(ctx, U, cell, killedSlot) + extraRisk;
  const hp = Math.max(U.hp, 1);
  let s = 0;
  if (risk >= hp * 0.9) s -= protectedUnit ? 5000 : 120 * (1 - 0.5 * ctx.urgency);
  s -= (risk / hp) * (protectedUnit ? 150 : 45) * (1 - 0.6 * ctx.urgency);
  const { goal, weight } = goalCellFor(ctx, U);
  if (goal) s -= weight * (1 + ctx.urgency) * walkDist(ctx, U, cell, goal);
  const own = ctx.goals.reach.get(U.personId) ?? ctx.goals.reach.get(UNIT_ANY_ALLY);
  if (own && inRect(cell.x, cell.y, own)) s += 400;
  s += (terrEff(ctx.session, U, cell) - 10) * 1.5;
  const t = ctx.session.terrainAt(cell.x, cell.y);
  if (U.hp < U.maxHp * 0.6 && t !== null && t >= 18 && t <= 22) s += 8;
  return s;
}

function planUnit(ctx: PhaseCtx, U: BattleUnit, state: GameState): Plan | null {
  const { session } = ctx;
  const g = session.grid;
  if (!g) return null;
  const range = session.moveRangeOf(U.slot);
  const cells: Cell[] = range ? range.reachable : [{ x: U.x, y: U.y }];
  const protectedUnit = ctx.goals.protect.has(U.personId);
  const su = statsOf(session, U, ctx.cache);
  const pattern = attackPattern(session, U, su);
  const enemies = session.units.filter((e) => e.status === UnitStatus.OnMap && !isAllySide(e.slot) && e.personId !== NO_PERSON);
  const allies = session.units.filter((a) => a.status === UnitStatus.OnMap && isAllySide(a.slot) && a.personId !== NO_PERSON);
  const tacticIds = usableTacticsOf(session, U);
  const tactics = session.getTactics();
  let best: Plan | null = null;
  const consider = (p: Plan) => {
    if (!best || p.score > best.score) best = p;
  };

  // 책략 대상별 가치(캐스터 위치와 무관) — id → slot → value.
  const tacValue = new Map<number, Map<number, number>>();
  for (const id of tacticIds) {
    const t = tactics[id]!;
    const m = new Map<number, number>();
    const forAllies = t.targetFaction === 1;
    if (HP_DAMAGE_TACTIC_IDS.has(id) && !forAllies) {
      for (const T of enemies) {
        const terr = session.terrainAt(T.x, T.y);
        if (t.effectType <= 3 && terr !== null && !terrainAllowsTarget(t.effectType, terr)) continue;
        const st = statsOf(session, T, ctx.cache);
        const raw = tacticDamage(id, U, T, su, st, NO_RNG, false, false).value;
        const hit = tacticHitChance(id, U, T, su, st, false);
        const v = damageValue(ctx, T, (Math.min(raw, T.hp) * hit) / 100, raw, hit);
        if (v > 0) m.set(T.slot, v);
      }
    } else if (forAllies && (id === 39 || id === 40 || id === 41 || id === 42 || id === 43)) {
      for (const A of allies) {
        if (A.hp >= A.maxHp) continue;
        const h = tacticHeal(id, su, A, statsOf(session, A, ctx.cache), NO_RNG, false);
        const urgent = A.hp < A.maxHp * 0.5 ? 2.2 : 1;
        const prot = ctx.goals.protect.has(A.personId) ? 1.5 : 1;
        const v = (60 * Math.min(h, A.maxHp - A.hp)) / A.maxHp * urgent * prot;
        if (v > 3) m.set(A.slot, v);
      }
    }
    if (m.size > 0) tacValue.set(id, m);
  }

  for (const cell of cells) {
    // 공격
    const inRange = attackCells(pattern, cell.x, cell.y, g.w, g.h);
    for (const T of enemies) {
      if (!inRange.some((c) => c.x === T.x && c.y === T.y)) continue;
      const h = expectedHit(session, U, cell, T, T, false, ctx.cache);
      let value = damageValue(ctx, T, h.exp, h.raw, h.hit);
      const killSure = h.raw >= T.hp && h.hit >= 90;
      // 반격: 살아남은 T 가 이 칸을 칠 수 있으면 받는 피해(×3/4 는 physDamage counter 가 반영).
      let counterRisk = 0;
      if (!killSure && (T.ailments & Ailment.Confusion) === 0 && !hasEquipEffect(0x2c, su.equipment)) {
        const ts = statsOf(session, T, ctx.cache);
        if (attackCells(attackPattern(session, T, ts), T.x, T.y, g.w, g.h).some((c) => c.x === cell.x && c.y === cell.y)) {
          counterRisk = expectedHit(session, T, T, U, cell, true, ctx.cache).exp * (1 - (h.raw >= T.hp ? h.hit / 100 : 0));
        }
      }
      value -= (counterRisk / Math.max(U.hp, 1)) * 20;
      const pos = positionScore(ctx, U, cell, counterRisk, protectedUnit, killSure ? T.slot : null);
      consider({ kind: 'attack', cell, target: T.slot, score: value + pos });
    }
    // 책략
    for (const [id, values] of tacValue) {
      const t = tactics[id]!;
      const centers = t.rangePattern === 11 ? [cell] : attackCells(t.rangePattern, cell.x, cell.y, g.w, g.h);
      if (t.targetFaction === 1) centers.push(cell);
      for (const c of centers) {
        let v = 0;
        for (const [dx, dy] of effectAreaOffsets(t.areaPattern, areaDirection(cell, c))) {
          const x = c.x + dx;
          const y = c.y + dy;
          let who: BattleUnit | null;
          if (x === cell.x && y === cell.y) who = U;
          else if (x === U.x && y === U.y) who = null;
          else who = session.unitAt(x, y);
          if (who) v += values.get(who.slot) ?? 0;
        }
        if (v <= 0) continue;
        consider({ kind: 'tactic', cell, tacticId: id, center: c, score: v + positionScore(ctx, U, cell, 0, protectedUnit, null) });
      }
    }
    // 이동만
    consider({ kind: 'move', cell, score: positionScore(ctx, U, cell, 0, protectedUnit, null) });
  }

  // 회복 도구: HP 가 낮으면 가장 안전한 칸에서 자기에게 쓴다.
  if (U.hp < U.maxHp * 0.55) {
    const heal = bestHealItem(session, U);
    if (heal) {
      let safest: Cell = cells[0]!;
      let low = Infinity;
      for (const c of cells) {
        const r = riskAt(ctx, U, c, null) - (terrEff(session, U, c) - 10);
        if (r < low) {
          low = r;
          safest = c;
        }
      }
      const gain = (60 * heal.amount) / U.maxHp * (protectedUnit ? 2 : 1.3);
      consider({ kind: 'item', cell: safest, itemId: heal.itemId, target: U.slot, score: gain + positionScore(ctx, { ...U, hp: Math.min(U.maxHp, U.hp + heal.amount) }, safest, 0, protectedUnit, null) });
    }
  }
  void state;
  return best;
}

/** 주머니에서 이 유닛에게 가장 알맞은 HP 회복 도구(부족분을 가장 덜 낭비하는 것). */
function bestHealItem(session: BattleSession, U: BattleUnit): { itemId: number; amount: number } | null {
  const items = session.getItems();
  const missing = U.maxHp - U.hp;
  let best: { itemId: number; amount: number; waste: number } | null = null;
  for (const [id, n] of session.itemBag) {
    if (n <= 0) continue;
    const it = items[id];
    if (!it || it.type !== 0x3f) continue;
    const eff = resolveConsumable(it);
    const amount = eff.healAllHp ? missing : Math.min(eff.healHp ?? 0, missing);
    const waste = (eff.healAllHp ? 0 : (eff.healHp ?? 0) - amount) + (eff.healAllHp ? 40 : 0); // 복숭아는 아낀다
    if (amount <= 0) continue;
    if (!best || amount - waste * 0.3 > best.amount - best.waste * 0.3) best = { itemId: id, amount, waste };
  }
  return best ? { itemId: best.itemId, amount: best.amount } : null;
}

async function executePlan(session: BattleSession, U: BattleUnit, plan: Plan): Promise<{ killed: boolean }> {
  if (plan.cell.x !== U.x || plan.cell.y !== U.y) {
    const path = session.moveRangeOf(U.slot)?.pathTo(plan.cell.x, plan.cell.y);
    if (path) session.applyMove(U.slot, path);
  }
  if (plan.kind === 'attack') {
    const T = session.units[plan.target];
    if (T && T.status === UnitStatus.OnMap) return { killed: (await attackCommand(session, U.slot, plan.target, session.rng)).some((r) => r.targetKilled) };
  } else if (plan.kind === 'tactic') {
    const r = castAt(session, U.slot, plan.tacticId, plan.center);
    return { killed: !!r?.targets.some((t) => t.killed) };
  } else if (plan.kind === 'item') {
    resolveItemUse(session, plan.itemId, plan.target);
  }
  return { killed: false };
}

// ---------------------------------------------------------------------------------------------
// 드라이버
// ---------------------------------------------------------------------------------------------

export interface PlayerAiOptions {
  safetyNet?: ForcedWinSafetyNet;
  onForcedWin?: (session: BattleSession, reason: string) => void;
}

/**
 * 아군 페이즈 하나를 끝까지 돈다(FakeRendererOptions.battleDriver 계약). 매 걸음: 조작 가능한 유닛 전부를 평가해
 * 가장 점수가 높은 유닛의 계획을 실행 → 행동 끝 → 안전망 → 트리거 검사(controls.unitActionDone).
 * 이름은 예전 그대로(캠페인 테스트 호환) — 지금은 "공격적"이 아니라 목표·위험을 따진다.
 */
export function createAggressivePlayerDriver(state: GameState, opts: PlayerAiOptions = {}): (session: BattleSession, controls: BattlePhaseControls) => Promise<void> {
  currentState = state;
  const safetyNet = opts.safetyNet ?? createForcedWinSafetyNet({ onForcedWin: opts.onForcedWin });
  return async (session: BattleSession, controls: BattlePhaseControls): Promise<void> => {
    currentState = state;
    if (await safetyNet.check(session, controls)) return;
    if (!session.grid) {
      for (const u of session.controllableUnits()) session.markActionDone(u.slot);
      return;
    }
    const goals = await currentGoals(session, state);
    const cache: EvalCache = { stats: new Map() };
    const ctx: PhaseCtx = { session, goals, threats: buildThreats(session, cache), cache, urgency: Math.min(1, session.turn / Math.max(1, session.setup.turnLimit - 1)), riskMemo: new Map() };
    for (;;) {
      const units = session.controllableUnits();
      if (units.length === 0) break;
      let bestU: BattleUnit | null = null;
      let bestPlan: Plan | null = null;
      for (const u of units) {
        const p = planUnit(ctx, u, state);
        // 같은 점수면 이동만 하는 계획보다 행동하는 계획이 먼저(먼저 친 유닛이 길을 연다).
        if (p && (!bestPlan || p.score > bestPlan.score)) {
          bestPlan = p;
          bestU = u;
        }
      }
      if (!bestU || !bestPlan) {
        for (const u of units) session.markActionDone(u.slot);
        break;
      }
      const { killed } = await executePlan(session, bestU, bestPlan);
      session.markActionDone(bestU.slot);
      ctx.cache.stats.clear();
      ctx.riskMemo.clear();
      if (killed) ctx.threats = buildThreats(session, ctx.cache);
      if (await safetyNet.check(session, controls)) break;
      await controls.unitActionDone();
      if (controls.ended) break;
      // 트리거가 목표를 바꿨을 수 있다(예: S_03 중간에 "서쪽까지 도달" 추가).
      ctx.goals = await currentGoals(session, state);
    }
    // 우군·적군 페이즈 시작 때 검사될 패배 조건을 미리 본다.
    if (!controls.ended) await safetyNet.check(session, controls, { phase: 1, turn: session.turn });
  };
}
