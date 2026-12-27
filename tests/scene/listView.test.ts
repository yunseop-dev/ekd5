import { describe, expect, it, vi } from 'vitest';
import { Container, EventBoundary, FederatedContainer, type FederatedPointerEvent, Text, extensions } from 'pixi.js';
import { type MenuArt, buildTableWindow } from '../../src/scene/battleUi/menus.js';
import { shopListView } from '../../src/scene/town/shopWidgets.js';
import { DOUBLE_CLICK_MS, NO_LIST_CLICK, ROW_HOVER, listClick, listView, type ListView } from '../../src/scene/town/winKit.js';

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

describe('마우스를 올린 줄 강조(`0x466e64`)', () => {
  const build = () => {
    const cols = [{ title: '이름', width: 80 }, { title: 'MP', width: 30 }];
    const { children } = buildTableWindow({} as MenuArt, 131, cols, [{ cells: ['화계', '6'], onClick: () => undefined }, { cells: ['수계', '8'], onClick: null }], () => undefined, null);
    return children.filter((c) => c.onHover);
  };
  const look = (row: Container): { visible: boolean; colors: unknown[] } => ({
    visible: row.children[1]!.visible,
    colors: row.children.filter((c): c is Text => c instanceof Text).map((t) => t.style.fill),
  });

  it('전투 목록 창(머리 줄 없는 도구 창 포함): 올린 줄만 강조하고 벗어나면 되돌린다', () => {
    const [on, off] = build();
    expect(look(on!)).toEqual({ visible: false, colors: [0, 0] });
    on!.onHover!(true);
    expect(look(on!)).toEqual({ visible: true, colors: [ROW_HOVER.text, ROW_HOVER.text] });
    on!.onHover!(false);
    expect(look(on!)).toEqual({ visible: false, colors: [0, 0] });
    off!.onHover!(true); // 못 고르는 줄도 강조하되 회색 글자
    expect(look(off!)).toEqual({ visible: true, colors: [ROW_HOVER.disabledText, ROW_HOVER.disabledText] });
  });
});

describe.each([
  ['listView', listView<number>],
  ['shopListView', shopListView<number>],
] as const)('%s 머리 글자 위 클릭', (_n, make) => {
  it('글자가 가로채지 않고 머리 칸이 받아 정렬한다', () => {
    extensions.mixin(Container, FederatedContainer as never); // 화면 없는 환경에는 이벤트 판정이 붙지 않는다
    const textHit = vi.spyOn(Text.prototype, 'containsPoint').mockReturnValue(true); // 누른 점이 글자 위
    const root = new Container();
    root.eventMode = 'static';
    make(root, 0, 0, 200, 100, [{ title: '가', width: 80 }, { title: '나', width: 60 }] as never, { compare: (_c: number, a: number, b: number) => a - b });
    const hit = new EventBoundary(root).hitTest(100, 8);
    textHit.mockRestore();
    expect(hit.eventNames()).toContain('pointertap');
  });
});
