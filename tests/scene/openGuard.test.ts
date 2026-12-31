import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, type FederatedPointerEvent } from 'pixi.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import { messageBox, openSaveDialog } from '../../src/scene/saveDialog.js';
import { merchantConfirmBox } from '../../src/scene/town/shopWidgets.js';
import { DOUBLE_CLICK_MS, alertBox, button, confirmBox, openGuard, setDialogSound } from '../../src/scene/town/winKit.js';

let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => void vi.restoreAllMocks());

const fire = (c: Container, type: string, button = 0): void => void c.emit(type as 'pointerdown', { button, stopPropagation: () => {} } as unknown as FederatedPointerEvent);
const click = (c: Container, button = 0): void => {
  fire(c, 'pointerdown', button);
  fire(c, 'pointerup', button);
};

/** 상자 안의 누를 수 있는 단추(그려진 순서). */
function buttonsOf(stage: Container): Container[] {
  const out: Container[] = [];
  const walk = (c: Container): void => {
    if (c.cursor === 'pointer') out.push(c);
    for (const child of c.children) walk(child as Container);
  };
  walk(stage);
  return out;
}

describe('openGuard', () => {
  it('연 뒤 더블클릭 간격이 지나기 전에는 받지 않는다', () => {
    const accepts = openGuard();
    expect(accepts()).toBe(false);
    now += DOUBLE_CLICK_MS - 1;
    expect(accepts()).toBe(false);
    now += 1;
    expect(accepts()).toBe(true);
  });
});

describe('button + openGuard', () => {
  const make = (): { view: Container; onClick: ReturnType<typeof vi.fn> } => {
    const onClick = vi.fn();
    const view = button(new Container(), 0, 0, 72, 22, '예', onClick, openGuard()).view;
    return { view, onClick };
  };

  it('막힌 때에 누르기 시작하면 늦게 떼도 실행하지 않는다', () => {
    const { view, onClick } = make();
    fire(view, 'pointerdown');
    now += DOUBLE_CLICK_MS * 2;
    fire(view, 'pointerup');
    expect(onClick).not.toHaveBeenCalled();
    click(view);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('이 단추에서 시작하지 않은 뗌은 버린다', () => {
    const { view, onClick } = make();
    now += DOUBLE_CLICK_MS;
    fire(view, 'pointerup');
    fire(view, 'pointerdown');
    fire(view, 'pointerupoutside');
    fire(view, 'pointerup');
    expect(onClick).not.toHaveBeenCalled();
  });

  it('accepts 가 없는 보통 단추도 이 단추에서 시작한 누름만 받는다(대사를 넘긴 누름의 뗌이 떨어져도 실행하지 않는다)', () => {
    const onClick = vi.fn();
    const { view } = button(new Container(), 0, 0, 72, 22, '종료', onClick);
    fire(view, 'pointerup');
    expect(onClick).not.toHaveBeenCalled();
    fire(view, 'pointerdown');
    fire(view, 'pointerup');
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('단추 누름 소리(`0x473a93` → `0x473da7` SE00)', () => {
  const make = (opts: { accepts?: () => boolean; silent?: boolean } = {}) => {
    const se: number[] = [];
    setDialogSound((n) => se.push(n));
    return { se, b: button(new Container(), 0, 0, 50, 14, '닫음', () => undefined, opts.accepts, opts.silent) };
  };
  afterEach(() => setDialogSound(() => undefined));

  it('누르는 순간 한 번 내고, 떼거나 끌어 나가거나 오른쪽 단추로는 내지 않는다', () => {
    const { se, b } = make();
    fire(b.view, 'pointerdown');
    expect(se).toEqual([0]);
    fire(b.view, 'pointerup');
    fire(b.view, 'pointerupoutside');
    click(b.view, 2);
    expect(se).toEqual([0]);
  });

  it('못 누르는 단추·연 직후 막힌 단추·Button 이 아닌 위아래 단추는 조용하다', () => {
    const off = make();
    off.b.setEnabled(false);
    click(off.b.view);
    expect(off.se).toEqual([]);
    const guarded = make({ accepts: openGuard() });
    click(guarded.b.view);
    expect(guarded.se).toEqual([]);
    now += DOUBLE_CLICK_MS;
    click(guarded.b.view);
    expect(guarded.se).toEqual([0]);
    const spin = make({ silent: true });
    click(spin.b.view);
    expect(spin.se).toEqual([]);
  });

  it('마을 단추(297)는 누를 때 소리, 같은 단추 위에서 뗄 때 실행이고 누를 수 있을 때만 낸다(`0x41c5b6`·`0x473a93`)', async () => {
    const press = async (change: object, end = 'pointerup'): Promise<string[]> => {
      const order: string[] = [];
      const r = Object.assign(Object.create(PixiRenderer.prototype), { talkBusy: false, modalDepth: 0, townButtonPress: null, getButtonTexture: async () => null, playSe: (id: number, mode: number) => order.push(`${id}:${mode}`), openBuyDialog: () => order.push('buy'), ...change });
      const b = (await r.buildTownButton({ key: 'buy', x: 540, resId: 343, label: '구입' })) as Container;
      b.emit('pointerdown', { button: 0, stopPropagation: () => undefined } as never);
      if (end === 'pointerup') expect(order).not.toContain('buy');
      else r.townButtonPress = null; // 단추 밖에서 뗐다(handlePointerUp)
      b.emit('pointerup', { button: 0 } as never);
      return order;
    };
    expect(await press({})).toEqual(['0:idle', 'buy']);
    expect(await press({}, 'outside')).toEqual(['0:idle']);
    expect(await press({ talkBusy: true })).toEqual([]);
    expect(await press({ modalDepth: 1 })).toEqual([]);
  });
});

describe('확인·알림 상자', () => {
  const boxes: [string, (stage: Container) => Promise<unknown>][] = [
    ['confirmBox', (s) => confirmBox(s, '매각', '매각해도 좋습니까?')],
    ['alertBox', (s) => alertBox(s, '구입', '금이 부족합니다.')],
    ['merchantConfirmBox', (s) => merchantConfirmBox(s, 0, 0, '구입')],
    ['messageBox', (s) => messageBox(s, { title: '저장', text: '덮어쓸까요?', buttons: ['예', '아니오'], icon: null }).answer],
  ];

  it.each(boxes)('%s: 연 직후의 클릭은 무시하고, 간격이 지난 클릭은 받는다', async (_name, open) => {
    const stage = new Container();
    const answer = open(stage);
    const first = buttonsOf(stage)[0]!;
    now += 120;
    click(first);
    expect(stage.children).toHaveLength(1);
    now += DOUBLE_CLICK_MS;
    click(first);
    expect(stage.children).toHaveLength(0);
    await answer;
  });

  it.each(boxes)('%s: 단추 위 오른쪽 단추에는 반응하지 않는다(vtable `0x490528`·`0x490338` +4 → `0x41e970`)', (_name, open) => {
    const stage = new Container();
    void open(stage);
    now += DOUBLE_CLICK_MS;
    for (const b of buttonsOf(stage)) click(b, 2);
    expect(stage.children).toHaveLength(1);
  });

  it('저장 창(338)의 줄 위 오른쪽 단추는 확인 상자를 열지 않는다(`0x4750b0`)', () => {
    const stage = new Container();
    void openSaveDialog(stage, { canSave: () => true, rows: () => [null], save: () => true }, null);
    const row = buttonsOf(stage).find((c) => c.label === 'save-row-0')!;
    fire(row, 'pointertap', 2);
    expect(stage.children).toHaveLength(1);
    fire(row, 'pointertap');
    expect(stage.children).toHaveLength(2);
  });

  it('messageBox.choose 는 연 직후에도 답하고, 두 번째 호출은 버린다', async () => {
    const box = messageBox(new Container(), { title: '저장', text: '저장하겠습니까?', buttons: ['예', '아니오'], icon: null });
    box.choose(1);
    box.choose(0);
    await expect(box.answer).resolves.toBe(1);
  });
});
