// 아이템 분류·가격·장비 가능 규칙. ekd5-scene-notes.md 9.8 "장비·구입·매각" 참고.
// town-shop M2 범위: 구입/매각/장비 화면이 쓰는 순수 규칙만 여기 모은다(VM 상태 변이는 inventory.ts).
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
 * 구입 가능 여부(=매각 가능 여부와 같다): 가격 255는 "비매품"이다[확인, 실측] — DATA.E5 104개 중
 * uniqueFlag=1인 고유 장비 전부(37개)와 능력치 열매류(6개, type 70~75)가 정확히 price=255이고,
 * 그 밖 모든 일반 장비·소모품(가죽갑옷~각성약 등)은 5~30의 실제 가격을 갖는다. 마을/장(章)에 따른
 * 별도 "상점 재고" 데이터나 opcode는 EEX·EXE 어디에도 없다 — 구입 목록은 항상 이 규칙 하나로 정해진다
 * [확인: DATA.E5 아이템 레코드 25B를 끝까지(0x00~0x18) 다 썼고 opcode 조사(ekd5-battle-notes-map.md)에도
 * "상점 재고" 전용 명령이 없다].
 */
export function isTradable(item: Item): boolean {
  return item.price !== 255;
}

/**
 * 매각가 [추정]: 구입가의 절반(내림). 조조전류 게임의 통상적인 매각 규칙과 같다 — 매각 대화상자
 * 프로시저(`0x463cf8`, mode=1)를 objdump로 끝까지 따라갔지만 Win32 다이얼로그 보일러플레이트가
 * 대부분이라 가격 계산 자체(산술 命令)는 찾지 못했다(발견한 sar eax 1곳은 다이얼로그 중앙 정렬
 * 좌표 계산이었다 — 가격과 무관). 비매품(price=255)은 매각도 불가(절반을 매겨도 128이라는 "가격"이
 * 원작에 존재하지 않는다).
 */
export function sellPrice(item: Item): number {
  return Math.floor(item.price / 2);
}

/**
 * 병과가 이 아이템을 장비할 수 있는가. 병과 레코드의 u8[18](= Class.equip, 레코드 오프셋 9~26)은
 * 무기 계열 7개(인덱스 0~13, 2개씩)·방어구 계열 2개(인덱스 14~17, 2개씩)의 0/1 플래그다
 * [확인, 실측: class0(군주) equip=[1,1,0,...,0,1,1,0,0] → 검(0)·갑옷(0)만 허용, class6(궁병1)
 * equip=[0,0,0,0,1,1,...] → 궁(2) 허용 등 53병과 전부 아이템 실제 장비와 일치]. 보조구는 이
 * 18칸에 자리가 없다(병과 레코드가 27B = 이동1+사거리1+성장7+equip18로 전부 차 있다) — 보조구·소모품은
 * 병과 제한이 없다고 본다[확인: 데이터 구조상 제한을 둘 여지가 없음].
 */
export function canClassEquip(cls: Class, item: Item): boolean {
  const kind = itemKind(item);
  if (kind === 'consumable') return false;
  const family = equipFamily(item);
  if (family === null) return true; // aux
  const base = kind === 'weapon' ? 0 : 14;
  return cls.equip[base + family * 2] === 1;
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
 * 장비 위력(레벨 반영): power + (level-1)*growPerLevel, 255 상한(`0x40caf7` Person_GetEquipBonus와
 * 같은 식[확인, 수식 문서화]). 레벨 1 미만은 1로 본다.
 */
export function equipPowerAtLevel(item: Item, level: number): number {
  const lv = Math.max(1, level);
  return Math.min(item.power + (lv - 1) * item.growPerLevel, 255);
}
