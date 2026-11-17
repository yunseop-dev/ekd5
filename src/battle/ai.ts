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
  HP_DAMAGE_TACTIC_IDS,
  MP_DAMAGE_TACTIC_ID,
  canCast,
  mpCost,
  tacticDamage,
  tacticHitChance,
  terrainAllowsTarget,
  weatherKindOf,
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

  if (mode === AiMode.ChasePosOrUnitNoAttack) return planChaseNoAttack(session, unit);

  const moveRange = mode === AiMode.StationaryAttackOnly ? null : session.moveRangeOf(unitSlot);
  const cells: Cell[] = moveRange ? moveRange.reachable : [{ x: unit.x, y: unit.y }];
  const best = bestActionFromCells(session, mode, unit, cells, enemies);

  if (best) return best.plan;
  if (mode === AiMode.StayAndAttackIfReachable || mode === AiMode.StationaryAttackOnly) return waitPlan;

  if (mode === AiMode.Aggressive) {
    if (!moveRange) return waitPlan;
    const cell = moveTowardNearest(moveRange, unit, enemies);
    return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
  }

  if (mode === AiMode.ChaseUnit) {
    if (!moveRange) return waitPlan;
    const target = unit.aiTargetPerson !== NO_PERSON ? session.unitOfPerson(unit.aiTargetPerson) : null;
    const goals = target && target.status === UnitStatus.OnMap ? [{ x: target.x, y: target.y }] : enemies;
    const cell = moveTowardNearest(moveRange, unit, goals);
    return cell ? { moveTo: cell, action: 'wait', targetSlot: null } : waitPlan;
  }

  return waitPlan;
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

// ---- AI 책략 평가(Ai_TacticScore 0x43b74e 근사) ----

/** AI 가 쓰지 않는 책략: 날씨(58~60, 대상 없음)·회귀(57, 대상 조건이 까다로움)·명상(62, HP→MP 변환 미분석) [단순화]. */
const AI_SKIP_TACTICS = new Set([57, 58, 59, 60, 62]);

/** 이 유닛이 지금 쓸 수 있는 책략 id(습득 레벨 ≤ Lv, MP ≥ 소비, 날씨·보옥 조건). */
export function usableTacticsOf(session: BattleSession, unit: BattleUnit): number[] {
  const tactics = session.getTactics();
  if (tactics.length === 0 || (unit.ailments & Ailment.Silence) !== 0) return [];
  const ctx = { classes: session.getClasses(), items: session.getItems(), moveTable: session.getMoveTable(), tactics };
  const kind = weatherKindOf(session.setup.climate, session.setup.weatherStage);
  const out: number[] = [];
  for (let id = 0; id < tactics.length; id++) {
    if (AI_SKIP_TACTICS.has(id)) continue;
    const t = tactics[id]!;
    if ((t.learnLevel[unit.classId] ?? 0) === 0) continue;
    if (canCast(id, unit, t, ctx, kind).ok) out.push(id);
  }
  return out;
}

const HEAL_IDS = new Set([38, 39, 40, 41, 42, 43, 66, 67]);
const DEBUFF_IDS = new Set([23, 24, 25, 26, 27, 28, 29, 30]);
const BUFF_IDS = new Set([48, 49, 50, 51, 52, 53, 54, 55, 56, 61, 63]);
const AILMENT_IDS: ReadonlyMap<number, number> = new Map([
  [31, Ailment.Confusion],
  [32, Ailment.Confusion],
  [33, Ailment.Poison],
  [34, Ailment.Poison],
  [35, Ailment.Immobile],
  [36, Ailment.Immobile],
  [37, Ailment.Silence],
]);

/**
 * 대상 하나에 대한 책략 점수(0 = 쓸 이유 없음). formula-notes 0.5 의 "AI 낭비 방지" 규칙(사람 조작이 아닐 때만
 * 거르는 조건)을 먼저 적용하고, 나머지는 tacticScore(0x43b74e 상수: 처치 76, ≥30% 30, ≥10% 10, 상태이상 15,
 * 회복 50, MP 회복 20/12)를 쓴다. 회복·MP 회복의 세부 분기는 [추정].
 */
function tacticTargetScore(session: BattleSession, caster: BattleUnit, target: BattleUnit, id: number, rng: Rng): number {
  const t = session.getTactics()[id];
  if (!t) return 0;
  if (id === 20 && caster.hp >= caster.maxHp) return 0;
  if (id === 22 && caster.mp >= caster.maxMp) return 0;
  if (DEBUFF_IDS.has(id)) {
    const idx = id <= 24 ? 3 : id <= 26 ? 4 : id <= 28 ? 0 : 1;
    if ((target.buffs[idx] ?? 3) <= 2) return 0;
  }
  if (BUFF_IDS.has(id) && id !== 61 && id !== 63) {
    const idx = id === 48 ? 5 : id <= 50 ? 3 : id <= 52 ? 4 : id <= 54 ? 0 : 1;
    if ((target.buffs[idx] ?? 3) >= 4) return 0;
  }
  if (id === 61 && (caster.buffs[0] ?? 3) >= 4) return 0;
  const ail = AILMENT_IDS.get(id);
  if (ail !== undefined && (target.ailments & ail) !== 0 && id !== 33 && id !== 34 && id !== 35 && id !== 36) return 0;
  if (HEAL_IDS.has(id) && id !== 66 && id !== 67 && target.hp >= target.maxHp) return 0;
  if ((id === 44 || id === 45) && target.mp >= target.maxMp) return 0;
  if ((id === 46 || id === 47) && target.ailments === 0) return 0;
  if (HEAL_IDS.has(id)) return target.hp >= target.maxHp ? 0 : 50;
  if (id === 44 || id === 45) return id === 44 ? 20 : 12;
  if (id === 46 || id === 47) return 15;
  if (BUFF_IDS.has(id)) return 10; // [추정]
  return tacticScore(session, caster, target, id, rng);
}

interface TacticChoice {
  cell: Cell;
  center: Cell;
  tacticId: number;
  targetSlot: number;
  score: number;
}

/** 이동 가능한 칸마다 책략(사정 범위 안 중심 × 효과 범위 합산) 최고 점수. 책략이 없으면 null. */
export function bestTacticFromCells(session: BattleSession, unit: BattleUnit, cells: readonly Cell[]): TacticChoice | null {
  const g = session.grid;
  if (!g) return null;
  const ids = usableTacticsOf(session, unit);
  if (ids.length === 0) return null;
  const tactics = session.getTactics();
  const dummyRng = { below: () => 0, percent: () => true, rand15: () => 0, getSeed: () => 0, setSeed: () => {} } as unknown as Rng;
  const selfAlly = isAllySide(unit.slot);
  const onMap = session.units.filter((u) => u.status === UnitStatus.OnMap && u.slot !== unit.slot);
  let best: TacticChoice | null = null;
  for (const id of ids) {
    const t = tactics[id]!;
    const wantAlly = t.targetFaction === 1;
    // 대상별 점수 격자(캐스터 위치와 무관한 부분). 자기 자신(아군 대상 책략)은 칸마다 따로 더한다.
    const score = new Float32Array(g.w * g.h);
    const slotAt = new Int16Array(g.w * g.h).fill(-1);
    let any = false;
    for (const u of onMap) {
      if (isAllySide(u.slot) !== (wantAlly ? selfAlly : !selfAlly)) continue;
      const terr = session.terrainAt(u.x, u.y);
      if (t.effectType <= 3 && terr !== null && !terrainAllowsTarget(t.effectType, terr)) continue;
      const v = tacticTargetScore(session, unit, u, id, dummyRng);
      if (v <= 0) continue;
      score[u.y * g.w + u.x] = v;
      slotAt[u.y * g.w + u.x] = u.slot;
      any = true;
    }
    const selfScore = wantAlly ? tacticTargetScore(session, unit, unit, id, dummyRng) : 0;
    if (!any && selfScore <= 0) continue;
    const area = effectAreaOffsets(t.areaPattern);
    for (const cell of cells) {
      const centers = t.rangePattern === 11 ? [{ x: cell.x, y: cell.y }] : attackCells(t.rangePattern, cell.x, cell.y, g.w, g.h);
      if (wantAlly && t.rangePattern !== 11 && t.rangePattern !== 10) centers.push({ x: cell.x, y: cell.y }); // 자기 칸도 대상(아군 책략) [추정]
      for (const c of centers) {
        let total = 0;
        let firstSlot = -1;
        for (const [dx, dy] of area) {
          const x = c.x + dx;
          const y = c.y + dy;
          if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
          if (x === unit.x && y === unit.y && (x !== cell.x || y !== cell.y)) continue; // 비운 원래 칸
          if (x === cell.x && y === cell.y) {
            if (selfScore > 0) {
              total += selfScore;
              if (firstSlot < 0) firstSlot = unit.slot;
            }
            continue;
          }
          const v = score[y * g.w + x]!;
          if (v > 0) {
            total += v;
            if (firstSlot < 0) firstSlot = slotAt[y * g.w + x]!;
          }
        }
        if (total <= 0) continue;
        const sc = Math.min(total + terrainScoreAt(session, unit, cell), 255);
        if (!best || sc > best.score) best = { cell, center: c, tacticId: id, targetSlot: firstSlot, score: sc };
      }
    }
  }
  return best;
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
