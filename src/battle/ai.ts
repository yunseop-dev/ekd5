// 적 AI(이동·공격·책략 계획). 근거: formula-notes 0.11, §5 근거, map 노트 0.6/2.6.
// 조립 힌트: 전투 루프가 AI 페이즈마다 행동 순번(+0xb)대로 planAiAction() 을 불러 결과를 그대로
// session.applyMove()/combat.resolveAttack()/tactics.resolveTactic() 에 넘긴다(여기서는 상태를 바꾸지 않는다).
import { areaDirection, attackCells, attackEffectArea, effectAreaOffsets } from './attackRange.js';
import { physDamage } from './combat.js';
import { type CombatStats, computeCombatStats, terrainEffect } from './combatStats.js';
import { familyOf, isMageFamily, isMountedFamily, isRangedFamily } from './family.js';
import { EquipEffect, equipEffectValue } from './items.js';
import { IMPASSABLE, type MoveRangeResult, type Occupancy, buildOccupancy, inZoc, moveCostRow } from './move.js';
import type { Rng } from './rng.js';
import type { BattleSession } from './session.js';
import {
  RECALL_TACTIC_ID,
  canCast,
  mpCost,
  statusAilmentFor,
  tacticDamage,
  tacticFactionAllows,
  tacticHitChance,
  terrainAllowsTarget,
  weatherKindOf,
} from './tactics.js';
import { Ailment, type BattleUnit, DIR_OFFSETS, Faction, NO_PERSON, NO_UNIT, UnitStatus, isAllySide } from './types.js';

/**
 * 내부 AI 모드(스크립트 0~6 → types.ts scriptAiToInternal 로 이미 변환됨). AI 본체 `0x43ce0c` 의 switch 표 `0x43d4fc`
 * = [0x43d0c4, 0x43d409, 0x43d417, 0x43d39e, 0x43d0c4] 로 확인했다(2026-12 정정 — 예전 표는 0 과 3 의 동작이 서로 뒤바뀌어
 * 스크립트 모드 0(내부 3) 유닛이 목표 없이 가장 가까운 적을 쫓았다. S_02 호로관 유비·장비·관우·도겸이 1턴부터 돌진한 원인).
 * - 0(스크립트 3·4) `0x43d0c4`: 목표 유닛(+0x08) 또는 목표 좌표(+0x09/+0x0A) 쪽으로 이동하며 칸 점수로 공격.
 * - 1(스크립트 1) `0x43d409` → `0x43c8b9`: 적극 공격, 공격할 곳이 없으면 가장 가까운 적 쪽으로.
 * - 2(스크립트 2) `0x43d417`: 이동하지 않고(이동력 0 탐색) 제자리에서만 공격.
 * - 3(스크립트 0) `0x43d39e`: 탐색 flags 8(이동력 안에서 공격할 수 있는 적이 있나)이 0xFF 면 목적지 = 자기 칸(제자리),
 *   있으면 flags 4(칸 점수 평가)로 이동·공격.
 * - 4(스크립트 5·6): 0 과 같은 길(`0x43d0c4`)로 이동만 하고, 끝의 공격·책략(`0x43d468`: 모드 4 면 건너뜀)을 하지 않는다.
 */
export const AiMode = {
  ChaseTarget: 0,
  Aggressive: 1,
  StationaryAttackOnly: 2,
  AttackIfReachable: 3,
  ChaseTargetNoAttack: 4,
} as const;

export interface Cell {
  x: number;
  y: number;
}

export interface AiPlan {
  /** 이동할 칸(현재 칸과 같거나 null 이면 제자리). */
  moveTo: Cell | null;
  action: 'attack' | 'tactic' | 'wait';
  targetSlot: number | null;
  tacticId?: number;
  /** 책략 효과 범위의 중심 칸(사정 범위 안). action === 'tactic' 일 때만. */
  tacticCenter?: Cell;
}

function enemiesOf(session: BattleSession, unit: BattleUnit): BattleUnit[] {
  const selfAlly = isAllySide(unit.slot);
  return session.units.filter((u) => u.status === UnitStatus.OnMap && isAllySide(u.slot) !== selfAlly);
}

function statsOf(session: BattleSession, unit: BattleUnit): CombatStats {
  return computeCombatStats(unit, session.getClasses(), session.getItems());
}

/** Unit_GetAttackRange(0x441a1f): 0x2A(간접 공격)가 있으면 그 값, 없으면 병과 attackRange. */
function attackPatternOf(session: BattleSession, unit: BattleUnit, stats: CombatStats): number {
  const v = equipEffectValue(0x2a, stats.equipment);
  if (v !== null) return v;
  return session.getClasses()[unit.classId]?.attackRange ?? 11;
}

/**
 * Ai_AttackScore(0x43abc0) 근사: 예상 피해(랜덤 없이 PhysDamage) 기반 점수 + 보정. from = 공격할 칸(후보 칸).
 * 후보 칸을 쓰는 것은 "대상이 그 칸에 반격할 수 있으면 −1" 뿐이다(`0x43aef4`~`0x43af1d`). 예상 피해의 공격자 지형 효과는 공격자가 **지금
 * 서 있는 칸** 것이다 — `0x43dd5b` 의 `0x4419ae` 가 유닛 좌표(+0x06)를 읽는데, 그 값은 이동(`0x43ca46`) 때에야 바뀐다.
 */
export function attackScoreAgainst(session: BattleSession, mode: number, attacker: BattleUnit, target: BattleUnit, enemyLeaderPerson: number | null, from: Cell = attacker): number {
  const aStats = statsOf(session, attacker);
  const tStats = statsOf(session, target);
  const terrainA = session.terrainAt(attacker.x, attacker.y);
  const effA = terrainA === null ? 10 : terrainEffect(attacker.classId, terrainA, session.getMoveTable());
  // 예상 피해(`0x43dd5b(대상, 0, 0)`): 난수 없이 구한다.
  const expected = (t: BattleUnit, stats: CombatStats): number => {
    const terr = session.terrainAt(t.x, t.y);
    const terrainEff = terr === null ? 10 : terrainEffect(t.classId, terr, session.getMoveTable());
    return physDamage(
      { level: attacker.level, classId: attacker.classId, stats: aStats, terrainEff: effA },
      { hp: t.hp, classId: t.classId, stats, terrainEff },
      NO_RNG,
      false,
      false,
    ).value;
  };
  const dmg = expected(target, tStats);

  let score: number;
  if (dmg >= target.hp) score = 80;
  else if (dmg >= target.maxHp * 0.1) score = 16;
  else if (hpPercent(target) <= 40) score = 16; // 나눈 몫으로 본다(`0x43ace0`~`0x43aceb`: HP×100/최대 ≤ 40 → 40.9% 도 든다)
  else score = mode === AiMode.Aggressive ? 10 : 2;

  if ((target.ailments & Ailment.Confusion) !== 0) score += 8;
  const isNamedLeader = target.personId < 0xae && (target.personId === enemyLeaderPerson || target.slot === 35);
  score += target.personId < 0xae ? (isNamedLeader ? 8 : 4) : 0;

  // 책략가 계열은 점수 75 미만이면 공격보다 책략을 우선(0 처리) — formula-notes 0.11.
  if (score < 75 && isMageFamily(familyOf(attacker.classId))) return 0;

  // 범위 공격(`0x43adb4`~`0x43ae47`): 효과 범위 안의 다른 적(중심 = 대상은 뺀다)마다 `0x43af36` 갈래 0(책략 id 0xff) — 예상 피해가
  // HP 이상이면 +10, 최대 HP 의 1/10 이상이면 +4. 하나도 없으면 −4(최소 0). 칸 점유로 모으므로 공격자는 아직 지금 칸에 있다.
  const area = attackEffectArea(attacker.classId, aStats.equipment);
  if (area !== 0) {
    const others = areaOthers(session, area, attacker, target, (x, y) => session.unitAt(x, y)).filter((u) => isAllySide(u.slot) !== isAllySide(attacker.slot));
    if (others.length === 0) score = Math.max(score - 4, 0);
    for (const u of others) {
      const d = expected(u, statsOf(session, u));
      score += d >= u.hp ? 10 : d * 10 >= u.maxHp ? 4 : 0;
    }
  }

  // 대상이 이 칸에 반격할 수 있으면 -1(간단화: 사정거리만 확인, 사망·혼란 등은 보지 않는다 [추정: 세부 생략]). 1점 이하는 그대로(`0x43af1d`).
  const pattern = attackPatternOf(session, target, tStats);
  const g = session.grid;
  if (g && attackCells(pattern, target.x, target.y, g.w, g.h).some((c) => c.x === from.x && c.y === from.y) && score > 1) {
    score -= 1;
  }
  return score;
}

/** 효과 범위 안 유닛에서 중심(대상) 칸을 뺀 것(`0x437c4d`). 직선형의 방향은 쏘는 유닛이 지금 서 있는 칸에서 잰다. */
function areaOthers(session: BattleSession, pattern: number, origin: Cell, center: Cell, at: (x: number, y: number) => BattleUnit | null): BattleUnit[] {
  const g = session.grid;
  if (!g) return [];
  return effectAreaOffsets(pattern, areaDirection(origin, center)).flatMap(([dx, dy]) => {
    if (dx === 0 && dy === 0) return [];
    const x = center.x + dx;
    const y = center.y + dy;
    const u = x < 0 || y < 0 || x >= g.w || y >= g.h ? null : at(x, y);
    return u ? [u] : [];
  });
}

/**
 * Ai_TerrainScore(0x43c5af): 후보 칸이 성·관문·요새·마을·병영(18~22)이면 8, 아니면 max(TerrainEff − 10, 0).
 * 이때 TerrainEff 는 `0x4419ae` = **유닛이 지금 서 있는 칸**의 지형 효과다(`0x4036c0` 현재 위치 → `0x437b31` 지형 →
 * 계열 이동표 앞 30B). 후보 칸 지형이 아니고, 10 이하(평지·숲 등)면 0 이라 음수가 되지 않는다. 예전 재구현은 후보 칸 지형
 * 효과 − 10 을 그대로 써서 숲(9·8) 칸에 −1·−2 를 주었다.
 */
function terrainScoreAt(session: BattleSession, unit: BattleUnit, cell: Cell): number {
  const terrain = session.terrainAt(cell.x, cell.y);
  if (terrain !== null && terrain >= 18 && terrain <= 22) return 8;
  const here = session.terrainAt(unit.x, unit.y);
  if (here === null) return 0;
  const eff = terrainEffect(unit.classId, here, session.getMoveTable());
  return eff > 10 ? eff - 10 : 0;
}

interface CellScore {
  cell: Cell;
  score: number;
  /** 지형 점수를 더하기 전 공격 점수(`0x43ab05` 의 반환 바이트). */
  raw: number;
  target: BattleUnit;
}

/** 이동 가능한 각 칸에서 공격 가능한 적 중 최댓값 점수(Ai_ScoreCell 의 공격 쪽, 0x43c619). */
function bestAttackFromCells(session: BattleSession, mode: number, unit: BattleUnit, cells: readonly Cell[], enemies: readonly BattleUnit[]): CellScore | null {
  const g = session.grid;
  if (!g) return null;
  // 총대장 +8 은 적 총대장(`0x406990`) 또는 슬롯 35 뿐이고 어느 편이 치든 같은 비교다(`0x43ad67`~`0x43ad82`) — 우군 AI 가 받는다.
  const leaderPerson = session.setup.enemyLeader;
  let best: CellScore | null = null;
  for (const cell of cells) {
    const stats = statsOf(session, unit);
    const pattern = attackPatternOf(session, unit, stats);
    // 원작(`0x43ab05`)은 후보를 공격 범위 순서로 담고 점수가 더 클 때만 바꾼다 — 같은 점수면 범위 순서에서 먼저 나온 적.
    for (const c of attackCells(pattern, cell.x, cell.y, g.w, g.h)) {
      const target = enemies.find((e) => e.x === c.x && e.y === c.y);
      if (!target) continue;
      const atk = attackScoreAgainst(session, mode, unit, target, leaderPerson, cell);
      const terrain = terrainScoreAt(session, unit, cell);
      const total = Math.min(atk + terrain, 255);
      if (atk > 0 && (!best || total > best.score)) best = { cell, score: total, raw: atk & 0xff, target };
    }
  }
  return best;
}

function finalize(unit: BattleUnit, cs: CellScore): AiPlan {
  const moveTo = cs.cell.x === unit.x && cs.cell.y === unit.y ? null : cs.cell;
  return { moveTo, action: 'attack', targetSlot: cs.target.slot };
}

// ---- 목적지 쪽 이동(경로 거리) — 0x43a4a8 flags 2 · 0x439fce · 0x43a318 ----
//
// 원작은 목표 쪽으로 갈 때 맨해튼 거리가 아니라 **이동 비용 경로**를 쓴다. 예전 재구현(moveTowardNearest)은 도달 가능한 칸 중
// 목표와 맨해튼 거리가 가장 짧은 칸으로 갔기 때문에, 울타리(지형 14)·절벽 뒤에 있는 유닛이 벽에 붙은 채 몇 턴이고 멈춰 있었다
// (S_18 관도: 5턴째 (15,30) 으로 진격 명령을 받은 심배·곽도·궁병4 가 원소 진영 안 (9,10)~(10,11) 에서 끝까지 나오지 않음).

/** 이 유닛 기준 지형 이동 비용(255 = 불가). 험로 이동(0x22)이면 통과 가능한 칸은 1(0x441930). */
function moveCostFn(session: BattleSession, unit: BattleUnit): (x: number, y: number) => number {
  const row = moveCostRow(session.getMoveTable(), unit.classId);
  const rough = session.hasEffect(unit, EquipEffect.RoughMove);
  return (x, y) => {
    const t = session.terrainAt(x, y);
    const c = t === null ? IMPASSABLE : (row[t] ?? IMPASSABLE);
    return rough && c !== IMPASSABLE ? 1 : c;
  };
}

/**
 * 이동 비용 홍수 채우기(`0x43a4a8`). start 에서 비용 층별로 넓히며 [y*w+x] = 비용(못 가면 0xFFFF). 층 안에서는 위→아래, 왼→오른쪽
 * 칸을 보고, 칸마다 방향 0~3 이웃을 처음 닿을 때 값을 매긴다(나중에 더 싼 길이 있어도 고치지 않는다 — 원작과 같다).
 * - 출발 칸 지형을 이 유닛이 못 지나가면(`0x441930` = 0xFF) 아무 칸도 매기지 않는다(`0x43a6c8`~`0x43a6e2`).
 * - limit: 비용 한도(이웃 비용 + 지금 층 > limit 이면 안 넣음, `0x43a91a`). 이동력 또는 0xFF.
 * - 다른 그룹(아군측 ↔ 적측) 유닛 칸은 들어갈 수 없다(`0x43a927`~`0x43a965`). 원작에는 「ZOC 인자 0 + 유닛 +0x0D & 0x80 이면 적 칸도
 *   들어감」 갈래가 있다. 그 비트는 전투 중 PERSON_MOVE(`0x45b538` 켬 → AI 본체 → `0x45b5c6` 끔)와 퇴장 연출(`0x45c7d3`~`0x45c7f8`)
 *   동안에만 켜져 AI 페이즈에서는 늘 0 이다 — scriptMove 인자(scriptMovePath 만 켠다).
 * - stopAtZoc(마지막 인자 1)이면 출발 칸이 아닌 ZOC 칸에서 더 넓히지 않는다(`0x43a7f4`~`0x43a816`).
 * - onSet: 칸 값을 매길 때마다 부른다(`0x43a9e5` 뒤의 flags 8·2·4 검사 자리). 참을 돌려주면 그 자리에서 멈추고 hit = 그 칸.
 */
function floodCost(
  session: BattleSession,
  unit: BattleUnit,
  start: Cell,
  stopAtZoc: boolean,
  occ: Occupancy,
  limit = 0xff,
  onSet?: (idx: number) => boolean,
  scriptMove = false,
): { dist: Uint16Array; hit: number } {
  const g = session.grid!;
  const n = g.w * g.h;
  const dist = new Uint16Array(n).fill(0xffff);
  const cost = moveCostFn(session, unit);
  const charge = session.hasEffect(unit, EquipEffect.ChargeMove);
  const ally = isAllySide(unit.slot);
  if (cost(start.x, start.y) >= IMPASSABLE) return { dist, hit: -1 };
  dist[start.y * g.w + start.x] = 0;
  let maxSet = 0; // 지금까지 매긴 가장 큰 비용 — 그 너머 층은 빈 층이라 그만 돈다
  for (let level = 0; level < limit && level <= maxSet; level++) {
    for (let c = 0; c < n; c++) {
      if (dist[c] !== level) continue;
      const cx = c % g.w;
      const cy = (c - cx) / g.w;
      if (stopAtZoc && !charge && !(cx === start.x && cy === start.y) && inZoc(g, occ, cx, cy, unit.slot)) continue;
      for (const [dx, dy] of DIR_OFFSETS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
        const ni = ny * g.w + nx;
        if (dist[ni] !== 0xffff) continue;
        const k = cost(nx, ny);
        if (k >= IMPASSABLE || level + k > limit) continue;
        const o = occ[ni]!;
        // 다른 그룹 칸: ZOC 인자 0 이고 유닛 +0x0D & 0x80(전투 중 PERSON_MOVE)이면 들어간다(`0x43a959`~`0x43a963`).
        if (o !== NO_UNIT && isAllySide(o) !== ally && (stopAtZoc || !scriptMove)) continue;
        dist[ni] = level + k;
        if (level + k > maxSet) maxSet = level + k;
        if (onSet?.(ni)) return { dist, hit: ni };
      }
    }
  }
  return { dist, hit: -1 };
}

/**
 * 목적지 가중(`0x43a318`, 재귀): w < 9 면 끝. 칸 점수가 0 이고 그 칸이 비었거나 자기 칸이면 w 를 넣는다. 병과 15·16(포차 1·2단계)이
 * 아니면 4방향 이웃에 w > 10 ? w − 10 : w − 1 로 다시 부른다 → 20 이면 중심 20 / 이웃 10 / 그 다음 9, 10 이면 중심 10 / 이웃 9.
 * 점수판은 다친 유닛의 요새 가중(+50, aiScoreLayer)과 같은 판이라 요새 칸에는 목적지 가중이 들어가지 않는다.
 */
function addDestWeight(session: BattleSession, unit: BattleUnit, bonus: Map<number, number>, x: number, y: number, w: number): void {
  if (w < 9) return;
  const g = session.grid!;
  const idx = y * g.w + x;
  if ((bonus.get(idx) ?? 0) === 0) {
    const o = session.unitAt(x, y);
    if (!o || o.slot === unit.slot) bonus.set(idx, w);
  }
  if (unit.classId === 15 || unit.classId === 16) return;
  for (const [dx, dy] of DIR_OFFSETS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
    addDestWeight(session, unit, bonus, nx, ny, w > 10 ? w - 10 : w - 1);
  }
}

/**
 * 경로 걷기(`0x439fce`, 마지막 인자 1): 지금 칸에서 홍수 비용(목적지 기준)이 **더 작은** 이웃(방향 0~3 중 가장 작은 것, 같으면 먼저 본
 * 방향)으로, 남은 이동력이 그 칸 비용 이상일 때만 한 칸씩 간다. 목적지가 아닌 ZOC 칸은 건너뛴다(돌격 이동이면 무시). 목적지에
 * 닿기 전에 멈추면 그 칸에 가중을 준다 — 칸에 유닛이 있으면(자기 자신 포함) 20, 비었으면 10(`0x43a213`~`0x43a262`).
 */
function walkTowardDest(session: BattleSession, unit: BattleUnit, dest: Cell, dist: Uint16Array, occ: Occupancy, bonus: Map<number, number>): void {
  const g = session.grid!;
  const cost = moveCostFn(session, unit);
  const charge = session.hasEffect(unit, EquipEffect.ChargeMove);
  let budget = session.movePowerOf(unit.slot) ?? 0;
  let cx = unit.x;
  let cy = unit.y;
  let reached = cx === dest.x && cy === dest.y;
  while (!reached) {
    let curD = dist[cy * g.w + cx]!;
    let best = -1;
    let bestCost = 0;
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = DIR_OFFSETS[d]!;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
      const isDest = nx === dest.x && ny === dest.y;
      if (!isDest && !charge && inZoc(g, occ, nx, ny, unit.slot)) continue;
      const nd = dist[ny * g.w + nx]!;
      if (curD <= nd) continue;
      const k = cost(nx, ny);
      if (budget < k) continue;
      curD = nd;
      best = d;
      bestCost = k;
    }
    if (best < 0) break;
    cx += DIR_OFFSETS[best]![0];
    cy += DIR_OFFSETS[best]![1];
    budget -= bestCost;
    reached = cx === dest.x && cy === dest.y;
  }
  if (!reached) addDestWeight(session, unit, bonus, cx, cy, session.unitAt(cx, cy) || (cx === unit.x && cy === unit.y) ? 20 : 10);
}

/**
 * 목적지까지 경로가 있으면 걷기 가중을 넣고 true(`0x43d21e`~`0x43d2b6`, `0x43c981`~`0x43ca07`): 목적지에서 출발한 홍수(flags 2)가 지금
 * 칸에 닿는 순간 멈추고(`0x43aa62`~`0x43aa88`, 반환 1) 그때까지 매긴 비용으로 걷는다. 먼저 ZOC 를 지키는 홍수(인자 1), 안 닿으면 ZOC 를
 * 무시한 홍수(인자 0)로 다시 본다. 그래도 못 닿으면 false. 목적지가 지금 칸이면 홍수는 바로 0xFF 를 돌려준다(`0x43a521`) → false.
 */
function addPathBonus(session: BattleSession, unit: BattleUnit, dest: Cell, bonus: Map<number, number>): boolean {
  const g = session.grid;
  if (!g || dest.x < 0 || dest.y < 0 || dest.x >= g.w || dest.y >= g.h) return false;
  const occ = buildOccupancy(g.w, g.h, session.units);
  const self = unit.y * g.w + unit.x;
  let r = floodCost(session, unit, dest, true, occ, 0xff, (i) => i === self);
  if (r.hit !== self) {
    r = floodCost(session, unit, dest, false, occ, 0xff, (i) => i === self);
    if (r.hit !== self) return false;
  }
  walkTowardDest(session, unit, dest, r.dist, occ, bonus);
  return true;
}

/**
 * 전투 중 PERSON_MOVE(`0x45b467`)가 걷는 길. 원작은 유닛에 +0x0D 0x80 을 켜고 내부 AI 모드 0·목표 좌표 = 목적지로 바꾼 뒤 AI 본체
 * (`0x43ce0c`)를 돌린다. 0x80 이면:
 * - 이동력 대신 100(`0x43ce2a`), 다친 유닛의 총대장 쪽 후퇴는 건너뛴다(`0x43cf0f`).
 * - 모드 0 갈래(`0x43d171` → `0x43d303`): 지금 칸에서 홍수(한도 0xFF, flags 2 = 목적지에 닿으면 멈춤)를 ZOC 지키며 한 번, 안 닿으면
 *   ZOC 인자 0(다른 그룹 칸도 들어감)으로 한 번 더. 닿으면 그 목적지로, 아니면 제자리(`0x43d366`).
 * - 걷기(`0x43ca46` → `0x439fce(지금 칸, 목적지, 0xFF, 0)`): 목적지에서 거꾸로, 이웃 중 홍수 값이 지금까지 본 것보다 작은 칸(방향
 *   0~3 차례, 같으면 먼저 본 쪽)을 남은 한도(0xFF − 지나온 칸 비용) 안에서 고르며 유닛 칸까지 간다 — 0x80 이면 ZOC 칸도 고른다
 *   (`0x43a128`). 그 길을 뒤집어 한 칸씩 걷는다. 공격·책략은 하지 않는다(`0x43d457`).
 * 돌려주는 값은 지금 칸부터 도착 칸까지(양 끝 포함). 못 가면 [지금 칸].
 */
export function scriptMovePath(session: BattleSession, unit: BattleUnit, dest: Cell): Cell[] {
  const g = session.grid;
  const start: Cell = { x: unit.x, y: unit.y };
  if (!g || (dest.x === start.x && dest.y === start.y)) return [start];
  if (dest.x < 0 || dest.y < 0 || dest.x >= g.w || dest.y >= g.h) return [start];
  const occ = buildOccupancy(g.w, g.h, session.units);
  const di = dest.y * g.w + dest.x;
  let r = floodCost(session, unit, start, true, occ, 0xff, (i) => i === di, true);
  if (r.hit !== di) {
    r = floodCost(session, unit, start, false, occ, 0xff, (i) => i === di, true);
    if (r.hit !== di) return [start];
  }
  const cost = moveCostFn(session, unit);
  let budget = 0xff;
  let cx = dest.x;
  let cy = dest.y;
  const back: Cell[] = [{ x: cx, y: cy }];
  while (cx !== start.x || cy !== start.y) {
    let curD = r.dist[cy * g.w + cx]!;
    let best = -1;
    let bestCost = 0;
    for (let d = 0; d < 4; d++) {
      const [dx, dy] = DIR_OFFSETS[d]!;
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
      const nd = r.dist[ny * g.w + nx]!;
      if (curD <= nd) continue;
      const k = cost(nx, ny);
      if (budget < k) continue;
      curD = nd;
      best = d;
      bestCost = k;
    }
    if (best < 0) return [start];
    cx += DIR_OFFSETS[best]![0];
    cy += DIR_OFFSETS[best]![1];
    budget -= bestCost;
    back.push({ x: cx, y: cy });
  }
  return back.reverse();
}

/**
 * 공격 가능 격자(`0x43c37a` 앞부분, 전역 `0x4B52E0` 0층): 0xFF 로 지운 뒤 슬롯 0~114 순으로 다른 그룹의 맵 위 유닛마다, 그 유닛 칸을
 * 중심으로 이 유닛의 공격 범위(`0x441a1f`) 칸에 그 유닛 슬롯을 적는다(`0x438726` → `0x439ba4`). 칸마다 하나만 남으므로 여러 적이 겹치면
 * 슬롯이 가장 뒤인 적이 남는다.
 */
function attackGrid(session: BattleSession, unit: BattleUnit): Uint8Array {
  const g = session.grid!;
  const grid = new Uint8Array(g.w * g.h).fill(0xff);
  const pattern = attackPatternOf(session, unit, statsOf(session, unit));
  const ally = isAllySide(unit.slot);
  for (const u of session.units) {
    if (u.status !== UnitStatus.OnMap || isAllySide(u.slot) === ally) continue;
    for (const c of attackCells(pattern, u.x, u.y, g.w, g.h)) grid[c.y * g.w + c.x] = u.slot;
  }
  return grid;
}

/**
 * 탐색 flags 8(`0x43a4a8`, ZOC 인자 1): 지금 칸에서 홍수를 넓히며 **새로 값을 매긴 칸**의 공격 가능 격자(attackGrid)에 적 슬롯이 있고 그
 * 적이 맵 위면 그 적을 돌려준다(`0x43a9e5`~`0x43aa5d`). 출발 칸은 보지 않는다 — 지금 칸에서만 칠 수 있고 한 칸이라도 움직여서는 못
 * 치는 경우엔 못 찾는다(원작 그대로). 같은 그룹 유닛이 선 칸(지나가기만 하는 칸)도 본다. 한도(limit)는 이동력 또는 0xFF. 없으면 null.
 */
function nearestAttackableEnemy(session: BattleSession, unit: BattleUnit, limit: number): BattleUnit | null {
  const g = session.grid;
  if (!g) return null;
  const occ = buildOccupancy(g.w, g.h, session.units);
  const grid = attackGrid(session, unit);
  let found: BattleUnit | null = null;
  floodCost(session, unit, unit, true, occ, limit, (i) => {
    const s = grid[i]!;
    if (s === 0xff) return false;
    const e = session.units[s];
    if (!e || e.status !== UnitStatus.OnMap) return false;
    found = e;
    return true;
  });
  return found;
}

/**
 * 칸 평가 순서(flags 4, `0x43a593`~`0x43a6b4` + `0x43aa8a`): 먼저 지금 칸, 그다음 홍수(이동력 한도, ZOC 인자 1)가 값을 매기는 순서.
 * 멈출 수 없는 칸(다른 유닛이 선 칸)은 평가에서 어차피 빠지므로 이동 범위(moveRange.reachable)에 있는 칸만 남긴다.
 */
function evalOrder(session: BattleSession, unit: BattleUnit, moveRange: MoveRangeResult | null): Cell[] {
  const self: Cell = { x: unit.x, y: unit.y };
  const g = session.grid;
  if (!g || !moveRange) return [self];
  const reach = new Set(moveRange.reachable.map((c) => c.y * g.w + c.x));
  reach.delete(unit.y * g.w + unit.x);
  const order: Cell[] = [self];
  const occ = buildOccupancy(g.w, g.h, session.units);
  floodCost(session, unit, unit, true, occ, session.movePowerOf(unit.slot) ?? 0, (i) => {
    if (reach.delete(i)) order.push({ x: i % g.w, y: Math.floor(i / g.w) });
    return false;
  });
  for (const i of reach) order.push({ x: i % g.w, y: Math.floor(i / g.w) }); // 안전장치(이동 범위와 홍수가 어긋날 때)
  return order;
}

/**
 * 칸 평가 `0x43c619`(flags 4). 칸마다 점수판(layer: 요새 가중 + 목적지 가중) 값에서 시작해
 * - 다른 유닛이 선 칸은 건너뛴다(`0x43c660`~`0x43c68d`).
 * - 모드 4 가 아니면: 공격 가능 격자에 적이 있거나 자기 칸이면 공격 점수(`0x43ab05`, 사정 안 모든 적 중 최댓값), 금책이 아니면 책략 점수
 *   (`0x43b37c`). 둘 중 큰 값을 더한다.
 * - 지형 점수(`0x43c5af`)를 255 한도로 더하고, 자기 칸이고 공격 점수가 0 이면 +1.
 * - 목표 유닛이 가려는 칸(forbid, 전역 `0x4BD3B0`)이면 0(`0x43c81b`~`0x43c843`).
 * - 지금까지 최고보다 **크면** 고른다(같으면 먼저 본 칸, 최고 초깃값 0 이라 0 점 칸은 고르지 않음). 그 칸의 책략 점수가 공격보다 크면 책략.
 * 아무 칸도 못 고르면 null(제자리·행동 없음).
 */
function evalCells(
  session: BattleSession,
  mode: number,
  unit: BattleUnit,
  cells: readonly Cell[],
  enemies: readonly BattleUnit[],
  layer: ReadonlyMap<number, number>,
  forbid: Cell | null,
): AiPlan | null {
  const g = session.grid!;
  const grid = mode !== AiMode.ChaseTargetNoAttack ? attackGrid(session, unit) : null;
  let bestScore = 0;
  let best: AiPlan | null = null;
  for (const cell of cells) {
    const isSelf = cell.x === unit.x && cell.y === unit.y;
    const o = session.unitAt(cell.x, cell.y);
    if (o && o.slot !== unit.slot) continue;
    const idx = cell.y * g.w + cell.x;
    const terr = terrainScoreAt(session, unit, cell);
    let atk: CellScore | null = null;
    let tac: TacticChoice | null = null;
    let atkRaw = 0;
    let tacRaw = 0;
    if (grid) {
      if (grid[idx] !== 0xff || isSelf) {
        atk = bestAttackFromCells(session, mode, unit, [cell], enemies);
        atkRaw = atk ? atk.raw : 0;
      }
      if ((unit.ailments & Ailment.Silence) === 0) {
        tac = bestTacticFromCells(session, unit, [cell]);
        tacRaw = tac ? tac.raw : 0;
      }
    }
    let score = cellScoreByte(layer.get(idx) ?? 0, grid ? Math.max(atkRaw, tacRaw) : 0, terr, isSelf && atkRaw === 0);
    if (forbid && forbid.x === cell.x && forbid.y === cell.y) score = 0;
    if (score <= bestScore) continue;
    bestScore = score;
    const moveTo = isSelf ? null : cell;
    if (tac && tacRaw > atkRaw) best = { moveTo, action: 'tactic', targetSlot: tac.targetSlot, tacticId: tac.tacticId, tacticCenter: tac.center };
    else if (atk) best = { moveTo, action: 'attack', targetSlot: atk.target.slot };
    else best = { moveTo, action: 'wait', targetSlot: null };
  }
  return best;
}

/**
 * 책략 후보 비교(`0x43b674`~`0x43b68e`): 지금까지의 최고 바이트(처음 0)가 후보 값(최대 255 + 목표 보너스 10)보다 작으면 후보의 낮은
 * 8 비트를 새 최고로 담는다. 바꾸지 않으면 null. 265 → 9 처럼 넘친 값은 뒤의 더 작은 후보에게 자리를 내준다.
 */
export function tacticCandidateByte(bestRaw: number | null, value: number): number | null {
  if ((bestRaw ?? 0) >= value) return null; // 처음 최고 바이트 = 0(`0x43b38b`), jae = 같으면 안 바꾼다
  return value & 0xff;
}

/**
 * 칸 평가 `0x43c619` 의 점수 바이트(점수판 칸 값에서 시작). 공격·책략 중 큰 값은 바이트에 그냥 더한다(`0x43c76c`~`0x43c774`
 * add al) — 255 를 넘으면 넘친 만큼 작은 값이 된다. 지형 점수와 「자기 칸인데 공격 점수 0」의 +1 은 255 에서 멈춘다
 * (`0x43c785`~`0x43c7bc`, `0x43c7e1`~`0x43c819`: min(값, 255 − 점수)).
 */
export function cellScoreByte(layerScore: number, actionRaw: number, terrain: number, selfNoAttack: boolean): number {
  let score = (layerScore + actionRaw) & 0xff;
  score += Math.min(terrain, 255 - score);
  if (selfNoAttack) score += Math.min(1, 255 - score);
  return score;
}

interface AiCtx {
  session: BattleSession;
  unit: BattleUnit;
  mode: number;
  enemies: readonly BattleUnit[];
  moveRange: MoveRangeResult | null;
  /** 점수판(전역 `0x4B52E0` +0x640 층): 다친 유닛의 요새 +50, 목적지 가중. */
  layer: Map<number, number>;
  /** 목표 유닛이 가려는 칸(전역 `0x4BD3B0`). */
  forbid: Cell | null;
}

const WAIT_PLAN: AiPlan = { moveTo: null, action: 'wait', targetSlot: null };

/** 이동 범위 안 칸을 원작 순서로 평가(flags 4). 못 고르면 제자리 대기. */
function evalReach(ctx: AiCtx): AiPlan {
  const cells = evalOrder(ctx.session, ctx.unit, ctx.moveRange);
  return evalCells(ctx.session, ctx.mode, ctx.unit, cells, ctx.enemies, ctx.layer, ctx.forbid) ?? WAIT_PLAN;
}

/**
 * `0x43c8b9`(내부 모드 1, 다른 갈래의 대체 길): 이동력 한도 flags 8 로 칠 수 있는 적이 있으면 이동 범위 칸 평가. 없으면 한도 0xFF 로
 * 가장 가까운 칠 수 있는 적을 찾아 그 칸까지 경로 가중을 넣고 칸 평가. 적이 없거나 경로가 없으면 제자리(`0x43ca2f`, `0x43c9f1`).
 * 점수판·forbid 는 부른 쪽이 넣어 둔 것을 그대로 쓴다(모드 0 의 목적지 가중이 남아 있다). 모드 4 도 이 길로 와서 칸 평가는 하되
 * 공격·책략은 하지 않는다(`0x43c6b8`, `0x43d475`).
 */
function planAggressive(ctx: AiCtx): AiPlan {
  const { session, unit } = ctx;
  if (nearestAttackableEnemy(session, unit, session.movePowerOf(unit.slot) ?? 0)) return evalReach(ctx);
  const far = nearestAttackableEnemy(session, unit, 0xff);
  if (!far) return WAIT_PLAN;
  if (!addPathBonus(session, unit, { x: far.x, y: far.y }, ctx.layer)) return WAIT_PLAN;
  return evalReach(ctx);
}

/**
 * 내부 모드 0·4(`0x43d0c4`). 목적지 = 목표 유닛 칸(+0x08) 또는 목표 좌표(+0x09/+0x0A).
 * - 목표 유닛의 내부 모드가 0 또는 4 면 그 유닛의 목표 좌표(+0x09)를 forbid 로 둔다(`0x43d0f8`~`0x43d15b`): 그 칸은 점수 0.
 * - 목표 유닛이 있고 flags 8(이동력 한도)로 찾은 「가장 가까운 칠 수 있는 적」이 그 유닛이면 목적지 가중 20(`0x43d1ce`).
 * - 아니면 목적지 가중 10 + 경로 걷기 가중. 경로가 아예 없으면 `0x43c8b9`(planAggressive).
 * 그다음 칸 평가(모드 4 는 공격·책략 점수 없이 가중·지형만).
 */
function planChase(ctx: AiCtx): AiPlan {
  const { session, unit } = ctx;
  const hasUnitTarget = unit.aiTargetPerson !== NO_PERSON && unit.aiTargetPerson !== 0xffff;
  const target = hasUnitTarget ? session.unitOfPerson(unit.aiTargetPerson) : null;
  if (hasUnitTarget && (!target || target.status !== UnitStatus.OnMap)) {
    // 목표 유닛 소실 → 원작은 행동 전(`0x43cea4`)에 모드 1 로 바꾼다. dropLostAiTarget 을 거치지 않은 호출 대비.
    return planAggressive({ ...ctx, mode: AiMode.Aggressive });
  }
  if (target && (target.aiMode === AiMode.ChaseTarget || target.aiMode === AiMode.ChaseTargetNoAttack)) {
    ctx.forbid = { x: target.aiTargetX, y: target.aiTargetY };
  }
  const dest: Cell = target ? { x: target.x, y: target.y } : { x: unit.aiTargetX, y: unit.aiTargetY };
  if (target && nearestAttackableEnemy(session, unit, session.movePowerOf(unit.slot) ?? 0)?.slot === target.slot) {
    addDestWeight(session, unit, ctx.layer, dest.x, dest.y, 20);
    return evalReach(ctx);
  }
  addDestWeight(session, unit, ctx.layer, dest.x, dest.y, 10);
  if (!addPathBonus(session, unit, dest, ctx.layer)) return planAggressive(ctx);
  return evalReach(ctx);
}

/**
 * 다친 유닛의 요새 가중(`0x43c37a` 뒷부분): 회복이 필요하고(`0x43c2e4`) 내부 모드가 2·4 가 아니면 맵의 성·관문·요새·마을·병영(지형
 * 18~22, `0x437360`) 칸마다 점수판에 +50 을 넣고 참(전역 `0x4BD39C` |= 1).
 */
function addRetreatFortressWeight(session: BattleSession, unit: BattleUnit, layer: Map<number, number>): boolean {
  const g = session.grid;
  if (!g || !needsHeal(unit) || unit.aiMode === AiMode.StationaryAttackOnly || unit.aiMode === AiMode.ChaseTargetNoAttack) return false;
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const t = session.terrainAt(x, y);
      if (t !== null && t >= 18 && t <= 22) layer.set(y * g.w + x, (layer.get(y * g.w + x) ?? 0) + 50);
    }
  }
  return true;
}

/**
 * planAiAction(session, unit, rng): AI 본체 `0x43ce0c` 를 따라 이동·공격·책략을 계획한다. 상태를 바꾸지 않는다
 * (호출부가 session.applyMove()/combat.resolveAttack()/battleActions.resolveTacticCast() 로 실행). 혼란 상태면 건너뛴다(`0x43cedd`).
 * 1. 점수판 준비(`0x43c37a`): 다친 유닛(모드 2·4 제외)은 요새 칸 +50.
 * 2. 그 경우 슬롯 35(적 총대장)가 아니면 **자기 편 총대장 쪽으로 물러난다**(`0x43cf0f`~`0x43d09b`): 아군측(슬롯 < 35)은 슬롯 0 칸,
 *    적측은 슬롯 35 가 맵 위면 그 칸이 목적지. 목적지 가중 10 + 경로 걷기 가중 → 칸 평가. 목적지가 없거나 경로가 없으면 `0x43c8b9`.
 * 3. 아니면 내부 모드별(switch 표 `0x43d4fc`): 0·4 planChase, 1 planAggressive, 2 제자리 칸 평가(`0x43d417`), 3 이동력 안에 칠 적이
 *    있으면(flags 8) 칸 평가, 없으면 제자리(`0x43d39e`).
 */
export function planAiAction(session: BattleSession, unitSlot: number, _rng: Rng): AiPlan {
  const unit = session.units[unitSlot];
  if (!unit || unit.status !== UnitStatus.OnMap) return WAIT_PLAN;
  if ((unit.ailments & Ailment.Confusion) !== 0) return WAIT_PLAN;
  const plan = planByMode(session, unit);
  if (plan.action === 'tactic' || unit.aiMode === AiMode.ChaseTargetNoAttack) return plan;
  const targetSlot = strikeTarget(session, unit, plan.moveTo ?? unit, plan.targetSlot);
  return targetSlot === null ? { moveTo: plan.moveTo, action: 'wait', targetSlot: null } : { moveTo: plan.moveTo, action: 'attack', targetSlot };
}

/**
 * AI 공격 실행(`0x43cbeb`)이 실제로 치는 유닛. 책략을 고르지 않았으면 점수와 상관없이 늘 불리고(`0x43d47a`~`0x43d488`), 옮긴 칸에서 공격
 * 범위를 다시 모아(`0x438726`) 계획한 대상이 있으면 그 유닛, 없으면 **목록의 마지막 유닛**을 친다(`0x439b1b`~`0x439b5b`). 그래서
 * - 책략을 쓸 수 없는 책략가(공격 점수 75 미만은 0)도 옆에 적이 있으면 때린다.
 * - 이동하면 칠 수 있는 적이 없어 제자리에 남은 유닛(내부 모드 3 등)도 지금 칸에서 닿는 적은 때린다.
 */
function strikeTarget(session: BattleSession, unit: BattleUnit, from: Cell, wanted: number | null): number | null {
  const g = session.grid;
  if (!g) return null;
  let last: number | null = null;
  for (const c of attackCells(attackPatternOf(session, unit, statsOf(session, unit)), from.x, from.y, g.w, g.h)) {
    const u = session.unitAt(c.x, c.y);
    if (!u || u.hp <= 0 || isAllySide(u.slot) === isAllySide(unit.slot)) continue;
    if (u.slot === wanted) return wanted;
    last = u.slot;
  }
  return last;
}

/** 옮겨 갈 칸과 행동을 고르는 부분(`0x43ceef`~`0x43d447`). */
function planByMode(session: BattleSession, unit: BattleUnit): AiPlan {
  const unitSlot = unit.slot;

  const enemies = enemiesOf(session, unit);
  if (enemies.length === 0 || !session.grid) return WAIT_PLAN;
  const mode = unit.aiMode;
  const ctx: AiCtx = {
    session,
    unit,
    mode,
    enemies,
    moveRange: mode === AiMode.StationaryAttackOnly ? null : session.moveRangeOf(unitSlot),
    layer: new Map(),
    forbid: null,
  };

  if (addRetreatFortressWeight(session, unit, ctx.layer) && unit.slot !== 35) {
    const ally = isAllySide(unit.slot);
    const leader = session.units[ally ? 0 : 35];
    const dest = leader && (ally || leader.status === UnitStatus.OnMap) ? { x: leader.x, y: leader.y } : null;
    if (!dest) return planAggressive(ctx);
    addDestWeight(session, unit, ctx.layer, dest.x, dest.y, 10);
    if (!addPathBonus(session, unit, dest, ctx.layer)) return planAggressive(ctx);
    return evalReach(ctx);
  }

  switch (mode) {
    case AiMode.ChaseTarget:
    case AiMode.ChaseTargetNoAttack:
      return planChase(ctx);
    case AiMode.Aggressive:
      return planAggressive(ctx);
    case AiMode.StationaryAttackOnly:
      return evalReach(ctx);
    case AiMode.AttackIfReachable:
      return nearestAttackableEnemy(session, unit, session.movePowerOf(unitSlot) ?? 0) ? evalReach(ctx) : WAIT_PLAN;
  }
  return WAIT_PLAN;
}

/**
 * AI 본체 첫머리(`0x43ce72~0x43ceb0`): 목표 유닛(+0x08)이 있는데 맵 위(상태 2)가 아니면 목표를 지우고 내부 모드를 1(적극
 * 공격)로 바꾼다(`0x4447be(1)`). 모드와 상관없이 매 행동 전에 본다. 상태를 바꾼다(runAiPhase 가 planAiAction 앞에서 부른다).
 */
export function dropLostAiTarget(session: BattleSession, unit: BattleUnit): void {
  if (unit.aiTargetPerson === NO_PERSON || unit.aiTargetPerson === 0xffff) return;
  const t = session.unitOfPerson(unit.aiTargetPerson);
  if (t && t.status === UnitStatus.OnMap) return;
  unit.aiTargetPerson = NO_PERSON;
  unit.aiMode = AiMode.Aggressive;
}

/**
 * 이동 뒤 도착 처리(`0x4423b3`, `0x43ca46` 이동 직후·공격 전): 목표 유닛이 없고 내부 모드가 0 또는 4 인데 지금 칸이 목표
 * 좌표(+0x09/+0x0A)와 같으면(`0x43d510`) 목표 좌표 = 지금 칸, 내부 모드 = 3(이동력 안에 칠 적이 있을 때만 움직임).
 */
export function arriveAtAiTarget(unit: BattleUnit): void {
  if (unit.aiTargetPerson !== NO_PERSON && unit.aiTargetPerson !== 0xffff) return;
  if (unit.aiMode !== AiMode.ChaseTarget && unit.aiMode !== AiMode.ChaseTargetNoAttack) return;
  if (unit.x !== unit.aiTargetX || unit.y !== unit.aiTargetY) return;
  unit.aiMode = AiMode.AttackIfReachable;
}

/** 공격·책략 중 칸 점수가 가장 높은 계획(0x43c619 비교). 아무것도 못 하면 null. */
export function bestActionFromCells(
  session: BattleSession,
  mode: number,
  unit: BattleUnit,
  cells: readonly Cell[],
  enemies: readonly BattleUnit[],
): { plan: AiPlan; score: number } | null {
  const atk = bestAttackFromCells(session, mode, unit, cells, enemies);
  const tac = bestTacticFromCells(session, unit, cells);
  if (tac && (!atk || tac.score > atk.score)) {
    const moveTo = tac.cell.x === unit.x && tac.cell.y === unit.y ? null : tac.cell;
    return { plan: { moveTo, action: 'tactic', targetSlot: tac.targetSlot, tacticId: tac.tacticId, tacticCenter: tac.center }, score: tac.score };
  }
  if (atk) return { plan: finalize(unit, atk), score: atk.score };
  return null;
}

// ---- 행동 순번(0x44fad1) ----

/**
 * AI 페이즈의 행동 순번(`0x44fad1`, 유닛 +0x0B): 페이즈를 시작할 때 맵 위 유닛에 아래 단계 순서로 번호를 매기고(단계 안에서는 슬롯
 * 순, 이미 매긴 유닛은 건너뜀) `0x4508a8` 이 그 번호대로 행동시킨다.
 * ① 성·관문·요새·마을·병영(지형 18~22) 위에 선 유닛 → ② 회복이 필요한 유닛(needsHeal) → ③ 책략가 계열(풍수사 9 제외) →
 * ④ 간접 계열(궁병·궁기병·포차) → ⑤ 기마 계열(`0x4420cf`) → ⑥ 나머지.
 */
export function aiActionOrder(session: BattleSession, kind: 'ally' | 'enemy'): number[] {
  const rank = (u: BattleUnit): number => {
    const t = session.terrainAt(u.x, u.y);
    if (t !== null && t >= 18 && t <= 22) return 0;
    if (needsHeal(u)) return 1;
    const fam = familyOf(u.classId);
    if (isMageFamily(fam) && fam !== 9) return 2;
    if (isRangedFamily(fam)) return 3;
    if (isMountedFamily(fam)) return 4;
    return 5;
  };
  return session.units
    .filter((u) => u.status === UnitStatus.OnMap && u.aiMode !== 7 && isAllySide(u.slot) === (kind === 'ally'))
    .map((u) => ({ slot: u.slot, rank: rank(u) }))
    .sort((a, b) => a.rank - b.rank || a.slot - b.slot)
    .map((e) => e.slot);
}

// ---- AI 책략 평가(Ai_TacticScore 0x43b74e) ----

/**
 * AI 책략 목록(`0x43a5d4~0x43a6a4`, 전역 `0x4B6F24`): 책략 0~67 중 병과 습득 레벨(+0x11+병과)이 0 이 아니고
 * ≤ 장수 레벨(+0x2C), 현재 MP(+0x14) ≥ 소비 MP(+0x0E). 여기에 날씨·보옥(Tactic_CanCast 0x422439, AI 대상
 * 검사 `0x43b28f` 가 부른다)도 미리 건다. 이 목록에는 하강·상승 책략도 들어가지만, 아래 점수표가 그것들에
 * 0 점을 주므로 AI 는 실제로는 쓰지 않는다(aiTacticKind).
 */
export function usableTacticsOf(session: BattleSession, unit: BattleUnit): number[] {
  const tactics = session.getTactics();
  if (tactics.length === 0 || (unit.ailments & Ailment.Silence) !== 0) return [];
  const ctx = { classes: session.getClasses(), items: session.getItems(), moveTable: session.getMoveTable(), tactics };
  const kind = weatherKindOf(session.setup.climate, session.setup.weatherStage);
  const out: number[] = [];
  for (let id = 0; id < tactics.length; id++) {
    const t = tactics[id]!;
    if ((t.learnLevel[unit.classId] ?? 0) === 0) continue;
    if (unit.mp < t.mpCost) continue; // 목록은 MP 절약(0x31, 백우선)을 보지 않고 원래 소비로 거른다(`0x43a679`~`0x43a689`)
    if (canCast(id, unit, t, ctx, kind).ok) out.push(id);
  }
  return out;
}

/**
 * Ai_TacticScore(0x43b74e)의 id 분기(표 `0x43c270`, id > 0x39 는 기본). 기본 갈래(`0x43c22b`)는 점수 0 을 그대로
 * 돌려주므로 AI 는 9 해일·14 모래폭풍·21 현혹·23~30 하강·38 팔진도·48~56 상승·58 이상(날씨·기합·명상·패기·사신)을
 * 절대 쓰지 않는다.
 */
export type AiTacticKind = 'damage' | 'drainMp' | 'confuse' | 'silence' | 'heal' | 'healArea' | 'restoreMp' | 'cure' | 'recall';
export function aiTacticKind(id: number): AiTacticKind | null {
  if ((id >= 0 && id <= 8) || (id >= 10 && id <= 13) || (id >= 15 && id <= 20) || (id >= 33 && id <= 36)) return 'damage';
  if (id === 22) return 'drainMp';
  if (id === 31 || id === 32) return 'confuse';
  if (id === 37) return 'silence';
  if (id === 39 || id === 40 || id === 43) return 'heal';
  if (id === 41 || id === 42) return 'healArea';
  if (id === 44 || id === 45) return 'restoreMp';
  if (id === 46 || id === 47) return 'cure';
  if (id === RECALL_TACTIC_ID) return 'recall';
  return null;
}

/** AI 가 실제로 고를 수 있는 책략 = 목록(usableTacticsOf) ∩ 점수 갈래가 있는 id. */
export function aiCandidateTactics(session: BattleSession, unit: BattleUnit): number[] {
  return usableTacticsOf(session, unit).filter((id) => aiTacticKind(id) !== null);
}

/**
 * 회복이 필요한가(`0x43c2e4`): HP 0 이면 아니다. 이름 있는 장수(ID < 0xAE)는 HP ≤ 최대×2/5, 일반 병사는
 * HP ≤ 최대/5. 일반 병사 중 병과 0x31(나무인형)은 회복 대상이 아니다.
 */
function needsHeal(u: BattleUnit): boolean {
  if (u.hp === 0) return false;
  if (u.personId < 0xae) return u.hp <= Math.floor((u.maxHp * 2) / 5);
  if (u.classId === 0x31) return false;
  return u.hp <= Math.floor(u.maxHp / 5);
}

const hpPercent = (u: BattleUnit): number => (u.maxHp > 0 ? Math.floor((u.hp * 100) / u.maxHp) : 0);

/**
 * AI 대상 검사(`0x43b28f`): Tactic_CanCast(목록에서 이미 걸렀다) → Tactic_IsValidTarget(`0x422aba`: 지형,
 * 사람 조작이 아닐 때의 낭비 방지) → 대상 진영(0x0C, tacticFactionAllows).
 */
function aiValidTarget(session: BattleSession, caster: BattleUnit, target: BattleUnit, id: number): boolean {
  const t = session.getTactics()[id];
  if (!t || target.status !== UnitStatus.OnMap) return false;
  if (!tacticFactionAllows(t, caster, target)) return false;
  const terr = session.terrainAt(target.x, target.y);
  if (t.effectType <= 3 && terr !== null && !terrainAllowsTarget(t.effectType, terr)) return false;
  // 0x422aba 의 낭비 방지(formula-notes 0.5): AI 가 쓰는 갈래에 해당하는 것만.
  if (id === 20 && caster.hp >= caster.maxHp) return false;
  if (id === 22 && caster.mp >= caster.maxMp) return false;
  const ail = statusAilmentFor(id);
  if (ail !== null && (target.ailments & ail) !== 0) return false; // 31~37: 대상이 이미 그 상태면 불가
  if (id >= 39 && id <= 43 && target.hp >= target.maxHp) return false;
  if ((id === 44 || id === 45) && target.mp >= target.maxMp) return false;
  if ((id === 46 || id === 47) && (target.ailments & 0x1e) === 0) return false;
  // 57 회귀(`0x422eb8`): 자기 자신·아직 행동하지 않은 유닛·플레이어 부대에게는 쓰지 않는다.
  if (id === RECALL_TACTIC_ID && (target === caster || !(target.actionDone || target.moveDone) || target.faction === Faction.Player)) return false;
  return true;
}

/** 시전자의 목표 유닛(unit +0x08, 스크립트 모드 3·5 목표 장수) 슬롯. 없으면 -1. */
function aiTargetSlot(session: BattleSession, caster: BattleUnit): number {
  if (caster.aiTargetPerson === NO_PERSON || caster.aiTargetPerson === 0xffff) return -1;
  return session.unitOfPerson(caster.aiTargetPerson)?.slot ?? -1;
}

/**
 * 효과 범위 보너스(`0x43af36`). others = 중심(대상) 칸을 뺀 효과 범위 안 유닛 중 진영이 맞는 것(`0x437c4d`:
 * id 39~57 은 같은 편, 그 밖은 다른 편). 하나도 없으면 기본 점수 −4(최소 0). 갈래(mode)별로 유효 대상마다
 * 0 = +3(그 유닛이 시전자의 목표면 +3 더), 1 = HP 60% 미만이면 +5, 5 = 상태이상이 있으면 +3.
 */
function areaBonus(session: BattleSession, caster: BattleUnit, id: number, center: Cell, base: number, mode: 0 | 1 | 5): number {
  const t = session.getTactics()[id]!;
  // 칸 점유(`0x437a24`)로 모으므로 시전자도 아직 지금 칸에 있다 — 옮겨 갈 칸이 아니라 지금 칸이 효과 범위 안이면 함께 센다.
  const others = areaOthers(session, t.areaPattern, caster, center, (x, y) => session.unitAt(x, y)).filter((u) => tacticFactionAllows(t, caster, u));
  if (others.length === 0) return base > 4 ? base - 4 : 0;
  const goal = aiTargetSlot(session, caster);
  let sum = 0;
  for (const u of others) {
    if (!aiValidTarget(session, caster, u, id)) continue;
    if (mode === 0) sum += 3 + (u.slot === goal ? 3 : 0);
    else if (mode === 1) sum += hpPercent(u) < 60 ? 5 : 0;
    else sum += u.ailments !== 0 ? 3 : 0;
  }
  return Math.max(base + sum, 0);
}

/**
 * 대상 하나(효과 중심)에 대한 책략 점수 Ai_TacticScore(0x43b74e). 0 = 쓸 이유 없음. 갈래별 상수는 원작 그대로다.
 * - 피해(0~8·10~13·15~20·33~36): 예상 피해 ≥ 대상 HP 76, 피해×10/최대HP ≥ 3 30, ≥ 1 10, 그 밖 1.
 *   20 유혹은 시전자 HP 가 줄었으면 +5, 시전자가 회복이 필요하면 +10. 33·34 독연·독무는 대상 HP ≥ 40% 면 +8.
 *   35·36 포박·주박은 시전자가 지금 선 칸의 8 방향 이웃에 대상이 없으면 +10(`0x43baaf` → `0x45cfc3(시전자, 대상, 1)`). 이 덧셈들은
 *   예상 피해 ≥ 대상 HP(76점)일 때는 건너뛴다(`0x43b9eb`). 피해는 Calc_TacticDamage(…, 0)로 구한다 — 평가할 때마다 명중·분산 난수를
 *   실제로 굴리고, 빗나가면 피해 0 이라 1점이다(`0x43b9bd`).
 * - 22 첩보: 시전자 MP ≤ 최대/5 이고 대상 MP ≥ 30 이면 20. 31·32 혼란: 명중 ≥ 35% 면 15(대상 HP ≥ 80% 면 +15).
 * - 37 봉책: 대상이 책략가 계열(`0x407bc0` 8~11·18~20)이고 명중 ≥ 60% 면 15(HP ≥ 80% 면 +7).
 * - 39·40·43 / 41·42 회복: 대상이 회복이 필요하면 50(40 은 +5, 43 은 +10). 44·45: 대상 MP ≤ 최대/5, 시전자 MP ≥ 30 이면 12.
 * - 46·47: 5 + 상태이상이 부동만이면 25(대상 AI 가 제자리형 2·3 이면 없음), 금책만이면 책략가일 때 30, 혼란만이면 35.
 * 효과 범위가 1칸이 아니면(0x0D ≠ 0) 피해·혼란 = 갈래 0, 41·42 = 갈래 1, 46·47 = 갈래 5 로 areaBonus 를 더한다.
 */
export function tacticTargetScore(session: BattleSession, caster: BattleUnit, target: BattleUnit, id: number, center: Cell): number {
  const kind = aiTacticKind(id);
  const t = session.getTactics()[id];
  if (!kind || !t || !aiValidTarget(session, caster, target, id)) return 0;
  const cStats = statsOf(session, caster);
  const tStats = statsOf(session, target);
  const swapToAlly = isAllySide(caster.slot) === isAllySide(target.slot);
  const hasArea = t.areaPattern !== 0;
  let score = 0;
  switch (kind) {
    case 'damage': {
      const dmg = tacticDamage(id, caster, target, cStats, tStats, session.rng, true, swapToAlly).value;
      const ratio = target.maxHp > 0 ? Math.floor((dmg * 10) / target.maxHp) : 0;
      if (dmg >= target.hp) score = 76;
      else if (ratio >= 3) score = 30;
      else if (ratio >= 1) score = 10;
      else score = 1;
      if (dmg >= target.hp) {
        // 76점이면 아래 덧셈을 건너뛴다.
      } else if (id === 20) {
        if (caster.hp < caster.maxHp) score += 5;
        if (needsHeal(caster)) score += 10;
      } else if ((id === 33 || id === 34) && hpPercent(target) >= 40) score += 8;
      else if ((id === 35 || id === 36) && Math.max(Math.abs(caster.x - target.x), Math.abs(caster.y - target.y)) !== 1) score += 10;
      return hasArea ? areaBonus(session, caster, id, center, score, 0) : score;
    }
    case 'drainMp':
      return caster.mp <= Math.floor(caster.maxMp / 5) && target.mp >= 30 ? 20 : 0;
    case 'confuse':
      // 명중이 35 미만이면 범위 보너스도 붙지 않는다(`0x43bbe4` jb `0x43bc49`).
      if (tacticHitChance(id, caster, target, cStats, tStats, swapToAlly) < 35) return 0;
      score = 15 + (hpPercent(target) >= 80 ? 15 : 0);
      return hasArea ? areaBonus(session, caster, id, center, score, 0) : score;
    case 'silence':
      if (!isMageFamily(familyOf(target.classId))) return 0;
      if (tacticHitChance(id, caster, target, cStats, tStats, swapToAlly) < 60) return 0;
      return 15 + (hpPercent(target) >= 80 ? 7 : 0);
    case 'heal':
      return needsHeal(target) ? 50 + (id === 40 ? 5 : id === 43 ? 10 : 0) : 0;
    case 'healArea':
      score = needsHeal(target) ? 50 : 0;
      return hasArea ? areaBonus(session, caster, id, center, score, 1) : score;
    case 'restoreMp':
      return target.mp <= Math.floor(target.maxMp / 5) && caster.mp >= 30 ? 12 : 0;
    case 'cure': {
      score = 5;
      const a = target.ailments;
      if (a === Ailment.Immobile) score += target.aiMode === 2 || target.aiMode === 3 ? 0 : 25;
      else if (a === Ailment.Silence) score += isMageFamily(familyOf(target.classId)) ? 30 : 0;
      else if (a === Ailment.Confusion) score += 35;
      return hasArea ? areaBonus(session, caster, id, center, score, 5) : score;
    }
    case 'recall': {
      // `0x43c0ae`~`0x43c225`: 제자리형(내부 모드 2·3)·풍수사 0, 군주·주술사 15, 포차 10~13, 책사 10, 그 밖 0~4(난수).
      if (target.aiMode === AiMode.StationaryAttackOnly || target.aiMode === AiMode.AttackIfReachable) return 0;
      const fam = familyOf(target.classId);
      if (fam === 9) return 0;
      if (fam === 0 || fam === 19) return 15;
      if (fam === 5) return session.rng.below(4) + 10;
      return fam === 8 ? 10 : session.rng.below(5);
    }
  }
  return 0;
}

const NO_RNG = { below: () => 0, percent: () => true, rand15: () => 0, getSeed: () => 0, setSeed: () => {} } as unknown as Rng;

interface TacticChoice {
  cell: Cell;
  center: Cell;
  tacticId: number;
  targetSlot: number;
  score: number;
  /** `0x43b37c` 의 반환 바이트(지형 점수 전). 후보 값(최대 255 + 10)이 지금까지의 바이트보다 크면 그 낮은 8 비트를 담는다. */
  raw: number;
}

/**
 * 이동 가능한 칸마다 책략 최고 점수(Ai_ScoreCell 0x43c619 → `0x43b37c`). 원작은 칸마다 사정 범위 안 유닛 목록
 * (`0x438726`, 전역 `0x4B6EC0`)을 만들고 책략 × 대상마다 min(Ai_TacticScore, 255) + (대상이 시전자 목표면 10)의
 * 최댓값을 고른다 — 효과 중심은 언제나 유닛이 있는 칸이다. 책략이 없으면 null.
 */
export function bestTacticFromCells(session: BattleSession, unit: BattleUnit, cells: readonly Cell[]): TacticChoice | null {
  const g = session.grid;
  if (!g) return null;
  const ids = aiCandidateTactics(session, unit);
  if (ids.length === 0) return null;
  const tactics = session.getTactics();
  const goal = aiTargetSlot(session, unit);
  const onMap = session.units.filter((u) => u.status === UnitStatus.OnMap && u.slot !== unit.slot);
  // 원작은 칸 하나마다 `0x43b37c` 를 따로 부른다 — 바이트 비교는 칸 안에서만, 칸끼리는 지형까지 더한 점수로 고른다.
  const perCell = new Map<number, TacticChoice>();
  for (const id of ids) {
    const t = tactics[id]!;
    const candidates = onMap.filter((u) => tacticFactionAllows(t, unit, u));
    const selfOk = tacticFactionAllows(t, unit, unit);
    if (candidates.length === 0 && !selfOk) continue;
    const key = (x: number, y: number) => y * g.w + x;
    // 후보 순서 = 사정 범위 순서(attackCells) — 점수가 같으면 먼저 나온 대상이 남는다(`0x43b680`). 맵 전체(10)는 행 우선이라 칸 번호순.
    const byKey = new Map((selfOk ? [...candidates, unit] : candidates).map((u) => [key(u.x, u.y), u] as const));
    const wholeMap = t.rangePattern === 10 ? [...byKey.values()].sort((a, b) => key(a.x, a.y) - key(b.x, b.y)) : null;
    for (const cell of cells) {
      const inRange = t.rangePattern === 11 ? [{ x: cell.x, y: cell.y }] : wholeMap ?? attackCells(t.rangePattern, cell.x, cell.y, g.w, g.h);
      const targets: { u: BattleUnit; at: Cell; center: Cell }[] = [];
      // 자기 자신: 원작은 후보를 칸 점유(`0x437a24`)로 모은다(`0x438726` → `0x439ba4`, 아군 대상 책략 id ≥ 39 는 `0x43b716` = 1 이라
      // 중심 칸을 맨 먼저 담는다). 평가 중인 유닛은 아직 원래 칸에 서 있으므로 자기 자신은 「후보 칸 = 지금 칸(중심)」이거나 「지금 칸이
      // 후보 칸의 사정 안」일 때만 후보가 된다. 예전에는 옮겨 갈 칸마다 그 칸의 자기 자신을 대상으로 삼았다. 실제 시전은 대상
      // 유닛(+0x4BD3A0) 기준이라 효과 중심은 옮긴 뒤의 자기 칸이다.
      const self = { u: unit, at: { x: unit.x, y: unit.y }, center: cell };
      const ownCell = cell.x === unit.x && cell.y === unit.y;
      if (selfOk && ownCell) targets.push(self);
      for (const c of inRange) {
        const u = byKey.get(key(c.x, c.y));
        if (!u) continue;
        if (u === unit) {
          if (!ownCell) targets.push(self);
        } else if (u.x !== cell.x || u.y !== cell.y) targets.push({ u, at: { x: u.x, y: u.y }, center: { x: u.x, y: u.y } }); // 시전자가 그 칸으로 옮겨 가므로 거기엔 다른 유닛이 없다
      }
      for (const { u, at, center } of targets) {
        let v = tacticTargetScore(session, unit, u, id, at);
        if (v <= 0) continue;
        v = Math.min(v, 255) + (u.slot === goal ? 10 : 0);
        // 원작(`0x43b674`~`0x43b68e`)은 지금까지의 최고를 바이트로 들고 있다가 「바이트 < 새 값」이면 새 값의 낮은 8 비트를 담는다
        // — 255 + 10 같은 값은 넘쳐 9 가 되고, 그 뒤 더 작은 후보에게 자리를 내준다.
        const ck = key(cell.x, cell.y);
        const prev = perCell.get(ck);
        const raw = tacticCandidateByte(prev ? prev.raw : null, v);
        if (raw === null) continue;
        perCell.set(ck, { cell, center, tacticId: id, targetSlot: u.slot, score: Math.min(raw + terrainScoreAt(session, unit, cell), 255), raw });
      }
    }
  }
  let best: TacticChoice | null = null;
  for (const cell of cells) {
    const c = perCell.get(cell.y * g.w + cell.x);
    if (c && (!best || c.score > best.score)) best = c;
  }
  return best;
}

/**
 * tacticTargetScore 를 밖에서 볼 수 있게 한 것(테스트·도구용). 시전자는 제자리, 효과 중심 = 대상 칸.
 */
export function tacticScore(session: BattleSession, caster: BattleUnit, target: BattleUnit, tacticId: number, _rng?: Rng): number {
  return tacticTargetScore(session, caster, target, tacticId, { x: target.x, y: target.y });
}

export { canCast, mpCost };
