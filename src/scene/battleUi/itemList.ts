// 전투 「도구」 목록 줄(D-B8, 순수).
// 영상 S_01 377s [확인]: 머리 줄 없는 창(약 270×139 px), 리스트 뷰 열 「이름」(약 101 px, ItemIcon.dll 16×16 아이콘 + 이름)·
// 「효능」(약 120 px, 가운데)·「재고」(약 35 px, 오른쪽) — 「회복의 콩 | HP회복 | 7」. 효능 글자 = 효능 표 0x495fa8(town/shop.ts).
import type { Item } from '../../data/master.js';
import { itemEfficacyName } from '../../town/shop.js';
import type { TableColumn, TableRow } from './menus.js';
import type { Texture } from 'pixi.js';

export const BATTLE_ITEM_WIN_W = 270;
export const BATTLE_ITEM_COLUMNS: TableColumn[] = [
  { title: '이름', width: 101 },
  { title: '효능', width: 120, align: 'center' },
  { title: '재고', width: 35, align: 'right' },
];

export function battleItemRows(
  list: readonly { itemId: number; count: number }[],
  items: readonly Item[],
  icons: readonly (Texture | null)[],
  onPick: (itemId: number) => () => void,
): TableRow[] {
  return list.map((e, i) => {
    const item = items[e.itemId];
    return {
      cells: [item?.name ?? '', item ? itemEfficacyName(item) : '', String(e.count)],
      icon: icons[i] ?? null,
      onClick: onPick(e.itemId),
    };
  });
}
