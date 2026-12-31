// 창고 200칸이 가득 찼을 때(`0x40dc0a` → 창 329 `0x471136`)와 단추가 다른 곳에서 시작한 누름을 버리는지.
import { Container, Text, type FederatedPointerEvent } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Item } from '../../src/data/master.js';
import type { TownScreenHost } from '../../src/scene/town/host.js';
import { openForcedSellScreen } from '../../src/scene/town/shopScreen.js';
import { button, dispatchDialogKey } from '../../src/scene/town/winKit.js';
import { bagCount, equipSlotsUsed, grantItem } from '../../src/town/inventory.js';
import { GameState } from '../../src/vm/state.js';
import { storeItem } from '../../src/vm/storeItem.js';

let now = 1000;
beforeEach(() => {
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40);
});
afterEach(() => void vi.restoreAllMocks());

const ev = { button: 0, global: { x: 0, y: 0 }, stopPropagation: () => undefined } as unknown as FederatedPointerEvent;
const all = (c: Container): Container[] => [c, ...c.children.flatMap((k) => all(k as Container))];
const byText = (root: Container, text: string): Container => all(root).filter((c) => c.listenerCount('pointerup') && c.children.some((t) => t instanceof Text && t.text === text)).at(-1)!;
const press = (c: Container): void => {
  c.emit('pointerdown', ev);
  c.emit('pointerup', ev);
};
const flush = () => new Promise((r) => setTimeout(r, 0));

const weapon = (id: number, name: string): Item => ({ id, name, category: 0, type: 0, price: 10, uniqueFlag: 0, raw: new Uint8Array(25) }) as unknown as Item;
function fullState(): GameState {
  const s = new GameState();
  s.loadItems([weapon(0, '단검'), weapon(1, '대검')]);
  grantItem(s, 0, 200);
  return s;
}
const hostOf = (state: GameState): TownScreenHost => ({ stage: new Container(), state, itemIcon: async () => null, faceTexture: () => undefined, unitTexture: async () => null, unitPalette: () => [], paletteColor: () => null });

describe('단추', () => {
  it('다른 곳에서 누르기 시작한 뗌은 단추를 누르지 않는다', () => {
    const hit = vi.fn();
    const b = button(new Container(), 0, 0, 50, 20, '종료', hit);
    b.view.emit('pointerup', ev);
    expect(hit).not.toHaveBeenCalled();
    press(b.view);
    expect(hit).toHaveBeenCalledTimes(1);
  });
});

describe('창고가 가득 찼을 때', () => {
  it('빈칸이 있으면 묻지 않고 넣고, 가득이면 하나를 판 뒤에 넣는다(새것을 팔면 넣지 않는다)', async () => {
    const s = fullState();
    const sellForFullStorage = vi.fn(async () => {
      s.itemBag.set(0, 199);
      return false;
    });
    await storeItem(s, { sellForFullStorage }, 1, 2, 30);
    expect(sellForFullStorage).toHaveBeenCalledWith({ itemId: 1, level: 2, exp: 30 });
    expect([bagCount(s, 1), equipSlotsUsed(s)]).toEqual([1, 200]);
    await storeItem(s, { sellForFullStorage: async () => true }, 1);
    expect([bagCount(s, 1), equipSlotsUsed(s)]).toEqual([1, 200]);
    s.itemBag.set(0, 100);
    sellForFullStorage.mockClear();
    await storeItem(s, { sellForFullStorage }, 1);
    expect(sellForFullStorage).not.toHaveBeenCalled();
  });

  it('매각 창: 새 장비가 맨 윗줄, 「종료」·Esc·Enter 로 닫히지 않고 하나를 팔면 닫힌다', async () => {
    for (const [row, soldNew, left] of [[0, true, 200], [1, false, 199]] as const) {
      const s = fullState();
      const host = hostOf(s);
      let result: boolean | null = null;
      void openForcedSellScreen(host, { itemId: 1, level: 1, exp: 0 }).then((v) => (result = v));
      const texts = (label: string): string[] => all(all(host.stage).find((c) => c.label === label)!).filter((c): c is Text => c instanceof Text).map((t) => t.text);
      expect(texts('list-row-0')[0]).toBe('대검');
      expect(texts('list-row-1')[0]).toBe('단검');
      press(byText(host.stage, '종료'));
      dispatchDialogKey('Escape');
      dispatchDialogKey('Enter');
      await flush();
      expect(result).toBeNull();
      const body = all(host.stage).find((c) => c.label === 'list-body')!;
      vi.spyOn(body, 'toLocal').mockReturnValue({ x: 5, y: row * 17 + 5 } as never);
      body.emit('pointertap' as 'pointerdown', ev);
      await flush();
      now += 1000;
      press(byText(host.stage, '예'));
      await flush();
      expect(result).toBe(soldNew);
      expect(bagCount(s, 0)).toBe(left);
      expect(bagCount(s, 1)).toBe(0);
      expect(s.gold).toBeGreaterThan(0);
    }
  });

  it('매각 창의 처음 초점은 목록이고(종료·탭이 꺼짐) Tab 으로도 옮기지 않는다', async () => {
    const s = fullState();
    const host = hostOf(s);
    void openForcedSellScreen(host, { itemId: 1, level: 1, exp: 0 });
    const infoOf = (i: number): boolean => all(host.stage).find((c) => c.label === `list-row-${i}`)!.children[1]!.visible;
    dispatchDialogKey('Tab');
    dispatchDialogKey('ArrowDown');
    expect([infoOf(0), infoOf(1)]).toEqual([true, false]);
    dispatchDialogKey('Tab');
    dispatchDialogKey('ArrowDown');
    expect([infoOf(0), infoOf(1)]).toEqual([false, true]);
  });
});
