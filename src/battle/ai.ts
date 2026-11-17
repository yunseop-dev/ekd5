// 적 AI(이동·공격·책략 계획). 근거: formula-notes 0.11, §5 근거, map 노트 0.6/2.6.
// 조립 힌트: 전투 루프가 AI 페이즈마다 행동 순번(+0xb)대로 planAiAction() 을 불러 결과를 그대로
// session.applyMove()/combat.resolveAttack()/tactics.resolveTactic() 에 넘긴다(여기서는 상태를 바꾸지 않는다).
import { attackCells } from './attackRange.js';
import { physDamage } from './combat.js';
import { type CombatStats, computeCombatStats, terrainEffect } from './combatStats.js';
import { familyOf, isMageFamily } from './family.js';
import { equipEffectValue } from './items.js';
import { type MoveRangeResult } from './move.js';
import type { Rng } from './rng.js';
import type { BattleSession } from './session.js';
import {
  HP_DAMAGE_TACTIC_IDS,
  MP_DAMAGE_TACTIC_ID,
  canCast,
  mpCost,
  tacticDamage,
  tacticHitChance,
} from './tactics.js';
import { Ailment, type BattleUnit, NO_PERSON, UnitStatus, isAllySide } from './types.js';

/** 내부 AI 모드(스크립트 0~6 → types.ts scriptAiToInternal 로 이미 변환됨). */
export const AiMode = {
  StayAndAttackIfReachable: 0,
  Aggressive: 1,
  StationaryAttackOnly: 2,
  ChaseUnit: 3,
  ChasePosOrUnitNoAttack: 4,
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

/** Ai_AttackScore(0x43abc0) 근사: 예상 피해(랜덤 없이 PhysDamage) 기반 점수 + 보정. */
function attackScoreAgainst(session: BattleSession, mode: number, attacker: BattleUnit, target: BattleUnit, enemyLeaderPerson: number | null): number {
  const aStats = statsOf(session, attacker);
  const tStats = statsOf(session, target);
  const terrainA = session.terrainAt(attacker.x, attacker.y);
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
  if (g && attackCells(pattern, target.x, target.y, g.w, g.h).some((c) => c.x === attacker.x && c.y === attacker.y)) {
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
      const atk = attackScoreAgainst(session, mode, unit, target, leaderPerson);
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
 * planAiAction(session, unit, rng): 내부 AI 모드(0~4)에 따라 이동·공격을 계획한다. 상태를 바꾸지 않는다
 * (호출부가 session.applyMove()/combat.resolveAttack() 으로 실행). 혼란 상태면 AI 루틴을 건너뛴다(0.11).
 * rng 는 책략 점수 비교처럼 동점 처리가 필요한 확장을 위해 받아 두지만, 현재 구현은 결정적이다(사용 안 함).
 */
export function planAiAction(session: BattleSession, unitSlot: number, _rng: Rng): AiPlan {
  const unit = session.units[unitSlot];
  const waitPlan: AiPlan = { moveTo: null, action: 'wait', targetSlot: null };
  if (!unit || unit.status !== UnitStatus.OnMap) return waitPlan;
  if ((unit.ailments & Ailment.Confusion) !== 0) return waitPlan;

  const enemies = enemiesOf(session, unit);
  if (enemies.length === 0) return waitPlan;
  const mode = unit.aiMode;

  if (mode === AiMode.ChasePosOrUnitNoAttack) return planChaseNoAttack(session, unit);

  const moveRange = mode === AiMode.StationaryAttackOnly ? null : session.moveRangeOf(unitSlot);
  const cells: Cell[] = moveRange ? moveRange.reachable : [{ x: unit.x, y: unit.y }];
  const best = bestAttackFromCells(session, mode, unit, cells, enemies);

  if (mode === AiMode.StayAndAttackIfReachable) return best ? finalize(unit, best) : waitPlan;
  if (mode === AiMode.StationaryAttackOnly) return best ? finalize(unit, best) : waitPlan;

  if (mode === AiMode.Aggressive) {
    if (best) return finalize(unit, best);
    if (!moveRange) return waitPlan;
    const cell = moveTowardNearest(moveRange, unit, enemies);
    return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
  }

  if (mode === AiMode.ChaseUnit) {
    if (best) return finalize(unit, best);
    if (!moveRange) return waitPlan;
    const target = unit.aiTargetPerson !== NO_PERSON ? session.unitOfPerson(unit.aiTargetPerson) : null;
    const goals = target && target.status === UnitStatus.OnMap ? [{ x: target.x, y: target.y }] : enemies;
    const cell = moveTowardNearest(moveRange, unit, goals);
    return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
  }

  return waitPlan;
}

/**
 * Ai_TacticScore(0x43b74e) 근사: HP/MP 피해 책략은 예상 피해(기대치, random=false) 기준(처치76,
 * ≥30% 30, ≥10% 10, 그 밖 1 — 상수는 노트 [확인]). 그 밖(회복·상태이상 등)은 명중률만으로 가른다
 * (분기 조건이 노트에도 "일부 추정"이라 적혀 있다) — 명중 ≥35% 15, 아니면 1.
 */
export function tacticScore(session: BattleSession, caster: BattleUnit, target: BattleUnit, tacticId: number, rng: Rng): number {
  const stats = statsOf(session, caster);
  const targetStats = statsOf(session, target);
  const swapToAlly = isAllySide(caster.slot) === isAllySide(target.slot);
  if (HP_DAMAGE_TACTIC_IDS.has(tacticId) || tacticId === MP_DAMAGE_TACTIC_ID) {
    const dmg = tacticDamage(tacticId, caster, target, stats, targetStats, rng, false, swapToAlly).value;
    const pool = tacticId === MP_DAMAGE_TACTIC_ID ? target.mp : target.hp;
    if (pool <= 0) return 1;
    if (dmg >= pool) return 76;
    if (dmg >= pool * 0.3) return 30;
    if (dmg >= pool * 0.1) return 10;
    return 1;
  }
  const hitChance = tacticHitChance(tacticId, caster, target, stats, targetStats, swapToAlly);
  return hitChance >= 35 ? 15 : 1;
}

export { canCast, mpCost };
