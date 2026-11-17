// 마을 구입/매각/장비 — 파티 공용 창고(state.itemBag) 모델. ekd5-scene-notes.md 9.8 참고.
// VM 상태(GameState)를 직접 변이하되, 규칙(가격·장비 가능 여부)은 items.ts의 순수 함수에 위임한다.
import type { GameState, PersonEquip } from '../vm/state.js';
import { canClassEquip, equipSlotOf, isTradable, sellPrice, type EquipSlotKind } from './items.js';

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
  const override = state.personEquip.get(personId);
  if (override) return override;
  const person = state.persons[personId];
  const armorId = person ? (person.armorId === 255 ? NONE : person.armorId) : NONE;
  return { weaponId: person?.weaponId ?? NONE, weaponLevel: 1, armorId, armorLevel: 1, accessoryId: NONE };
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
}

const ok: ShopResult = { ok: true };
function fail(reason: string): ShopResult {
  return { ok: false, reason };
}

/** 창고에 아이템을 더한다(ITEM_GET 0x3d·BATTLE_REWARD 0x59·구입이 쓴다). */
export function grantItem(state: GameState, itemId: number, qty = 1): void {
  if (qty <= 0) return;
  const cur = state.itemBag.get(itemId) ?? 0;
  state.itemBag.set(itemId, cur + qty);
}

/** 창고에서 아이템을 뺀다. 보유 수보다 많이 빼려 하면 false. */
function takeItem(state: GameState, itemId: number, qty = 1): boolean {
  const cur = state.itemBag.get(itemId) ?? 0;
  if (cur < qty) return false;
  if (cur === qty) state.itemBag.delete(itemId);
  else state.itemBag.set(itemId, cur - qty);
  return true;
}

export function bagCount(state: GameState, itemId: number): number {
  return state.itemBag.get(itemId) ?? 0;
}

/**
 * 구입(0x463cf8 mode=0): 비매품이 아니고 금이 충분하면 금을 깎고 창고에 넣는다.
 * 구입 목록 자체는 items.ts isTradable()로 정해진다 — 마을·장(章)별 재고 차이는 없다[확인, items.ts 주석].
 */
export function buyItem(state: GameState, itemId: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  if (!isTradable(item)) return fail('비매품');
  if (state.gold < item.price) return fail('금이 부족합니다');
  state.gold -= item.price;
  grantItem(state, itemId, 1);
  return ok;
}

/** 매각(0x463cf8 mode=1): 보유하고 있어야 하고, 비매품은 매각도 불가(items.ts sellPrice 주석). */
export function sellItem(state: GameState, itemId: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  if (!isTradable(item)) return fail('비매품');
  if (!takeItem(state, itemId, 1)) return fail('보유하지 않은 아이템');
  state.gold = Math.min(999999, state.gold + sellPrice(item));
  return ok;
}

/**
 * 장비(0x463c90): 창고에서 꺼내 장수에게 장착한다. 기존에 그 슬롯에 있던 아이템은 창고로 돌아간다
 * (레벨/경험치는 잃는다 — 단순화[추정], M1 범위 밖의 "슬롯별 레벨" 재구현 비용 대비 효과가 낮다).
 * 병과 제한은 canClassEquip(items.ts)로 검사한다(보조구는 제한 없음).
 */
export function equipItem(state: GameState, personId: number, itemId: number): ShopResult {
  const item = state.items[itemId];
  if (!item) return fail('없는 아이템');
  const slot = equipSlotOf(item);
  if (!slot) return fail('장비할 수 없는 아이템(소모품)');
  const person = state.persons[personId];
  if (!person) return fail('없는 장수');
  const cls = state.classes[person.classId];
  if (cls && !canClassEquip(cls, item)) return fail('이 병과는 장비할 수 없습니다');
  if (!takeItem(state, itemId, 1)) return fail('보유하지 않은 아이템');
  const cur = effectiveEquip(state, personId);
  if (slot === 'weapon') {
    if (cur.weaponId !== NONE) grantItem(state, cur.weaponId, 1);
    setEquip(state, personId, { weaponId: itemId, weaponLevel: 1 });
  } else if (slot === 'armor') {
    if (cur.armorId !== NONE) grantItem(state, cur.armorId, 1);
    setEquip(state, personId, { armorId: itemId, armorLevel: 1 });
  } else {
    if (cur.accessoryId !== NONE) grantItem(state, cur.accessoryId, 1);
    setEquip(state, personId, { accessoryId: itemId });
  }
  return ok;
}

/** 해제: 슬롯을 비우고 아이템을 창고로 되돌린다. */
export function unequipItem(state: GameState, personId: number, slot: EquipSlotKind): ShopResult {
  const cur = effectiveEquip(state, personId);
  const curId = slot === 'weapon' ? cur.weaponId : slot === 'armor' ? cur.armorId : cur.accessoryId;
  if (curId === NONE) return fail('장비하지 않음');
  grantItem(state, curId, 1);
  if (slot === 'weapon') setEquip(state, personId, { weaponId: NONE, weaponLevel: 0 });
  else if (slot === 'armor') setEquip(state, personId, { armorId: NONE, armorLevel: 0 });
  else setEquip(state, personId, { accessoryId: NONE });
  return ok;
}
