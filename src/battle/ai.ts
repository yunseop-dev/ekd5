// 적 AI(이동·공격·책략 계획). 근거: formula-notes 0.11, §5 근거, map 노트 0.6/2.6.
// 조립 힌트: 전투 루프가 AI 페이즈마다 행동 순번(+0xb)대로 planAiAction() 을 불러 결과를 그대로
// session.applyMove()/combat.resolveAttack()/tactics.resolveTactic() 에 넘긴다(여기서는 상태를 바꾸지 않는다).
import { attackCells, effectAreaOffsets } from './attackRange.js';
import { physDamage } from './combat.js';
import { type CombatStats, computeCombatStats, terrainEffect } from './combatStats.js';
import { familyOf, isMageFamily } from './family.js';
import { equipEffectValue } from './items.js';
import { IMPASSABLE, type MoveRangeResult, type Occupancy, buildOccupancy, inZoc, moveCostRow } from './move.js';
import type { Rng } from './rng.js';
import type { BattleSession } from './session.js';
import {
  canCast,
  mpCost,
  statusAilmentFor,
  tacticDamage,
  tacticFactionAllows,
  tacticHitChance,
  terrainAllowsTarget,
  weatherKindOf,
} from './tactics.js';
import { Ailment, type BattleUnit, DIR_OFFSETS, NO_PERSON, NO_UNIT, UnitStatus, isAllySide } from './types.js';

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
 * 지형 효과와 "대상이 그 칸에 반격할 수 있으면 −1" 은 후보 칸 기준이다(formula-notes 0.11 "그 칸") — 예전에는 현재 칸을 썼다.
 */
function attackScoreAgainst(session: BattleSession, mode: number, attacker: BattleUnit, target: BattleUnit, enemyLeaderPerson: number | null, from: Cell = attacker): number {
  const aStats = statsOf(session, attacker);
  const tStats = statsOf(session, target);
  const terrainA = session.terrainAt(from.x, from.y);
  const terrainT = session.terrainAt(target.x, target.y);
  const effA = terrainA === null ? 10 : terrainEffect(attacker.classId, terrainA, session.getMoveTable());
  const effT = terrainT === null ? 10 : terrainEffect(target.classId, terrainT, session.getMoveTable());
  const dmg = physDamage(
    { level: attacker.level, classId: attacker.classId, stats: aStats, terrainEff: effA },
    { hp: target.hp, classId: target.classId, stats: tStats, terrainEff: effT },
    // AI 평가용: random=false 라 Rng 를 실제로 쓰지 않는다(타입만 맞추면 되므로 더미).
    { below: () => 0, percent: () => true, rand15: () => 0, getSeed: () => 0, setSeed: () => {} } as unknown as Rng,
    false,
    false,
  ).value;

  let score: number;
  if (dmg >= target.hp) score = 80;
  else if (dmg >= target.maxHp * 0.1) score = 16;
  else if (target.hp <= target.maxHp * 0.4) score = 16;
  else score = mode === AiMode.Aggressive ? 10 : 2;

  if ((target.ailments & Ailment.Confusion) !== 0) score += 8;
  const isNamedLeader = target.personId < 0xae && (target.personId === enemyLeaderPerson || target.slot === 35);
  score += target.personId < 0xae ? (isNamedLeader ? 8 : 4) : 0;

  // 책략가 계열은 점수 75 미만이면 공격보다 책략을 우선(0 처리) — formula-notes 0.11.
  if (score < 75 && isMageFamily(familyOf(attacker.classId))) score = 0;

  // 대상이 이 칸에 반격할 수 있으면 -1(간단화: 사정거리만 확인, 사망·혼란 등은 보지 않는다 [추정: 세부 생략]).
  const pattern = attackPatternOf(session, target, tStats);
  const g = session.grid;
  if (g && attackCells(pattern, target.x, target.y, g.w, g.h).some((c) => c.x === from.x && c.y === from.y)) {
    score -= 1;
  }
  return score;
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
  target: BattleUnit;
}

/** 이동 가능한 각 칸에서 공격 가능한 적 중 최댓값 점수(Ai_ScoreCell 의 공격 쪽, 0x43c619). */
function bestAttackFromCells(session: BattleSession, mode: number, unit: BattleUnit, cells: readonly Cell[], enemies: readonly BattleUnit[]): CellScore | null {
  const g = session.grid;
  if (!g) return null;
  const leaderPerson = isAllySide(unit.slot) ? null : session.setup.enemyLeader; // 적 쪽 AI 기준 — 추정: 아군 총대장 보너스는 다루지 않는다
  let best: CellScore | null = null;
  for (const cell of cells) {
    const stats = statsOf(session, unit);
    const pattern = attackPatternOf(session, unit, stats);
    const inRange = attackCells(pattern, cell.x, cell.y, g.w, g.h);
    for (const target of enemies) {
      if (!inRange.some((c) => c.x === target.x && c.y === target.y)) continue;
      const atk = attackScoreAgainst(session, mode, unit, target, leaderPerson, cell);
      const terrain = terrainScoreAt(session, unit, cell);
      const total = Math.min(atk + terrain, 255);
      if (atk > 0 && (!best || total > best.score)) best = { cell, score: total, target };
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
  return (x, y) => {
    const t = session.terrainAt(x, y);
    const c = t === null ? IMPASSABLE : (row[t] ?? IMPASSABLE);
    return unit.roughMove && c !== IMPASSABLE ? 1 : c;
  };
}

/**
 * 이동 비용 홍수 채우기(`0x43a4a8`, 한도 0xFF). start 에서 비용 층별로 넓히며 [y*w+x] = 비용(못 가면 0xFFFF).
 * - 다른 그룹(아군측 ↔ 적측) 유닛 칸은 들어갈 수 없다(`0x43a927`~`0x43a965`, +0x0D&0x80 갈래는 미구현).
 * - stopAtZoc(마지막 인자 1)이면 출발 칸이 아닌 ZOC 칸에서 더 넓히지 않는다(`0x43a7f4`~`0x43a816`).
 */
function floodCost(session: BattleSession, unit: BattleUnit, start: Cell, stopAtZoc: boolean, occ: Occupancy): Uint16Array {
  const g = session.grid!;
  const n = g.w * g.h;
  const dist = new Uint16Array(n).fill(0xffff);
  const cost = moveCostFn(session, unit);
  const ally = isAllySide(unit.slot);
  dist[start.y * g.w + start.x] = 0;
  let maxSet = 0; // 지금까지 매긴 가장 큰 비용 — 그 너머 층은 빈 층이라 그만 돈다
  for (let level = 0; level <= 0xff && level <= maxSet; level++) {
    for (let c = 0; c < n; c++) {
      if (dist[c] !== level) continue;
      const cx = c % g.w;
      const cy = (c - cx) / g.w;
      if (stopAtZoc && !unit.chargeMove && !(cx === start.x && cy === start.y) && inZoc(g, occ, cx, cy, unit.slot)) continue;
      for (const [dx, dy] of DIR_OFFSETS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h) continue;
        const ni = ny * g.w + nx;
        if (dist[ni] !== 0xffff) continue;
        const k = cost(nx, ny);
        if (k >= IMPASSABLE || level + k > 0xff) continue;
        const o = occ[ni]!;
        if (o !== NO_UNIT && isAllySide(o) !== ally) continue;
        dist[ni] = level + k;
        if (level + k > maxSet) maxSet = level + k;
      }
    }
  }
  return dist;
}

/**
 * 목적지 가중(`0x43a318`, 재귀): w < 9 면 끝. 칸 점수가 0 이고 그 칸이 비었거나 자기 칸이면 w 를 넣는다. 병과 15·16(포차 1·2단계)이
 * 아니면 4방향 이웃에 w > 10 ? w − 10 : w − 1 로 다시 부른다 → 20 이면 중심 20 / 이웃 10 / 그 다음 9, 10 이면 중심 10 / 이웃 9.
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
      if (!isDest && !unit.chargeMove && inZoc(g, occ, nx, ny, unit.slot)) continue;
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
 * 목적지까지 경로가 있으면 걷기 가중을 넣고 true(`0x43d21e`~`0x43d2b6`, `0x43c981`~`0x43ca07`): 먼저 ZOC 를 지키는 홍수(인자 1)로
 * 지금 칸에 닿는지 보고, 안 닿으면 ZOC 를 무시한 홍수(인자 0)로 다시 본다. 그래도 못 닿으면 false.
 */
function addPathBonus(session: BattleSession, unit: BattleUnit, dest: Cell, bonus: Map<number, number>): boolean {
  const g = session.grid;
  if (!g || dest.x < 0 || dest.y < 0 || dest.x >= g.w || dest.y >= g.h) return false;
  const occ = buildOccupancy(g.w, g.h, session.units);
  const self = unit.y * g.w + unit.x;
  let dist = floodCost(session, unit, dest, true, occ);
  if (dist[self] === 0xffff) {
    dist = floodCost(session, unit, dest, false, occ);
    if (dist[self] === 0xffff) return false;
  }
  walkTowardDest(session, unit, dest, dist, occ, bonus);
  return true;
}

/**
 * 탐색 flags 8(`0x43a4a8`): 지금 칸에서 이동 비용 순(같은 비용은 위→아래, 왼→오른쪽)으로 넓혀 가며, 처음으로 「그 칸에서 공격 사정에
 * 드는 적」이 있는 칸을 만나면 그 적을 돌려준다. 한도(maxCost)는 이동력 또는 0xFF. 없으면 null.
 * [단순화] 원작은 공격 가능 격자(0x4B52E0, `0x43c37a` 가 채움)에 칸마다 적 하나만 적어 두는데, 여기서는 그 칸에서 칠 수 있는 적 중
 * 슬롯이 가장 앞인 것을 고른다.
 */
function nearestAttackableEnemy(session: BattleSession, unit: BattleUnit, enemies: readonly BattleUnit[], maxCost: number): BattleUnit | null {
  const g = session.grid;
  if (!g) return null;
  const occ = buildOccupancy(g.w, g.h, session.units);
  const dist = floodCost(session, unit, unit, true, occ);
  const pattern = attackPatternOf(session, unit, statsOf(session, unit));
  for (let level = 0; level <= maxCost; level++) {
    for (let c = 0; c < dist.length; c++) {
      if (dist[c] !== level) continue;
      const x = c % g.w;
      const y = (c - x) / g.w;
      if (occ[c] !== NO_UNIT && occ[c] !== unit.slot) continue;
      const cells = attackCells(pattern, x, y, g.w, g.h);
      for (const e of enemies) if (cells.some((p) => p.x === e.x && p.y === e.y)) return e;
    }
  }
  return null;
}

/**
 * 칸 평가 `0x43c619`(flags 4)를 목적지 가중과 함께: 칸 점수 = 가중 + max(공격, 책략)(모드 4 는 둘 다 0) + 지형 점수, 상한 255.
 * 자기 칸이고 공격 점수가 0 이면 +1. 가장 높은 칸(같으면 먼저 본 칸)을 고르고, 그 칸의 책략 점수가 공격보다 크면 책략.
 */
function bestCellWithBonus(
  session: BattleSession,
  mode: number,
  unit: BattleUnit,
  cells: readonly Cell[],
  enemies: readonly BattleUnit[],
  bonus: Map<number, number>,
): AiPlan | null {
  const g = session.grid!;
  let best: { score: number; plan: AiPlan } | null = null;
  for (const cell of cells) {
    const terr = terrainScoreAt(session, unit, cell);
    let atk: CellScore | null = null;
    let tac: TacticChoice | null = null;
    if (mode !== AiMode.ChaseTargetNoAttack) {
      atk = bestAttackFromCells(session, mode, unit, [cell], enemies);
      tac = bestTacticFromCells(session, unit, [cell]);
    }
    const atkRaw = atk ? Math.max(atk.score - terr, 0) : 0;
    const tacRaw = tac ? Math.max(tac.score - terr, 0) : 0;
    let score = Math.min((bonus.get(cell.y * g.w + cell.x) ?? 0) + Math.max(atkRaw, tacRaw), 255);
    score = Math.min(score + terr, 255);
    const isSelf = cell.x === unit.x && cell.y === unit.y;
    if (isSelf && atkRaw === 0) score = Math.min(score + 1, 255);
    if (best && score <= best.score) continue;
    const moveTo = isSelf ? null : cell;
    let plan: AiPlan;
    if (tac && tacRaw > atkRaw) plan = { moveTo, action: 'tactic', targetSlot: tac.targetSlot, tacticId: tac.tacticId, tacticCenter: tac.center };
    else if (atk) plan = { moveTo, action: 'attack', targetSlot: atk.target.slot };
    else plan = { moveTo, action: 'wait', targetSlot: null };
    best = { score, plan };
  }
  return best ? best.plan : null;
}

/**
 * 내부 모드 1 의 「칠 적이 없을 때」(`0x43c8b9` 뒷부분): 한도 0xFF 로 가장 가까운 공격 가능 적을 찾아 그 칸까지 경로 가중을 넣고 칸
 * 평가. 경로가 없으면 제자리(`0x43ca2f`).
 */
function planAggressiveApproach(session: BattleSession, unit: BattleUnit, moveRange: MoveRangeResult, enemies: readonly BattleUnit[]): AiPlan {
  const waitPlan: AiPlan = { moveTo: null, action: 'wait', targetSlot: null };
  const target = nearestAttackableEnemy(session, unit, enemies, 0xff);
  if (!target) return waitPlan;
  const bonus = new Map<number, number>();
  if (!addPathBonus(session, unit, { x: target.x, y: target.y }, bonus)) return waitPlan;
  return bestCellWithBonus(session, AiMode.Aggressive, unit, moveRange.reachable, enemies, bonus) ?? waitPlan;
}

/**
 * 내부 모드 0·4(`0x43d0c4`). 목적지 = 목표 유닛 칸(+0x08) 또는 목표 좌표(+0x09/+0x0A).
 * - 목표 유닛이 있고 flags 8(이동력 한도)로 찾은 「가장 가까운 칠 수 있는 적」이 그 유닛이면 목적지 가중 20(`0x43d1ce`).
 * - 아니면 목적지 가중 10 + 경로 걷기 가중. 경로가 아예 없으면 모드 1 길(`0x43c8b9`).
 * 그다음 칸 평가(모드 4 는 공격·책략 점수 없이 가중·지형만). 이 함수가 고른 칸에서 공격·책략까지 정한다.
 */
function planChase(session: BattleSession, unit: BattleUnit, mode: number, moveRange: MoveRangeResult, enemies: readonly BattleUnit[]): AiPlan {
  const waitPlan: AiPlan = { moveTo: null, action: 'wait', targetSlot: null };
  const hasUnitTarget = unit.aiTargetPerson !== NO_PERSON && unit.aiTargetPerson !== 0xffff;
  const target = hasUnitTarget ? session.unitOfPerson(unit.aiTargetPerson) : null;
  if (hasUnitTarget && (!target || target.status !== UnitStatus.OnMap)) {
    // 목표 유닛 소실 → 원작은 행동 전(`0x43cea4`)에 모드 1 로 바꾼다. dropLostAiTarget 을 거치지 않은 호출 대비.
    const best = bestActionFromCells(session, AiMode.Aggressive, unit, moveRange.reachable, enemies);
    return best ? best.plan : planAggressiveApproach(session, unit, moveRange, enemies);
  }
  const dest: Cell = target ? { x: target.x, y: target.y } : { x: unit.aiTargetX, y: unit.aiTargetY };
  const bonus = new Map<number, number>();
  const movePower = session.movePowerOf(unit.slot) ?? 0;
  if (target && nearestAttackableEnemy(session, unit, enemies, movePower)?.slot === target.slot) {
    addDestWeight(session, unit, bonus, dest.x, dest.y, 20);
  } else {
    addDestWeight(session, unit, bonus, dest.x, dest.y, 10);
    if (!addPathBonus(session, unit, dest, bonus)) {
      if (mode === AiMode.ChaseTargetNoAttack) return waitPlan; // [추정] 모드 1 길의 공격·책략은 끝(`0x43d468`)에서 모드 4 라 건너뛴다
      const best = bestActionFromCells(session, AiMode.Aggressive, unit, moveRange.reachable, enemies);
      return best ? best.plan : planAggressiveApproach(session, unit, moveRange, enemies);
    }
  }
  return bestCellWithBonus(session, mode, unit, moveRange.reachable, enemies, bonus) ?? waitPlan;
}

/**
 * planAiAction(session, unit, rng): 내부 AI 모드(0~4)에 따라 이동·공격·책략을 계획한다. 상태를 바꾸지 않는다
 * (호출부가 session.applyMove()/combat.resolveAttack()/battleActions.resolveTacticCast() 로 실행). 혼란 상태면
 * AI 루틴을 건너뛴다(0.11). 칸 점수 = max(공격 점수, 책략 점수) + 지형 점수, 책략 점수가 더 크면 책략(0x43c619).
 * 예전에는 책략을 아예 계획하지 않아 책사 계열(공격 점수 75 미만이면 0)은 공격도 책략도 하지 않았다.
 */
export function planAiAction(session: BattleSession, unitSlot: number, _rng: Rng): AiPlan {
  const unit = session.units[unitSlot];
  const waitPlan: AiPlan = { moveTo: null, action: 'wait', targetSlot: null };
  if (!unit || unit.status !== UnitStatus.OnMap) return waitPlan;
  if ((unit.ailments & Ailment.Confusion) !== 0) return waitPlan;

  const enemies = enemiesOf(session, unit);
  if (enemies.length === 0) return waitPlan;
  const mode = unit.aiMode;

  // 0·4(`0x43d0c4`): 목적지 가중 + 경로 걷기 + 칸 평가(planChase). 부동이면 이동 범위가 자기 칸뿐이다.
  if (mode === AiMode.ChaseTarget || mode === AiMode.ChaseTargetNoAttack) {
    const moveRange = session.moveRangeOf(unitSlot);
    return moveRange ? planChase(session, unit, mode, moveRange, enemies) : waitPlan;
  }

  const moveRange = mode === AiMode.StationaryAttackOnly ? null : session.moveRangeOf(unitSlot);
  const cells: Cell[] = moveRange ? moveRange.reachable : [{ x: unit.x, y: unit.y }];
  const best = bestActionFromCells(session, mode, unit, cells, enemies);

  if (best) return best.plan;
  // 3(스크립트 0): 이동력 안에서 칠 적이 없으면 목적지 = 자기 칸(`0x43d3f6`). 2: 원래 제자리.
  if (mode === AiMode.AttackIfReachable || mode === AiMode.StationaryAttackOnly) return waitPlan;

  // 1(`0x43c8b9`): 칠 적이 없으면 가장 가까운(경로 비용) 공격 가능 적 쪽으로 경로 가중 + 칸 평가.
  if (mode === AiMode.Aggressive && moveRange) return planAggressiveApproach(session, unit, moveRange, enemies);

  return waitPlan;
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
    if (canCast(id, unit, t, ctx, kind).ok) out.push(id);
  }
  return out;
}

/**
 * Ai_TacticScore(0x43b74e)의 id 분기(표 `0x43c270`, id > 0x39 는 기본). 기본 갈래(`0x43c22b`)는 점수 0 을 그대로
 * 돌려주므로 AI 는 9 해일·14 모래폭풍·21 현혹·23~30 하강·38 팔진도·48~56 상승·58 이상(날씨·기합·명상·패기·사신)을
 * 절대 쓰지 않는다. 57 회귀(`0x43c0ae`)는 난수를 쓰는 갈래라 이 재구현에서는 빼 둔다[단순화].
 */
export type AiTacticKind = 'damage' | 'drainMp' | 'confuse' | 'silence' | 'heal' | 'healArea' | 'restoreMp' | 'cure';
export function aiTacticKind(id: number): AiTacticKind | null {
  if ((id >= 0 && id <= 8) || (id >= 10 && id <= 13) || (id >= 15 && id <= 20) || (id >= 33 && id <= 36)) return 'damage';
  if (id === 22) return 'drainMp';
  if (id === 31 || id === 32) return 'confuse';
  if (id === 37) return 'silence';
  if (id === 39 || id === 40 || id === 43) return 'heal';
  if (id === 41 || id === 42) return 'healArea';
  if (id === 44 || id === 45) return 'restoreMp';
  if (id === 46 || id === 47) return 'cure';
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
function areaBonus(session: BattleSession, caster: BattleUnit, id: number, center: Cell, base: number, mode: 0 | 1 | 5, casterCell: Cell): number {
  const t = session.getTactics()[id]!;
  const g = session.grid!;
  const others: BattleUnit[] = [];
  for (const [dx, dy] of effectAreaOffsets(t.areaPattern)) {
    if (dx === 0 && dy === 0) continue;
    const x = center.x + dx;
    const y = center.y + dy;
    if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
    let u: BattleUnit | null = null;
    if (x === casterCell.x && y === casterCell.y) u = caster;
    else if (!(x === caster.x && y === caster.y)) u = session.unitAt(x, y);
    if (!u || !tacticFactionAllows(t, caster, u)) continue;
    others.push(u);
  }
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
 *   원작은 피해를 Calc_TacticDamage(…, 0)로 구해 명중·분산 난수를 실제로 굴린다 — 여기서는 기댓값(난수 없음)을 쓴다[단순화].
 * - 22 첩보: 시전자 MP ≤ 최대/5 이고 대상 MP ≥ 30 이면 20. 31·32 혼란: 명중 ≥ 35% 면 15(대상 HP ≥ 80% 면 +15).
 * - 37 봉책: 대상이 책략가 계열(`0x407bc0` 8~11·18~20)이고 명중 ≥ 60% 면 15(HP ≥ 80% 면 +7).
 * - 39·40·43 / 41·42 회복: 대상이 회복이 필요하면 50(40 은 +5, 43 은 +10). 44·45: 대상 MP ≤ 최대/5, 시전자 MP ≥ 30 이면 12.
 * - 46·47: 5 + 상태이상이 부동만이면 25(대상 AI 가 제자리형 2·3 이면 없음), 금책만이면 책략가일 때 30, 혼란만이면 35.
 * 효과 범위가 1칸이 아니면(0x0D ≠ 0) 피해·혼란 = 갈래 0, 41·42 = 갈래 1, 46·47 = 갈래 5 로 areaBonus 를 더한다.
 */
function tacticTargetScore(session: BattleSession, caster: BattleUnit, target: BattleUnit, id: number, center: Cell, casterCell: Cell): number {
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
      const dmg = tacticDamage(id, caster, target, cStats, tStats, NO_RNG, false, swapToAlly).value;
      const ratio = target.maxHp > 0 ? Math.floor((dmg * 10) / target.maxHp) : 0;
      if (dmg >= target.hp) score = 76;
      else if (ratio >= 3) score = 30;
      else if (ratio >= 1) score = 10;
      else score = 1;
      if (id === 20) {
        if (caster.hp < caster.maxHp) score += 5;
        if (needsHeal(caster)) score += 10;
      } else if ((id === 33 || id === 34) && hpPercent(target) >= 40) score += 8;
      // 35·36 포박·주박의 +10 조건(`0x45cfc3`)은 미해독이라 넣지 않았다.
      return hasArea ? areaBonus(session, caster, id, center, score, 0, casterCell) : score;
    }
    case 'drainMp':
      return caster.mp <= Math.floor(caster.maxMp / 5) && target.mp >= 30 ? 20 : 0;
    case 'confuse':
      if (tacticHitChance(id, caster, target, cStats, tStats, swapToAlly) >= 35) score = 15 + (hpPercent(target) >= 80 ? 15 : 0);
      return hasArea ? areaBonus(session, caster, id, center, score, 0, casterCell) : score;
    case 'silence':
      if (!isMageFamily(familyOf(target.classId))) return 0;
      if (tacticHitChance(id, caster, target, cStats, tStats, swapToAlly) < 60) return 0;
      return 15 + (hpPercent(target) >= 80 ? 7 : 0);
    case 'heal':
      return needsHeal(target) ? 50 + (id === 40 ? 5 : id === 43 ? 10 : 0) : 0;
    case 'healArea':
      score = needsHeal(target) ? 50 : 0;
      return hasArea ? areaBonus(session, caster, id, center, score, 1, casterCell) : score;
    case 'restoreMp':
      return target.mp <= Math.floor(target.maxMp / 5) && caster.mp >= 30 ? 12 : 0;
    case 'cure': {
      score = 5;
      const a = target.ailments;
      if (a === Ailment.Immobile) score += target.aiMode === 2 || target.aiMode === 3 ? 0 : 25;
      else if (a === Ailment.Silence) score += isMageFamily(familyOf(target.classId)) ? 30 : 0;
      else if (a === Ailment.Confusion) score += 35;
      return hasArea ? areaBonus(session, caster, id, center, score, 5, casterCell) : score;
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
  let best: TacticChoice | null = null;
  for (const id of ids) {
    const t = tactics[id]!;
    const candidates = onMap.filter((u) => tacticFactionAllows(t, unit, u));
    const selfOk = tacticFactionAllows(t, unit, unit);
    if (candidates.length === 0 && !selfOk) continue;
    for (const cell of cells) {
      const inRange = t.rangePattern === 11 ? [{ x: cell.x, y: cell.y }] : attackCells(t.rangePattern, cell.x, cell.y, g.w, g.h);
      const key = (x: number, y: number) => y * g.w + x;
      const rangeSet = new Set(inRange.map((c) => key(c.x, c.y)));
      // 아군 대상 책략은 자기 칸도 대상(추정: 사정 범위 표가 자기 칸을 포함하는지는 그림 미대조).
      if (selfOk && t.rangePattern !== 10) rangeSet.add(key(cell.x, cell.y));
      const targets: { u: BattleUnit; at: Cell }[] = [];
      for (const u of candidates) {
        if (u.x === cell.x && u.y === cell.y) continue; // 시전자가 그 칸으로 옮겨 가므로 거기엔 다른 유닛이 없다
        if (t.rangePattern === 10 || rangeSet.has(key(u.x, u.y))) targets.push({ u, at: { x: u.x, y: u.y } });
      }
      if (selfOk && (t.rangePattern === 10 || rangeSet.has(key(cell.x, cell.y)))) targets.push({ u: unit, at: cell });
      for (const { u, at } of targets) {
        let v = tacticTargetScore(session, unit, u, id, at, cell);
        if (v <= 0) continue;
        v = Math.min(v, 255) + (u.slot === goal ? 10 : 0);
        const sc = Math.min(v + terrainScoreAt(session, unit, cell), 255);
        if (!best || sc > best.score) best = { cell, center: at, tacticId: id, targetSlot: u.slot, score: sc };
      }
    }
  }
  return best;
}

/**
 * tacticTargetScore 를 밖에서 볼 수 있게 한 것(테스트·도구용). 시전자는 제자리, 효과 중심 = 대상 칸.
 */
export function tacticScore(session: BattleSession, caster: BattleUnit, target: BattleUnit, tacticId: number, _rng?: Rng): number {
  return tacticTargetScore(session, caster, target, tacticId, { x: target.x, y: target.y }, { x: caster.x, y: caster.y });
}

export { canCast, mpCost };
