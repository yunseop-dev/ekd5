// 턴 시작 처리(전원 상태 회복·증감 단계 감쇠 → 전원 독 → 전원 지형·장비 회복). 근거: formula-notes 0.7 [확인],
// map 노트 0.6 Battle_OneTurn: 아군 페이즈 시작 때 슬롯 0~34(아군+우군), 적군 페이즈 시작 때 슬롯 35~114.
// 함수: 0x43e8e6(상태 회복) → 0x43ea85(증감 감쇠) → 0x44ffb8(독) → 0x43eeed(지형 회복·매턴 장비 효과).
// 예전 구현은 이 처리가 통째로 없어 성·마을 회복이 없고, 혼란·독·부동이 영영 풀리지 않았으며, 능력 증감이 전투
// 끝까지 남았다(균형 조사 2026-11).
import { computeCombatStats } from './combatStats.js';
import { addExp } from './exp.js';
import { familyOf } from './family.js';
import { addItemExpToUnit, type EquipLevelUp, type GrowthSnapshot, type ItemExpChange, growthSnapshot } from './combat.js';
import { equipEffectValue, hasEquipEffect } from './items.js';
import type { BattleSession } from './session.js';
import { Ailment, type BattleUnit, NO_PERSON, UnitStatus, isAllySide } from './types.js';

const sat = (a: number, b: number): number => (a < b ? 0 : a - b);

/** 지형 회복 비율(%)(0x43eeed): 18 성 25, 19 관문·20 요새·22 병영 20, 21 마을 15, 그 밖 0. */
export function terrainHealPercent(terrain: number | null): number {
  if (terrain === 18) return 25;
  if (terrain === 19 || terrain === 20 || terrain === 22) return 20;
  if (terrain === 21) return 15;
  return 0;
}

/** 인접 8칸에 같은 편(아군측/적측 그룹) 무희(계열 12)가 있는가(0x43e8e6). */
function dancerAdjacent(session: BattleSession, u: BattleUnit): boolean {
  const side = isAllySide(u.slot);
  return session.units.some(
    (o) =>
      o !== u &&
      o.status === UnitStatus.OnMap &&
      isAllySide(o.slot) === side &&
      familyOf(o.classId) === 12 &&
      Math.max(Math.abs(o.x - u.x), Math.abs(o.y - u.y)) === 1,
  );
}

/** 상태 해제 MEFF(`0x45ca55` 상태 갈래). */
export const MEFF_AILMENT_CLEAR = 44;
/** 단계 4 → 3(내려감)·2 → 3(올라감) MEFF. k = 공격·방어·정신·순발·사기·이동(`0x45ca55`). */
export const MEFF_STAGE_DOWN: readonly number[] = [39, 40, 39, 41, 42, 47];
export const MEFF_STAGE_UP: readonly number[] = [34, 35, 34, 36, 37, 46];

/**
 * 상태 회복(0x43e8e6). p = 0x14(매턴 상태 회복) ? 100 : 운 자질. 비트 순서는 부동(2) → 금책(4) → 혼란(8) → 독(0x10)이다. 부동·금책·독은
 * 각 Rand_Percent(p), 혼란은 p==100 이면 해제, 아니면 Rand_Percent(max(sat(p−15), 10)). 풀릴 때마다 MEFF 를 보인다(무희 옆이면 한 번).
 */
function recoverAilments(session: BattleSession, u: BattleUnit, regenStatus: boolean, onClear: () => void): void {
  if (u.ailments === 0) return;
  if (dancerAdjacent(session, u)) {
    u.ailments = 0;
    onClear();
    return;
  }
  const p = regenStatus ? 100 : (u.aptitudes[4] ?? 0);
  for (const bit of [Ailment.Immobile, Ailment.Silence, Ailment.Confusion, Ailment.Poison]) {
    if ((u.ailments & bit) === 0) continue;
    const cleared = bit === Ailment.Confusion ? p === 100 || session.rng.percent(Math.max(sat(p, 15), 10)) : session.rng.percent(p);
    if (!cleared) continue;
    u.ailments &= ~bit;
    onClear();
  }
}

/**
 * 증감 단계 감쇠(0x43ea85, 6종 각각): ≥5 → −1, ≤1 → +1(둘 다 표시 없음), 4 → Rand_Percent(운>50 ? 10 : 60−운) 이면 3,
 * 2 → Rand_Percent(운 또는 100) 이면 3. 3 으로 돌아올 때만 MEFF 를 보인다.
 */
function decayBuffs(session: BattleSession, u: BattleUnit, regenStatus: boolean, onSettle: (meff: number) => void): void {
  const luck = u.aptitudes[4] ?? 0;
  for (let k = 0; k < 6; k++) {
    const lvl = u.buffs[k]!;
    if (lvl >= 5) u.buffs[k] = lvl - 1;
    else if (lvl <= 1) u.buffs[k] = lvl + 1;
    else if (lvl === 4) {
      if (!session.rng.percent(luck > 50 ? 10 : 60 - luck)) continue;
      u.buffs[k] = 3;
      onSettle(MEFF_STAGE_DOWN[k]!);
    } else if (lvl === 2) {
      if (!session.rng.percent(regenStatus ? 100 : luck)) continue;
      u.buffs[k] = 3;
      onSettle(MEFF_STAGE_UP[k]!);
    }
  }
}

/** 독(0x44ffb8): max(maxHP/10, 1) 피해, 단 HP ≤ 피해면 피해 = HP−1 이라 HP 1 이 남는다(독으로는 죽지 않음). 돌려주는 값 = 깎인 HP. */
function poisonTick(u: BattleUnit): number {
  if ((u.ailments & Ailment.Poison) === 0) return 0;
  const before = u.hp;
  const d = Math.max(Math.floor(u.maxHp / 10), 1);
  u.hp = u.hp <= d ? Math.min(u.hp, 1) : u.hp - d;
  return Math.max(before - u.hp, 0);
}

type HpMp = { hp: number; mp: number };

/** 턴 시작 처리의 표시거리 하나(화면 순서 그대로). 모델은 이미 끝까지 바뀌었다 — 표시는 vm/resultFx.ts presentTurnStart. */
export type TurnStartEvent =
  | { kind: 'recover'; slot: number; meff: number }
  | { kind: 'poison'; slot: number; before: HpMp; damage: number }
  | {
      /**
       * 지형·장비 처리(`0x43eeed`). 원작은 HP/MP 회복량(상한까지 자름)·매턴 경험치·무기·방어구 경험치(`val × expMult / 10`) 중 하나라도
       * 0 보다 크면 칸을 화면 가운데로(`0x45701f`) 옮기고 결과 창 `0x452964` 를 띄운 뒤 값을 쓴다.
       */
      kind: 'regen';
      slot: number;
      before: HpMp;
      hp: number;
      mp: number;
      exp: number;
      weaponExp: number;
      armorExp: number;
      growth: { before: GrowthSnapshot; after: GrowthSnapshot } | null;
      weaponLevelUp: EquipLevelUp | null;
      armorLevelUp: EquipLevelUp | null;
      weaponItemExp: ItemExpChange | null;
      armorItemExp: ItemExpChange | null;
    };

/**
 * 한 진영의 턴 시작 처리. side 'ally' = 슬롯 0~34(아군 페이즈 시작, `0x450dd9`), 'enemy' = 35~114(적군 페이즈 시작, `0x4508a8`).
 * 맵 위(OnMap) 유닛만. 원작은 단계마다 슬롯 전체를 돈다: 전원 상태 회복 + 증감 감쇠(`0x43e8e6`·`0x43ea85`) → 전원 독(`0x44ffb8`) →
 * 전원 회복(`0x43eeed`). 난수는 첫 단계에서만 쓰므로 유닛 순서대로다. 무희가 옆 유닛보다 먼저 처리되든 나중이든 결과는 같다.
 */
export function runTurnStart(session: BattleSession, side: 'ally' | 'enemy'): TurnStartEvent[] {
  const classes = session.getClasses();
  const items = session.getItems();
  const events: TurnStartEvent[] = [];
  const units = session.units.filter(
    (u) => u.status === UnitStatus.OnMap && u.personId !== NO_PERSON && isAllySide(u.slot) === (side === 'ally') && classes[u.classId], // 마스터 없는 합성 세션(테스트)
  );
  for (const u of units) {
    const regenStatus = hasEquipEffect(0x14, computeCombatStats(u, classes, items).equipment);
    const show = (meff: number): void => void events.push({ kind: 'recover', slot: u.slot, meff });
    recoverAilments(session, u, regenStatus, () => show(MEFF_AILMENT_CLEAR));
    decayBuffs(session, u, regenStatus, show);
  }
  for (const u of units) {
    const before = { hp: u.hp, mp: u.mp };
    const damage = poisonTick(u);
    if (damage > 0) events.push({ kind: 'poison', slot: u.slot, before, damage });
  }
  for (const u of units) {
    const stats = computeCombatStats(u, classes, items);
    const eq = stats.equipment;
    const before = { hp: u.hp, mp: u.mp };
    // 지형 회복 + 매턴 HP/MP 회복 장비(0x12: maxHP/val, 0x13: +val).
    let heal = Math.floor((terrainHealPercent(session.terrainAt(u.x, u.y)) * u.maxHp) / 100);
    const hpRegen = equipEffectValue(0x12, eq);
    if (hpRegen !== null && hpRegen > 0) heal += Math.floor(u.maxHp / hpRegen);
    if (heal > 0 && u.hp > 0) u.hp = Math.min(u.maxHp, u.hp + heal);
    const mpRegen = equipEffectValue(0x13, eq);
    if (mpRegen !== null && mpRegen > 0) u.mp = Math.min(u.maxMp, u.mp + mpRegen);
    const hp = u.hp - before.hp;
    const mp = u.mp - before.mp;
    // 플레이어 부대: 매턴 경험치·무기·방어구 경험치(0x15/0x16/0x17, val × expMult/10).
    const perTurn = (code: number): number => (u.faction === 0 ? Math.floor(((equipEffectValue(code, eq) ?? 0) * stats.expMult) / 10) : 0);
    const exp = perTurn(0x15);
    const weaponExp = u.equip.weaponId !== null && items[u.equip.weaponId] ? perTurn(0x16) : 0;
    const armorExp = u.equip.armorId !== null && items[u.equip.armorId] ? perTurn(0x17) : 0;
    let growth: { before: GrowthSnapshot; after: GrowthSnapshot } | null = null;
    if (exp > 0) {
      const g = growthSnapshot(u);
      if (addExp(u, exp) > 0) session.refreshMaxHpMp(u, false);
      growth = { before: g, after: growthSnapshot(u) };
    }
    const itemExpBefore = { weapon: u.equip.weaponExp, armor: u.equip.armorExp };
    const weaponLevelUp = addItemExpToUnit(u, 'weapon', items, weaponExp);
    const armorLevelUp = addItemExpToUnit(u, 'armor', items, armorExp);
    const weaponItemExp = weaponExp > 0 ? { before: itemExpBefore.weapon, after: u.equip.weaponExp } : null;
    const armorItemExp = armorExp > 0 ? { before: itemExpBefore.armor, after: u.equip.armorExp } : null;
    if (hp > 0 || mp > 0 || exp > 0 || weaponExp > 0 || armorExp > 0) {
      events.push({ kind: 'regen', slot: u.slot, before, hp, mp, exp, weaponExp, armorExp, growth, weaponLevelUp, armorLevelUp, weaponItemExp, armorItemExp });
    }
  }
  return events;
}
