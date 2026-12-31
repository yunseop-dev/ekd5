// 구입(327)·매각(329)·장비(328) 대화상자의 목록 줄 만들기. 순수 함수(화면은 scene/town/shopScreen.ts·equipScreen.ts).
// 근거: 아이템 목록 클래스의 열 머리(`0x46851c`)·열 너비(`0x468e7b`)·칸 글자(`0x469736`)·목록 채우기(`0x468af9` 무기상,
// `0x468c53` 도구상, `0x468749`/`0x4688ac` 창고) — ekd5-scene-notes.md 9.10.
import type { GameState } from '../vm/state.js';
import { isUniqueType } from '../battle/items.js';
import type { Item } from '../data/master.js';
import { bagCopies, bagCount, personClassId } from './inventory.js';
import { buyPrice, canPersonClassEquip, itemKind, maxEquipLevel, sellPrice } from './items.js';
import { type SortableItem, compareItems } from './listSort.js';
import { rosterIds } from './personSheet.js';
import { itemAttrName, itemEffectText, itemEfficacyName, shopStock } from './shop.js';

/** 열 종류 13개(`0x46851c` 점프표 0x468715 순서) [확인]. */
export type ColumnKind = 'name' | 'lv' | 'exp' | 'attr' | 'efficacy' | 'effect' | 'price' | 'total' | 'equip' | 'sell' | 'special' | 'stock' | 'owner';

export interface ColumnDef {
  kind: ColumnKind;
  title: string;
  width: number;
  align: 'left' | 'right' | 'center';
}

/**
 * 열 정의. 너비 = 표본 문자열 폭(굴림체 9pt, 한글 12px·그 밖 6px) + 여백(`0x468e7b`) [확인]:
 * 이름 "도구명 글자수"+23, Lv "Lv"+12, Exp "MAX"+10, 속성 "속성"+12, 효능 "매턴 방어구Exp획득"+12, 나머지 2글자 제목+12,
 * 특수효과 "특수효과"+12, 소유자 "소유자"+12. 정렬은 LVCOLUMN.fmt([ebp-0x30]) 0 왼쪽·1 오른쪽·2 가운데.
 */
export const COLUMNS: Record<ColumnKind, ColumnDef> = {
  name: { kind: 'name', title: '이름', width: 101, align: 'left' },
  lv: { kind: 'lv', title: 'Lv', width: 24, align: 'right' },
  exp: { kind: 'exp', title: 'Exp', width: 28, align: 'right' },
  attr: { kind: 'attr', title: '속성', width: 36, align: 'center' },
  efficacy: { kind: 'efficacy', title: '효능', width: 120, align: 'center' },
  effect: { kind: 'effect', title: '효과', width: 36, align: 'right' },
  price: { kind: 'price', title: '가격', width: 36, align: 'right' },
  total: { kind: 'total', title: '총수', width: 36, align: 'right' },
  equip: { kind: 'equip', title: '장비', width: 36, align: 'center' },
  sell: { kind: 'sell', title: '판매가', width: 36, align: 'right' },
  special: { kind: 'special', title: '특수효과', width: 60, align: 'center' },
  stock: { kind: 'stock', title: '재고', width: 36, align: 'right' },
  owner: { kind: 'owner', title: '소유자', width: 48, align: 'center' },
};

/** 목록별 열 구성(`0x465cd1` 호출부) [확인]. */
export const LIST_COLUMNS = {
  /** 구입 — 무기상(`0x46a7cc`): 이름·속성·장비·효과·재고·총수·가격 */
  buyWeapons: ['name', 'attr', 'equip', 'effect', 'stock', 'total', 'price'],
  /** 구입 — 도구상(`0x46ab72`): 이름·효능·효과·재고·가격 */
  buyTools: ['name', 'efficacy', 'effect', 'stock', 'price'],
  /** 매각 — 무기(`0x46d3e6`): 이름·속성·Lv·Exp·효과·판매가 */
  sellWeapons: ['name', 'attr', 'lv', 'exp', 'effect', 'sell'],
  /** 매각 — 도구(`0x46d695`): 이름·효능·효과·재고·판매가 */
  sellTools: ['name', 'efficacy', 'effect', 'stock', 'sell'],
  /** 장비 — 창고 일람(`0x46dc9c`): 이름·속성·Lv·Exp·효과·장비 */
  equipBag: ['name', 'attr', 'lv', 'exp', 'effect', 'equip'],
  /** 소유 아이템 일람 — 무기(`0x469f0f`): 이름·소유자·속성·효과·Lv·Exp·특수효과 */
  ownedWeapons: ['name', 'owner', 'attr', 'effect', 'lv', 'exp', 'special'],
  /** 소유 아이템 일람 — 도구(`0x46a009`): 이름·재고·효능·효과 */
  ownedTools: ['name', 'stock', 'efficacy', 'effect'],
} as const satisfies Record<string, readonly ColumnKind[]>;

/** 못 고르는 줄의 짙은 빨강 칸(COLORREF 0x80, `0x469736`): 금이 모자란 「가격」, 「장비」 ×, 팔 수 없는 「판매가」 ---. */
export const DARK_RED = 0x800000;

/** 줄의 칸별 글자색(없으면 목록 기본색 — 못 고르는 줄은 줄 전체 회색, `0x466632`). */
export function itemRowColors(cols: readonly ColumnKind[], r: ItemRow): (number | undefined)[] {
  return cols.map((c, i) => (!r.enabled && (r.priceShort && c === 'price' ? true : (c === 'equip' && r.cells[i] === '×') || (c === 'sell' && r.cells[i] === '---')) ? DARK_RED : undefined));
}

export interface ItemRow {
  itemId: number;
  /** 무기·방어구 사본의 레벨(창고 목록). 상점 목록은 1. */
  level: number;
  /** 무기·방어구 사본의 경험치(창고 칸 +0x15, 창고 목록). 상점 목록·도구는 없음. */
  exp?: number;
  cells: string[];
  /** 소지금이 가격보다 적은가(구입 목록). */
  priceShort?: boolean;
  /** 이 줄을 고를 수 있는가(목록마다 `[+0x20]`: 구입 = 장비 가능 + 금, 매각 = 비매품 아님, 장비 = 장비 가능). false 면 회색·눌러도 무시. */
  enabled: boolean;
  /** 「장비」 칸이 있는 목록에서 고른 장수가 장비할 수 있는가(×면 false). */
  equipOk?: boolean;
  /** 창고가 가득 차 아직 넣지 못한 새 장비(매각 창 맨 윗줄). */
  unstored?: boolean;
}

/** 목록 머리 클릭 정렬의 비교 함수(listView·shopListView 의 compare). */
export function itemRowCompare(state: GameState, cols: readonly ColumnKind[]): (column: number, a: ItemRow, b: ItemRow) => number {
  const row = (r: ItemRow): SortableItem => {
    const stock = bagCount(state, r.itemId);
    return { itemId: r.itemId, level: r.level, exp: r.exp, equipOk: r.equipOk ?? r.enabled, owner: (r as Partial<OwnedRow>).owner, stock, total: stock + equippedCount(state, r.itemId) };
  };
  return (column, a, b) => compareItems(cols[column]!, state.items, row(a), row(b));
}

/** 파티 전체가 장비 중인 이 아이템 수(「총수」 = 창고 + 장비 중, `0x469642`). */
export function equippedCount(state: GameState, itemId: number): number {
  let n = 0;
  for (const pid of rosterIds(state)) {
    const e = state.currentEquip(pid);
    if (e.weaponId === itemId) n++;
    if (e.armorId === itemId) n++;
    if (e.accessoryId === itemId) n++;
  }
  return n;
}

function expText(state: GameState, itemId: number, level: number, exp: number): string {
  const item = state.items[itemId];
  if (!item) return '';
  const kind = itemKind(item);
  if (kind !== 'weapon' && kind !== 'armor') return '--';
  return level >= maxEquipLevel(item) ? 'MAX' : String(exp);
}

function cellsFor(state: GameState, cols: readonly ColumnKind[], itemId: number, level: number, extra: { equipOk?: boolean; price?: number | null; sell?: number | null; stock?: number; exp?: number; owner?: number }): string[] {
  const item = state.items[itemId]!;
  const kind = itemKind(item);
  return cols.map((c) => {
    switch (c) {
      case 'name':
        return item.name;
      case 'attr':
        return itemAttrName(item);
      case 'efficacy':
        return itemEfficacyName(item);
      case 'effect':
        return itemEffectText(item, level);
      case 'lv':
        return kind === 'weapon' || kind === 'armor' ? String(level) : '--';
      case 'exp':
        return expText(state, itemId, level, extra.exp ?? 0);
      case 'equip':
        return extra.equipOk ? '○' : '×';
      case 'stock':
        return String(extra.stock ?? bagCount(state, itemId));
      case 'total':
        return String(bagCount(state, itemId) + equippedCount(state, itemId));
      case 'price':
        return extra.price === null || extra.price === undefined ? '---' : String(extra.price);
      case 'sell':
        return extra.sell === null || extra.sell === undefined ? '---' : String(extra.sell);
      case 'special':
        return itemHasSpecial(item) ? '있음' : '없음';
      case 'owner':
        return extra.owner === undefined || extra.owner < 0 ? '창고' : state.personName(extra.owner);
      default:
        return '';
    }
  });
}

/** 「특수효과」 칸(`0x469d49`): 무기·방어구이면서 고유 아이템(Item_IsUnique `0x40cbf1`)이면 「있음」. 보조구는 「없음」. */
function itemHasSpecial(item: Item): boolean {
  const kind = itemKind(item);
  return (kind === 'weapon' || kind === 'armor') && isUniqueType(item.type);
}

/** 소유 아이템 일람의 한 줄. owner = 장비한 장수 번호, 창고면 −1. */
export interface OwnedRow extends ItemRow {
  owner: number;
}

/**
 * 소유 아이템 일람 — 무기 일람(`0x469efa`): 창고 장비를 아이템 번호 순으로 정렬(`0x466cff(0, 0)`)한 **다음** 장수 번호 순으로
 * 모든 장수의 무기, 방어구, 보조구를 차례로 뒤에 붙인다(`0x468d29` 를 갈래 0·1·2 로 세 번). 붙인 뒤에는 다시 정렬하지 않는다.
 */
export function ownedEquipRows(state: GameState): OwnedRow[] {
  const cols = LIST_COLUMNS.ownedWeapons;
  const row = (itemId: number, level: number, exp: number, owner: number): OwnedRow => ({
    itemId,
    level,
    exp,
    owner,
    cells: cellsFor(state, cols, itemId, level, { exp, owner }),
    enabled: true,
  });
  const out = bagEquipCopies(state).map((c) => row(c.itemId, c.level, c.exp, -1));
  const party = rosterIds(state).sort((a, b) => a - b);
  for (const slot of ['weapon', 'armor', 'aux'] as const) {
    for (const pid of party) {
      const e = state.currentEquip(pid);
      const [id, level, exp] = slot === 'weapon' ? [e.weaponId, e.weaponLevel, e.weaponExp ?? 0] : slot === 'armor' ? [e.armorId, e.armorLevel, e.armorExp ?? 0] : [e.accessoryId, 1, 0];
      if (id >= 0 && state.items[id]) out.push(row(id, level, exp, pid));
    }
  }
  return out;
}

/** 소유 아이템 일람 — 도구 일람(`0x469ff4`): 가진 소모품을 아이템 번호 순으로. */
export function ownedToolRows(state: GameState): ItemRow[] {
  const cols = LIST_COLUMNS.ownedTools;
  return [...state.itemBag.entries()]
    .filter(([id, n]) => n > 0 && state.items[id] && itemKind(state.items[id]!) === 'consumable')
    .sort((a, b) => a[0] - b[0])
    .map(([id]) => ({ itemId: id, level: 1, cells: cellsFor(state, cols, id, 1, {}), enabled: true }));
}

/**
 * 구입 목록(지금 장의 상점 표). tab 0 = 무기상, 1 = 도구상. personId 는 「장비」 칸(○/×)을 판정할 장수.
 * 고른 장수가 장비할 수 없거나(`0x469112`) 금이 모자라면(`0x46a864`·`0x46abf6`) 줄 전체가 회색이고 눌러도 살 수 없다. 모자란 가격과 × 는 짙은 빨강.
 */
export function buyRows(state: GameState, tab: 0 | 1, personId: number): ItemRow[] {
  const stock = shopStock(state.shops, state.scenarioN);
  const ids = tab === 0 ? stock.weapons : stock.tools;
  const cols = tab === 0 ? LIST_COLUMNS.buyWeapons : LIST_COLUMNS.buyTools;
  const classId = personClassId(state, personId);
  return ids
    .filter((id) => state.items[id])
    .map((id) => {
      const item = state.items[id]!;
      const price = buyPrice(item);
      // 도구상 탭은 장수 칸이 꺼져 있어(D-S6) 장수별 판정을 하지 않는다.
      const equipOk = tab === 0 && state.classes.length > 0 ? canPersonClassEquip(state.classes, classId, item) : true;
      const cells = cellsFor(state, cols, id, 1, { equipOk, price });
      const affordable = price !== null && state.gold >= price;
      return { itemId: id, level: 1, cells, priceShort: !affordable, enabled: affordable && equipOk, equipOk };
    });
}

/** 창고의 장비 사본들을 줄로 펼친다(무기·방어구·보조구). 레벨 높은 것부터, 아이템 번호 순. */
function bagEquipCopies(state: GameState): { itemId: number; level: number; exp: number }[] {
  const out: { itemId: number; level: number; exp: number }[] = [];
  const ids = [...state.itemBag.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const item = state.items[id];
    if (!item || itemKind(item) === 'consumable') continue;
    for (const c of bagCopies(state, id)) out.push({ itemId: id, level: c.level, exp: c.exp });
  }
  return out;
}

/** 매각 목록. tab 0 = 무기(장비 사본마다 한 줄), 1 = 도구(종류마다 한 줄 + 재고). 비매품은 「---」, 매각 불가. */
export function sellRows(state: GameState, tab: 0 | 1): ItemRow[] {
  if (tab === 0) {
    const cols = LIST_COLUMNS.sellWeapons;
    return bagEquipCopies(state).map(({ itemId, level, exp }) => {
      const sell = sellPrice(state.items[itemId]!, hasLevel(state, itemId) ? level : 0);
      return { itemId, level, exp, cells: cellsFor(state, cols, itemId, level, { sell, exp }), enabled: sell !== null };
    });
  }
  const cols = LIST_COLUMNS.sellTools;
  return [...state.itemBag.entries()]
    .filter(([id, n]) => n > 0 && state.items[id] && itemKind(state.items[id]!) === 'consumable')
    .sort((a, b) => a[0] - b[0])
    .map(([id]) => {
      const sell = sellPrice(state.items[id]!, 0);
      return { itemId: id, level: 1, cells: cellsFor(state, cols, id, 1, { sell }), enabled: sell !== null };
    });
}

function hasLevel(state: GameState, itemId: number): boolean {
  const kind = itemKind(state.items[itemId]!);
  return kind === 'weapon' || kind === 'armor';
}

/** 창고가 가득 찼을 때의 매각 창(`0x471263`): 아직 넣지 못한 새 장비 한 줄. 목록 맨 위에 놓인다. */
export function unstoredSellRow(state: GameState, copy: { itemId: number; level: number; exp: number }): ItemRow {
  const { itemId, level, exp } = copy;
  const sell = sellPrice(state.items[itemId]!, hasLevel(state, itemId) ? level : 0);
  return { itemId, level, exp, cells: cellsFor(state, LIST_COLUMNS.sellWeapons, itemId, level, { sell, exp }), enabled: sell !== null, unstored: true };
}

/** 장비 화면의 창고 일람(무기·방어구·보조구 사본). 「장비」 칸 = 이 장수가 장비할 수 있는가(○/×). */
export function equipBagRows(state: GameState, personId: number): ItemRow[] {
  const cols = LIST_COLUMNS.equipBag;
  const classId = personClassId(state, personId);
  return bagEquipCopies(state).map(({ itemId, level, exp }) => {
    const item = state.items[itemId]!;
    const equipOk = state.classes.length > 0 ? canPersonClassEquip(state.classes, classId, item) : true;
    return { itemId, level, exp, cells: cellsFor(state, cols, itemId, level, { equipOk, exp }), enabled: equipOk };
  });
}

/**
 * 다시 만든 줄을 지금 화면의 차례대로 놓는다. 원작은 목록을 다시 채우지 않고 줄 하나를 빼거나 끼우므로 머리로 정렬한 차례가 남고 새 줄만 맨 끝에
 * 붙는다(`0x465d59`·`0x465dd0`).
 */
export function keepRowOrder(shown: readonly Pick<ItemRow, 'itemId' | 'level' | 'exp' | 'unstored'>[], next: readonly ItemRow[]): ItemRow[] {
  const rest = [...next];
  const out: ItemRow[] = [];
  for (const s of shown) {
    const i = rest.findIndex((r) => r.itemId === s.itemId && r.level === s.level && (r.exp ?? 0) === (s.exp ?? 0) && !!r.unstored === !!s.unstored);
    if (i >= 0) out.push(...rest.splice(i, 1));
  }
  return [...out, ...rest];
}
