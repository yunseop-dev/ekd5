// 마우스 커서 고르기(`0x42df22`)·툴바 이름 풍선·메뉴 막대 키·띠 라벨 글자 자리.
import { describe, expect, it } from 'vitest';
import { type CursorState, gameCursor } from '../../src/scene/gameCursor.js';
import { APP_MENU } from '../../src/scene/hud/commands.js';
import { MENU_CLOSED, menuKey } from '../../src/scene/hud/menuBar.js';
import { stripTextColumn } from '../../src/scene/hud/stripLabel.js';
import { ToolTipTimer } from '../../src/scene/hud/toolTip.js';

describe('커서', () => {
  const at = (s: Partial<CursorState>) => gameCursor({ loading: false, dragging: false, mainActive: true, overWindow: false, waiting: null, edge: null, hand: false, ...s });
  it('평상시 123, 마을 사람 127, 가장자리 화살표, 클릭 대기 125·126, 읽는 동안 모래시계', () => {
    expect([at({}), at({ hand: true }), at({ edge: 118 }), at({ waiting: 0 }), at({ waiting: 1 }), at({ loading: true })]).toEqual([123, 127, 118, 125, 126, 'wait']);
  });
  it('위 띠·창 위와 본 창이 활성이 아닐 때는 윈도 화살표, 창을 끄는 동안은 이동 모양', () => {
    expect([at({ overWindow: true, waiting: 0 }), at({ mainActive: false, loading: true }), at({ dragging: true, overWindow: true })]).toEqual(['default', 'default', 'move']);
  });
});

it('툴바 풍선: 0.5초 뒤 뜨고 5초 뒤 사라지며, 옆 단추는 0.1초, 누르면 벗어날 때까지 안 뜬다', () => {
  const t = new ToolTipTimer();
  const [a, b] = [{ id: 1, text: 'a' }, { id: 2, text: 'b' }];
  expect([t.update(a, 0), t.update(a, 499), t.update(a, 500)]).toEqual([null, null, 'a']);
  expect([t.update(b, 600), t.update(b, 700)]).toEqual([null, 'b']);
  expect([t.update(b, 5699), t.update(b, 5700), t.update(b, 9000)]).toEqual(['b', null, null]);
  t.update(null, 9100);
  t.update(a, 9500);
  t.press();
  expect(t.update(a, 10500)).toBeNull();
});

it('메뉴 막대 키: Alt 로 들어가 아래로 펼치고, 구분선은 건너뛰며, Esc 는 한 단계씩 나온다', () => {
  const on = (): boolean => true;
  const press = (...keys: string[]) => keys.reduce<{ state: typeof MENU_CLOSED; run?: number }>((r, k) => menuKey(k, r.state, APP_MENU, on) ?? r, { state: MENU_CLOSED });
  expect(menuKey('ArrowDown', MENU_CLOSED, APP_MENU, on)).toBeNull();
  expect(press('Alt', 'ArrowDown').state).toEqual({ title: 0, item: 0 });
  expect(press('F10', 'Enter', 'ArrowDown', 'ArrowDown').state).toEqual({ title: 0, item: 3 }); // 구분선(2)을 건너뛴다
  expect(press('Alt', 'ArrowRight', 'Enter', 'ArrowUp', 'Enter')).toEqual({ state: { title: 1, item: 2 }, run: 2 });
  expect(press('Alt', 'ArrowDown', 'Escape').state).toEqual({ title: 0, item: null });
  expect(press('Alt', 'ArrowDown', 'Escape', 'Escape').state).toEqual(MENU_CLOSED);
  expect(menuKey('Alt', MENU_CLOSED, APP_MENU, () => false)!.state).toEqual(MENU_CLOSED);
});

it('띠 라벨 글자는 8px 칸에 놓인다(`0x47841d`·`0x4786ff`·`0x47850d`)', () => {
  expect([stripTextColumn('battle', 160, '영천 전투'), stripTextColumn('town', 176, '허창'), stripTextColumn('turn', 128, '턴 수  1/20')]).toEqual([6, 9, 1]);
});
