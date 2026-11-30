// 헤드리스 캠페인의 "마을 준비"(균형 조사, balance 브랜치) — 실제 플레이어가 출진 전에 하는 일을 흉내 낸다:
// 1. 창고에 있는 장비(전리품·ITEM_GET 으로 받은 고유 장비 등)를 더 나은 것이면 동료에게 장착한다(레벨 높은 동료부터).
// 2. 금으로 회복 도구(콩·쌀)를 사 둔다.
// 3. 출진 장수는 레벨이 높은 순으로 고른다(강제 출진·제외는 state.applySortieSelection 이 지킨다).
// 엔진 규칙은 town/inventory.ts(equipItem·buyItem)를 그대로 쓴다 — 여기서는 "무엇을 고를지"만 정한다.
import { itemPowerAtLevel } from '../../src/battle/items.js';
import type { Item } from '../../src/data/master.js';
import { buyItem, effectiveEquip, equipItem } from '../../src/town/inventory.js';
import { buyPrice, canPersonClassEquip, equipSlotOf } from '../../src/town/items.js';
import { inStock } from '../../src/town/shop.js';
import type { GameState } from '../../src/vm/state.js';

function classOf(state: GameState, personId: number): number {
  return state.personProgress.get(personId)?.classId ?? state.persons[personId]?.classId ?? 0;
}

/** 무기·방어구 가치: 그 레벨의 위력 + 고유 효과가 있으면 약간. 보조구는 위력(효과 값) 그대로. */
function equipValue(item: Item, level: number): number {
  const base = itemPowerAtLevel(item, level);
  const unique = (item.type & 1) === 1 && item.type < 18 && item.specialEffectCode !== 255 ? 8 : 0;
  return base + unique;
}

/** 창고 장비를 동료에게 나눠 끼운다(나아질 때만). */
export function autoEquipFromBag(state: GameState): void {
  const members = [...state.partyMembers].filter((id) => id <= 25).sort((a, b) => state.personLevel(b) - state.personLevel(a));
  for (let pass = 0; pass < 3; pass++) {
    for (const [itemId, n] of [...state.itemBag]) {
      if (n <= 0) continue;
      const item = state.items[itemId];
      if (!item) continue;
      const slot = equipSlotOf(item);
      if (!slot) continue;
      let bestId = -1;
      let bestGain = 0;
      for (const pid of members) {
        if (!canPersonClassEquip(state.classes, classOf(state, pid), item)) continue;
        const cur = effectiveEquip(state, pid);
        const curId = slot === 'weapon' ? cur.weaponId : slot === 'armor' ? cur.armorId : cur.accessoryId;
        const curLv = slot === 'weapon' ? cur.weaponLevel : slot === 'armor' ? cur.armorLevel : 1;
        const curItem = curId >= 0 ? state.items[curId] : undefined;
        const curVal = curItem ? equipValue(curItem, curLv) : 0;
        // 보조구는 비어 있는 사람에게만(효과 종류가 제각각이라 비교하지 않는다).
        if (slot === 'aux' && curItem) continue;
        const gain = equipValue(item, 1) - curVal;
        if (gain > bestGain) {
          bestGain = gain;
          bestId = pid;
        }
      }
      if (bestId >= 0) equipItem(state, bestId, itemId);
    }
  }
}

/** 지금 장의 상점에서 살 수 있고 금이 되는가(상점 표 미로드면 재고 검사 생략, inventory.buyItem 과 같은 규칙). */
function canBuy(state: GameState, id: number): boolean {
  const it = state.items[id];
  const price = it ? buyPrice(it) : null;
  if (price === null || price > state.gold) return false;
  return state.shops.length === 0 || inStock(state.shops, state.scenarioN, id);
}

/** 회복 도구를 산다(쌀 6개·콩 6개까지, 금이 되는 만큼). 일반 장비 등급 올리기도 금이 남으면 한다. */
export function buySupplies(state: GameState): void {
  const want: [number, number][] = [
    [88, 6], // 회복의 쌀
    [87, 6], // 회복의 콩
  ];
  for (const [id, n] of want) {
    while ((state.itemBag.get(id) ?? 0) < n && canBuy(state, id)) {
      if (!buyItem(state, id).ok) break;
    }
  }
  // 일반 무기·방어구: 동료의 현재 장비보다 위력이 큰 판매품을 금이 허락하는 만큼(레벨 높은 동료부터).
  const members = [...state.partyMembers].filter((id) => id <= 25).sort((a, b) => state.personLevel(b) - state.personLevel(a));
  for (const pid of members) {
    const classId = classOf(state, pid);
    if (!state.classes[classId]) continue;
    for (const slot of ['weapon', 'armor'] as const) {
      const cur = effectiveEquip(state, pid);
      const curId = slot === 'weapon' ? cur.weaponId : cur.armorId;
      const curLv = slot === 'weapon' ? cur.weaponLevel : cur.armorLevel;
      const curItem = curId >= 0 ? state.items[curId] : undefined;
      const curVal = curItem ? equipValue(curItem, curLv) : 0;
      let pick = -1;
      let pickVal = curVal;
      state.items.forEach((it, id) => {
        if (equipSlotOf(it) !== slot || !canBuy(state, id)) return;
        if (!canPersonClassEquip(state.classes, classId, it)) return;
        const v = equipValue(it, 1);
        if (v > pickVal + 10) {
          pickVal = v;
          pick = id;
        }
      });
      if (pick >= 0 && buyItem(state, pick).ok) equipItem(state, pid, pick);
    }
  }
}

/** 출진 선택: 레벨 높은 순. */
export function sortieByLevel(state: GameState): number[] {
  return [...state.partyMembers].sort((a, b) => state.personLevel(b) - state.personLevel(a));
}
