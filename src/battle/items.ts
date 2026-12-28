// 아이템 장비 보정·효과 코드·소모품. 근거: formula-notes 0.8, 0x407ffe/0x407df9/0x407ee2/0x4201f7/0x40cb6d/0x40cbf1/0x40caf7.
// 조립 힌트: BattleUnit.equip(types.ts, phase 2a 추가)의 id·레벨을 buildEquipment() 로 Item 참조 묶음으로 바꾼 뒤
// combatStats.ts 가 equipBonus()/hasEquipEffect()/equipEffectValue() 로 능력치·전투 판정에 꽂는다.
import type { Class, Item } from '../data/master.js';
import { familyOf } from './family.js';
import { type EquipState, NO_ITEM } from './types.js';

/** 아이템 종류 분류(0x40cb6d Item_GetCategory). */
export const ItemCategory = {
  Weapon: 0,
  Armor: 1,
  Accessory: 2,
  Consumable: 3,
} as const;
export type ItemCategory = (typeof ItemCategory)[keyof typeof ItemCategory];

export function itemCategory(type: number): ItemCategory {
  if (type < 14) return ItemCategory.Weapon;
  if (type < 18) return ItemCategory.Armor;
  if (type < 63) return ItemCategory.Accessory;
  return ItemCategory.Consumable;
}

/**
 * 전투 중 "도구" 메뉴에 올릴 수 있는 아이템인가(소모품뿐). 보조구(태평청령서 등)·무기·방어구는
 * UNIT_EQUIP(개인 장비 설정)로만 쓰는 아이템이라 전투 중 도구로 쓸 수 없다 — `0x41ea39 Item_CanUse` 가
 * type−0x3f 를 0~13(0x3f~0x4c 소모품 14종) 범위로만 받고 그 밖은 분기표 밖으로 보낸다.
 */
export function isBattleUsableItem(item: Item): boolean {
  return itemCategory(item.type) === ItemCategory.Consumable;
}

/** 종류가 홀수(고유)일 때만 특수 효과가 유효(Item_IsUnique, 0x40cbf1). */
export function isUniqueType(type: number): boolean {
  return (type & 1) === 1;
}

/**
 * StatOf/StatOfEff(0x406bba Item_TypeToStat / 0x406b2e Item_EffectToStat): 종류·효과 코드 값 → 능력치 인덱스.
 * 0~4 = 공격·방어·정신·순발·사기, 5 = HP, 6 = MP, 7 = 이동, 8 = 경험치 배율. 해당 없으면 -1.
 */
export function statOf(type: number): number {
  if (type <= 9 || type === 0x18) return 0; // 공격
  if ((type >= 10 && type <= 13) || type === 0x19) return 2; // 정신
  if ((type >= 14 && type <= 17) || type === 0x1a) return 1; // 방어
  if (type === 0x1b) return 3; // 순발
  if (type === 0x1c) return 4; // 사기
  if (type === 0x1d) return 5; // HP
  if (type === 0x1e) return 6; // MP
  if (type === 0x20) return 7; // 이동
  if (type === 0x1f) return 8; // 경험치 배율
  return -1;
}

/** Item_GetPowerAtLevel(0x40caf7): min(power + (lvl-1)*growth, 255). */
export function itemPowerAtLevel(item: Item, level: number): number {
  return Math.min(item.power + Math.max(level - 1, 0) * item.powerGrowth, 255);
}

export interface EquipSlot {
  item: Item;
  level: number;
}

/** 장비 3칸을 Item 참조로 풀어낸 묶음(장비 보정·효과 조회용). */
export interface Equipment {
  weapon: EquipSlot | null;
  armor: EquipSlot | null;
  accessory: Item | null;
}

export function buildEquipment(equip: EquipState, items: readonly Item[]): Equipment {
  const weaponItem = equip.weaponId !== null ? items[equip.weaponId] : undefined;
  const armorItem = equip.armorId !== null ? items[equip.armorId] : undefined;
  const accessoryItem = equip.accessoryId !== null ? items[equip.accessoryId] : undefined;
  return {
    weapon: weaponItem ? { item: weaponItem, level: equip.weaponLevel } : null,
    armor: armorItem ? { item: armorItem, level: equip.armorLevel } : null,
    accessory: accessoryItem ?? null,
  };
}

/**
 * Person_GetEquipBonus(k)(0x407ffe): 장비 3칸의 능력치 k 보정 합.
 * slot 0(무기)·1(방어구): 종류가 k 에 해당하면 레벨 보정 위력을, 고유면 특수 효과값도 더한다.
 * slot 2(보조구): 종류(=효과 코드) 가 k 에 해당하면 위력을 그대로 더한다(레벨 없음).
 * 합은 1바이트 지역 변수([ebp-0xc], `add cl, al`)에 쌓고 al 로 돌려주며 호출부는 전부 `and eax, 0xff` 로
 * 받으므로(0x4074dc 등) 255 를 넘으면 mod 256 으로 줄어든다.
 */
export function equipBonus(k: number, equip: Equipment): number {
  let sum = 0;
  for (const slot of [equip.weapon, equip.armor]) {
    if (!slot) continue;
    const it = slot.item;
    if (statOf(it.type) === k) sum += itemPowerAtLevel(it, slot.level);
    if (isUniqueType(it.type) && it.specialEffectCode !== 255 && statOf(it.specialEffectCode) === k) {
      sum += it.specialEffectValue;
    }
  }
  if (equip.accessory && statOf(equip.accessory.type) === k) sum += equip.accessory.power;
  return sum & 0xff;
}

/**
 * Person_GetEquipEffectValue(code)(0x407ee2): 무기·방어구 고유 효과(코드 일치) 또는 보조구(종류==코드) 값.
 * 칸 0→2 를 끝까지 돌며 덮어쓰므로 같은 효과가 둘이면 **나중 칸**(방어구 > 무기, 보조구가 맨 뒤) 값이 남는다
 * (예: 의천검 15 + 가죽방패 10 → 10). 더하지 않는다.
 * 못 찾으면 null(호출부는 보통 0 또는 "없음"으로 취급 — hasEquipEffect 참고).
 */
export function equipEffectValue(code: number, equip: Equipment): number | null {
  let value: number | null = null;
  for (const slot of [equip.weapon, equip.armor]) {
    const it = slot?.item;
    if (it && isUniqueType(it.type) && it.specialEffectCode === code) value = it.specialEffectValue;
  }
  if (equip.accessory?.type === code) value = equip.accessory.power;
  return value;
}

/** Person_HasEquipEffect(code)(0x407df9). */
export function hasEquipEffect(code: number, equip: Equipment): boolean {
  return equipEffectValue(code, equip) !== null;
}

// ---- 장비 효과 코드(0.8 표). combat.ts/tactics.ts 가 hasEquipEffect/equipEffectValue 와 함께 쓴다. ----
export const EquipEffect = {
  RegenHpPerTurn: 0x12,
  RegenMpPerTurn: 0x13,
  RegenStatusPerTurn: 0x14,
  RegenExpPerTurn: 0x15,
  RegenWeaponExpPerTurn: 0x16,
  RegenArmorExpPerTurn: 0x17,
  ExpMultiplier: 0x1f,
  ChargeMove: 0x21, // 돌격 이동(적토마): ZOC 검사(`0x439ef9`)가 늘 거짓 — 이동 범위·AI 경로 모두
  RoughMove: 0x22, // 험로 이동(적로): 지나갈 수 있는 칸 비용 1(`0x441930`)
  OnHitConfuse: 0x23,
  OnHitPoison: 0x24,
  OnHitImmobile: 0x25,
  OnHitSilence: 0x26,
  HitBonus: 0x27, // 공격명중 보조
  CounterCounter: 0x28, // 반격 반격
  AlwaysCrit: 0x29, // 회심 공격
  IndirectAttackRange: 0x2a, // 간접 공격: 공격 범위 = val
  ThrustAreaEffect: 0x2b, // 찔러 공격: 공격 효과 범위(EFFAREA) = val
  NoCounter: 0x2c, // 무반격 공격
  CavalryBonus: 0x2d, // 기마 공격: 기병 대상 피해 +val%
  LeadAttack: 0x2e, // 인도 공격(방천화극): 첫 대상을 쓰러뜨리면 한 번 더 친다 — combat.ts followUpAttack
  FireTacticBonus: 0x2f, // 화계 책략 보조
  WindTacticBonus: 0x30, // "바람계" 책략 보조 — 코드상 종류 2(땅) 검사(§7 미해결 1)
  MpSave: 0x31, // MP 소비 / val
  ForbiddenTacticGate: 0x32, // 금주 가능(값 = 사신 책략 id)
  TacticMimic: 0x33, // 책략 모방(둔갑천서): 이웃 유닛의 책략을 쓴다 — weather.ts learnedTacticIds
  TacticHitBonus: 0x34,
  PhysicalDefenseBonus: 0x35, // 상대 명중 -val
  TacticDefenseBonus: 0x36,
  AllDefenseBonus: 0x37,
  IndirectDefense: 0x38, // 간접(궁·궁기·포차) 명중 0
  CritDefense: 0x39, // 필살 피해 0
  DoubleHitDefense: 0x3a, // 연속 공격 2타째 피해 0
  TacticDamageReduce: 0x3b,
  MpShield: 0x3c, // 물리 피해를 MP 로 받음
  IndirectDamageReduce: 0x3d,
  AutoBean: 0x3e, // 자동 콩 사용
} as const;

// ---- 자동 장비(0x4083d7). 레벨과 병과에 맞춰 기본 장비를 고른다(마스터 무기·방어구가 있어도 덮어쓴다). ----
// 호출 시점 [확인]: 합류(`0x40c987`/`0x40c99c`, 한 단계 낮춤 1)와 NPC 배치(`0x44ee9d` → `0x444b4e` → `0x444bb2`, 낮춤 0).
// 여러 장비 계열을 쓸 수 있는 병과는 병과 장비 칸을 앞에서부터 보아 처음 허용된 계열을 쓴다(무기 0~13 `0x40851a`, 방어구 14~17 `0x4085f4`).
// 허용된 계열이 없으면 아무것도 쓰지 않는다 — 마스터 장비가 그대로 남는다.

/** 무기 7계열(검·창·궁·곤봉·투석기·선·보검) 기준 아이템 인덱스. 계열 k → [tier0, tier1, tier2] = k*3 + {0,1,2}. */
const WEAPON_CATEGORY_BASE = [0, 3, 6, 9, 12, 15, 18] as const;
/** 방어구 2계열(갑옷·옷) 기준 아이템 인덱스. */
const ARMOR_CATEGORY_BASE = [38, 41] as const;

/** 등급(단/대/강, 가죽/구리/철 등) = min(Lv/12, 2). */
export function autoEquipTier(level: number): number {
  return Math.min(Math.floor(level / 12), 2);
}

/** 아이템 레벨(1~3, 고유 장비는 더 올라갈 수 있지만 자동 장비는 일반 등급만 고른다) = Lv≥36?3:(Lv%12>>2)+1. */
export function autoEquipItemLevel(level: number): number {
  return level >= 36 ? 3 : (((level % 12) >> 2) + 1);
}

/** class.equip(18바이트, 9쌍)에서 그 계열(인덱스 0~8)을 쓸 수 있는가. */
function classAllowsCategory(cls: Class, pairIndex: number): boolean {
  return (cls.equip[pairIndex * 2] ?? 0) !== 0 || (cls.equip[pairIndex * 2 + 1] ?? 0) !== 0;
}

export interface AutoEquipResult {
  id: number;
  level: number;
}

/** 자동 무기 선택: class.equip 의 무기 7계열 중 먼저 허용된 계열의 tier 아이템. 없으면 null. */
export function autoEquipWeapon(cls: Class, level: number, items: readonly Item[]): AutoEquipResult | null {
  const tier = autoEquipTier(level);
  for (let cat = 0; cat < WEAPON_CATEGORY_BASE.length; cat++) {
    if (!classAllowsCategory(cls, cat)) continue;
    const id = WEAPON_CATEGORY_BASE[cat]! + tier;
    if (items[id]) return { id, level: autoEquipItemLevel(level) };
  }
  return null;
}

/** 자동 방어구 선택: class.equip 의 방어구 2계열(갑옷=7, 옷=8) 중 먼저 허용된 계열의 tier 아이템. */
export function autoEquipArmor(cls: Class, level: number, items: readonly Item[]): AutoEquipResult | null {
  const tier = autoEquipTier(level);
  for (let cat = 0; cat < ARMOR_CATEGORY_BASE.length; cat++) {
    if (!classAllowsCategory(cls, 7 + cat)) continue;
    const id = ARMOR_CATEGORY_BASE[cat]! + tier;
    if (items[id]) return { id, level: autoEquipItemLevel(level) };
  }
  return null;
}

/**
 * 자동 장비(0x4083d7)의 "한 단계 낮춤" 인자(JOIN_PARTY 0x40c70f 가 1로 부른다): 아이템 레벨 = sat(레벨−1),
 * 그 결과가 1 미만이면 등급이 0이면 레벨 1·등급 0, 아니면 레벨 3·등급 −1 [확인 `0x4084b5`~`0x408503`].
 */
export function autoEquipHandicap(tier: number, itemLevel: number): { tier: number; level: number } {
  const lv = Math.max(itemLevel - 1, 0);
  if (lv >= 1) return { tier, level: lv };
  if (tier < 1) return { tier: 0, level: 1 };
  return { tier: tier - 1, level: 3 };
}

/** 자동 장비(무기 또는 방어구) + 낮춤 인자. 합류 시점(JOIN_PARTY) 전용. */
export function autoEquipFor(slot: 'weapon' | 'armor', cls: Class, level: number, items: readonly Item[], handicap: boolean): AutoEquipResult | null {
  const base = slot === 'weapon' ? autoEquipWeapon(cls, level, items) : autoEquipArmor(cls, level, items);
  if (!base || !handicap) return base;
  const tier = autoEquipTier(level);
  const h = autoEquipHandicap(tier, base.level);
  return { id: base.id - tier + h.tier, level: h.level };
}

/**
 * 스크립트 장비 ID(op 0x48 UNIT_EQUIP / 0x3e PERSON_EQUIP) → 아이템 인덱스. 슬롯 값 = 카테고리 안 순번 + 2
 * (`0x4081dc`: 무기 −2, 방어구 +0x24, 보조구 +0x33 — 카테고리 시작 0/38/53, ekd5-analysis.md 3.3 [확인]).
 * 0·1·0xFFFF(생략)·0xFF 는 특수값(0 = 그대로/자동, 1 = 해제)이라 null.
 */
export const SCRIPT_EQUIP_BASE = [0, 38, 53] as const;
export function scriptEquipToItemId(slot: 0 | 1 | 2, v: number): number | null {
  if (v === 0 || v === 1 || v >= 0xff) return null;
  return v - 2 + SCRIPT_EQUIP_BASE[slot];
}

/**
 * 스크립트 장비의 아이템 레벨(`0x4081dc`): 지정값 0(생략 0xFFFF → 0)이면 장수 레벨로 자동 —
 * 고유(종류 홀수) min(Lv/4+1, 9), 일반 Lv≥36 ? 3 : (Lv%12 >> 2)+1. 그 밖엔 min(지정값, 최대 레벨 9/3) [확인].
 */
export function scriptEquipLevel(item: Item, unitLevel: number, requested: number): number {
  const max = isUniqueType(item.type) ? 9 : 3;
  if (requested === 0 || requested === 0xffff) {
    if (isUniqueType(item.type)) return Math.min(Math.floor(unitLevel / 4) + 1, 9);
    return autoEquipItemLevel(unitLevel);
  }
  return Math.min(requested, max);
}

/** 장비를 끼울 때의 경험치(`0x4081dc` 끝, `0x4083d7`): 최대 레벨(고유 9·일반 3)이면 0xFF(「MAX」), 아니면 0. */
export function initialEquipExp(item: Item | undefined, level: number): number {
  return item && level >= itemMaxLevel(item) ? 0xff : 0;
}

/** 스크립트 장비 값 1 = 해제(`0x444bbd` → `0x4081b4`). 배치 레코드(DeployRecord.equip)에서 아이템 번호 대신 쓴다. */
export const EQUIP_REMOVE = 0xfffe;

/**
 * NPC 배치 장비(`0x44ecdc` → 칸마다 `0x444b4e(칸, 값, 레벨)`) → EquipState. 마스터를 다시 읽어 마스터 장비(Lv1)에서 시작하고
 * - 지정 없음(UNIT_EQUIP 이 없거나 0, 레코드 기본값 0 `0x415152`)이면 무기·방어구는 **마스터 장비가 있어도** 자동 장비로 덮어쓴다
 *   (`0x444bb2`). 그 병과가 쓸 계열이 없으면 마스터 그대로. 보조구는 자동 장비가 없다.
 * - 해제(1)면 비운다. 아이템이면 끼우되, 그 병과가 못 쓰는 무기·방어구·보조구는 무시한다(`0x40824d` → `0x407cf7`).
 */
export function resolveEquip(
  masterWeaponId: number,
  masterArmorId: number,
  classId: number,
  level: number,
  recEquip: readonly [number, number, number] | null,
  recEquipLevel: readonly [number, number] | null,
  classes: readonly Class[],
  items: readonly Item[],
): EquipState {
  const NONE = 0xffff;
  const cls = classes[classId];
  const pick = (
    recId: number | undefined,
    masterId: number,
    auto: (c: Class, lv: number, it: readonly Item[]) => AutoEquipResult | null,
    recLevel: number | undefined,
  ): { id: number | null; level: number } => {
    if (recId === EQUIP_REMOVE) return { id: null, level: 1 };
    // op 0x48 이 이미 아이템 인덱스로 풀어 둔 값(battleOps.ts). 레벨 0/생략이면 유닛 레벨로 자동(scriptEquipLevel).
    if (recId !== undefined && recId !== NONE) {
      const it = items[recId];
      if (!it) return { id: recId, level: recLevel ?? 1 };
      if (!cls || (cls.equip[it.type] ?? 0) !== 0) return { id: recId, level: scriptEquipLevel(it, level, recLevel ?? 0) };
    } else {
      const a = cls ? auto(cls, level, items) : null;
      if (a) return { id: a.id, level: a.level };
    }
    return masterId !== NO_ITEM ? { id: masterId, level: 1 } : { id: null, level: 1 };
  };
  const expOf = (e: { id: number | null; level: number }): number => (e.id === null ? 0 : initialEquipExp(items[e.id], e.level));
  const w = pick(recEquip?.[0], masterWeaponId, autoEquipWeapon, recEquipLevel?.[0]);
  const a = pick(recEquip?.[1], masterArmorId, autoEquipArmor, recEquipLevel?.[1]);
  const accId = recEquip?.[2];
  const acc = accId === undefined ? undefined : items[accId];
  // 보조구는 아이템 +0x17 이 255(누구나)이거나 병과 계열과 같아야 한다(`0x407cf7`, town/items.ts canPersonClassEquip 과 같은 규칙).
  const accOk = !acc || !cls || acc.powerGrowth === 255 || acc.powerGrowth === familyOf(classId);
  return {
    weaponId: w.id,
    weaponLevel: w.level,
    weaponExp: expOf(w),
    armorId: a.id,
    armorLevel: a.level,
    armorExp: expOf(a),
    accessoryId: accId !== undefined && accId !== NONE && accId !== EQUIP_REMOVE && accOk ? accId : null,
  };
}

// ---- 아이템 경험치(0x4086c6) ----

/** 최대 레벨: 고유 장비(무기·방어구·종류 홀수) 9, 일반 3. */
export function itemMaxLevel(item: Item): number {
  return isUniqueType(item.type) ? 9 : 3;
}

export interface ItemExpResult {
  level: number;
  exp: number;
}

/** Person_AddItemExp(0x4086c6): exp += add; while exp>=100 and lvl<max: lvl++, exp-=100. 최대 레벨이면 exp=0xFF. */
export function addItemExp(item: Item, level: number, exp: number, add: number): ItemExpResult {
  const max = itemMaxLevel(item);
  let lvl = level;
  let e = exp + add;
  while (e >= 100 && lvl < max) {
    lvl++;
    e -= 100;
  }
  if (lvl >= max) e = 0xff;
  return { level: lvl, exp: e };
}

// ---- 소모품(Item_UseConsumable 0x4201f7) ----

/** 소모품 디스패치 결과. 전투 중에는 HP/MP 회복·상태 해제만 즉시 적용 가능하고 나머지는 person 쪽 처리(배치 전/후)다. */
export interface ConsumableEffect {
  healHp?: number; // 255 = 전부 회복(아래 healAmount 로 상한 적용 전 "전부" 표시)
  healMp?: number;
  healAllHp?: boolean;
  healAllMp?: boolean;
  clearAilments?: number; // Ailment 비트마스크(0 = 없음, ~0 = 전 상태 해제)
  statAptitudeIndex?: number; // 0x46~0x4A: 자질 k(0~4) +power(상한 50)·능력치 +power·단계 상승(`0x41f687`)
  grantExp?: number; // 0x4B: +100 경험치
  classUp?: boolean; // 0x4C: 클래스 업 조건 충족 시
}

/** Item_HealAmount(0x43e53e): power(255=전부)·maxVal·curVal 로 실제 회복량. */
export function healAmount(power: number, cur: number, max: number): number {
  if (power === 255) return max - cur;
  return Math.min(power, max - cur);
}

/** 소모품 종류(0x3F~0x4C) → 효과 서술. 전투 중 쓰임은 0x3F~0x45(회복·상태 해제)가 전부다. */
export function resolveConsumable(item: Item): ConsumableEffect {
  switch (item.type) {
    case 0x3f: // HP 회복(콩·쌀·복숭아)
      return item.power === 255 ? { healAllHp: true } : { healHp: item.power };
    case 0x40: // MP 회복(물·술)
      return item.power === 255 ? { healAllMp: true } : { healMp: item.power };
    case 0x41: // 각성약: 혼란 해제
      return { clearAilments: 0x08 };
    case 0x42: // 해독약: 독 해제
      return { clearAilments: 0x10 };
    case 0x43: // 도포약: 부동 해제
      return { clearAilments: 0x02 };
    case 0x44: // 양치약: 금책 해제
      return { clearAilments: 0x04 };
    case 0x45: // 만능약: 전 상태 해제
      return { clearAilments: 0x1e };
    // 능력 열매: 자질·지금 능력치·단계를 함께 올린다(`0x41f687`~`0x41f8fd`, battleActions.ts raiseAptitude).
    case 0x46:
      return { statAptitudeIndex: 0 }; // 무력의 열매 → 공격
    case 0x47:
      return { statAptitudeIndex: 2 }; // 지력의 열매 → 정신
    case 0x48:
      return { statAptitudeIndex: 1 }; // 통솔력의 열매 → 방어
    case 0x49:
      return { statAptitudeIndex: 3 }; // 민첩성의 열매 → 순발
    case 0x4a:
      return { statAptitudeIndex: 4 }; // 운의 열매 → 사기
    case 0x4b:
      return { grantExp: 100 };
    case 0x4c:
      return { classUp: true };
    default:
      return {};
  }
}
