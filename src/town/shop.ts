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

/**
 * 장(章)의 담당 장수 두 명(상점 표 머리 4B, 블록2 레코드 +0·+2 의 16비트 값) [확인]:
 * 로더 `0x40e13c` 가 레코드 +0..1 → 런타임 +0, +2..3 → 런타임 +4 로 펼친다.
 * - merchant(런타임 +4, `0x463c00`): 구입·매각 첫 클릭 대사의 대답 장수, 구입·매각 확인 말풍선의 얼굴(`0x46a601`).
 * - storekeeper(런타임 +0, `0x41c700`): 장비 첫 클릭 대사의 대답 장수, 「창고가 꽉 차 있습니다.」 말풍선(`0x46a551`).
 * 실데이터: R_01 merchant 11(이전)·storekeeper 10(악진), R_02 merchant 10(악진) — 영상 27s(이전 얼굴)·1627s(악진 대답)와 같다.
 */
export function shopKeepers(shops: readonly Shop[], scenarioN: number): { merchant: number; storekeeper: number } | null {
  const shop = shops[shopIndexFor(scenarioN)];
  if (!shop) return null;
  const [a, b, c, d] = shop.header;
  return { merchant: c | (d << 8), storekeeper: a | (b << 8) };
}

/** 마을 버튼판의 구입·매각·장비 첫 클릭 대사 종류. */
export type TownOrderKind = 'buy' | 'sell' | 'equip';

/**
 * 첫 클릭 대사(`0x41bd57`~`0x41bef4`) [확인]: 조조(장수 0) 「%s, 물자를 조달하라!」(0x495674) → 담당 장수 「예!」(0x49568c).
 * 매각 「%s, 물자를 매각하라!」(0x495658), 장비 「%s, 창고를 열어라!」(0x495690). %s = 담당 장수 이름.
 */
export const TOWN_ORDER_TEXT: Record<TownOrderKind, string> = {
  buy: '%s, 물자를 조달하라!',
  sell: '%s, 물자를 매각하라!',
  equip: '%s, 창고를 열어라!',
};

export interface TownOrderLine {
  speakerId: number;
  text: string;
}

/**
 * 버튼별 「처음 한 번」 표시(전역 0x4a16cc 매각 / 0x4a16c8 구입 / 0x4a16c4 장비) [확인]:
 * 버튼판을 띄울 때(`0x41c2b2` TownPanel_Show) 셋 다 1 로 켜고, 대사를 한 번 보이면 그 버튼만 0 으로 끈다.
 * 원작은 조조 액터가 마을에 있을 때만(`0x4291c3`) 대사를 보인다 — 재구현은 그 검사를 생략한다 [미확인: 조조 없는 마을].
 */
export class TownOrderFlags {
  private pending = new Set<TownOrderKind>();

  /** 버튼판 표시(TownPanel_Show) 때 호출. */
  reset(): void {
    this.pending = new Set<TownOrderKind>(['buy', 'sell', 'equip']);
  }

  /**
   * 이 버튼의 첫 클릭이면 보일 대사 두 줄(조조 → 담당 장수)을 돌려주고 표시를 끈다. 이미 보였거나 담당 장수가 없으면 [].
   * nameOf = 장수 이름(표시용).
   */
  take(kind: TownOrderKind, shops: readonly Shop[], scenarioN: number, nameOf: (id: number) => string): TownOrderLine[] {
    if (!this.pending.has(kind)) return [];
    this.pending.delete(kind);
    const keepers = shopKeepers(shops, scenarioN);
    if (!keepers) return [];
    const who = kind === 'equip' ? keepers.storekeeper : keepers.merchant;
    return [
      { speakerId: 0, text: TOWN_ORDER_TEXT[kind].replace('%s', nameOf(who)) },
      { speakerId: who, text: '예!' },
    ];
  }
}

/** 이름 뒤 보조사(`0x40e9c8(이름, 1)`): 받침 있으면 「은」, 없으면 「는」, 한글이 아니면 「은(는)」 [추정: 모드 2(을/를)와 같은 규칙]. */
export function topicParticle(name: string): string {
  const last = name.charCodeAt(name.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) return (last - 0xac00) % 28 === 0 ? '는' : '은';
  return '은(는)';
}

/**
 * 구입 확인 말풍선 문구 [확인: EXE 문자열]:
 * - 도구(수량 입력과 함께, 수량이 바뀔 때마다 다시 씀) "%s%s %d개로 금 %d 입니다.\n구입해도 좋습니까?"(0x48fde0, `0x46febf`)
 * - 무기·방어구·보조구 "%s%s 금 %d 입니다.\n구입해도 좋습니까?"(0x48fdb8, `0x46a5c6`)
 */
export function buyConfirmText(itemName: string, unitPrice: number, qty: number | null): string {
  const p = topicParticle(itemName);
  if (qty === null) return `${itemName}${p} 금 ${unitPrice} 입니다.\n구입해도 좋습니까?`;
  return `${itemName}${p} ${qty}개로 금 ${unitPrice * qty} 입니다.\n구입해도 좋습니까?`;
}

/** 매각 확인 말풍선: 무기·방어구 0x48feb0 「%s Lv.%2d%s 금 %d 입니다.」, 보조구 0x48fee0(`0x46d085`~`0x46d12d`). */
export function sellConfirmText(item: Item, level: number, price: number): string {
  const kind = itemKind(item);
  const who = kind === 'weapon' || kind === 'armor' ? `${item.name} Lv.${String(level).padStart(2)}${'136780'.includes(String(level % 10)) ? '은' : '는'}` : `${item.name}${topicParticle(item.name)}`;
  return `${who} 금 ${price} 입니다.\n매각해도 좋습니까?`;
}

/** 도구 매각 말풍선: 0x48fe10, 수량이 비면 0x48fe78(`0x4703dd`). */
export function sellQuantityText(itemName: string, unitPrice: number, qty: number): string {
  const p = topicParticle(itemName);
  return qty > 0 ? `${itemName}${p} ${qty}개로 금 ${unitPrice * qty} 입니다.\n매각해도 좋습니까?` : `${itemName}${p} 1개당 금 ${unitPrice} 입니다.\n매각할 양을 입력해 주십시오.`;
}

/** 덤을 받았을 때(0x48ff40): 「상인은 Lv. 3의 %s%s\n몹시 마음에 들었는지\n%s%s 주었습니다.」. 조사 = `0x40e9c8(이름, 0 / 2)` 이/가·을/를. */
export function sellGiftText(itemName: string, level: number, giftName: string): string {
  const jong = (n: string): boolean => (n.charCodeAt(n.length - 1) - 0xac00) % 28 !== 0;
  return `상인은 Lv.${String(level).padStart(2)}의 ${itemName}${jong(itemName) ? '이' : '가'}\n몹시 마음에 들었는지\n${giftName}${jong(giftName) ? '을' : '를'} 주었습니다.`;
}

/**
 * Lv 3 인 일반(고유가 아닌) 무기·방어구를 팔면 상인이 덤으로 주는 아이템(`0x40d989`: 레벨 = 3, `0x40cbf1` 고유 아님, 종류별 표 0x40da80).
 * 검 → 경험의 열매, 창·포차 → 무력, 활·곤봉 → 운, 부채·보검 → 지력, 갑옷 → 통솔력, 옷 → 민첩성. 없으면 null.
 */
const SELL_GIFT: Record<number, number> = { 0: 103, 2: 98, 4: 102, 6: 102, 8: 98, 10: 99, 12: 99, 14: 100, 16: 101 };
export function sellGift(item: Item, level: number): number | null {
  const kind = itemKind(item);
  if ((kind !== 'weapon' && kind !== 'armor') || item.uniqueFlag === 1 || level !== 3) return null;
  return SELL_GIFT[item.type] ?? null;
}

/** 수량이 비었을 때(0) 구입 말풍선(`0x48fe40`, `0x47027e` 빈 칸 갈래). */
export function buyUnitPriceText(itemName: string, unitPrice: number): string {
  return `${itemName}${topicParticle(itemName)} 1개당 금 ${unitPrice} 입니다.\n구입할 양을 입력해 주십시오.`;
}

/**
 * 수치 입력(대화상자 320) 편집칸(1437, ES_NUMBER|ES_RIGHT — 숫자만 입력)이 바뀔 때(EN_CHANGE) 원작이 고쳐 쓰는 값(`0x47027e`).
 * pow = max 보다 큰 가장 작은 10의 거듭제곱(`0x46fdc5`: +0x48 = 10 부터 ×10). v = 입력값 mod pow, v > 0 이면 v ≤ max 가 될 때까지
 * pow/10 씩 뺀다. 0(빈 칸 포함)이면 편집칸을 비우고 확인 단추를 끈다(돌려주는 값 0). 예) max 25: 35 → 25, 257 → 57 → 17.
 */
export function quantityEditValue(typed: number, max: number): number {
  let pow = 10;
  while (pow <= max) pow *= 10;
  let v = Math.floor(typed) % pow;
  if (!(v > 0)) return 0;
  while (v > max) v -= pow / 10;
  return v;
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

/**
 * ITEM_GET(0x3d, `0x4167c1`) 창고에 넣을 {레벨, 경험치} [확인]. 인자는 (태그23 아이템, 태그73 레벨, 태그38 되돌림, 태그2 받는 사람)
 * — 태그73 레벨이 0(0xFFFF→0, `0x41688d`)이고 무기·방어구(`0x40cbcf`)면 자동: 기준 = 동료 기준 레벨(`0x40c5d2`, state.partyBaseLevel),
 * 고유(종류 홀수, `0x40cbf1`) min(기준/4+1, 9), 일반 기준 ≥ 36 ? 3 : ((기준 mod 12) >> 2) + 1(`0x416912`~`0x41697d`, 보상과 같은 식이지만
 * 기준이 조조 레벨이 아니다). 넣을 때(전투 밖 `0x416a17`~`0x416ab7`, 전투 `0x45bc5c`~`0x45bd21` 같은 식): 레벨 ≥ 상한(고유 9·일반 3)이면
 * 상한 + 경험치 0xFF(최대), 아니면 경험치 0. 보조구(분류 2)는 레벨·경험치가 0xFF 라 여기선 레벨 1·경험치 0(창고 모델 규약).
 * 태그38 은 전투에서 받는 사람 그림 되돌림(`0x441e2a`)일 뿐 획득 자막과 상관없다 — 자막(`0x431c4c` 모드 2)은 늘 뜬다.
 */
export function itemGetStoredCopy(item: Item, partyLevel: number, requested: number): { level: number; exp: number } {
  const kind = itemKind(item);
  if (kind !== 'weapon' && kind !== 'armor') return { level: 1, exp: 0 };
  const req = requested === 0xffff ? 0 : requested & 0xff;
  const unique = isUniqueType(item.type);
  let level = req;
  if (req === 0) level = unique ? Math.min(Math.floor(partyLevel / 4) + 1, 9) : partyLevel >= 36 ? 3 : ((partyLevel % 12) >> 2) + 1;
  const cap = unique ? 9 : 3;
  return level >= cap ? { level: cap, exp: 0xff } : { level, exp: 0 };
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
  const { kind, value } = effectValueOf(item);
  return formatEffectValue(kind, value);
}

function effectValueOf(item: Item): { kind: 'none' | 'num' | 'pctUp' | 'pctDown'; value: number } {
  const idx = itemEffectCode(item) - 0x12;
  if (idx < 0 || idx > 0x3a) return { kind: 'none', value: 0 };
  const kindItem = itemKind(item);
  const value = (kindItem === 'weapon' || kindItem === 'armor') && isUniqueType(item.type) ? item.specialEffectValue : item.power;
  return { kind: GROUP_KIND[EFFECT_GROUP[idx]!]!, value };
}

/**
 * 「효능 이름 + 값」 한 줄(`0x463ed3`, 고유 장비의 둘째 효과 줄·보조구·보물도감이 함께 쓴다): 일반 무기·방어구는 빈 글, 값이 0 이면 이름만,
 * 0xFF 면 「이름 (값)」, 그 밖은 「이름 값」. 값이 없는 효능(`0x46419b` 의 갈래)은 0 으로 친다.
 */
export function itemEfficacyLine(item: Item): string {
  const name = itemEfficacyName(item);
  if (!name) return '';
  const { kind, value } = effectValueOf(item);
  if (kind === 'none' || value === 0) return name;
  const text = formatEffectValue(kind, value);
  return value === 0xff ? `${name} (${text})` : `${name} ${text}`;
}

/** 도구를 이미 99개 가졌을 때 상인의 말(0x48ff08). */
export function toolFullText(itemName: string): string {
  return `${itemName}${topicParticle(itemName)} 창고에 충분히 있습니다.\n구입할 필요는 없습니다.`;
}
