import { describe, expect, it, vi } from 'vitest';
import { Container, type FederatedPointerEvent } from 'pixi.js';
import { shopListView } from '../../src/scene/town/shopWidgets.js';
import { DOUBLE_CLICK_MS, NO_LIST_CLICK, listClick, listView, type ListView } from '../../src/scene/town/winKit.js';

describe('listClick', () => {
  it('선택 안 된 줄의 첫 클릭은 선택만 한다', () => {
    expect(listClick(NO_LIST_CLICK, -1, 2, 1000).activated).toBe(false);
  });

  it('선택 안 된 줄 더블클릭은 둘째 클릭에서 실행한다(간격 0ms 포함)', () => {
    const first = listClick(NO_LIST_CLICK, -1, 2, 1000);
    expect(listClick(first, 2, 2, 1000).activated).toBe(true);
    expect(listClick(first, 2, 2, 1120).activated).toBe(true);
  });

  it('선택된 줄을 한참 뒤에 다시 클릭해도 실행한다', () => {
    const first = listClick(NO_LIST_CLICK, -1, 2, 1000);
    expect(listClick(first, 2, 2, 1000 + 10 * DOUBLE_CLICK_MS).activated).toBe(true);
  });

  it('선택된 줄 더블클릭은 한 번만 실행한다', () => {
    const select = listClick(NO_LIST_CLICK, -1, 2, 0);
    const act = listClick(select, 2, 2, 2000);
    const second = listClick(act, 2, 2, 2100);
    expect([act.activated, second.activated]).toEqual([true, false]);
  });

  it('다른 줄로 옮기면 선택부터 다시 한다', () => {
    const first = listClick(NO_LIST_CLICK, -1, 2, 1000);
    expect(listClick(first, 2, 3, 1010).activated).toBe(false);
  });
});

/** 목록의 줄 컨테이너(누를 수 있는 손 모양 커서). */
function rowViews(view: Container): Container[] {
  const out: Container[] = [];
  const walk = (c: Container): void => {
    if (c.cursor === 'pointer') out.push(c);
    for (const child of c.children) walk(child as Container);
  };
  walk(view);
  return out;
}

const tap = (c: Container): void => void c.emit('pointertap', { stopPropagation: () => {} } as unknown as FederatedPointerEvent);

describe.each([
  ['listView', listView<number>],
  ['shopListView', shopListView<number>],
])('%s 더블클릭', (_name, make) => {
  const setup = () => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const list: ListView<number> = make(new Container(), 0, 0, 200, 120, [{ title: '이름', width: 100 }], { onSelect, onActivate });
    list.setRows([0, 1, 2].map((n) => ({ cells: [`줄${n}`], data: n })));
    return { list, onSelect, onActivate };
  };

  it('첫 클릭 뒤에도 줄 객체가 그대로여서 둘째 클릭을 바로 받는다', () => {
    const { list, onSelect, onActivate } = setup();
    const row = rowViews(list.view)[1]!;
    tap(row);
    expect(rowViews(list.view)[1]).toBe(row);
    expect(onActivate).not.toHaveBeenCalled();
    tap(row);
    expect(onSelect.mock.calls).toEqual([[1]]);
    expect(onActivate.mock.calls).toEqual([[1]]);
    expect(list.selected()).toBe(1);
  });

  it('선택된 줄을 더블클릭해도 한 번만 실행한다', () => {
    const { list, onActivate } = setup();
    list.select(2);
    const row = rowViews(list.view)[2]!;
    tap(row);
    expect(onActivate).not.toHaveBeenCalled();
    tap(row);
    tap(row);
    expect(onActivate).toHaveBeenCalledTimes(1);
  });
});
