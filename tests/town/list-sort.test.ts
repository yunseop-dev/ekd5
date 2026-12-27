// 목록 머리 클릭 정렬(`0x466df3`·`0x46737d`·`0x469171`)과 책략 창 MP 막대 미리보기(`0x46835c`).
import { Container, type Graphics } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMaster } from '../../src/data/master.js';
import { buildTableWindow, mpBarWidths } from '../../src/scene/battleUi/menus.js';
import { INITIAL_SORT, compareItems, compareTactics, sortByColumn, type SortedColumn } from '../../src/town/listSort.js';
import { shopListView } from '../../src/scene/town/shopWidgets.js';
import { listView } from '../../src/scene/town/winKit.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const T = [
  { id: 0, effectType: 3, mpCost: 6 },
  { id: 5, effectType: 0, mpCost: 6 },
  { id: 9, effectType: 1, mpCost: 2 },
];

describe('목록 머리 클릭 정렬', () => {
  it('다른 열 = 바로, 같은 열을 다시 = 거꾸로, 그다음은 다시 바로. 창을 연 뒤 첫 「책략명」 클릭은 거꾸로다', () => {
    let rows = T;
    let sorted: SortedColumn = INITIAL_SORT;
    const click = (c: number): number[] => {
      const r = sortByColumn(rows, sorted, c, (a, b) => compareTactics(c, a, b));
      rows = r.rows;
      sorted = r.sorted;
      return rows.map((t) => t.id);
    };
    expect(click(0)).toEqual([9, 5, 0]);
    expect(click(0)).toEqual([0, 5, 9]);
    expect(click(1)).toEqual([5, 9, 0]);
    expect(click(2)).toEqual([9, 5, 0]); // 같은 MP 는 지금 순서 그대로
    expect(click(2)).toEqual([5, 0, 9]);
    expect(click(2)).toEqual([9, 5, 0]);
  });

  it('책략 창은 머리를 눌러 정렬할 수 있고, 고를 수 있는 줄에만 MP 미리보기가 있다', () => {
    const clicked: number[] = [];
    const cols = [{ title: '책략명', width: 70 }, { title: '효과', width: 86 }, { title: 'MP', width: 32 }];
    const win = buildTableWindow({ stone: null, marble: null, cmdIcon: () => null }, 197, cols, [{ cells: ['선풍', '', '6'], onClick: () => undefined, previewCost: 6 }], () => undefined, { name: '조조', mp: 33, maxMp: 33 }, (c) => clicked.push(c));
    const heads = win.children.filter((c) => c.labelText?.startsWith('['));
    expect(heads.map((c) => [c.labelText, c.x, c.menuW])).toEqual([['[책략명]', 5, 70], ['[효과]', 75, 86], ['[MP]', 161, 32]]);
    for (const h of heads) h.onClick!();
    expect(clicked).toEqual([0, 1, 2]);
    const bg = win.children[0]!;
    const fill = bg.children.find((c) => c.constructor.name.endsWith('Container') && c.children.length > 0)!;
    expect(fill.children).toHaveLength(1);
    const row = win.children.find((c) => c.labelText === '선풍')!;
    row.onHover!(true);
    expect(fill.children).toHaveLength(2); // 지금 MP 무늬 + 남는 MP 무늬
    row.onHover!(false);
    expect(fill.children).toHaveLength(1);
  });

  it('MP 막대: 지금 MP 와 쓴 뒤 남을 MP 의 너비(정수 나눗셈)', () => {
    expect(mpBarWidths(33, 33, 0, 84)).toEqual({ now: 84, left: 84 });
    expect(mpBarWidths(33, 33, 6, 84)).toEqual({ now: 84, left: 68 });
    expect(mpBarWidths(10, 40, 10, 84)).toEqual({ now: 21, left: 0 });
    expect(mpBarWidths(0, 0, 5, 84)).toEqual({ now: 0, left: 0 });
  });
});

describe('마을 목록(구입 = shopListView, 매각·장비 창고 = listView)', () => {
  it('머리를 누르면 줄이 정렬되고, 고른 줄은 그 줄을 따라가며, 다시 채워도 정렬이 유지된다', () => {
    for (const make of [listView<number>, shopListView<number>]) {
      const cols = [{ title: '이름', width: 60 }, { title: '값', width: 40 }];
      const list = make(new Container(), 0, 0, 200, 150, cols, { compare: (c, a, b) => (c === 0 ? a - b : b - a) });
      const row = (n: number) => ({ cells: [String(n), String(n)], data: n });
      list.setRows([1, 2, 3].map(row));
      list.select(0);
      const heads: Graphics[] = [];
      const walk = (c: Container): void => {
        if (c.listenerCount('pointertap') > 0 && c.constructor.name.endsWith('Graphics')) heads.push(c as Graphics);
        for (const k of c.children) walk(k as Container);
      };
      walk(list.view);
      const head = heads.filter((h) => h.eventMode === 'static').sort((a, b) => a.getLocalBounds().x - b.getLocalBounds().x);
      const tap = (i: number): void => void head[i]!.emit('pointertap', { stopPropagation: () => undefined } as never);
      const at = (i: number): number | null => (list.select(i), list.selected());
      const value = head.findIndex((h) => h.getLocalBounds().x > 50 && h.getLocalBounds().width <= 42);
      tap(value);
      expect([list.selected(), list.selectedIndex()]).toEqual([1, 2]);
      expect([at(0), at(1), at(2)]).toEqual([3, 2, 1]);
      list.setRows([1, 2, 3, 4].map(row));
      expect([at(0), at(3)]).toEqual([4, 1]);
    }
  });
});

describe.skipIf(!hasDataDir)('아이템 목록 비교(`0x469171`)', () => {
  it('이름·속성·가격은 작은 값부터, Lv·효과·재고·장비는 큰 값부터', () => {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    const items = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)).items;
    const a = { itemId: 0, level: 1, stock: 1, equipOk: false };
    const b = { itemId: 87, level: 1, stock: 3, equipOk: true };
    expect(compareItems('name', items, a, b)).toBeLessThan(0);
    expect(compareItems('attr', items, a, b)).toBeLessThan(0);
    expect(compareItems('lv', items, a, b)).toBeLessThan(0); // 소모품은 −1
    expect(compareItems('lv', items, a, { ...a, level: 3 })).toBeGreaterThan(0);
    expect(compareItems('effect', items, a, { ...a, level: 3 })).toBeGreaterThan(0);
    expect(compareItems('stock', items, a, b)).toBeGreaterThan(0);
    expect(compareItems('equip', items, a, b)).toBeGreaterThan(0);
    expect(compareItems('price', items, a, b)).toBeGreaterThan(0); // 단검 500 > 콩 100
  });
});
