import { describe, expect, it, vi } from 'vitest';
import { Container, EventBoundary, FederatedContainer, type FederatedPointerEvent, Text, extensions } from 'pixi.js';
import { type MenuArt, buildTableWindow } from '../../src/scene/battleUi/menus.js';
import { ROW_HOVER, listView, setRowPattern, type ListView } from '../../src/scene/town/winKit.js';

/** 목록 바닥에서 커서를 줄 index(0부터, 보이는 줄)에 두고 이벤트를 보낸다. */
function fire(list: ListView<number>, type: string, index: number, button = 0): void {
  const body = list.view.children.find((c) => c.label === 'list-body')! as Container;
  const p = body.toGlobal({ x: 10, y: index * 17 + 5 });
  body.emit(type as 'pointertap', { stopPropagation: () => {}, global: p, button } as unknown as FederatedPointerEvent);
}

describe('listView: 마우스를 올리면 선택, 한 번 누르면 실행(`0x466e64`·`0x46728d`)', () => {
  const setup = (withActivate = true) => {
    const onSelect = vi.fn();
    const onActivate = vi.fn();
    const onInfo = vi.fn();
    const list = listView<number>(new Container(), 0, 0, 200, 120, [{ title: '이름', width: 100 }], { onSelect, onInfo, ...(withActivate ? { onActivate } : {}) });
    list.setRows([0, 1, 2].map((n) => ({ cells: [`줄${n}`], enabled: n !== 2, data: n })));
    return { list, onSelect, onActivate, onInfo };
  };

  it('올린 줄이 선택되고 벗어나면 풀린다', () => {
    const { list, onSelect } = setup();
    fire(list, 'pointermove', 1);
    expect(list.selected()).toBe(1);
    fire(list, 'pointermove', 1);
    fire(list, 'pointermove', 4); // 빈 자리
    expect(list.selected()).toBe(null);
    fire(list, 'pointermove', 0);
    fire(list, 'pointerout', 0);
    expect(onSelect.mock.calls).toEqual([[1], [null], [0], [null]]);
  });

  it('왼쪽 단추 한 번으로 실행하고, 못 고르는 줄은 아무 일도 없다', () => {
    const { list, onActivate, onInfo } = setup();
    fire(list, 'pointertap', 1);
    expect(onActivate.mock.calls).toEqual([[1]]);
    fire(list, 'pointertap', 2);
    expect(onActivate).toHaveBeenCalledTimes(1);
    expect(onInfo).not.toHaveBeenCalled();
  });

  it('오른쪽 단추는 못 고르는 줄에서도 정보를 연다. 실행이 없는 일람은 왼쪽 단추도 정보다(`0x40e690`)', () => {
    const a = setup();
    fire(a.list, 'rightclick', 2, 2);
    expect(a.onInfo.mock.calls).toEqual([[2]]);
    const b = setup(false);
    fire(b.list, 'pointertap', 1);
    expect(b.onInfo.mock.calls).toEqual([[1]]);
  });

  it('줄을 다시 채우면 커서 밑 줄로 다시 미리보기한다(`0x46ddf7`)', () => {
    const { list, onSelect } = setup();
    fire(list, 'pointermove', 1);
    onSelect.mockClear();
    list.setRows([10, 11].map((n) => ({ cells: [String(n)], data: n })));
    expect(onSelect.mock.calls).toEqual([[11]]);
  });

  it('striped 목록은 홀수 줄 바탕이 어둡고, 빈 자리도 바닥까지 칠한다(`0x466683`·`0x466983`)', () => {
    const seen: number[] = [];
    setRowPattern((p) => {
      seen.push(p);
      return null;
    });
    try {
      listView<number>(new Container(), 0, 0, 200, 21 + 17 * 4, [{ title: '이름', width: 100 }], { striped: true });
      expect(seen).toEqual([0x13, 0x15, 0x13, 0x15]);
      seen.length = 0;
      listView<number>(new Container(), 0, 0, 200, 21 + 17 * 4, [{ title: '이름', width: 100 }]);
      expect(seen).toEqual([0x13, 0x13, 0x13, 0x13]);
    } finally {
      setRowPattern(() => null);
    }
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

describe('listView 머리 글자 위 클릭', () => {
  it('글자가 가로채지 않고 머리 칸이 받아 정렬한다', () => {
    extensions.mixin(Container, FederatedContainer as never); // 화면 없는 환경에는 이벤트 판정이 붙지 않는다
    const textHit = vi.spyOn(Text.prototype, 'containsPoint').mockReturnValue(true); // 누른 점이 글자 위
    const root = new Container();
    root.eventMode = 'static';
    listView<number>(root, 0, 0, 200, 100, [{ title: '가', width: 80 }, { title: '나', width: 60 }] as never, { compare: (_c: number, a: number, b: number) => a - b });
    const hit = new EventBoundary(root).hitTest(100, 8);
    textHit.mockRestore();
    expect(hit.eventNames()).toContain('pointertap');
  });
});
