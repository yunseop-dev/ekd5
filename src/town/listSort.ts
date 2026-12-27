// 목록(SysListView32) 머리 클릭 정렬. 목록 클래스 공용 `0x466df3`(LVN_COLUMNCLICK → LVM_SORTITEMS, 비교 `0x46f031`)이라
// 책략 창(282)·도구 창(242)·구입·매각·장비 창고 일람이 모두 같은 규칙을 쓴다 [확인]. 열마다의 비교 함수만 목록 클래스별로 다르다
// (책략 `0x46737d`, 아이템 `0x469171`).
import { isUniqueType, itemPowerAtLevel } from '../battle/items.js';
import type { Item } from '../data/master.js';
import { itemKind, sellPrice } from './items.js';

/** 정렬 상태: 직전에 오름차순으로 정렬한 열(this+0x1c). null = 없음(−1). */
export type SortedColumn = number | null;

/** 목록을 채운 직후 상태: 0번 열(이름 = 번호 순)로 정렬돼 있다(`0x466cff(0, 0)`, 도구 창은 `0x469e93` 이 0 을 직접 쓴다). */
export const INITIAL_SORT: SortedColumn = 0;

/**
 * 머리 클릭 한 번(`0x466df3`): 직전과 같은 열이면 거꾸로(비교값 × −1) 정렬하고 상태를 지워 다음 클릭은 다시 바로, 다른 열이면 바로 정렬.
 * 그래서 창을 연 뒤 「이름」을 처음 누르면 거꾸로 된다. 같은 값끼리는 지금 순서를 지킨다.
 */
export function sortByColumn<T>(rows: readonly T[], prev: SortedColumn, column: number, compare: (a: T, b: T) => number): { rows: T[]; sorted: SortedColumn } {
  const reverse = prev === column;
  return { rows: [...rows].sort((a, b) => (reverse ? -compare(a, b) : compare(a, b))), sorted: reverse ? null : column };
}

/** 책략 창 비교(`0x46737d`): 0 책략명 = 책략 번호, 1 효과 = 효과 종류(실행 중 레코드 +0x0F), 2 MP = 기본 소비 MP(MP 절약 장비 반영 전). 모두 작은 값부터. */
export function compareTactics(column: number, a: { id: number; effectType: number; mpCost: number }, b: { id: number; effectType: number; mpCost: number }): number {
  if (column === 0) return a.id - b.id;
  if (column === 1) return a.effectType - b.effectType;
  return a.mpCost - b.mpCost;
}

export interface SortableItem {
  itemId: number;
  level?: number;
  exp?: number;
  /** 「장비」 칸 ○(+4). */
  equipOk?: boolean;
  /** 「재고」 = 창고 수. */
  stock?: number;
  /** 「총수」 = 창고 + 장비 중. */
  total?: number;
  /** 「소유자」 = 장비한 장수 번호. 창고에 있으면 −1. */
  owner?: number;
}

/**
 * 아이템 목록 비교(`0x469171`, 점프표 `0x46960e`) [확인]: 이름 = 번호, 속성·효능 = 종류 바이트(+0x11), 가격·판매가 = 작은 값부터.
 * 소유자 = 장수 번호 작은 것부터(창고 −1 이 맨 앞). Lv·Exp·효과·재고·총수·장비·특수효과 = **큰 값부터**(처음 누를 때). 보조구·소모품의 Lv·Exp 는 −1, 비매품 판매가는 0xffff 로 친다.
 */
export function compareItems(kind: string, items: readonly Item[], a: SortableItem, b: SortableItem): number {
  const ia = items[a.itemId]!;
  const ib = items[b.itemId]!;
  const equip = (i: Item): boolean => itemKind(i) === 'weapon' || itemKind(i) === 'armor';
  const eff = (i: Item, r: SortableItem): number => (equip(i) ? itemPowerAtLevel(i, r.level ?? 1) : i.power);
  switch (kind) {
    case 'name':
      return a.itemId - b.itemId;
    case 'lv':
      return (equip(ib) ? (b.level ?? 1) : -1) - (equip(ia) ? (a.level ?? 1) : -1);
    case 'exp':
      return (equip(ib) ? (b.exp ?? 0) : -1) - (equip(ia) ? (a.exp ?? 0) : -1);
    case 'attr':
    case 'efficacy':
      return ia.type - ib.type;
    case 'effect':
      return eff(ib, b) - eff(ia, a);
    case 'price':
      return ia.price - ib.price;
    case 'sell':
      return (sellPrice(ia, a.level ?? 1) ?? 0xffff) - (sellPrice(ib, b.level ?? 1) ?? 0xffff);
    case 'stock':
      return (b.stock ?? 0) - (a.stock ?? 0);
    case 'total':
      return (b.total ?? 0) - (a.total ?? 0);
    case 'equip':
      return Number(b.equipOk ?? false) - Number(a.equipOk ?? false);
    case 'special':
      return Number(isUniqueType(ib.type)) - Number(isUniqueType(ia.type));
    case 'owner':
      return (a.owner ?? -1) - (b.owner ?? -1);
    default:
      return 0;
  }
}

/**
 * 열 너비를 목록 폭에 맞춘다(`0x4660a3`): 합이 목록 폭과 다르면(`0x466135` je — 넓어도 줄인다) 둘째 열부터 폭에 비례해(MulDiv, 반올림) 나누고 나머지는 첫 열이 갖는다.
 */
export function stretchColumns<T extends { width: number }>(columns: readonly T[], client: number): T[] {
  const sum = columns.reduce((n, c) => n + c.width, 0);
  if (sum === client) return [...columns];
  const widths = columns.map((c) => Math.round((c.width * client) / sum));
  widths[0] = client - widths.slice(1).reduce((n, w) => n + w, 0);
  return columns.map((c, i) => ({ ...c, width: widths[i]! }));
}
