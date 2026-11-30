// 아이템 분류·가격·장비 가능 규칙. ekd5-scene-notes.md 9.10 "장비·구입·매각" 참고.
// town-shop M2 범위: 구입/매각/장비 화면이 쓰는 순수 규칙만 여기 모은다(VM 상태 변이는 inventory.ts).
import { familyOf } from '../battle/family.js';
import type { Class, Item } from '../data/master.js';

export type EquipSlotKind = 'weapon' | 'armor' | 'aux';
export type ItemKind = EquipSlotKind | 'consumable';

/**
 * 아이템 종류(마스터 +0x11). <14 무기, <18 방어구, <63 보조구, 그 밖 소모품
 * (ekd5-battle-notes-formula.md 0.8, 실제 DATA.E5 104개 전부로 검증[확인]).
 */
export function itemKind(item: Item): ItemKind {
  if (item.type < 14) return 'weapon';
  if (item.type < 18) return 'armor';
  if (item.type < 63) return 'aux';
  return 'consumable';
}

/**
 * 무기·방어구의 "계열"(검/창/궁/곤봉/투석기/선/보검 = 0~6, 갑옷/옷 = 0~1). 아이템 종류 안에서
 * 2개씩 묶여 있다(단검/대검/강검처럼 등급 3개가 한 계열, 또는 등급 2개 + 고유 1개) — 정확히는
 * type>>1(무기) / (type-14)>>1(방어구)이 DATA.E5 실측과 정확히 일치한다[확인, scan_items 검증].
 * 보조구·소모품은 계열이 없다(null).
 */
export function equipFamily(item: Item): number | null {
  const kind = itemKind(item);
  if (kind === 'weapon') return item.type >> 1;
  if (kind === 'armor') return (item.type - 14) >> 1;
  return null;
}

/**
 * 구입·매각 가능 여부: 가격 바이트 255 는 "비매품"이다[확인] — `0x40cc2c`(매각가)가 255 면 0xFFFF("---")를 돌려준다.
 * 고유 장비 전부와 능력치 열매류(type 70~75)가 255 다. 실제로 살 수 있는 목록은 이 규칙이 아니라 장별 상점 표
 * (DATA.E5 블록2, town/shop.ts shopStock)가 정한다 — 예전 주석의 "재고 데이터는 없다"는 틀렸다(9.10 정정).
 */
export function isTradable(item: Item): boolean {
  return item.price !== 255;
}

/**
 * 구입가 = 가격 바이트 × 100(`0x40e4c0` Item_GetPrice: `movzx [item+0x12]; imul 0x64`, 런타임 +0x12 = 마스터 +0x13
 * — 로더 `0x40c9ba`가 +0x12↔+0x14 를 바꿔 놓는다) [확인]. 예: 단검 5 → 500, 회복의 콩 1 → 100. 비매품은 null.
 */
export function buyPrice(item: Item): number | null {
  return isTradable(item) ? item.price * 100 : null;
}

/**
 * 매각가(`0x40cc2c` Item_GetSellPrice(level)) [확인]:
 * base = 가격×100×3/4(버림). 무기·방어구(종류 분류 ≤ 1)는 base×(레벨+1)/2(버림) — Lv1 = base, Lv2 = 1.5배, Lv3 = 2배.
 * 보조구·소모품은 base 그대로(레벨 인자를 보지 않는다). 비매품(255)은 null(원작 "---", 매각 불가).
 * 예: 단검 Lv1 375, 회복의 콩 75. 예전 "구입가 절반" [추정]은 틀렸다(9.10 정정).
 */
export function sellPrice(item: Item, level = 1): number | null {
  if (!isTradable(item)) return null;
  const base = Math.trunc((item.price * 100 * 3) / 4);
  const kind = itemKind(item);
  if (kind === 'weapon' || kind === 'armor') return Math.floor((base * (Math.max(0, level) + 1)) / 2);
  return base;
}

/**
 * 병과가 이 아이템을 장비할 수 있는가. 병과 레코드의 u8[18](= Class.equip, 레코드 오프셋 9~26)은
 * 무기 계열 7개(인덱스 0~13, 2개씩)·방어구 계열 2개(인덱스 14~17, 2개씩)의 0/1 플래그다
 * [확인, 실측: class0(군주) equip=[1,1,0,...,0,1,1,0,0] → 검(0)·갑옷(0)만 허용, class6(궁병1)
 * equip=[0,0,0,0,1,1,...] → 궁(2) 허용 등 53병과 전부 아이템 실제 장비와 일치].
 * 보조구는 이 함수에서 항상 true — 보조구의 계열 제한(+0x17)은 병과 번호가 있어야 판정할 수 있어
 * canPersonClassEquip 이 따로 본다.
 */
export function canClassEquip(cls: Class, item: Item): boolean {
  const kind = itemKind(item);
  if (kind === 'consumable') return false;
  const family = equipFamily(item);
  if (family === null) return true; // aux — canPersonClassEquip 참고
  const base = kind === 'weapon' ? 0 : 14;
  return cls.equip[base + family * 2] === 1;
}

/**
 * Person_CanEquip(`0x407cf7`) 전체 [확인]: 소모품 불가. 보조구는 아이템 +0x17(마스터 powerGrowth 자리)이 255 면 누구나,
 * 아니면 그 값이 장수 병과 계열(`0x407bc0` familyOf)과 같을 때만(예: 가죽투구 1 = 보병계, 가죽기마갑옷 3 = 기병계,
 * 청룡보옥 11 = 기마책사계). 무기·방어구는 canClassEquip(병과 장비 플래그).
 */
export function canPersonClassEquip(classes: readonly Class[], classId: number, item: Item): boolean {
  const kind = itemKind(item);
  if (kind === 'consumable') return false;
  if (kind === 'aux') return item.powerGrowth === 255 || item.powerGrowth === familyOf(classId);
  const cls = classes[classId];
  return cls ? canClassEquip(cls, item) : false;
}

/** 장비 슬롯(무기/방어구/보조구) 중 이 아이템이 들어갈 자리. 소모품이면 null. */
export function equipSlotOf(item: Item): EquipSlotKind | null {
  const kind = itemKind(item);
  return kind === 'consumable' ? null : kind;
}

/**
 * 장비 최대 레벨(아이템 경험치, ekd5-battle-notes-formula.md 0.6): 고유 장비(무기·방어구이고
 * uniqueFlag=1) 9, 그 밖(일반 장비) 3. 보조구·소모품은 레벨 개념이 없다(0).
 */
export function maxEquipLevel(item: Item): number {
  const kind = itemKind(item);
  if (kind !== 'weapon' && kind !== 'armor') return 0;
  return item.uniqueFlag === 1 ? 9 : 3;
}

/**
 * 장비 위력(레벨 반영): power + (level-1)*powerGrowth, 255 상한(`0x40caf7` Person_GetEquipBonus와
 * 같은 식[확인, 수식 문서화]). 레벨 1 미만은 1로 본다.
 */
export function equipPowerAtLevel(item: Item, level: number): number {
  const lv = Math.max(1, level);
  return Math.min(item.power + (lv - 1) * item.powerGrowth, 255);
}
