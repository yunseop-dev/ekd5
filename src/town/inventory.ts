// 마을 구입/매각/장비 — 파티 공용 창고(state.itemBag + 사본별 레벨·경험치 state.itemLevels) 모델. ekd5-scene-notes.md 9.10 참고.
// VM 상태(GameState)를 직접 변이하되, 규칙(가격·장비 가능 여부)은 items.ts의 순수 함수에 위임한다.
import type { GameState, PersonEquip, StoredEquipCopy } from '../vm/state.js';
import { inStock, sellGift } from './shop.js';
import { buyPrice, canPersonClassEquip, equipSlotOf, itemKind, sellPrice, type EquipSlotKind } from './items.js';

/**
 * "슬롯 비어 있음"을 나타내는 내부 값. 아이템ID 0(단검)이 실제로 존재하는 데다 마스터 데이터는
 * "무기 없음"을 표현하지 않는다(전원이 뭔가는 들고 있다) — 그래서 0을 "없음"으로 쓰면 단검을 장비한
 * 사람과 혼동된다. inventory.ts 안에서는 항상 -1을 쓰고, 경계(effectiveEquip 진입 지점)에서만
 * 마스터의 "없음" 표기(방어구 255)를 -1로 바꾼다. 단, state.applyPersonEquip(기존 0x3e 핸들러)가 같은
 * state.personEquip 맵에 쓸 때는 그쪽 고유 규약(0 = 미장착)을 그대로 쓰므로, 0x3e가 손댄 적 있는
 * 장수의 override를 이 모듈이 읽으면 0을 만날 수 있다 — 그 경우 "단검(0)을 정말 들고 있는지 미장착인지"
 * 구분할 수 없는 건 원작 데이터 자체의 한계로 보고 넘어간다[추정/단순화].
 */
const NONE = -1;

/**
 * 장수의 "현재 장비"를 마스터 기본 장비(무기·방어구, 장수 레코드 0x1D/0x1E) + 런타임 override
 * (state.personEquip, 이 모듈 또는 PERSON_EQUIP 0x3e가 채움)로 합친다. override가 아예 없으면
 * 마스터 기본값(방어구 255=없음은 NONE으로 바꾼다), 있으면 그 값을 그대로 쓴다.
 */
export function effectiveEquip(state: GameState, personId: number): PersonEquip {
  return state.currentEquip(personId);
}

/**
 * override 맵에 "완전한" 장비 상태를 쓴다(state.applyPersonEquip의 0x3e 전용 부분 갱신 규약 — 0은
 * "그대로", 1은 "해제" — 은 일부러 쓰지 않는다. 매번 effectiveEquip로 먼저 전체를 읽은 뒤 patch만
 * 바꿔 통째로 저장하면, 한 번도 안 건드린 슬롯이 "0(없음)"으로 굳어버리는 일이 없다 — 마스터 기본
 * 무기/방어구를 가진 장수의 다른 슬롯을 구입 화면에서 먼저 건드려도 안전하다).
 */
function setEquip(state: GameState, personId: number, patch: Partial<PersonEquip>): void {
  state.personEquip.set(personId, { ...effectiveEquip(state, personId), ...patch });
}

export interface ShopResult {
  ok: boolean;
  reason?: string;
  /** 매각의 덤(`0x40d989`)으로 받은 아이템. */
  gift?: number;
}

const ok: ShopResult = { ok: true };
function fail(reason: string): ShopResult {
  return { ok: false, reason };
}

/** 사본 정렬: 레벨 높은 것부터, 같은 레벨이면 경험치 많은 것부터. */
const byLevelExp = (a: StoredEquipCopy, b: StoredEquipCopy): number => b.level - a.level || b.exp - a.exp;

/** 창고 장비 사본 목록을 개수에 맞춰 정리한다(개수보다 많으면 낮은 레벨부터 버린다). */
function trimLevels(state: GameState, itemId: number): void {
  const n = state.itemBag.get(itemId) ?? 0;
  const lv = state.itemLevels.get(itemId);
  if (!lv) return;
  lv.sort(byLevelExp);
  if (lv.length > n) lv.length = n;
  if (lv.length === 0) state.itemLevels.delete(itemId);
}

/**
 * 창고의 이 아이템 사본들의 {레벨, 경험치}(레벨 높은 것부터, 개수만큼). itemLevels 에 없는 사본은 Lv1·Exp0.
 * 원작 창고 칸은 아이템마다 레벨(+0x14)·경험치(+0x15)를 함께 둔다(`0x40dc0a`, 목록 `0x468749` 가 `0x474cd0`·`0x474cf0` 로 읽음).
 */
export function bagCopies(state: GameState, itemId: number): StoredEquipCopy[] {
  const n = state.itemBag.get(itemId) ?? 0;
  const out = (state.itemLevels.get(itemId) ?? []).map((c) => ({ level: c.level, exp: c.exp })).sort(byLevelExp).slice(0, n);
  while (out.length < n) out.push({ level: 1, exp: 0 });
  return out;
}

/** bagCopies 의 레벨만(높은 것부터, 개수만큼). 무기·방어구가 아니면 레벨 개념이 없어 전부 1. */
export function bagLevels(state: GameState, itemId: number): number[] {
  return bagCopies(state, itemId).map((c) => c.level);
}

/**
 * 창고에 아이템을 더한다(ITEM_GET 0x3d·BATTLE_REWARD 0x59·구입·장비 해제가 쓴다). Lv1·Exp0 이 아니면 그 레벨·경험치도
 * 기억한다 — 원작 Storage_Add(`0x40dc0a`, 인자 = 아이템·레벨·경험치)가 빈 칸에 셋을 함께 쓴다.
 */
export function grantItem(state: GameState, itemId: number, qty = 1, level = 1, exp = 0): void {
  if (qty <= 0) return;
  const cur = state.itemBag.get(itemId) ?? 0;
  const item = state.items[itemId];
  if (item && itemKind(item) === 'consumable') {
    // 소모품 넣기(`0x40deb3`): 99개면(`0x40df41`) 넣지 않고 그 자리에서 매각가(레벨 0, `0x40cc2c`)만큼 금으로(999999 상한, `0x40e05b`).
    // 비매품 가격 255 는 65535 로 계산된다(`0x40cc5e`). 문구 없이 조용히 바뀐다.
    const room = Math.max(0, Math.min(qty, MAX_TOOL_COUNT - cur));
    if (room > 0) state.itemBag.set(itemId, cur + room);
    if (qty > room) state.gold = Math.min(999999, state.gold + (sellPrice(item, 0) ?? 0xffff) * (qty - room));
    return;
  }
  state.itemBag.set(itemId, cur + qty);
  if (level > 1 || exp > 0) {
    const lv = state.itemLevels.get(itemId) ?? [];
    for (let i = 0; i < qty; i++) lv.push({ level, exp });
    state.itemLevels.set(itemId, lv);
  }
}

/**
 * 창고에서 아이템을 뺀다(level 을 주면 그 레벨 사본을, exp 도 주면 그 레벨·경험치 사본을). 보유 수보다 많이 빼려 하면 false.
 * 뺀 사본의 {레벨, 경험치}를 돌려준다(기억해 둔 사본이 아니면 Lv1·Exp0 — 레벨을 주었으면 그 레벨).
 */
function takeItem(state: GameState, itemId: number, qty = 1, level?: number, exp?: number): StoredEquipCopy | null {
  const cur = state.itemBag.get(itemId) ?? 0;
  if (cur < qty) return null;
  let taken: StoredEquipCopy = { level: level ?? 1, exp: 0 };
  const lv = state.itemLevels.get(itemId);
  if (lv && level !== undefined) {
    lv.sort(byLevelExp);
    // exp 를 주면 레벨·경험치가 같은 사본, 아니면 그 레벨 중 경험치가 많은 사본. 못 찾으면 목록에 없는 Lv1·Exp0 사본.
    const i = exp !== undefined ? lv.findIndex((c) => c.level === level && c.exp === exp) : lv.findIndex((c) => c.level === level);
    if (i >= 0) taken = lv.splice(i, 1)[0]!;
  }
  if (cur === qty) state.itemBag.delete(itemId);
  else state.itemBag.set(itemId, cur - qty);
  trimLevels(state, itemId);
  return taken;
}

export function bagCount(state: GameState, itemId: number): number {
  return state.itemBag.get(itemId) ?? 0;
}

/** 소모품 한 종류의 최대 보유 수(구입/매각 수치 입력 "( 1 - 99 )", 대화상자 320) [확인: 대화상자 문구]. */
export const MAX_TOOL_COUNT = 99;
/** 창고(장비) 칸 수: 200칸(`0x468775` 등 0xc8 루프) [확인]. 꽉 차면 "창고가 꽉 차 있습니다." */
export const MAX_EQUIP_SLOTS = 200;

/** 창고 장비(무기·방어구·보조구) 사본 수 합계. */
export function equipSlotsUsed(state: GameState): number {
  let n = 0;
  for (const [id, c] of state.itemBag) {
    const it = state.items[id];
    if (it && itemKind(it) !== 'consumable') n += c;
  }
  return n;
}

/** 이 아이템 하나를 넣을 빈 칸이 없는가(`0x40dc0a` — 소모품은 칸을 쓰지 않는다). */
export function storageFullFor(state: GameState, itemId: number): boolean {
  const item = state.items[itemId];
  return !!item && itemKind(item) !== 'consumable' && equipSlotsUsed(state) >= MAX_EQUIP_SLOTS;
}

/**
 * 구입(대화상자 327, 프로시저 `0x463cf8` mode 0): 지금 장의 상점 재고(town/shop.ts)에 있어야 하고, 금이 가격×100×개수
 * 이상이어야 한다. 소모품은 99개, 장비는 창고 200칸 상한. 상점 표가 로드되지 않았으면(테스트 등) 재고 검사는 건너뛴다.
 */
export function buyItem(state: GameState, itemId: number, qty = 1): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  const price = buyPrice(item);
  if (price === null) return fail('비매품');
  if (state.shops.length > 0 && !inStock(state.shops, state.scenarioN, itemId)) return fail('이 상점에 없는 물건');
  if (qty <= 0) return fail('수량');
  if (state.gold < price * qty) return fail('금이 부족합니다');
  if (itemKind(item) === 'consumable') {
    if (bagCount(state, itemId) + qty > MAX_TOOL_COUNT) return fail('더 이상 가질 수 없습니다');
  } else if (equipSlotsUsed(state) + qty > MAX_EQUIP_SLOTS) {
    return fail('창고가 꽉 차 있습니다.');
  }
  state.gold -= price * qty;
  grantItem(state, itemId, qty, 1);
  return ok;
}

/** 이 장비를 끼우면 빼낸 장비가 들어갈 창고 칸이 없는가(`0x46a4ef`~`0x46a55e`: 그 칸에 낀 것이 있고 창고 200칸이 찼을 때). */
export function swapStorageFull(state: GameState, personId: number, itemId: number): boolean {
  const item = state.items[itemId];
  const slot = item ? equipSlotOf(item) : null;
  return !!slot && equippedIn(state, personId, slot) !== NONE && equipSlotsUsed(state) >= MAX_EQUIP_SLOTS;
}

/**
 * 구입 창의 무기·방어구·보조구 구입(`0x46a821`): 값을 치르고(`0x46a498`) 고른 장수에게 바로 끼운다(`0x46ad6b`) — 새 물건은 레벨 1·경험치 0 이고
 * 창고를 거치지 않는다. 끼고 있던 것은 그 레벨·경험치 그대로 창고로 간다(`0x40dc0a`). 구입은 보물 기록을 남기지 않는다(기록하는 곳은
 * `0x416ac8`·`0x41906f`·`0x408399` 뿐이고 고유 장비는 비매품이다).
 */
export function buyAndEquip(state: GameState, personId: number, itemId: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  const slot = equipSlotOf(item);
  if (!slot) return fail('장비할 수 없는 아이템(소모품)');
  if (!state.persons[personId]) return fail('없는 장수');
  const price = buyPrice(item);
  if (price === null) return fail('비매품');
  if (state.shops.length > 0 && !inStock(state.shops, state.scenarioN, itemId)) return fail('이 상점에 없는 물건');
  if (state.gold < price) return fail('금이 부족합니다');
  if (state.classes.length > 0 && !canPersonClassEquip(state.classes, personClassId(state, personId), item)) return fail('이 병과는 장비할 수 없습니다');
  if (swapStorageFull(state, personId, itemId)) return fail('창고가 꽉 차 있습니다.');
  state.gold = Math.max(0, state.gold - price);
  wear(state, personId, slot, itemId, 1, 0);
  return ok;
}

/** 매각(대화상자 329, `0x463cf8` mode 1): 보유해야 하고 비매품은 불가. 무기·방어구는 그 사본의 레벨로 값을 매긴다. */
export function sellItem(state: GameState, itemId: number, qty = 1, level = 1, exp?: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  const kind = itemKind(item);
  const lv = kind === 'weapon' || kind === 'armor' ? level : 0;
  const price = sellPrice(item, lv);
  if (price === null) return fail('비매품');
  if (!takeItem(state, itemId, qty, level, exp)) return fail('보유하지 않은 아이템');
  return payForSale(state, itemId, price * qty, lv);
}

/** 아직 창고에 넣지 않은 장비(창고가 가득 찼을 때 새로 얻은 것, 창 329 의 칸 번호 200)를 바로 판다. 값은 창고 매각과 같고 덤은 없다(`0x46d1f3`: 칸 번호 ≥ 200 이면 건너뜀). */
export function sellUnstored(state: GameState, itemId: number, level: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  const kind = itemKind(item);
  const lv = kind === 'weapon' || kind === 'armor' ? level : 0;
  const price = sellPrice(item, lv);
  return price === null ? fail('비매품') : payForSale(state, itemId, price, 0);
}

function payForSale(state: GameState, itemId: number, gold: number, lv: number): ShopResult {
  state.gold = Math.min(999999, state.gold + gold);
  const gift = sellGift(state.items[itemId]!, lv);
  if (gift === null || !state.items[gift]) return ok;
  grantItem(state, gift, 1);
  return { ok: true, gift };
}

/** 장수의 현재 병과 번호(인수 클래스 업·합류 단계 반영 → 마스터 병과). */
export function personClassId(state: GameState, personId: number): number {
  return state.personProgress.get(personId)?.classId ?? state.persons[personId]?.classId ?? 0;
}

/**
 * 장비(대화상자 328, `0x463c90`): 창고에서 꺼내 장수에게 장착한다. 기존에 그 슬롯에 있던 아이템은 그 레벨·경험치 그대로
 * 창고로 돌아간다. 장비 가능 여부는 Person_CanEquip(`0x407cf7`, items.ts canPersonClassEquip). level(·exp) 을 주면 그
 * 사본을, 아니면 가장 높은 레벨 사본을 꺼낸다. 창고 칸의 경험치도 장수 장비로 옮긴다(목록 줄 `0x468749` = {아이템, 칸,
 * 레벨, 경험치}, 장비 줄 `0x46db3d`~`0x46db7c` 가 넷을 그대로 옮김).
 */
export function equipItem(state: GameState, personId: number, itemId: number, level?: number, exp?: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  const slot = equipSlotOf(item);
  if (!slot) return fail('장비할 수 없는 아이템(소모품)');
  const person = state.persons[personId];
  if (!person) return fail('없는 장수');
  if (state.classes.length > 0 && !canPersonClassEquip(state.classes, personClassId(state, personId), item)) return fail('이 병과는 장비할 수 없습니다');
  if (bagCount(state, itemId) <= 0) return fail('보유하지 않은 아이템');
  const best = bagCopies(state, itemId)[0];
  const lv = slot === 'aux' ? 1 : (level ?? best?.level ?? 1);
  const wantExp = slot === 'aux' ? undefined : level === undefined ? best?.exp : exp;
  const taken = takeItem(state, itemId, 1, lv, wantExp);
  if (!taken) return fail('보유하지 않은 아이템');
  wear(state, personId, slot, itemId, lv, taken.exp);
  return ok;
}

function equippedIn(state: GameState, personId: number, slot: EquipSlotKind): number {
  const cur = effectiveEquip(state, personId);
  return slot === 'weapon' ? cur.weaponId : slot === 'armor' ? cur.armorId : cur.accessoryId;
}

/** 칸에 끼우고 있던 것은 창고로 보낸다(`0x46ad6b`). */
function wear(state: GameState, personId: number, slot: EquipSlotKind, itemId: number, level: number, exp: number): void {
  const cur = effectiveEquip(state, personId);
  if (slot === 'weapon') {
    if (cur.weaponId !== NONE) grantItem(state, cur.weaponId, 1, cur.weaponLevel, cur.weaponExp ?? 0);
    setEquip(state, personId, { weaponId: itemId, weaponLevel: level, weaponExp: exp });
  } else if (slot === 'armor') {
    if (cur.armorId !== NONE) grantItem(state, cur.armorId, 1, cur.armorLevel, cur.armorExp ?? 0);
    setEquip(state, personId, { armorId: itemId, armorLevel: level, armorExp: exp });
  } else {
    if (cur.accessoryId !== NONE) grantItem(state, cur.accessoryId, 1);
    setEquip(state, personId, { accessoryId: itemId });
  }
}

/** 해제: 슬롯을 비우고 아이템을 그 레벨·경험치 그대로 창고로 되돌린다(`0x46a414` → Storage_Add `0x40dc0a`(아이템, 레벨, 경험치)). */
export function unequipItem(state: GameState, personId: number, slot: EquipSlotKind): ShopResult {
  const cur = effectiveEquip(state, personId);
  const curId = slot === 'weapon' ? cur.weaponId : slot === 'armor' ? cur.armorId : cur.accessoryId;
  if (curId === NONE) return fail('장비하지 않음');
  const curItem = state.items[curId];
  if (curItem && itemKind(curItem) !== 'consumable' && equipSlotsUsed(state) >= MAX_EQUIP_SLOTS) return fail('창고가 꽉 차 있습니다.');
  if (slot === 'weapon') grantItem(state, curId, 1, cur.weaponLevel, cur.weaponExp ?? 0);
  else if (slot === 'armor') grantItem(state, curId, 1, cur.armorLevel, cur.armorExp ?? 0);
  else grantItem(state, curId, 1);
  if (slot === 'weapon') setEquip(state, personId, { weaponId: NONE, weaponLevel: 0, weaponExp: 0 });
  else if (slot === 'armor') setEquip(state, personId, { armorId: NONE, armorLevel: 0, armorExp: 0 });
  else setEquip(state, personId, { accessoryId: NONE });
  return ok;
}
