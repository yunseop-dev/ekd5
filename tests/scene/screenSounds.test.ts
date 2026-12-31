// 마을·창 화면 소리: 장수 선택(`0x45f85d`·`0x4609a8`), 상점(`0x467374`·`0x46fd9d`·`0x46fdad`·`0x47046a`), 장비(`0x46dd83`·`0x46dfd5`),
// 탭·콤보(`0x46a2d8`·`0x46beb8`), 목록 머리(`0x465892`), 장수 일람(`0x47d070`), 툴바(`0x4657b3`).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Container, type Rectangle, Text, type FederatedPointerEvent } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { openGeneralListWindow, openItemListWindow } from '../../src/scene/hud/windows.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import { openTerrainListWindow } from '../../src/scene/terrainList.js';
import { openEquipScreen } from '../../src/scene/town/equipScreen.js';
import type { TownScreenHost } from '../../src/scene/town/host.js';
import { openBuyScreen, openForcedSellScreen, openSellScreen } from '../../src/scene/town/shopScreen.js';
import { nameClassCombo } from '../../src/scene/town/shopWidgets.js';
import { openSortieScreen } from '../../src/scene/town/sortieScreen.js';
import { combo, dispatchDialogKey, dx, listView, makeWindow, setDialogSound, setDialogWait, tabs } from '../../src/scene/town/winKit.js';
import { bagCount, grantItem } from '../../src/town/inventory.js';
import { itemKind } from '../../src/town/items.js';
import { personSheet } from '../../src/town/personSheet.js';
import { shopStock } from '../../src/town/shop.js';
import type { SortieRoster } from '../../src/town/sortieModel.js';
import { GameState } from '../../src/vm/state.js';
import { setup as battleSetup } from '../battle/resultSetup.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

type Any = Record<string, any>;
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
  vi.restoreAllMocks();
});

const ev = (b = 0): FederatedPointerEvent => ({ button: b, global: { x: 0, y: 0 }, stopPropagation: () => undefined }) as unknown as FederatedPointerEvent;
const all = (c: Container): Container[] => [c, ...c.children.flatMap((k) => all(k as Container))];
const fire = (c: Container, type: string, b = 0): void => void c.emit(type as 'pointerdown', ev(b));
/** 보이는 것만(상점의 두 목록 가운데 숨은 탭은 뺀다). */
const shown = (c: Container): Container[] => (c.visible ? [c, ...c.children.flatMap((k) => shown(k as Container))] : []);
/** 한 번 누르기(누름 → 뗌 → 탭). */
const press = (c: Container, b = 0): void => {
  now += 1000;
  for (const t of b === 2 ? ['rightdown', 'pointerdown', 'pointerup', 'pointertap'] : ['pointerdown', 'pointerup', 'pointertap']) fire(c, t, b);
};
/** 그 글자가 바로 든 누를 수 있는 것(맨 위). */
const byText = (root: Container, text: string | RegExp): Container =>
  shown(root)
    .filter((c) => (['pointertap', 'pointerup', 'pointerdown'] as const).some((t) => c.listenerCount(t)) && c.children.some((t) => t instanceof Text && (typeof text === 'string' ? t.text === text : text.test(t.text))))
    .at(-1)!;
const flush = () => new Promise((r) => setTimeout(r, 0));
const take = (): number[] => se.splice(0);
const clickRow = (root: Container, row: number): void => {
  const body = shown(root).find((c) => c.label === 'list-body')!;
  vi.spyOn(body, 'toLocal').mockReturnValue({ x: 5, y: row * 17 + 5 } as never);
  press(body);
};

/** 맨 위에 뜬 아이템 정보 창의 아이템 이름(없으면 null). */
const infoTitle = (stage: Container): string | null => {
  const texts = all(stage).filter((c): c is Text => c instanceof Text).map((t) => t.text);
  const at = texts.indexOf('속성:');
  return at < 0 ? null : texts.slice(0, at).filter((t) => !['Lv', 'Exp', 'MAX', ''].includes(t) && !/^ *\d+(\/100)?$/.test(t)).at(-1)!;
};
const closeInfo = (stage: Container): void => {
  press(byText(stage, '확인'));
  se.splice(0);
};

describe('공용 위젯 소리', () => {
  it('탭: 다른 탭으로 바뀔 때만 SE00 한 번(마우스·키보드), 오른쪽 단추는 무시', () => {
    const win = makeWindow(new Container(), '', 100, 100);
    const on = vi.fn();
    const t = tabs(win.body, 0, 0, 100, 50, ['가', '나'], on);
    press(byText(win.body, '가'));
    press(byText(win.body, '나'), 2);
    expect([take(), on.mock.calls]).toEqual([[], []]);
    press(byText(win.body, '나'));
    expect(take()).toEqual([0]);
    win.setFocus(() => [t.focus('t')]);
    dispatchDialogKey('ArrowLeft');
    dispatchDialogKey('ArrowLeft');
    expect([take(), on.mock.calls]).toEqual([[0], [[1], [0]]]);
    win.destroy();
  });

  it('콤보: 장수 콤보만 펼침 SE00·다른 것 고름 SE00·Esc SE01, 환경설정 콤보는 조용하다', () => {
    for (const sound of [true, false]) {
      const win = makeWindow(new Container(), '', 100, 100);
      const c = combo(win.body, win.body, 0, 0, 50, ['가', '나'], 0, () => undefined, sound);
      win.setFocus(() => [c.focus('c')]);
      const box = all(win.body).find((k) => k.listenerCount('pointerdown'))!;
      const got: number[][] = [];
      press(box);
      got.push(take());
      press(byText(win.body, '나'));
      got.push(take());
      press(box);
      take();
      press(byText(win.body, '나')); // 같은 것
      got.push(take());
      press(box);
      take();
      dispatchDialogKey('Escape');
      got.push(take());
      expect(got).toEqual(sound ? [[0], [0], [], [1]] : [[], [], [], []]);
      win.destroy();
    }
  });

  it('구입 창의 이름·병과 콤보도 같다', () => {
    const win = makeWindow(new Container(), '', 100, 100);
    const c = nameClassCombo(win.body, win.body, 0, 0, 90, [{ name: '가', cls: 'x' }, { name: '나', cls: 'y' }], 0, () => undefined);
    win.setFocus(() => [c.focus('c')]);
    const box = all(win.body).find((k) => k.listenerCount('pointerdown'))!;
    press(box);
    dispatchDialogKey('Escape');
    expect(take()).toEqual([0, 1]);
    press(box);
    press(byText(win.body, '나'));
    expect(take()).toEqual([0, 0]);
    c.setEnabled(false);
    press(box);
    expect(take()).toEqual([]);
    win.destroy();
  });

  it('정렬되는 목록 머리: 왼쪽 단추를 누르는 순간 SE00 한 번', () => {
    const root = new Container();
    const l = listView<number>(root, 0, 0, 100, 100, [{ title: '머리', width: 80 }], { compare: (_c, a, b) => a - b });
    l.setRows([2, 1].map((data) => ({ cells: [String(data)], data })));
    const heads = (): Container => all(root).find((c) => c.eventMode === 'static' && c.listenerCount('pointerdown') && c.listenerCount('pointertap') && c.label !== 'list-body')!;
    fire(heads(), 'pointerdown', 2);
    expect(take()).toEqual([]);
    fire(heads(), 'pointerdown');
    expect(take()).toEqual([0]);
    fire(heads(), 'pointertap');
    expect(take()).toEqual([]);
  });

  it('지형 정보: 탭은 SE00 한 번뿐(이중으로 나지 않는다)', () => {
    const stage = new Container();
    void openTerrainListWindow({ stage, moveTable: [], terrainIcon: () => null, tacticIcon: () => null });
    press(byText(stage, '소비 이동력'));
    expect(take()).toEqual([0]);
    const head = all(stage).find((c) => c.eventMode === 'static' && c.listenerCount('pointerdown') && c.listenerCount('pointertap') && c.cursor !== 'pointer')!;
    press(head);
    expect(take()).toEqual([0]);
  });
});

describe('장수 선택', () => {
  const roster: SortieRoster = { candidates: [0, 1, 2, 3], forcedCount: 1, max: 2, skipDialog: false };
  const open = async (extra: Partial<TownScreenHost> = {}, r: SortieRoster = roster) => {
    const state = new GameState();
    const stage = new Container();
    const host = { ...extra, stage, state, itemIcon: async () => null, faceTexture: () => undefined, unitTexture: async () => null, unitPalette: () => [], paletteColor: () => null } as TownScreenHost;
    let result: number[] | null | undefined;
    void openSortieScreen(host, r).then((v) => (result = v));
    await flush();
    await flush();
    return { stage, result: () => result };
  };
  const part = (stage: Container, label: string): Container => all(stage).find((c) => c.label === label)!;
  /** 판 안 좌표(px)의 마우스 이벤트. */
  const at = (panel: Container, x: number, y: number, b = 0): FederatedPointerEvent => ({ ...ev(b), buttons: 0, global: panel.toGlobal({ x, y }) }) as unknown as FederatedPointerEvent;
  const send = (panel: Container, type: string, x: number, y: number, b = 0): void => void panel.emit(type as 'pointerdown', at(panel, x, y, b));
  const tap = (panel: Container, x: number, y: number, b = 0): void => {
    now += 1000;
    send(panel, 'pointerdown', x, y, b);
    send(panel, 'pointerup', x, y, b);
  };
  /** 격자 첫 줄 i 번째 칸 · 출진장수 첫 줄 i 번째 칸 안의 한 점. */
  const cell = (i: number): [number, number] => [8 + 56 * i + 5, 8 + 5];
  const slot = (i: number): [number, number] => [50 * i + 10, 20];
  const nameOf = (stage: Container, id: number): Text => part(stage, `sortie-cell-${id}`).children.findLast((c): c is Text => c instanceof Text && c.y === 48)!;
  const lit = (stage: Container, ids = [1, 2, 3]): number[] => ids.filter((id) => !!(nameOf(stage, id).style.stroke as { color?: number } | null)?.color);

  it('넣기 SE15, 빼기 SE01, 강제·정원 초과·오른쪽 단추는 조용하다. 「결정」은 단추 SE00 뒤 SE05', async () => {
    const { stage, result } = await open();
    const [grid, lower] = [part(stage, 'sortie-grid'), part(stage, 'sortie-lower')];
    const got: number[][] = [];
    const hit = (panel: Container, p: [number, number], b = 0): void => {
      tap(panel, ...p, b);
      got.push(take());
    };
    hit(grid, cell(0)); // 강제
    hit(grid, cell(1), 2); // 오른쪽
    hit(grid, cell(1)); // 넣기
    hit(grid, cell(2)); // 정원 초과
    hit(grid, cell(1)); // 빼기
    hit(grid, cell(1));
    expect(got).toEqual([[], [], [15], [], [1], [15]]);
    hit(lower, slot(1)); // 출진장수 칸
    expect(got.at(-1)).toEqual([1]);
    hit(grid, cell(1));
    press(byText(stage, '결정'));
    await flush();
    expect([take(), result()]).toEqual([[0, 5], [0, 1]]);
  });

  it('칸은 뗄 때 커서 밑의 장수를 고른다. 판 밖에서 시작한 누름은 버린다', async () => {
    const { stage, result } = await open();
    const grid = part(stage, 'sortie-grid');
    send(grid, 'pointerup', ...cell(1));
    expect(take()).toEqual([]);
    send(grid, 'pointerdown', ...cell(1));
    send(grid, 'pointerup', ...cell(2));
    expect(take()).toEqual([15]);
    press(byText(stage, '결정'));
    await flush();
    expect(result()).toEqual([0, 2]);
  });

  it('오른쪽 단추: 격자·출진장수 칸의 장수 정보를 후보 차례로 열고, 고른 장수는 그대로다. 빈 칸은 조용하다', async () => {
    const personInfo = vi.fn(async () => undefined);
    const { stage, result } = await open({ personInfo });
    const [grid, lower] = [part(stage, 'sortie-grid'), part(stage, 'sortie-lower')];
    tap(grid, ...cell(1)); // 1번을 넣는다
    take();
    tap(grid, ...cell(2), 2);
    tap(lower, ...slot(1), 2);
    tap(lower, ...slot(5), 2); // 빈 칸
    expect(personInfo.mock.calls).toEqual([[2, [0, 1, 2, 3]], [1, [0, 1, 2, 3]]]);
    expect(take()).toEqual([]);
    press(byText(stage, '결정'));
    await flush();
    expect(result()).toEqual([0, 1]);
  });

  it('정렬 단추 위: 올림과 오른쪽 단추는 밑의 격자 칸이 받고, 왼쪽 단추만 정렬한다', async () => {
    const personInfo = vi.fn(async () => undefined);
    const ids = Array.from({ length: 28 }, (_, i) => i);
    const { stage } = await open({ personInfo }, { ...roster, candidates: ids });
    const btns = part(stage, 'sort-buttons');
    // 단추 왼쪽 위 = 격자 안 (300, 244) → 6번째 열·4번째 줄.
    tap(btns, 310, 250, 2);
    expect(personInfo.mock.calls.length).toBe(1);
    const id = (personInfo.mock.calls as unknown as number[][])[0]![0]!;
    expect([take(), id > 0]).toEqual([[], true]);
    send(btns, 'pointermove', 310, 250);
    expect(lit(stage, ids.slice(1))).toEqual([id]);
    tap(btns, 310, 250);
    expect([take(), personInfo.mock.calls.length]).toEqual([[0], 1]);
  });

  it('정렬 단추: 누르는 동안 글자가 (+2,+4) 로 내려가고 칸 올림이 없으며, 뗀 자리의 단추가 실행된다(`0x460002`·`0x460063`)', async () => {
    const { stage } = await open();
    const btns = part(stage, 'sort-buttons');
    const grid = part(stage, 'sortie-grid');
    /** 단추 글자들의 [글자, 단추 안 x, y](그림자 → 글자 차례). */
    const drawn = (): [string, number, number][] => btns.children.filter((c): c is Text => c instanceof Text).map((t) => [t.text, t.x - 304, t.y - 244]);
    const idle = [['부대속성순', 2, 4], ['부대속성순', 0, 0], ['< 레벨 >순', 2, 26], ['< 레벨 >순', 0, 22]];
    expect(drawn()).toEqual(idle);
    const before = lit(stage);
    send(btns, 'pointerdown', 310, 250);
    expect([take(), drawn()]).toEqual([[0], [['부대속성순', 2, 4], ['< 레벨 >순', 2, 26], ['< 레벨 >순', 0, 22]]]);
    send(grid, 'pointermove', ...cell(2));
    expect(lit(stage)).toEqual(before);
    send(btns, 'globalpointermove', 310, 270); // 둘째 단추로 끈다
    expect(drawn()).toEqual([['부대속성순', 2, 4], ['부대속성순', 0, 0], ['< 레벨 >순', 2, 26]]);
    send(btns, 'pointerup', 310, 270);
    const color = (): number[] => btns.children.filter((c): c is Text => c instanceof Text).map((t) => t.style.fill as number);
    expect([drawn(), color()]).toEqual([idle, [0, 0x909090, 0, 0xffffff]]); // 지금 정렬은 흰색
    // 단추 밖에서 떼면 취소.
    send(btns, 'pointerdown', 310, 250);
    send(btns, 'globalpointermove', 200, 100);
    send(btns, 'pointerupoutside', 200, 100);
    expect(color()).toEqual([0, 0x909090, 0, 0xffffff]);
    send(grid, 'pointermove', ...cell(2));
    expect(lit(stage)).not.toEqual([]);
    tap(btns, 310, 250); // 다음 시험을 위해 처음 정렬로
  });

  it('빈 곳으로 옮기면 이름 테두리만 지우고 정보는 남긴다. 누른 뒤에는 커서 밑을 다시 판정한다(`0x45eae9`·`0x45f9b5`)', async () => {
    const { stage } = await open();
    const [grid, lower] = [part(stage, 'sortie-grid'), part(stage, 'sortie-lower')];
    const info = (): Container => lower.parent!.children[lower.parent!.children.indexOf(lower) + 1] as Container;
    send(grid, 'pointermove', ...cell(2));
    expect(lit(stage)).toEqual([2]);
    const kept = info().children[0];
    for (const [panel, x, y] of [[grid, 8 + 56 * 5, 20], [grid, 3, 3], [lower, 60, 20]] as const) {
      send(grid, 'pointermove', ...cell(2));
      send(panel, 'pointermove', x, y); // 빈 격자 칸 · 여백 · 빈 출진장수 칸
      expect(lit(stage)).toEqual([]);
      expect(info().children[0]).toBe(kept); // 오른쪽 정보는 다시 그리지 않는다
    }
    tap(grid, ...cell(1)); // 격자에서 넣으면 커서 밑 칸이 그대로 올림 상태다
    expect(lit(stage)).toEqual([1]);
    tap(lower, ...slot(1)); // 출진장수 마지막 칸에서 빼면 커서 밑이 비어 테두리가 없다
    expect(lit(stage)).toEqual([]);
  });

  it('출진장수 칸에서 빼면 당겨진 다음 장수가 바로 올림 상태가 된다(`0x45fa4a`)', async () => {
    const { stage } = await open({}, { ...roster, max: 3 });
    const grid = part(stage, 'sortie-grid');
    for (const i of [1, 2]) tap(grid, ...cell(i));
    tap(part(stage, 'sortie-lower'), ...slot(1));
    expect(lit(stage)).toEqual([2]);
  });

  it('정렬 단추의 판정은 88×16, 격자 안 (300,244)·(300,266) 이다(표 0x48f7f0)', async () => {
    const { stage } = await open();
    const hit = part(stage, 'sort-buttons').hitArea!;
    const inside = [[300, 244], [387, 259], [300, 266], [387, 281]].map(([x, y]) => hit.contains(x!, y!));
    const outside = [[299, 244], [388, 244], [300, 260], [300, 265], [300, 282]].map(([x, y]) => hit.contains(x!, y!));
    expect([inside, outside]).toEqual([[true, true, true, true], [false, false, false, false, false]]);
  });

  it('「취소」는 단추 SE00 뿐', async () => {
    const { stage, result } = await open();
    press(byText(stage, '취소'));
    await flush();
    expect([take(), result()]).toEqual([[0], null]);
  });
});

describe.skipIf(!hasDataDir)('상점·장비·일람(실제 DATA.E5)', () => {
  const make = () => {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    const m = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const state = new GameState();
    state.loadPersons(m.persons);
    state.loadItems(m.items);
    state.loadBattleData(m.classes, m.moveTable, null);
    state.shops = m.shops;
    state.scenarioN = 2;
    state.gold = 99999;
    for (const id of [1, 2]) state.partyMembers.add(id);
    const stage = new Container();
    const host = { stage, state, itemIcon: async () => null, faceTexture: () => undefined, unitTexture: async () => null, unitPalette: () => [], paletteColor: () => null } as TownScreenHost;
    return { state, stage, host };
  };

  it('구입: 줄 SE00 → 장비 「구입」 SE00·SE09, 도구 「구입」은 SE00 뿐', async () => {
    const { state, stage, host } = make();
    void openBuyScreen(host);
    await flush();
    const sheet0 = shopStock(state.shops, 2);
    const worn = personSheet(state, 0).weapon!.itemId;
    clickRow(stage, 0);
    const row = take();
    expect(row).toEqual([0]);
    press(byText(stage, '구입'));
    await flush();
    expect(take()).toEqual([0, 9]);
    expect([personSheet(state, 0).weapon?.itemId, personSheet(state, 0).weapon?.exp]).toEqual([sheet0.weapons[0]!, 0]); // 산 자리에서 바로 장비한다
    expect(bagCount(state, worn)).toBe(1);
    press(byText(stage, '도구상'));
    expect(take()).toEqual([0]);
    clickRow(stage, 0);
    expect(take()).toEqual([0]);
    press(byText(stage, '구입'));
    await flush();
    expect(take()).toEqual([0]);
    expect(bagCount(state, sheet0.tools[0]!)).toBe(1);
  });

  it('구입 창 장비 칸: 오른쪽 단추 = 아이템 정보, 왼쪽은 조용, 도구상 탭과 빈 칸은 듣지 않는다', async () => {
    const { state, stage, host } = make();
    void openBuyScreen(host);
    await flush();
    const slots = (): Container[] => all(stage).filter((c) => c.listenerCount('pointertap') && c.children.length === 0 && c.hitArea && c.label !== 'list-body' && Math.round((c.hitArea as Rectangle).width) === dx(79));
    const sheet = personSheet(state, 0);
    const worn = [sheet.weapon, sheet.armor, sheet.aux].filter((v) => v !== null);
    expect(slots().length).toBe(worn.length);
    press(slots()[0]!);
    expect([take(), infoTitle(stage)]).toEqual([[], null]);
    press(slots()[0]!, 2);
    expect([take(), infoTitle(stage)]).toEqual([[0], state.items[worn[0]!.itemId]!.name]);
    closeInfo(stage);
    press(byText(stage, '도구상'));
    expect(slots()).toEqual([]);
  });

  it('구입·장비의 장수 콤보: 펼침·고름 SE00, 「다음」 단추는 SE00 한 번', async () => {
    for (const [openIt, nextText] of [[openBuyScreen, '다음'], [openEquipScreen, '다음 장수로']] as const) {
      const { state, stage, host } = make();
      void openIt(host);
      await flush();
      press(byText(stage, nextText));
      expect(take()).toEqual([0]);
      const name = (id: number): RegExp => new RegExp(`^${state.personName(id)}`);
      press(byText(stage, name(1)));
      expect(take()).toEqual([0]);
      press(byText(stage, name(2)));
      expect(take()).toEqual([0]);
      press(byText(stage, name(2)));
      expect(take()).toEqual([0]);
    }
  });

  it('매각: 줄 SE00 → 「매각」 SE00·SE10(장비·도구), 창고가 가득 차 연 창은 SE10 없음', async () => {
    const { state, stage, host } = make();
    const stock = shopStock(state.shops, 2);
    grantItem(state, stock.weapons[0]!, 1);
    grantItem(state, stock.tools[0]!, 2);
    void openSellScreen(host);
    await flush();
    clickRow(stage, 0);
    expect(take()).toEqual([0]);
    press(byText(stage, '매각'));
    await flush();
    expect(take()).toEqual([0, 10]);
    press(byText(stage, '도구상'));
    expect(take()).toEqual([0]);
    clickRow(stage, 0);
    take();
    press(byText(stage, '매각'));
    await flush();
    expect(take()).toEqual([0, 10]);
    expect([bagCount(state, stock.weapons[0]!), bagCount(state, stock.tools[0]!)]).toEqual([0, 1]);

    const f = make();
    grantItem(f.state, stock.weapons[0]!, 200);
    void openForcedSellScreen(f.host, { itemId: stock.weapons[0]!, level: 1, exp: 0 });
    clickRow(f.stage, 0);
    take();
    await flush();
    press(byText(f.stage, '예')); // 말풍선 없이 보통 예/아니오 상자(340)
    await flush();
    expect(take()).toEqual([0]);
  });

  it('장비: 끼우면 SE09, 풀면 SE01, 빈 칸은 조용, 창고가 가득이면 SE00', async () => {
    const { state, stage, host } = make();
    const slotOf = (i: number): Container => all(stage).filter((c) => c.listenerCount('pointertap') && c.cursor === 'pointer' && c.children.length === 0 && c.hitArea)[i]!;
    void openEquipScreen(host);
    await flush();
    const weapon = personSheet(state, 0).weapon;
    expect(weapon).toBeTruthy();
    // 오른쪽 단추 = 낀 아이템의 정보(SE00), 해제하지 않는다. 닫은 뒤에는 그대로 해제된다.
    press(slotOf(0), 2);
    expect([take(), !!personSheet(state, 0).weapon, infoTitle(stage)]).toEqual([[0], true, state.items[weapon!.itemId]!.name]);
    closeInfo(stage);
    expect(infoTitle(stage)).toBeNull();
    press(slotOf(0));
    expect([take(), !!personSheet(state, 0).weapon]).toEqual([[1], false]);
    press(slotOf(0));
    press(slotOf(0), 2); // 빈 칸
    expect([take(), infoTitle(stage)]).toEqual([[], null]);
    clickRow(stage, 0);
    expect([take(), !!personSheet(state, 0).weapon]).toEqual([[9], true]);
    const filler = state.items.findIndex((it) => it && itemKind(it) === 'weapon');
    grantItem(state, filler, 200);
    press(slotOf(0));
    expect([take(), !!personSheet(state, 0).weapon]).toEqual([[0], true]);
  });

  it('소유 아이템 일람 탭 SE00, 장수 일람 아군/적군은 편이 바뀔 때만 SE00', async () => {
    const { stage, host } = make();
    void openItemListWindow(host);
    const tab = all(stage).filter((c) => c.listenerCount('pointerdown') && c.cursor === 'pointer' && c.children.some((t) => t instanceof Text));
    press(tab.find((c) => /도구/.test((c.children.find((t) => t instanceof Text) as Text).text))!);
    expect(take()).toEqual([0]);

    const b = battleSetup();
    const st = new Container();
    void openGeneralListWindow({ stage: st, state: b.state, battle: b.session, itemIcon: async () => null });
    press(byText(st, '아군'));
    expect(take()).toEqual([]);
    press(byText(st, '적군'));
    expect(take()).toEqual([0]);
    press(byText(st, '적군'));
    expect(take()).toEqual([]);
  });
});

describe('PixiRenderer', () => {
  const proto = PixiRenderer.prototype as unknown as Any;
  it('켜진 툴바 단추를 왼쪽으로 누르면 SE00, 꺼졌거나 오른쪽이거나 창이 떠 있으면 조용하다', () => {
    const run = (enabled: boolean, b: number, open: boolean): unknown[] => {
      const r = Object.create(proto) as Any;
      Object.assign(r, { battleMenu: new Container(), battleMenuSize: { w: 0, h: 0 }, battleViewVisible: false, hudWindowOpen: open, playSe: vi.fn(), canvasToStage: () => ({ x: 5, y: 5 }) });
      r.frame = { hitButton: () => ({ cmd: 1 }), isEnabled: () => enabled, setPressed: () => undefined };
      r.battleMenu.visible = false;
      proto['hudPointerDown'].call(r, { button: b });
      return r.playSe.mock.calls;
    };
    expect([run(true, 0, false), run(false, 0, false), run(true, 2, false), run(true, 0, true)]).toEqual([[[0, 'idle']], [], [], []]);
  });

  it('마을에서는 처음 상태(보임)로 남은 빈 전투 메뉴가 툴바 앞 단추를 가리지 않는다', () => {
    const r = Object.create(proto) as Any;
    Object.assign(r, { battleMenu: new Container(), battleMenuSize: { w: 83, h: 116 }, battleViewVisible: false, hudWindowOpen: false, playSe: vi.fn(), canvasToStage: () => ({ x: 20, y: 30 }) });
    r.frame = { hitButton: () => ({ cmd: 104 }), isEnabled: () => true, setPressed: () => undefined };
    expect([proto['hudPointerDown'].call(r, { button: 0 }), r.pressedCmd]).toEqual([true, 104]);
  });

  it('전투 중 장수 일람의 줄: 장수 정보를 열고 맵을 그 부대로 옮긴다(`0x47d040` → `0x457278`)', async () => {
    const r = Object.create(proto) as Any;
    const setActive = vi.fn();
    Object.assign(r, { showGeneralInfo: vi.fn(), focusBattleUnit: vi.fn(async () => undefined), generalInfo: { setActive } });
    await proto['openGeneralInfoOf'].call(r, { slot: 3 });
    expect([r.showGeneralInfo.mock.calls, r.focusBattleUnit.mock.calls, setActive.mock.calls]).toEqual([[[3]], [[3]], [[true]]]);
  });
});
