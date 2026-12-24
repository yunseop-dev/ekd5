// 적 AI(이동·공격·책략 계획). 근거: formula-notes 0.11, §5 근거, map 노트 0.6/2.6.
// 조립 힌트: 전투 루프가 AI 페이즈마다 행동 순번(+0xb)대로 planAiAction() 을 불러 결과를 그대로
// session.applyMove()/combat.resolveAttack()/tactics.resolveTactic() 에 넘긴다(여기서는 상태를 바꾸지 않는다).
import { attackCells, effectAreaOffsets } from './attackRange.js';
import { physDamage } from './combat.js';
import { type CombatStats, computeCombatStats, terrainEffect } from './combatStats.js';
import { familyOf, isMageFamily } from './family.js';
import { equipEffectValue } from './items.js';
import { type MoveRangeResult } from './move.js';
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
import { Ailment, type BattleUnit, NO_PERSON, UnitStatus, isAllySide } from './types.js';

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

/** Ai_TerrainScore(0x43c5af): 성·관문·요새·마을·병영(8), 아니면 TerrainEff-10. */
function terrainScoreAt(session: BattleSession, unit: BattleUnit, cell: Cell): number {
  const terrain = session.terrainAt(cell.x, cell.y);
  if (terrain === null) return 0;
  if (terrain === 18 || terrain === 19 || terrain === 20 || terrain === 21 || terrain === 22) return 8;
  return terrainEffect(unit.classId, terrain, session.getMoveTable()) - 10;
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

function moveTowardNearest(moveRange: MoveRangeResult, self: Cell, targets: readonly Cell[]): Cell | null {
  let bestCell: Cell | null = null;
  let bestDist = Infinity;
  for (const cell of moveRange.reachable) {
    for (const t of targets) {
      const d = Math.abs(cell.x - t.x) + Math.abs(cell.y - t.y);
      if (d < bestDist) {
        bestDist = d;
        bestCell = cell;
      }
    }
  }
  if (!bestCell || (bestCell.x === self.x && bestCell.y === self.y)) return null;
  return bestCell;
}

function finalize(unit: BattleUnit, cs: CellScore): AiPlan {
  const moveTo = cs.cell.x === unit.x && cs.cell.y === unit.y ? null : cs.cell;
  return { moveTo, action: 'attack', targetSlot: cs.target.slot };
}

function planChaseNoAttack(session: BattleSession, unit: BattleUnit): AiPlan {
  const moveRange = session.moveRangeOf(unit.slot);
  const waitPlan: AiPlan = { moveTo: null, action: 'wait', targetSlot: null };
  if (!moveRange) return waitPlan;
  let targets: Cell[] = [];
  if (unit.aiTargetPerson !== NO_PERSON && unit.aiTargetPerson !== 0xffff) {
    const t = session.unitOfPerson(unit.aiTargetPerson);
    if (t && t.status === UnitStatus.OnMap) targets = [{ x: t.x, y: t.y }];
  }
  if (targets.length === 0) targets = [{ x: unit.aiTargetX, y: unit.aiTargetY }];
  const cell = moveTowardNearest(moveRange, unit, targets);
  return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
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

  if (mode === AiMode.ChaseTargetNoAttack) return planChaseNoAttack(session, unit);

  const moveRange = mode === AiMode.StationaryAttackOnly ? null : session.moveRangeOf(unitSlot);
  const cells: Cell[] = moveRange ? moveRange.reachable : [{ x: unit.x, y: unit.y }];
  const best = bestActionFromCells(session, mode, unit, cells, enemies);

  if (best) return best.plan;
  // 3(스크립트 0): 이동력 안에서 칠 적이 없으면 목적지 = 자기 칸(`0x43d3f6`). 2: 원래 제자리.
  if (mode === AiMode.AttackIfReachable || mode === AiMode.StationaryAttackOnly) return waitPlan;

  if (mode === AiMode.Aggressive) {
    if (!moveRange) return waitPlan;
    const cell = moveTowardNearest(moveRange, unit, enemies);
    return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
  }

  if (mode === AiMode.ChaseTarget) {
    if (!moveRange) return waitPlan;
    // 목표 유닛(+0x08)이 있으면 그 칸, 없으면(0xFF) 목표 좌표(+0x09/+0x0A, `0x43d162`). 목표 유닛이 맵에서 사라지면
    // 원작은 목표를 지우고 모드를 1로 바꾼다(`0x43cea4` → `0x4447be(1)`) — 여기서는 그 턴만 1처럼 가장 가까운 적을 쫓는다
    // [단순화: 모드 값 자체는 바꾸지 않는다]. 목적지 가중(`0x43a318`, 목표 칸 보너스 10/20)은 근사(공격 우선 → 목표 쪽 이동).
    const hasUnitTarget = unit.aiTargetPerson !== NO_PERSON && unit.aiTargetPerson !== 0xffff;
    const target = hasUnitTarget ? session.unitOfPerson(unit.aiTargetPerson) : null;
    const goals = hasUnitTarget
      ? target && target.status === UnitStatus.OnMap
        ? [{ x: target.x, y: target.y }]
        : enemies
      : [{ x: unit.aiTargetX, y: unit.aiTargetY }];
    const cell = moveTowardNearest(moveRange, unit, goals);
    return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
  }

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
