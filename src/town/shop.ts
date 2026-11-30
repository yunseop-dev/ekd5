// 장별 상점 재고·전투 보상금·아이템 목록 칸 글자. 근거는 ekd5-scene-notes.md 9.10(정정판).
// 순수 함수만 둔다 — 상태 변이는 inventory.ts, 화면은 scene/town/*.ts.
import { isUniqueType, itemPowerAtLevel } from '../battle/items.js';
import type { Item, Shop } from '../data/master.js';
import { itemKind } from './items.js';

/** 상점 표 번호 = 진행 번호(상태+7) ÷ 2(`0x40d6fd`: movzx [state+7]; cdq; sub; sar 1) [확인]. R_xx 면 xx. */
export function shopIndexFor(scenarioN: number): number {
  return Math.trunc(scenarioN / 2);
}

export interface ShopStock {
  /** 무기상(무기·방어구·보조구) 16칸 중 빈칸(255)을 뺀 아이템 ID, 표 순서 그대로(`0x468af9`). */
  weapons: number[];
  /** 도구상(소모품) 16칸(`0x468c53`). */
  tools: number[];
}

/**
 * 지금 장(章)의 상점 재고(DATA.E5 블록2). 원작 구입 대화상자는 이 표만 보여 준다 — 표가 없으면(데이터 미로드) 빈 목록.
 * 예: R_01(사수관 전쟁 전) 무기상 = 단검·단창·반궁·가죽갑옷, 도구상 = 회복의 콩 [확인, 실데이터].
 */
export function shopStock(shops: readonly Shop[], scenarioN: number): ShopStock {
  const shop = shops[shopIndexFor(scenarioN)];
  if (!shop) return { weapons: [], tools: [] };
  return { weapons: [...shop.weapons], tools: [...shop.tools] };
}

/** 지금 상점에서 이 아이템을 살 수 있는가. */
export function inStock(shops: readonly Shop[], scenarioN: number, itemId: number): boolean {
  const s = shopStock(shops, scenarioN);
  return s.weapons.includes(itemId) || s.tools.includes(itemId);
}

/**
 * BATTLE_REWARD(0x59, `0x418c91`) 보상금 = 조조(장수 0) 레벨 × 100 + tag4 + 700(`lea edx, [eax+ecx+0x2bc]`) [확인].
 * 실제 데이터의 tag4 는 전부 0 이라 사실상 "조조 Lv×100 + 700". 소지금에 더할 때 999999 상한(`0x40e05b`).
 */
export function battleRewardGold(caoLevel: number, tag4: number): number {
  return Math.max(0, caoLevel) * 100 + (tag4 | 0) + 700;
}

/**
 * 보상 아이템 레벨(`0x418f81`~`0x419032`) [확인]: 지정 레벨이 0(0xFFFF→0)이고 무기·방어구일 때만 자동 —
 * 고유(종류 홀수) min(조조Lv/4+1, 9), 일반 조조Lv ≥ 36 ? 3 : ((조조Lv mod 12) >> 2) + 1(원작이 몫이 아니라 나머지를 쓴다).
 * 그 밖엔 지정값 그대로(보조구·소모품은 레벨 개념 없음 → 1).
 */
export function battleRewardItemLevel(item: Item, caoLevel: number, requested: number): number {
  const req = requested === 0xffff ? 0 : requested;
  const kind = itemKind(item);
  if (kind !== 'weapon' && kind !== 'armor') return 1;
  if (req !== 0) return req;
  if (isUniqueType(item.type)) return Math.min(Math.floor(caoLevel / 4) + 1, 9);
  return caoLevel >= 36 ? 3 : ((caoLevel % 12) >> 2) + 1;
}

// ---- 목록 칸 글자(아이템 목록 클래스 `0x469736` 칸 그리기 switch, 표 0x469def) ----

/** 「속성」 칸(`0x40cabd` → 문자열 표 0x495f78) [확인]. 무기·방어구는 type>>1, 보조구 9, 소모품 10. */
export const ITEM_ATTR_NAMES = ['검', '창', '활', '곤봉', '포차', '부채', '보검', '갑옷', '옷', '보조', '도구'] as const;

export function itemAttrName(item: Item): string {
  const t = item.type;
  const idx = t < 0x12 ? t >> 1 : t < 0x3f ? 9 : 10;
  return ITEM_ATTR_NAMES[idx] ?? '';
}

/** 「효능」 칸(`0x40cc95` = 효과 코드 − 0x12 → 문자열 표 0x495fa8, 59개) [확인]. */
export const ITEM_EFFICACY_NAMES = [
  '매턴 HP회복', '매턴 MP회복', '매턴 상태 회복', '매턴 Exp획득', '매턴 무기Exp획득', '매턴 방어구Exp획득',
  '공격력 보조', '정신력 보조', '방어력 보조', '순발력 보조', '사기 보조', 'HP보조', 'MP보조', '획득 Exp보조',
  '이동력 보조', '돌격 이동', '험로 이동', '혼란 이동', '독 공격', '부동 공격', '금책 공격', '공격명중 보조',
  '반격 반격', '회심 공격', '간접 공격', '찔러 공격', '무반격 공격', '기마 공격', '인도 공격', '화계 책략 보조',
  '바람계 책략 보조', 'MP절약', '금주 가능', '책략 모방', '책략 명중 보조', '공격 방어 보조', '책략 방어 보조',
  '전 방어 보조', '간접 방어', '회심 방어', '2번 방어', '책략 손해 경감', 'MP방어', '간접 손해 경감', '자동 콩 사용',
  'HP회복', 'MP회복', '혼란 회복', '독 회복', '부동 회복', '금책 회복', '상태 회복', '무력 상승', '지력 상승',
  '통솔력 상승', '민첩성 상승', '운 상승', '레벨 상승', '클래스 상승',
] as const;

/** 효과 코드(고유 무기·방어구면 특수 효과 코드, 그 밖엔 종류 = 효과 코드). `0x40cc95`. */
export function itemEffectCode(item: Item): number {
  const kind = itemKind(item);
  if ((kind === 'weapon' || kind === 'armor') && isUniqueType(item.type)) return item.specialEffectCode;
  return item.type;
}

export function itemEfficacyName(item: Item): string {
  const kind = itemKind(item);
  if ((kind === 'weapon' || kind === 'armor') && !isUniqueType(item.type)) return '';
  return ITEM_EFFICACY_NAMES[itemEffectCode(item) - 0x12] ?? '';
}

/**
 * 효과 코드별 값 표시 방식(`0x46419b`의 바이트 표 0x46434b → 점프표 0x464303) [확인].
 * 'none' = "--", 'num' = 255 → "ALL", 양수 "+n", 0 "--", 'pctUp' = "+n%", 'pctDown' = "-n%".
 */
const EFFECT_GROUP = [0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 2, 3, 4, 4, 4, 4, 4, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 9, 10, 11, 12, 13, 13, 14, 14, 14, 14, 14, 15, 15, 15, 15, 15, 16, 16];
const GROUP_KIND: ('none' | 'num' | 'pctUp' | 'pctDown')[] = ['none', 'num', 'none', 'num', 'none', 'pctUp', 'none', 'pctUp', 'none', 'pctDown', 'none', 'pctDown', 'none', 'num', 'none', 'num', 'none'];

function formatEffectValue(kind: 'none' | 'num' | 'pctUp' | 'pctDown', v: number): string {
  if (kind === 'none') return '--';
  if (kind === 'pctUp') return `+${v}%`;
  if (kind === 'pctDown') return `-${v}%`;
  if (v === 255) return 'ALL';
  if (v > 0) return `+${v}`;
  if (v === 0) return '--';
  return String(v);
}

/**
 * 「효과」 칸(`0x4640df`) [확인]: 무기·방어구 = "+위력(레벨 반영, `0x40caf7`)", 보조구·소모품 = 효과 코드별 값
 * (`0x46419b`, 위력 +0x15). 고유 장비의 특수 효과값은 장비 패널의 「추가 효과」(itemSubEffectText)로 보인다.
 */
export function itemEffectText(item: Item, level = 1): string {
  const kind = itemKind(item);
  if (kind === 'weapon' || kind === 'armor') return `+${itemPowerAtLevel(item, level)}`;
  return itemSubEffectText(item);
}

/** 고유 장비의 「추가 효과」·보조구/소모품의 효과 값 글자(`0x46419b`). */
export function itemSubEffectText(item: Item): string {
  const code = itemEffectCode(item);
  const idx = code - 0x12;
  if (idx < 0 || idx > 0x3a) return '--';
  const kind = GROUP_KIND[EFFECT_GROUP[idx]!]!;
  const kindItem = itemKind(item);
  const v = (kindItem === 'weapon' || kindItem === 'armor') && isUniqueType(item.type) ? item.specialEffectValue : item.power;
  return formatEffectValue(kind, v);
}
