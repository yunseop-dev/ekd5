// 대화상자의 Tab·화살표 초점 이동(Win32 대화상자 관리자, scene/town/dialogFocus.ts).
import { Container, Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openStartMenuWindow } from '../../src/scene/gameOverScreen.js';
import { messageBox, openLoadDialog } from '../../src/scene/saveDialog.js';
import { DialogFocus, type FocusControl } from '../../src/scene/town/dialogFocus.js';
import { merchantQuantityBox } from '../../src/scene/town/shopWidgets.js';
import { combo, dispatchDialogKey, listKeyTarget, listView, makeWindow, tabs } from '../../src/scene/town/winKit.js';

beforeEach(() => void vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40));
afterEach(() => void vi.restoreAllMocks());

const keys = (...names: string[]): void => names.forEach((k) => (k === 'Shift+Tab' ? dispatchDialogKey('Tab', false, true) : dispatchDialogKey(k)));
const control = (id: string, o: Partial<FocusControl> = {}): FocusControl => ({ id, view: new Container(), w: 50, h: 20, ...o });

describe('초점 차례', () => {
  it('Tab 은 탭 정지만 돌고 꺼진 것은 건너뛴다. 화살표는 묶음 안에서만 돌며 탭 정지가 아닌 것도 간다', () => {
    const cs = [control('decide', { tab: false, group: 1 }), control('cancel', { group: 1 }), control('off', { enabled: () => false }), control('last')];
    const f = new DialogFocus(() => cs);
    const at = (): string => f.current()!.id;
    expect(at()).toBe('cancel');
    f.key('Tab');
    expect(at()).toBe('last');
    f.key('Tab');
    expect(at()).toBe('cancel');
    f.key('Tab', true);
    expect(at()).toBe('last');
    f.key('ArrowDown');
    expect(at()).toBe('last');
    f.key('Tab');
    f.key('ArrowLeft');
    expect(at()).toBe('decide');
    f.key('ArrowLeft');
    expect(at()).toBe('cancel');
  });

  it('Enter = 초점 단추, 단추가 아니면 기본 단추. Space 는 체크 상자를 바꾸고 라디오는 화살표로 옮기며 고른다', () => {
    const [ok, check, pick] = [vi.fn(), vi.fn(), vi.fn()];
    const cs = [control('ok', { press: ok }), control('check', { toggle: check }), control('a', { radio: true, group: 2 }), control('b', { radio: true, group: 2, tab: false, toggle: pick })];
    const f = new DialogFocus(() => cs, { def: 'ok' });
    f.key('Tab');
    f.key(' ');
    f.key('Enter');
    expect([check.mock.calls.length, ok.mock.calls.length]).toEqual([1, 1]);
    f.key('Tab');
    f.key('ArrowRight');
    expect(pick).toHaveBeenCalledTimes(1);
    f.key(' ', false, true); // 되풀이 키는 버린다
    expect(pick).toHaveBeenCalledTimes(1);
  });
});

describe('창', () => {
  it('확인 상자: Tab·화살표로 「아니오」로 옮긴 뒤 Enter', async () => {
    for (const k of ['Tab', 'Shift+Tab', 'ArrowRight', 'ArrowUp']) {
      const box = messageBox(new Container(), { title: '확인', text: '?', buttons: ['예', '아니오'], icon: null });
      keys(k, 'Enter');
      expect(await box.answer).toBe(1);
    }
    const back = messageBox(new Container(), { title: '확인', text: '?', buttons: ['예', '아니오'], icon: null });
    keys('Tab', 'Tab', ' ');
    expect(await back.answer).toBe(0);
  });

  it('시작 메뉴: 아래 화살표로 「저장 데이터를 불러온다」', async () => {
    const menu = openStartMenuWindow(new Container());
    keys('ArrowDown', 'Enter');
    expect(await menu.answer).toBe(1);
  });

  it('불러오기 창: 목록에 초점이 있으면 Enter 가 줄을 실행하지 않고, 취소로 돌아가면 닫는다', async () => {
    const dlg = openLoadDialog(new Container(), () => [{ level: 1, title: 'a' }, null], null);
    let r: number | null | undefined;
    void dlg.answer.then((v) => (r = v));
    keys('Tab', 'ArrowDown', 'Enter');
    await Promise.resolve();
    expect(r).toBeUndefined();
    keys('Tab', 'Enter');
    await new Promise((x) => setTimeout(x, 0));
    expect(r).toBeNull();
  });

  it('수치 입력: 편집칸이 처음 초점, 숫자는 편집칸에서만 듣고 Enter 는 기본 단추', async () => {
    const open = (): Promise<number | null> => merchantQuantityBox(new Container(), 0, 0, '구입수', 1, 9, '구입', () => undefined);
    const a = open();
    keys('ArrowUp', 'ArrowUp', 'Enter');
    expect(await a).toBe(3);
    const b = open();
    keys('Tab', '5', 'ArrowRight', 'Enter'); // 구입 → 취소
    expect(await b).toBeNull();
    const c = open();
    keys('5', 'Enter');
    expect(await c).toBe(5);
  });

  it('탭·콤보·목록은 화살표를 스스로 쓴다', () => {
    const win = makeWindow(new Container(), '', 100, 100);
    const [onTab, onCombo, onSelect] = [vi.fn(), vi.fn(), vi.fn()];
    const t = tabs(win.body, 0, 0, 100, 50, ['가', '나'], onTab);
    const c = combo(win.body, win.body, 0, 0, 50, ['가', '나', '다'], 0, onCombo);
    const l = listView<number>(win.body, 0, 0, 100, 100, [{ title: 'x', width: 80 }], { onSelect });
    l.setRows([1, 2, 3].map((data) => ({ cells: [String(data)], data })));
    win.setFocus(() => [t.focus('t'), c.focus('c'), l.focus('l')]);
    keys('ArrowRight', 'ArrowRight');
    expect(onTab.mock.calls).toEqual([[1]]);
    keys('Tab', 'ArrowDown', 'End');
    expect(onCombo.mock.calls).toEqual([[1], [2]]);
    keys('Tab', 'ArrowDown', 'ArrowDown', 'ArrowUp');
    expect(onSelect.mock.calls).toEqual([[1], [2], [1]]);
    keys('Tab');
    expect(l.selected()).toBeNull();
    win.destroy();
  });

  it('목록 키: 줄 끝을 넘지 않고, 빈 목록은 −1, 쓰지 않는 키는 null', () => {
    expect(['ArrowDown', 'ArrowUp', 'PageDown', 'End', 'Home', 'Enter'].map((k) => listKeyTarget(k, -1, 20, 5))).toEqual([0, 0, 4, 19, 0, null]);
    expect(listKeyTarget('ArrowDown', 19, 20, 5)).toBe(19);
    expect(listKeyTarget('End', -1, 0, 5)).toBe(-1);
  });
});
