// 물리 공격 해석(명중·피해·필살·연속 공격·반격·경험치). 근거: formula-notes 0.4/0.6, §1 근거.
// RNG 호출 순서는 0.4 끝 문단과 정확히 같아야 한다: 대상별(①명중 ②분산) → (대상0만, HP>0 이면 항상)③필살
// → (필살이면) ④대사 Rand_Percent(25)[+대사고르기 Rand_Below(3)] → (특정 병과만)⑤흙/나무인형·곰부대
// 상태이상 → ⑥연속공격(선공 1타째만). 반격은 TryCounter 가 같은 Attack_Execute 를 그대로 재귀 호출해
// 같은 순서를 반복한다.
import type { Class, Item, MoveRow } from '../data/master.js';
import type { BattleSession } from './session.js';
import { attackCells } from './attackRange.js';
import { hasOwnCritLine } from './critLine.js';
import { type CombatStats, computeCombatStats, terrainEffect } from './combatStats.js';
import { physAttackExp, physArmorExp, physWeaponExp, addExp } from './exp.js';
import { familyOf, isRangedFamily } from './family.js';
import { type Equipment, addItemExp, equipEffectValue, hasEquipEffect, healAmount, resolveConsumable } from './items.js';
import type { Rng } from './rng.js';
import { Ailment, type BattleUnit, NO_PERSON } from './types.js';

/** sat(a−b)(0x481fe0): a<b ? 0 : a-b. */
const sat = (a: number, b: number): number => (a < b ? 0 : a - b);

/** 명중 사다리(HitChance/TacticHitChance 공용, 0.4/0.5): a>=2t→100, a>=t→(a-t)*10/t+90, a>=t/2→..., 그 외→... */
export function hitLadder(a: number, t: number): number {
  if (t <= 0) return 100;
  if (a >= 2 * t) return 100;
  if (a >= t) return clamp100(Math.floor(((a - t) * 10) / t) + 90);
  const half = Math.floor(t / 2);
  if (half > 0 && a >= half) return clamp100(Math.floor(((a - half) * 30) / half) + 60);
  const third = Math.floor(t / 3) || 1;
  return clamp100(Math.floor((sat(a, Math.floor(t / 3)) * 30) / third) + 30);
}

/** 필살/연속공격 사다리(CritChance/DoubleChance 공용, 0.4): a>=3t→100, a>=2t→(a-2t)*80/t+20, a>=t→(a-t)*18/t+2, else 1. */
export function moraleLikeLadder(a: number, t: number): number {
  if (t <= 0) return 100;
  if (a >= 3 * t) return 100;
  if (a >= 2 * t) return clamp100(Math.floor(((a - 2 * t) * 80) / t) + 20);
  if (a >= t) return clamp100(Math.floor(((a - t) * 18) / t) + 2);
  return 1;
}

function clamp100(v: number): number {
  return Math.max(0, Math.min(100, v));
}

export interface CombatMaster {
  classes: readonly Class[];
  items: readonly Item[];
  moveTable: readonly MoveRow[];
}

function masterOf(session: BattleSession): CombatMaster {
  return { classes: session.getClasses(), items: session.getItems(), moveTable: session.getMoveTable() };
}

function statsOf(unit: BattleUnit, m: CombatMaster): CombatStats {
  return computeCombatStats(unit, m.classes, m.items);
}

/** Unit_GetTerrainEffect(u)(0x4419ae) — 유닛이 서 있는 칸 기준. 맵이 없으면 100%(10). */
function terrainEffAt(session: BattleSession, unit: BattleUnit, m: CombatMaster): number {
  const t = session.terrainAt(unit.x, unit.y);
  if (t === null) return 10;
  return terrainEffect(unit.classId, t, m.moveTable);
}

/**
 * Calc_PhysHitChance(A,T)(0x43d61d). 순서: ① A 가 간접 계열이고 T 에게 0x38 → 0 ② T 혼란(+0x1e & 8) → 100
 * ③ 순발 사다리(0x441792 = 버프 적용 순발) ④ A 의 0x27 가산(상한 100, 0x481fc0) ⑤ T 의 0x35·0x37 감산(0 하한).
 */
export function physHitChance(
  attackerAgi: number,
  targetAgi: number,
  attackerIsRanged: boolean,
  targetHasIndirectDefense: boolean,
  targetConfused: boolean,
  hitBonus: number | null,
  physDefBonus: number | null,
  allDefBonus: number | null,
): number {
  if (attackerIsRanged && targetHasIndirectDefense) return 0;
  if (targetConfused) return 100;
  let p = hitLadder(attackerAgi, targetAgi);
  if (hitBonus !== null) p = Math.min(p + hitBonus, 100);
  if (physDefBonus !== null) p = sat(p, physDefBonus);
  if (allDefBonus !== null) p = sat(p, allDefBonus);
  return p;
}

export interface PhysDamageResult {
  hit: boolean;
  value: number;
}

/**
 * Calc_PhysDamage(A,T,random,counter)(0x43dd5b). random=false 면 명중·분산 RNG 를 건너뛰고
 * (AI 평가용 기대 피해, formula-notes 0.11) hit=true 로 고정한다.
 */
export function physDamage(
  attacker: { level: number; classId: number; stats: CombatStats; terrainEff: number },
  target: { hp: number; classId: number; stats: CombatStats; terrainEff: number; confused?: boolean },
  rng: Rng,
  random: boolean,
  counter: boolean,
): PhysDamageResult {
  const atk = Math.floor((attacker.stats.atk * attacker.terrainEff) / 10);
  const def = Math.floor((target.stats.def * target.terrainEff) / 10);
  if (random) {
    // 혼란 100% 는 간접 방어(0x38) 판정 뒤에 온다(0x43d6c7 → 0x43d6e8): 궁·궁기·포차가 거울갑옷 대상을
    // 치면 대상이 혼란이어도 0%.
    const chance = physHitChance(
      attacker.stats.agi,
      target.stats.agi,
      isRangedFamily(familyOf(attacker.classId)),
      hasEquipEffect(0x38, target.stats.equipment),
      target.confused ?? false,
      equipEffectValue(0x27, attacker.stats.equipment),
      equipEffectValue(0x35, target.stats.equipment),
      equipEffectValue(0x37, target.stats.equipment),
    );
    // RNG ①: 혼란 대상이어도 Rand_Percent(100) 호출 자체는 소비한다(항상 true).
    if (!rng.percent(chance)) return { hit: false, value: 0 };
  }
  let d = attacker.level + 25;
  if (atk >= def) d += (atk - def) >> 1;
  else {
    d = sat(d, (def - atk) >> 1);
    if (d === 0) d = 1;
  }
  const fa = familyOf(attacker.classId);
  const ft = familyOf(target.classId);
  if (fa === 1) {
    if (ft === 3) d = Math.max(Math.floor((d * 3) / 5), 1);
    else if (ft === 2 || ft === 5) d = (d * 3) >> 1;
  } else if (fa === 2 || fa === 4 || fa === 5) {
    if (ft === 3 || ft === 16 || ft === 17) d = (d * 3) >> 1;
    const reduce = equipEffectValue(0x3d, target.stats.equipment);
    if (reduce !== null) d -= Math.floor((d * reduce) / 100);
  }
  if (ft === 3) {
    const bonus = equipEffectValue(0x2d, attacker.stats.equipment);
    if (bonus !== null) d += Math.floor((d * bonus) / 100);
  }
  if (counter) d = Math.max((d * 3) >> 2, 1);
  if (random) {
    const r = rng.below(7);
    d = r > 2 ? d + (r - 2) : Math.max(sat(d, r), 1);
  }
  return { hit: true, value: Math.min(d, target.hp) };
}

/** Calc_CritChance(A,T)(0x4060c9): 사기(MOR) 사다리, 0x29 면 100 고정. */
export function critChance(attacker: { mor: number; alwaysCrit: boolean }, target: { mor: number }): number {
  if (attacker.alwaysCrit) return 100;
  return moraleLikeLadder(attacker.mor, target.mor);
}

/** Calc_DoubleChance(A,T)(0x406046): 순발(AGI) 사다리. */
export function doubleChance(attackerAgi: number, targetAgi: number): number {
  return moraleLikeLadder(attackerAgi, targetAgi);
}

export interface StrikeResult {
  /** 명중 판정 결과(HitChance 통과 여부). weapon/armor 경험치가 이 값을 쓴다. */
  hit: boolean;
  critical: boolean;
  /**
   * 필살 대사(PlayAnim `0x405aa4`: 필살이면 Rand_Percent(25) → `0x40c4b2`). null = 대사 없음. 숫자 = 대사 고르기
   * Rand_Below(3) 결과, 고유 대사 장수(critLine.ts CRIT_LINE_PERSONS)는 난수를 쓰지 않아 −1.
   */
  critLinePick: number | null;
  /** 실제로 깎인 HP(0 = 빗나감/완전 방어/필살방어 등). */
  damage: number;
  /** MP방어(0x3C)로 대신 깎인 MP. */
  mpDamage: number;
  ailmentsApplied: number;
  killed: boolean;
  /**
   * 이 타격 앞뒤의 대상 HP/MP. 원작은 타격마다 휘두름(`0x405aa4`) → 결과 창(`0x452964`) → HP/MP 쓰기(`0x405be9` → `0x44182e`·
   * `0x44186f`) 순서라 반격 피해는 공격 타격이 끝난 뒤에야 보인다. resolveAttack 은 반격까지 한 번에 모델에 반영하므로
   * 연출(pixiRenderer playAttackResult)이 이 값으로 화면에 보이는 HP/MP 를 타격 순서대로 맞춘다.
   */
  targetHpBefore: number;
  targetMpBefore: number;
  targetHpAfter: number;
  targetMpAfter: number;
  /** 이 타격의 대상 방어구 경험치(`0x403de5`, 대상이 플레이어 부대일 때만 0 초과) — 결과 창 `0x452964` 의 7번째 인자(+0x430[i]). */
  armorExp: number;
  /** 그 경험치로 오른 방어구 레벨(`0x4086c6(1, …)` → 레벨마다 `0x4087df`). 안 올랐으면 null. */
  armorLevelUp: EquipLevelUp | null;
  /** 방어구 경험치 쓰기 앞뒤 값(결과 창 숫자용). 얻은 것이 없으면 null. */
  armorItemExp: ItemExpChange | null;
  /**
   * 타격 뒤 자동 콩(0x3E, `0x405f09`)이 회복한 HP. targetHpAfter 에는 들어 있지 않다 — 원작은 타격 결과 창·HP 쓰기·방어구 경험치 뒤에
   * 도구 사용(`0x4201f7(0x57, 대상, 0, …)`)을 따로 돌려 연출(`0x41ecb2`)과 회복 결과 창을 한 번 더 띄운다. 0 = 쓰지 않음.
   */
  beanHeal: number;
}

/** 장비 경험치 쓰기 앞뒤 값(0xff = 최대 레벨). */
export interface ItemExpChange {
  before: number;
  after: number;
}

/** 장비 레벨업 하나(아이템 id, 오르기 전·뒤 레벨). */
export interface EquipLevelUp {
  itemId: number;
  from: number;
  to: number;
}

/** 자동 콩(0x3E)이 쓰는 아이템 = 87(0x57) 「회복의 콩」. */
export const AUTO_BEAN_ITEM = 0x57;

/**
 * 자동 콩(공격 `0x405be9` 끝부분, 책략 `0x4252f9`~`0x4253d6`): HP 피해가 있었고(MP 피해만이면 아님) 살아 있는 대상이 0x3E(콩주머니)를
 * 갖고 있으면 회복의 콩을 자기에게 쓴다. 플레이어 부대(`0x4420b5`)는 재고(`0x4baee8+0x26b`)가 있을 때만 쓰고 하나 줄어든다
 * (`0x40ddc3`). 우군·적은 재고와 상관없이 쓰고 줄지 않는다. 회복량 = min(아이템 위력 30, 최대 − 지금)(`0x43e53e`). 독(`0x44ffb8`)에는 없다.
 * 돌려주는 값 = 회복한 HP(쓰지 않았으면 0). 난수는 쓰지 않는다.
 */
export function applyAutoBean(session: BattleSession, target: BattleUnit, targetEquip: Equipment, hpDamage: number): number {
  if (hpDamage <= 0 || target.hp <= 0 || !hasEquipEffect(0x3e, targetEquip)) return 0;
  const bean = session.getItems()[AUTO_BEAN_ITEM];
  if (!bean) return 0;
  if (isPlayerArmy(target) && !session.useBagItem(AUTO_BEAN_ITEM)) return 0;
  const heal = healAmount(resolveConsumable(bean).healHp ?? bean.power, target.hp, target.maxHp);
  target.hp += heal;
  return heal;
}

/** ApplyResults(0x405be9) 한 대상분: HP/MP 피해가 0 이 아닐 때만 상태이상 부여 + 피해 적용. */
function applyStrikeToTarget(
  attacker: BattleUnit,
  attackerEquip: Equipment,
  target: BattleUnit,
  strike: Pick<StrikeResult, 'damage' | 'mpDamage'>,
  rng: Rng,
): { ailmentsApplied: number; killed: boolean } {
  if (strike.damage <= 0 && strike.mpDamage <= 0) return { ailmentsApplied: 0, killed: false };
  let ailments = 0;
  if (hasEquipEffect(0x23, attackerEquip)) ailments |= Ailment.Confusion;
  if (hasEquipEffect(0x24, attackerEquip)) ailments |= Ailment.Poison;
  if (hasEquipEffect(0x25, attackerEquip)) ailments |= Ailment.Immobile;
  if (hasEquipEffect(0x26, attackerEquip)) ailments |= Ailment.Silence;
  // 병과 50(흙인형)·49(나무인형)·42(곰부대) 자동 상태이상(60%, RNG ⑤). formula-notes 0.4.
  if (attacker.classId === 50 && rng.percent(60)) ailments |= Ailment.Confusion;
  if (attacker.classId === 49 && rng.percent(60)) ailments |= Ailment.Poison;
  if (attacker.classId === 42 && rng.percent(60)) ailments |= Ailment.Immobile;
  target.hp = Math.max(0, target.hp - strike.damage);
  target.mp = Math.max(0, target.mp - strike.mpDamage);
  if (ailments) target.ailments |= ailments;
  const killed = target.hp <= 0;
  return { ailmentsApplied: ailments, killed };
}

/** 레벨업에 따라 결과 창에 보이는 값이 달라지는 항목. */
export interface GrowthSnapshot {
  level: number;
  exp: number;
  maxHp: number;
  maxMp: number;
}

export function growthSnapshot(u: BattleUnit): GrowthSnapshot {
  return { level: u.level, exp: u.exp, maxHp: u.maxHp, maxMp: u.maxMp };
}

export interface AttackResult {
  attackerSlot: number;
  targetSlot: number;
  strikes: StrikeResult[];
  /** 두 번째 타격까지 나갔는가(연속 공격 성공). */
  doubleAttack: boolean;
  /** 이 공격으로 공격자(플레이어 부대일 때만)가 받은 경험치. */
  attackerExp: number;
  /** 공격자 무기 경험치(무기 보정 능력치가 공격일 때만 0 초과). */
  weaponExp: number;
  /** 대상(플레이어 부대일 때만) 방어구 경험치. */
  armorExp: number;
  attackerLevelUps: number;
  /**
   * 공격자의 경험치 반영 앞뒤 값(`0x405fcc`): 결과 창 `0x452964` 은 옛 레벨·옛 경험치에서 막대를 채우고, 그다음 Person_AddExp
   * (`0x408d42`, 표시 1)가 레벨업 연출을 띄운다 — 모두 반격(`0x4066fa`) 앞이다. 경험치를 받지 않는 공격자는 null.
   */
  attackerGrowth: { before: GrowthSnapshot; after: GrowthSnapshot } | null;
  /** 무기 경험치로 오른 무기 레벨(`0x4086c6(0, …)`). 안 올랐으면 null. */
  weaponLevelUp: EquipLevelUp | null;
  /** 무기 경험치 쓰기 앞뒤 값(결과 창 숫자용). */
  weaponItemExp: ItemExpChange | null;
  targetKilled: boolean;
  /** 반격(TryCounter 가 재귀로 만든 또 하나의 AttackResult). null = 반격 없음. */
  counter: AttackResult | null;
}

/** AttackRange(u)(0x441a1f): 0x2A(간접 공격)가 있으면 그 값, 없으면 병과 attackRange. */
function effectiveAttackPattern(unit: BattleUnit, m: CombatMaster, equipment: Equipment): number {
  const v = equipEffectValue(0x2a, equipment);
  if (v !== null) return v;
  return m.classes[unit.classId]?.attackRange ?? 11; // 11 = 공격 불가(attackRange.ts)
}

function inAttackRangeOf(session: BattleSession, from: BattleUnit, to: BattleUnit, m: CombatMaster): boolean {
  const g = session.grid;
  if (!g) return false;
  const equip = statsOf(from, m).equipment;
  const pattern = effectiveAttackPattern(from, m, equip);
  return attackCells(pattern, from.x, from.y, g.w, g.h).some((c) => c.x === to.x && c.y === to.y);
}

/**
 * TryCounter(0x4066fa): g=counterDepth. g>1 이거나 (g==1 이고 D 에게 0x28 반격반격이 없으면) 중단.
 * D(이번 공격의 첫 대상)가 죽었거나 혼란이거나 A 에게 0x2C(무반격)면 중단. D 사정거리 밖에 A 가 있으면 중단.
 */
function tryCounter(session: BattleSession, attackerSlot: number, targetSlot: number, g: number, rng: Rng, m: CombatMaster): AttackResult | null {
  const A = session.units[attackerSlot]!;
  const D = session.units[targetSlot]!;
  if (g > 1) return null;
  const equipD = statsOf(D, m).equipment;
  if (g === 1 && !hasEquipEffect(0x28, equipD)) return null;
  if (D.hp <= 0 || (D.ailments & Ailment.Confusion) !== 0) return null;
  const equipA = statsOf(A, m).equipment;
  if (hasEquipEffect(0x2c, equipA)) return null;
  if (!inAttackRangeOf(session, D, A, m)) return null;
  return resolveAttackInternal(session, targetSlot, attackerSlot, rng, g + 1);
}

function doubleCheck(hitIndex: number, counterDepth: number, agiA: number, agiT: number, rng: Rng): boolean {
  if (counterDepth > 0 || hitIndex >= 1) return false;
  return rng.percent(doubleChance(agiA, agiT));
}

/** 공격자가 플레이어 부대인가(Unit_IsPlayerCtrl, 0x4420b5 — +5==0). */
function isPlayerArmy(u: BattleUnit): boolean {
  return u.faction === 0;
}

function resolveAttackInternal(session: BattleSession, attackerSlot: number, targetSlot: number, rng: Rng, counterDepth: number): AttackResult {
  const m = masterOf(session);
  const attacker = session.units[attackerSlot]!;
  const target = session.units[targetSlot]!;
  const isCounter = counterDepth > 0;

  const strikes: StrikeResult[] = [];
  let doubleAttack = false;
  let weaponExpTotal = 0;
  let armorExpTotal = 0;

  for (let hit = 0; hit < 2; hit++) {
    const attackerStats = statsOf(attacker, m);
    const targetStats = statsOf(target, m);
    const targetConfused = (target.ailments & Ailment.Confusion) !== 0;
    // 혼란 대상이면 명중 100%(formula-notes 0.4). 단 간접 방어(0x38) 0% 가 먼저다 — physHitChance 참고.
    const terrA = terrainEffAt(session, attacker, m);
    const terrT = terrainEffAt(session, target, m);
    const phys = physDamage(
      { level: attacker.level, classId: attacker.classId, stats: attackerStats, terrainEff: terrA },
      { hp: target.hp, classId: target.classId, stats: targetStats, terrainEff: terrT, confused: targetConfused },
      rng,
      true,
      isCounter,
    );
    let damage = phys.value;
    let critical = false;
    let critLinePick: number | null = null;
    if (hit === 0 && target.hp > 0) {
      const alwaysCrit = hasEquipEffect(0x29, attackerStats.equipment);
      const chance = critChance({ mor: attackerStats.mor, alwaysCrit }, { mor: targetStats.mor });
      if (rng.percent(chance)) {
        critical = true;
        damage = hasEquipEffect(0x39, targetStats.equipment) ? 0 : Math.floor((damage * 3) / 2);
        // 대사 연출(RNG ④, 승패에는 영향 없음): Rand_Percent(25) → 재생되면 대사 고르기 Rand_Below(3).
        // 고유 대사 장수(표 `0x495248`)는 `0x40c4b2` 가 표에서 바로 고르므로 Rand_Below(3) 를 부르지 않는다.
        if (rng.percent(25)) critLinePick = hasOwnCritLine(attacker.personId) ? -1 : rng.below(3);
      }
    }
    if (hit === 1 && hasEquipEffect(0x3a, targetStats.equipment)) damage = 0;
    let mpDamage = 0;
    if (hasEquipEffect(0x3c, targetStats.equipment) && target.mp > 0) {
      mpDamage = Math.min(target.mp, damage);
      damage = 0;
    } else {
      damage = Math.min(target.hp, damage);
    }
    const targetHpBefore = target.hp;
    const targetMpBefore = target.mp;
    const applied = applyStrikeToTarget(attacker, attackerStats.equipment, target, { damage, mpDamage }, rng);

    const targetHpAfter = target.hp;
    // 두 경험치 모두 「맞음」 = HP 또는 MP 피해가 0 이 아님(`0x403d79`·`0x403e66`) — 필살 방어처럼 명중했어도 피해가 0 이면 1 이다.
    const effective = damage > 0 || mpDamage > 0;
    // 무기 경험치(0x403cdd): 공격자가 플레이어 부대(+0x600)이고 무기 보정 능력치가 공격(종류 ≤ 9)일 때만 — 타격마다 명중3(La>Lt면2)/빗나감1.
    const weapon = attackerStats.equipment.weapon;
    if (isPlayerArmy(attacker) && weapon && weapon.item.type <= 9) {
      weaponExpTotal += Math.floor((physWeaponExp(attacker.level, target.level, effective) * attackerStats.expMult) / 10);
    }
    // 방어구 경험치(0x403de5): 맞은 쪽이 플레이어 부대일 때만 — 타격마다 맞으면4(La<Lt면3)/빗나가면1, × 경험치 배율/10.
    // 원작은 타격마다 바로 쓴다(`0x405be9` → `0x4086c6(1, …)`) — 오른 방어구 레벨은 연속 공격 둘째 타격부터 적용된다.
    const armorExp = isPlayerArmy(target) ? Math.floor((physArmorExp(attacker.level, target.level, effective) * targetStats.expMult) / 10) : 0;
    armorExpTotal += armorExp;
    const armorExpBefore = target.equip.armorExp;
    const armorLevelUp = addItemExpToUnit(target, 'armor', m.items, armorExp);
    const beanHeal = applyAutoBean(session, target, targetStats.equipment, damage);
    strikes.push({
      hit: phys.hit,
      critical,
      critLinePick,
      damage,
      mpDamage,
      ailmentsApplied: applied.ailmentsApplied,
      killed: applied.killed,
      targetHpBefore,
      targetMpBefore,
      targetHpAfter,
      targetMpAfter: target.mp,
      armorExp,
      armorLevelUp,
      armorItemExp: armorExp > 0 ? { before: armorExpBefore, after: target.equip.armorExp } : null,
      beanHeal,
    });

    if (applied.killed) break;
    if (hit === 0) {
      doubleAttack = doubleCheck(hit, counterDepth, attackerStats.agi, targetStats.agi, rng);
      if (!doubleAttack) break;
    } else break;
  }

  // Attack_GiveExp(0x405fcc): 공격자가 플레이어 부대일 때만(대상이 여럿이면 최댓값 — 여기선 대상 1명).
  let attackerExp = 0;
  let attackerLevelUps = 0;
  let attackerGrowth: AttackResult['attackerGrowth'] = null;
  const targetKilled = target.hp <= 0;
  if (isPlayerArmy(attacker) && attacker.personId !== NO_PERSON) {
    const isEnemyLeader = session.setup.enemyLeader !== null && target.personId === session.setup.enemyLeader;
    attackerExp = physAttackExp(attacker.level, target.level, targetKilled, isEnemyLeader);
    const equip = statsOf(attacker, m).equipment;
    attackerExp = Math.floor((attackerExp * Math.max(equipEffectValue(0x1f, equip) ?? 10, 10)) / 10);
    const before = growthSnapshot(attacker);
    attackerLevelUps = addExp(attacker, attackerExp);
    if (attackerLevelUps > 0) session.refreshMaxHpMp(attacker);
    attackerGrowth = { before, after: growthSnapshot(attacker) };
  }
  const weaponExpBefore = attacker.equip.weaponExp;
  const weaponLevelUp = addItemExpToUnit(attacker, 'weapon', m.items, weaponExpTotal);

  const counter = targetKilled ? null : tryCounter(session, attackerSlot, targetSlot, counterDepth, rng, m);

  return {
    attackerSlot,
    targetSlot,
    strikes,
    doubleAttack,
    attackerExp,
    weaponExp: weaponExpTotal,
    armorExp: armorExpTotal,
    attackerLevelUps,
    attackerGrowth,
    weaponLevelUp,
    weaponItemExp: weaponExpTotal > 0 ? { before: weaponExpBefore, after: attacker.equip.weaponExp } : null,
    targetKilled,
    counter,
  };
}

/** 장비 경험치 쓰기(`0x4086c6(슬롯, 양)`). 레벨이 올랐으면 그 내용, 아니면 null(장비가 없거나 양이 0 이어도 null). */
export function addItemExpToUnit(unit: BattleUnit, slot: 'weapon' | 'armor', items: readonly Item[], add: number): EquipLevelUp | null {
  const eq = unit.equip;
  const itemId = slot === 'weapon' ? eq.weaponId : eq.armorId;
  const item = itemId === null ? undefined : items[itemId];
  if (add <= 0 || itemId === null || !item) return null;
  const from = slot === 'weapon' ? eq.weaponLevel : eq.armorLevel;
  const r = addItemExp(item, from, slot === 'weapon' ? eq.weaponExp : eq.armorExp, add);
  if (slot === 'weapon') {
    eq.weaponLevel = r.level;
    eq.weaponExp = r.exp;
  } else {
    eq.armorLevel = r.level;
    eq.armorExp = r.exp;
  }
  return r.level > from ? { itemId, from, to: r.level } : null;
}

/** 공개 API: resolveAttack(session, attacker, target, rng) — 상태를 직접 바꾸고 결과를 돌려준다. */
export function resolveAttack(session: BattleSession, attackerSlot: number, targetSlot: number, rng: Rng): AttackResult {
  return resolveAttackInternal(session, attackerSlot, targetSlot, rng, 0);
}
