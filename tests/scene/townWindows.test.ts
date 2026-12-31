// 마을 창 공통 동작: 자리(`0x464386`)·제목 막대 끌기·×·탭·콤보·막대(`0x46342f`)·상인 말풍선, 그리고 구입·장비·매각·보물도감·버전 정보 창.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Container, Text, type FederatedPointerEvent } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { type WindowHost, openSettingsWindow, openTreasureWindow, openVersionWindow, VERSION_WINDOW_POS } from '../../src/scene/hud/windows.js';
import { messageBox, messageBoxLayout, openLoadDialog } from '../../src/scene/saveDialog.js';
import { openEquipScreen } from '../../src/scene/town/equipScreen.js';
import type { TownScreenHost } from '../../src/scene/town/host.js';
import { openBuyScreen, openForcedSellScreen, openSellScreen } from '../../src/scene/town/shopScreen.js';
import { BALLOON_POS, merchantConfirmBox, merchantSay } from '../../src/scene/town/shopWidgets.js';
import {
  clampDraggedFrame, combo, dispatchDialogKey, expGauge, gaugeText, gaugeWidth, makeInfoWindow, makeWindow, setDialogSound, setDialogWait, setWindowClientWidth, tabs,
} from '../../src/scene/town/winKit.js';
import { bagCount, equipSlotsUsed, grantItem } from '../../src/town/inventory.js';
import { personSheet } from '../../src/town/personSheet.js';
import { treasureIds } from '../../src/vm/systemRecord.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

let now = 1000;
let se: number[] = [];
beforeEach(() => {
  se = [];
  setDialogSound((n) => se.push(n));
  setDialogWait(async () => undefined);
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40);
});
afterEach(() => {
  setDialogSound(() => undefined);
  setWindowClientWidth(640);
  vi.restoreAllMocks();
});
const take = (): number[] => se.splice(0);
const flush = () => new Promise((r) => setTimeout(r, 0));
const all = (c: Container): Container[] => [c, ...c.children.flatMap((k) => all(k as Container))];
const shown = (c: Container): Container[] => (c.visible ? [c, ...c.children.flatMap((k) => shown(k as Container))] : []);
const named = (c: Container, name: string): Container => shown(c).find((k) => k.label === name)!;
const texts = (c: Container): string[] => shown(c).filter((t): t is Text => t instanceof Text).map((t) => t.text);
/** 화면 좌표(px)의 이벤트. */
const fire = (c: Container, type: string, x = 0, y = 0, button = 0): void =>
  void c.emit(type as 'pointerdown', { button, buttons: 1, global: { x, y }, target: c, stopPropagation: () => undefined } as unknown as FederatedPointerEvent);
const press = (c: Container, x = 0, y = 0, button = 0): void => {
  now += 1000;
  for (const t of ['pointerdown', 'pointerup', 'pointertap']) fire(c, t, x, y, button);
};
const byText = (root: Container, text: string): Container =>
  shown(root).filter((c) => (['pointertap', 'pointerup', 'pointerdown'] as const).some((t) => c.listenerCount(t)) && c.children.some((t) => t instanceof Text && t.text === text)).at(-1)!;
const frameOf = (root: Container): Container => named(root, 'title-bar').parent!;

describe('창 자리와 끌기', () => {
  it('마을은 (320,201), 전투는 (312,201)이 창 가운데다', () => {
    const pos = (): number[] => {
      const f = frameOf(makeWindow(new Container(), '구입', 100, 100).root);
      return [f.x, f.y];
    };
    expect(pos()).toEqual([320 - 78, 201 - 87]);
    setWindowClientWidth(624);
    expect(pos()).toEqual([312 - 78, 201 - 87]);
  });

  it('제목 막대를 왼쪽 단추로 끌면 움직이고, 오른쪽 단추나 뗀 뒤에는 움직이지 않는다', () => {
    const win = makeWindow(new Container(), '구입', 100, 100);
    const [f, grip] = [frameOf(win.root), named(win.root, 'title-bar')];
    const [x, y] = [f.x, f.y];
    fire(grip, 'pointerdown', x + 20, y + 8, 2);
    fire(grip, 'globalpointermove', x + 60, y + 48);
    expect([f.x, f.y]).toEqual([x, y]);
    fire(grip, 'pointerdown', x + 20, y + 8);
    fire(grip, 'globalpointermove', x + 60, y + 38);
    fire(grip, 'pointerupoutside', x + 60, y + 38);
    fire(grip, 'globalpointermove', 0, 0);
    expect([f.x, f.y]).toEqual([x + 40, y + 30]);
  });

  it('끈 창은 다시 잡을 수 있게 제목 막대가 화면에 남는다', () => {
    expect(clampDraggedFrame({ x: -900, y: -50 }, 300)).toEqual({ x: -260, y: 0 });
    expect(clampDraggedFrame({ x: 900, y: 900 }, 300)).toEqual({ x: 600, y: 459 });
  });

  it('끈 뒤에도 콤보 목록이 콤보 바로 아래에 뜨고 줄 판정이 맞는다', () => {
    const win = makeWindow(new Container(), '', 200, 100);
    const on = vi.fn();
    combo(win.body, win.body, 30, 40, 80, ['가', '나'], 0, on);
    const f = frameOf(win.root);
    const grip = named(win.root, 'title-bar');
    fire(grip, 'pointerdown', f.x + 5, f.y + 5);
    fire(grip, 'globalpointermove', f.x - 95, f.y + 55);
    fire(grip, 'pointerup');
    const box = byText(win.body, '가');
    fire(box, 'pointerdown', 0, 0);
    const list = named(win.root, 'drop-list');
    const at = box.toGlobal({ x: 0, y: 20 });
    expect([list.getGlobalPosition().x, list.getGlobalPosition().y]).toEqual([at.x, at.y]);
    fire(named(win.root, 'drop-row-1'), 'pointerup');
    expect(on).toHaveBeenCalledWith(1);
  });

  it('정보 창(167)은 끄는 동안만 네 방향 화살표 커서다(`0x4709b8`)', () => {
    const win = makeInfoWindow(new Container(), 100, 60, () => undefined);
    const f = win.body.parent!;
    const before = f.cursor;
    fire(f, 'pointerdown', f.x + 5, f.y + 5);
    expect(f.cursor).toBe('move');
    fire(f, 'pointerup');
    expect([before === 'move', f.cursor]).toEqual([false, 'default']);
  });

  it('× 단추는 왼쪽만 듣고, 꺼져 있으면 아무 일도 없다', () => {
    const close = vi.fn();
    const box = named(makeWindow(new Container(), '', 100, 50, 640, 480, { onClose: close }).root, 'close-box');
    press(box, 0, 0, 2);
    expect(close).not.toHaveBeenCalled();
    press(box);
    expect(close).toHaveBeenCalledTimes(1);
    press(named(makeWindow(new Container(), '', 100, 50, 640, 480, { onClose: close, closeDisabled: true }).root, 'close-box'));
    expect(close).toHaveBeenCalledTimes(1);
  });
});

describe('탭·콤보는 누르는 순간 반응한다', () => {
  it('탭', () => {
    const on = vi.fn();
    const root = new Container();
    tabs(root, 0, 0, 200, 50, ['가', '나'], on);
    fire(byText(root, '나'), 'pointerdown');
    expect(on).toHaveBeenCalledWith(1);
  });

  it('콤보: 누르면 펼쳐지고, 바깥을 누르면 접히기만 한다. 콤보를 다시 누르면 소리 없이 접힌다', () => {
    const win = makeWindow(new Container(), '', 200, 100);
    const on = vi.fn();
    combo(win.body, win.body, 0, 0, 80, ['가', '나'], 0, on, true);
    const box = byText(win.body, '가');
    fire(box, 'pointerdown');
    expect([take(), !!named(win.root, 'drop-list')]).toEqual([[0], true]);
    fire(named(win.root, 'drop-capture'), 'pointerdown', 1, 1);
    expect([take(), !!named(win.root, 'drop-list')]).toEqual([[1], false]);
    fire(box, 'pointerdown');
    take();
    const at = box.toGlobal({ x: 5, y: 5 });
    fire(named(win.root, 'drop-capture'), 'pointerdown', at.x, at.y);
    expect([take(), !!named(win.root, 'drop-list'), on.mock.calls.length]).toEqual([[], false, 0]);
  });
});

describe('막대(`0x46342f`)', () => {
  it('채운 폭은 버림이고 범위를 벗어나지 않는다', () => {
    expect([gaugeWidth(100, 1, 3), gaugeWidth(50, 99, 100), gaugeWidth(50, 0, 100), gaugeWidth(50, 300, 200), gaugeWidth(50, 1, 0)]).toEqual([33, 49, 0, 50, 0]);
  });
  it('글자는 세 자리 맞춤 뒤 공백, Exp 0xFF 는 MAX 로 가득 찬다', () => {
    expect([gaugeText(7, 100), gaugeText(120, 120), gaugeText(88)]).toEqual(['  7/100 ', '120/120 ', ' 88 ']);
    expect([expGauge(37).text, expGauge(0xff)]).toEqual([' 37/100 ', { style: 5, value: 1, max: 1, text: 'MAX ' }]);
  });
});

describe('메시지 상자(339·340)', () => {
  it('배치(`0x471437`): 짧은 글은 템플릿 크기, 긴 글은 창이 커지고 단추가 고르게 놓인다', () => {
    const s = messageBoxLayout('예', 2);
    expect([s.w, s.h, s.textX, s.textY]).toEqual([182, 86, 48, 21]);
    const l = messageBoxLayout('가'.repeat(20) + '\n나\n다\n라', 2);
    expect(l.w).toBe(182 + 240 - 123);
    expect([l.h - 86, l.textY]).toEqual([48 - 32, 11]);
    const gap = (l.buttonXs[0]! + l.w - (l.buttonXs[1]! + (s.w - s.buttonXs[1]! - s.buttonXs[0]!))) / 2;
    expect(Math.abs(gap - l.buttonXs[0]!)).toBeLessThanOrEqual(1);
    const one = messageBoxLayout('저장했습니다.', 1);
    expect(one.buttonXs).toHaveLength(1);
  });
  it('Esc 는 SE01 뒤 마지막 단추, × 는 없다(WS_SYSMENU 없음)', async () => {
    const m = messageBox(new Container(), { title: '확인', text: '?', buttons: ['예', '아니오'], icon: null });
    expect(named(m.root, 'close-box')).toBeUndefined();
    dispatchDialogKey('Escape');
    expect([take(), await m.answer]).toEqual([[1], 1]);
  });
  it('구입 확인(346)의 둘째 단추는 「아니오」이고 Esc 는 조용하다', async () => {
    const stage = new Container();
    const p = merchantConfirmBox(stage, '구입');
    expect(texts(stage).filter((t) => t !== '확인')).toEqual(['구입', '아니오']);
    expect(frameOf(stage).y).toBeGreaterThanOrEqual(152);
    dispatchDialogKey('Escape');
    expect([take(), await p]).toEqual([[], false]);
  });
});

describe.skipIf(!hasDataDir)('구입·매각·장비 창(실제 DATA.E5)', () => {
  const make = () => {
    const m = parseMaster(new Uint8Array(readFileSync(join(DATA_DIR, 'DATA.E5'))));
    const state = new GameState();
    state.loadPersons(m.persons);
    state.loadItems(m.items);
    state.loadBattleData(m.classes, m.moveTable, null);
    state.loadShops(m.shops);
    state.scenarioN = 2;
    state.gold = 9999;
    for (const id of [1, 2]) state.partyMembers.add(id);
    const stage = new Container();
    const host = { stage, state, itemIcon: async () => null, faceTexture: () => undefined, unitTexture: async () => null, unitPalette: () => [], paletteColor: () => null } as TownScreenHost;
    return { state, stage, host };
  };
  const rowOf = (stage: Container, i: number): string => texts(named(stage, `list-row-${i}`))[0]!;
  const rowNames = (stage: Container): string[] => shown(stage).filter((c) => /^list-row-\d+$/.test(c.label)).map((c) => texts(c)[0]!);
  const clickRow = (stage: Container, i: number): void => {
    const body = named(stage, 'list-body');
    vi.spyOn(body, 'toLocal').mockReturnValue({ x: 5, y: i * 17 + 5 } as never);
    press(body);
  };

  it('구입: 산 무기를 고른 장수가 바로 끼고 창에 바로 보인다', async () => {
    const { state, stage, host } = make();
    const old = personSheet(state, 0).weapon!;
    void openBuyScreen(host);
    await flush();
    const name = rowOf(stage, 0);
    clickRow(stage, 0);
    expect(texts(stage).some((t) => t.includes('구입해도 좋습니까?'))).toBe(true);
    now += 1000;
    press(byText(stage, '구입'));
    await flush();
    expect(state.items[personSheet(state, 0).weapon!.itemId]!.name).toBe(name);
    expect(bagCount(state, old.itemId)).toBe(1);
    expect(texts(stage)).toContain(`무기: ${name}`);
  });

  it('구입: 뺀 장비를 넣을 칸이 없으면 묻지 않고 창고 담당이 알린다', async () => {
    const { state, stage, host } = make();
    grantItem(state, 38, 200 - equipSlotsUsed(state));
    void openBuyScreen(host);
    await flush();
    clickRow(stage, 0);
    expect(texts(stage)).toContain('창고가 꽉 차 있습니다.');
    expect(byText(stage, '아니오')).toBeUndefined();
    dispatchDialogKey('Escape'); // 키는 듣지 않는다
    dispatchDialogKey('Enter');
    await flush();
    expect(texts(stage)).toContain('창고가 꽉 차 있습니다.');
    fire(named(stage, 'say-veil'), 'pointerup');
    await flush();
    expect([texts(stage).includes('창고가 꽉 차 있습니다.'), state.gold]).toEqual([false, 9999]);
  });

  it('구입: 도구가 99개면 수치 입력 없이 상인의 말만 남는다(`0x470178`)', async () => {
    const { state, stage, host } = make();
    grantItem(state, 87, 99);
    void openBuyScreen(host);
    await flush();
    press(byText(stage, '도구상'));
    clickRow(stage, 0);
    expect(texts(stage).some((t) => t.includes('구입할 필요는 없습니다.'))).toBe(true);
    expect(texts(stage)).not.toContain('수치 입력');
    fire(named(stage, 'say-veil'), 'pointerup');
    await flush();
    expect([bagCount(state, 87), state.gold]).toEqual([99, 9999]);
  });

  it('말풍선은 창을 끌어도 (16,56) 그대로다', async () => {
    const { stage, host } = make();
    void openBuyScreen(host);
    await flush();
    const f = frameOf(stage);
    fire(named(stage, 'title-bar'), 'pointerdown', f.x + 5, f.y + 5);
    fire(named(stage, 'title-bar'), 'globalpointermove', f.x + 105, f.y + 95);
    fire(named(stage, 'title-bar'), 'pointerup');
    clickRow(stage, 0);
    const line = shown(stage).find((c) => c instanceof Text && c.text.includes('구입해도 좋습니까?'))!;
    expect([line.parent!.x, line.parent!.y]).toEqual([BALLOON_POS.x, BALLOON_POS.y]);
  });

  it('매각 창도 무기상·도구상의 스크롤 자리와 정렬이 따로 남고, 탭은 보이는 목록만 바꾼다', async () => {
    const { state, stage, host } = make();
    for (const id of [1, 0, 38]) grantItem(state, id, 1);
    grantItem(state, 88, 1);
    grantItem(state, 87, 1);
    void openSellScreen(host);
    await flush();
    const head = shown(stage).filter((c) => c.eventMode === 'static' && c.listenerCount('pointerdown') && c.listenerCount('pointertap') && c.label !== 'list-body')[0]!;
    press(head);
    press(head);
    const sorted = rowNames(stage);
    press(byText(stage, '도구상'));
    expect(rowNames(stage)).not.toEqual(sorted);
    press(byText(stage, '무기상'));
    expect(rowNames(stage)).toEqual(sorted);
  });

  it('강제 매각 창의 × 는 꺼져 있고 팔 때 말풍선 없이 예/아니오 상자를 쓴다', async () => {
    const { state, stage, host } = make();
    grantItem(state, 0, 200);
    let done = false;
    void openForcedSellScreen(host, { itemId: 1, level: 1, exp: 0 }).then(() => (done = true));
    press(named(stage, 'close-box'));
    await flush();
    expect(done).toBe(false);
    clickRow(stage, 0);
    await flush();
    expect([byText(stage, '예'), byText(stage, '아니오')].every(Boolean)).toBe(true);
  });

  it('장비: 빼낸 장비가 누른 줄 자리에 들어가고, 풀면 맨 끝에 붙고, 장수를 바꿔도 차례가 남는다', async () => {
    const { state, stage, host } = make();
    for (const id of [38, 1, 39]) grantItem(state, id, 1);
    const old = state.items[personSheet(state, 0).weapon!.itemId]!.name;
    void openEquipScreen(host);
    await flush();
    const before = rowNames(stage);
    const at = before.indexOf(state.items[1]!.name);
    clickRow(stage, at);
    const want = before.map((n, i) => (i === at ? old : n));
    expect(rowNames(stage)).toEqual(want);
    press(byText(stage, '다음 장수로'));
    expect(rowNames(stage)).toEqual(want);
    press(byText(stage, '앞의 장수로'));
    press(named(stage, 'equip-slot-weapon'));
    expect(rowNames(stage)).toEqual([...want, state.items[1]!.name]);
  });

  it('장비: 첫 장수에서 앞, 마지막 장수에서 다음 단추가 꺼진다(`0x46bb60`)', async () => {
    const { stage, host } = make();
    void openEquipScreen(host);
    await flush();
    const names = (): string => texts(stage).join('|');
    const first = names();
    press(byText(stage, '앞의 장수로'));
    expect(names()).toBe(first);
    for (let i = 0; i < 10 && byText(stage, '다음 장수로'); i++) press(byText(stage, '다음 장수로'));
    take();
    const last = names();
    press(byText(stage, '다음 장수로'));
    expect([names(), take(), last === first]).toEqual([last, [], false]);
  });

  it('상인의 말: 누르면 닫히고 그때까지 기다린다', async () => {
    const { stage, host } = make();
    let done = false;
    void merchantSay(host, 0, '가').then(() => (done = true));
    fire(named(stage, 'say-veil'), 'pointerdown');
    await flush();
    expect(done).toBe(false);
    fire(named(stage, 'say-veil'), 'pointerup');
    await flush();
    expect([done, stage.children.length]).toEqual([true, 0]);
  });
});

describe('저장·환경설정·버전 정보 창', () => {
  it('불러오기: 빈 줄은 조용하고 아무 일도 없다. 데이터가 있는 줄은 SE00', async () => {
    const stage = new Container();
    const d = openLoadDialog(stage, () => [null, { level: 3, title: '사수관' }], null);
    const rows = shown(stage).filter((c) => c.listenerCount('pointertap') && c.hitArea && c.label !== 'close-box' && !c.listenerCount('pointerup'));
    let done = false;
    void d.answer.then(() => (done = true));
    press(rows[0]!);
    await flush();
    expect([take(), done]).toEqual([[], false]);
    press(rows[1]!);
    await flush();
    expect(take()).toEqual([0]);
  });

  it('환경설정의 체크 상자는 왼쪽 단추만 받고, × 는 취소다', async () => {
    const stage = new Container();
    const p = openSettingsWindow({ stage, state: new GameState(), itemIcon: async () => null } as unknown as WindowHost);
    const box = byText(stage, '게임 중의 BGM을 듣는다');
    const mark = (): string => JSON.stringify(shown(box).map((c) => (c as unknown as { context?: { instructions?: unknown[] } }).context?.instructions?.length ?? 0));
    const before = mark();
    press(box, 0, 0, 2);
    expect(mark()).toBe(before);
    press(box);
    expect(mark()).not.toBe(before);
    press(named(stage, 'close-box'));
    expect(await p).toBeNull();
  });

  it('버전 정보: 자리·글·× 와 「닫음」', async () => {
    const stage = new Container();
    const p = openVersionWindow({ stage, state: new GameState(), itemIcon: async () => null } as unknown as WindowHost);
    const f = frameOf(stage);
    expect([f.x, f.y]).toEqual([VERSION_WINDOW_POS.x, VERSION_WINDOW_POS.y]);
    expect(texts(stage)).toEqual(expect.arrayContaining(['三國志曹操傳  Ver. 1.0', '닫음']));
    press(named(stage, 'close-box'));
    await p;
    expect(stage.children.length).toBe(0);
  });
});

describe.skipIf(!hasDataDir)('보물도감(333·347 `0x472f72`)', () => {
  const open = (found: number[]) => {
    const m = parseMaster(new Uint8Array(readFileSync(join(DATA_DIR, 'DATA.E5'))));
    const state = new GameState();
    state.loadPersons(m.persons);
    state.loadItems(m.items);
    const ids = treasureIds(m.items);
    state.record.addTreasures(found.map((i) => ids[i]!), m.items);
    const stage = new Container();
    const icons: number[] = [];
    void openTreasureWindow({ stage, state, itemIcon: async (id: number) => (icons.push(id), null) } as unknown as WindowHost);
    return { stage, icons, ids };
  };
  const cells = (stage: Container): string[] => shown(stage).filter((c) => /^treasure-\d+$/.test(c.label)).map((c) => c.label);

  it('칸 170×66 이 3열 6줄로 놓이고 끝까지 굴리면 마지막 줄이 보인다', () => {
    const { stage } = open([0]);
    expect(cells(stage)).toHaveLength(18);
    expect([named(stage, 'treasure-4').x, named(stage, 'treasure-4').y]).toEqual([170, 66]);
    const bar = named(stage, 'treasure-scroll');
    bar.parent!.emit('wheel', { deltaY: 100, stopPropagation: () => undefined } as never);
    expect(cells(stage)[0]).toBe('treasure-3');
    for (let i = 0; i < 40; i++) bar.parent!.emit('wheel', { deltaY: 100, stopPropagation: () => undefined } as never);
    expect(cells(stage).at(-1)).toBe('treasure-49'); // 50칸 = 17줄
    expect(cells(stage)).toHaveLength(17);
  });

  it('못 찾은 칸은 104번 그림에 듣지 않고, 찾은 칸은 왼쪽 단추에만 아이템 정보를 연다', async () => {
    const { stage, icons, ids } = open([0]);
    expect(icons.slice(0, 3)).toEqual([ids[0], 104, 104]);
    expect(texts(named(stage, 'treasure-1'))).toEqual(['No. 2: 미발견']);
    expect(named(stage, 'treasure-1').listenerCount('pointertap')).toBe(0);
    press(named(stage, 'treasure-0'), 0, 0, 2);
    expect(texts(stage)).not.toContain('속성:');
    press(named(stage, 'treasure-0'));
    await flush();
    expect(texts(stage)).toContain('속성:');
  });
});
