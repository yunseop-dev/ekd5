// 대화상자 키보드(Esc·Enter)·제목 없는 정보 창(167·285)·목록 창(282/242) 크기와 스크롤 — 원작 대화상자 관리자·`0x467fcd`·`0x471abc`·`0x470931`.
import { Container, EventBoundary, FederatedPointerEvent, Text, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoveRow, Tactic } from '../../src/data/master.js';
import { type GeneralInfoData, GeneralInfoWindow } from '../../src/scene/battleUi/generalInfo.js';
import { rememberGeneralInfoTab } from '../../src/scene/battleUi/generalInfoModel.js';
import { type MenuChild, battleMenuPosition, buildTableWindow, tableWindowRows } from '../../src/scene/battleUi/menus.js';
import { openItemInfo } from '../../src/scene/itemInfo.js';
import { messageBox } from '../../src/scene/saveDialog.js';
import { openTacticInfo, tacticInfoData } from '../../src/scene/tacticInfo.js';
import { compareTerrains, openTerrainListWindow, terrainEffectCell, terrainListIcons, terrainMoveCell } from '../../src/scene/terrainList.js';
import { cancelTopInfoWindow, confirmBox, dispatchDialogKey, infoWindowPosition, scrollThumb, scrollTopAt, setDialogPointer, setDialogSound } from '../../src/scene/town/winKit.js';

// 글자 폭 재기는 캔버스가 필요하다.
beforeEach(() => void vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40));
afterEach(() => {
  setDialogSound(() => undefined);
  vi.restoreAllMocks();
});
const settled = async (p: Promise<unknown>): Promise<boolean> => {
  let done = false;
  void p.then(() => (done = true));
  await Promise.resolve();
  await Promise.resolve();
  return done;
};
const ITEM = { itemId: 87, name: '콩', level: null, exp: null, attr: '도구', price: '100', effects: [], description: '', families: [] };
const itemHost = (stage: Container) => ({ stage, itemIcon: async () => null });

describe('대화상자 키보드', () => {
  it('Esc = 취소, Enter = 처음 초점 단추', async () => {
    const yes = confirmBox(new Container(), '확인', '?');
    expect(dispatchDialogKey('Enter')).toBe(true);
    expect(await yes).toBe(true);
    const no = confirmBox(new Container(), '확인', '?');
    dispatchDialogKey('Escape');
    expect(await no).toBe(false);
    const msg = messageBox(new Container(), { title: '저장', text: '?', buttons: ['예', '아니오'], icon: null });
    dispatchDialogKey('Escape');
    expect(await msg.answer).toBe(1);
  });

  it('맨 위 창만 받고, 누르고 있어 되풀이되는 키는 창을 닫지 않는다', async () => {
    const stage = new Container();
    const below = openItemInfo(itemHost(stage), ITEM);
    const above = openItemInfo(itemHost(stage), ITEM);
    dispatchDialogKey('Escape', true);
    expect(await settled(above)).toBe(false);
    dispatchDialogKey('Escape');
    expect(await settled(above)).toBe(true);
    expect(await settled(below)).toBe(false);
    dispatchDialogKey('Enter');
    expect(await settled(below)).toBe(true);
    expect(dispatchDialogKey('Escape')).toBe(false);
  });

  it('장수 정보(모달리스 166)는 Esc·Enter 로 닫히지 않고, 양 끝에서 앞/다음 장수로 돌지 않는다', async () => {
    const stage = new Container();
    const tacticInfo = vi.fn(async () => undefined);
    const data = (slot: number) => {
      return { personId: slot, name: `p${slot}`, belong: '', gold: null, className: '', level: 1, exp: 0, hp: 1, maxHp: 1, mp: 1, maxMp: 1, status: '정상', tactics: [{ id: 33, name: '책략', effect: '', mp: 4 }], ailments: 0, grades: [], aptitudes: [] } as unknown as GeneralInfoData;
    };
    rememberGeneralInfoTab(4);
    const win = new GeneralInfoWindow();
    win.show({ host: { stage, faceTexture: () => undefined, unitTexture: () => null, itemIcon: async () => null, tacticInfo }, dataOf: data, order: [3, 4] }, 4);
    expect(dispatchDialogKey('Escape')).toBe(false);
    expect(dispatchDialogKey('Enter')).toBe(false);
    expect(win.visible).toBe(true);
    const buttons: Container[] = [];
    let body: Container | null = null;
    const walk = (c: Container): void => {
      if (c.cursor === 'pointer' && c.listenerCount('pointerup')) buttons.push(c);
      if (c.label === 'list-body') body = c;
      c.children.forEach((k) => walk(k as Container));
    };
    walk(stage);
    // 단추 차례: 앞의 장수로, 다음 장수로, 닫음. 마지막 장수에서 「다음」은 꺼져 있다.
    expect(buttons.map((b) => b.cursor)).toHaveLength(2);
    // 책략 탭의 줄을 누르면 그 책략의 정보 창.
    vi.spyOn(body!, 'toLocal').mockReturnValue({ x: 5, y: 5 } as never);
    body!.emit('pointertap' as 'pointerdown', { button: 0, global: { x: 0, y: 0 }, stopPropagation: () => undefined } as unknown as FederatedPointerEvent);
    expect(tacticInfo).toHaveBeenCalledWith(33);
    expect(win.current).toBe(4);
  });
});

describe('제목 없는 정보 창(167·285)', () => {
  it('자리: 커서에서 열리고 오른쪽 절반이면 왼쪽으로, 세로는 비례해 올린다(`0x471abc`)', () => {
    expect(infoWindowPosition({ x: 100, y: 0 }, 200, 100)).toEqual({ x: 100, y: 0 });
    expect(infoWindowPosition({ x: 500, y: 240 }, 200, 100)).toEqual({ x: 300, y: 190 });
    expect(infoWindowPosition({ x: 320, y: 480 }, 200, 100)).toEqual({ x: 320, y: 380 });
  });

  it('책략 정보: 설명은 IMSG 150 + 번호, 범위 번호 0xFF 는 16·1 로 바꾼다(`0x40c372`·`0x471d89`·`0x471eb2`)', async () => {
    const t = { name: '선풍', effectType: 3, targetFaction: 0, rangePattern: 0xff, areaPattern: 0xff, mpCost: 6, animation: 2, learnLevel: [], raw: new Uint8Array() } as Tactic;
    const imsg: string[] = [];
    imsg[151] = '바람을 일으킨다.';
    const d = tacticInfoData([t, t], imsg, 1)!;
    expect(d).toMatchObject({ name: '선풍', effect: '공격 (바람)', mp: 6, description: '바람을 일으킨다.', rangeImage: 16, effectImage: 1 });
    const areas: string[] = [];
    const p = openTacticInfo({ stage: new Container(), tacticIcon: () => null, areaImage: async (f, n) => (areas.push(`${f}:${n}`), null) }, d);
    expect(areas).toEqual(['HITAREA.E5:16', 'EFFAREA.E5:1']);
    dispatchDialogKey('Escape');
    expect(await settled(p)).toBe(true);
  });
});

describe('정보 창의 마우스 닫기(`0x470931`·`0x4704da`)', () => {
  // Pixi 의 히트 검사·버블링을 그대로 탄다. 캔버스 없이 글자 히트 검사는 할 수 없어 늘 빗나간 것으로 둔다.
  beforeEach(() => {
    let proto = Text.prototype as object;
    while (!Object.prototype.hasOwnProperty.call(proto, 'containsPoint')) proto = Object.getPrototypeOf(proto) as object;
    vi.spyOn(proto as Text, 'containsPoint').mockReturnValue(false);
  });
  type Point = { x: number; y: number };
  const INSIDE = { x: 120, y: 73 };
  const OUTSIDE = { x: 620, y: 460 };
  const setup = (count = 1) => {
    const se: number[] = [];
    const stage = new Container();
    stage.eventMode = 'static';
    stage.hitArea = { contains: () => true };
    stage.enableRenderGroup();
    setDialogPointer({ x: 100, y: 100 });
    const windows = Array.from({ length: count }, () => openItemInfo(itemHost(stage), ITEM));
    setDialogSound((n) => se.push(n));
    const boundary = new EventBoundary(stage);
    const send = (type: 'pointerdown' | 'pointerup', p: Point, button: number): void => {
      updateRenderGroupTransforms(stage.renderGroup, true);
      const e = new FederatedPointerEvent(boundary);
      Object.assign(e, { type, button, pointerId: 1, pointerType: 'mouse', nativeEvent: {} });
      e.global.set(p.x, p.y);
      boundary.mapEvent(e);
    };
    const click = (p: Point, button: number): void => {
      send('pointerdown', p, button);
      send('pointerup', p, button);
    };
    /** 맨 위 창의 「확인」 단추 가운데. */
    const ok = (): Point => {
      updateRenderGroupTransforms(stage.renderGroup, true);
      const walk = (c: Container): Container[] => [c, ...c.children.flatMap((k) => walk(k as Container))];
      const view = walk(stage.children.at(-1) as Container).find((c) => c.cursor === 'pointer')!;
      return view.toGlobal({ x: 10, y: 8 });
    };
    return { se, stage, windows, send, click, ok };
  };

  it('열 때 SE00', () => {
    const se: number[] = [];
    setDialogSound((n) => se.push(n));
    void openItemInfo(itemHost(new Container()), ITEM);
    expect(se).toEqual([0]);
  });

  it.each(['안', '바깥', '「확인」 위'])('창 %s 오른쪽 단추 = 닫힘 + SE01 한 번', async (where) => {
    const t = setup();
    t.click(where === '안' ? INSIDE : where === '바깥' ? OUTSIDE : t.ok(), 2);
    expect(await settled(t.windows[0]!)).toBe(true);
    expect(t.se).toEqual([1]);
    expect(t.stage.children).toHaveLength(0);
  });

  it.each([INSIDE, OUTSIDE])('왼쪽 단추로는 안 닫힌다 %o', async (p) => {
    const t = setup();
    t.click(p, 0);
    expect(await settled(t.windows[0]!)).toBe(false);
    expect(t.se).toEqual([]);
  });

  it('「확인」 왼쪽 단추 = 누를 때 SE00(`0x473da7`) 뒤 떼면 닫힘. 빗나간 오른쪽 뗌은 소리가 없다', async () => {
    const t = setup();
    t.send('pointerup', t.ok(), 2);
    expect(t.se).toEqual([]);
    t.send('pointerdown', t.ok(), 0);
    expect(t.se).toEqual([0]);
    expect(await settled(t.windows[0]!)).toBe(false);
    t.send('pointerup', t.ok(), 0);
    expect(await settled(t.windows[0]!)).toBe(true);
    expect(t.se).toEqual([0]);
  });

  it.each(['바깥', '「확인」 위'])('창이 겹치면 %s 오른쪽 단추는 맨 위 하나만 닫는다', async (where) => {
    const t = setup(2);
    t.click(where === '바깥' ? OUTSIDE : t.ok(), 2);
    expect(await settled(t.windows[1]!)).toBe(true);
    expect(await settled(t.windows[0]!)).toBe(false);
    expect(t.se).toEqual([1]);
  });

  it('캔버스 밖 창(전장 지도)의 오른쪽 단추도 맨 위 하나만 SE01 과 함께 닫는다(`0x47059a`)', async () => {
    while (cancelTopInfoWindow()); // 앞 테스트가 열어 둔 창
    const t = setup(2);
    expect(cancelTopInfoWindow()).toBe(true);
    expect(await settled(t.windows[1]!)).toBe(true);
    expect(await settled(t.windows[0]!)).toBe(false);
    expect(t.se).toEqual([1]);
    expect(cancelTopInfoWindow()).toBe(true);
    expect(await settled(t.windows[0]!)).toBe(true);
    expect(cancelTopInfoWindow()).toBe(false);
    expect(t.se).toEqual([1, 1]);
  });

  it('창이 열리기 전에 누른 오른쪽 단추의 뗌에는 닫히지 않는다(전투 목록은 누르는 순간 연다)', async () => {
    const t = setup(0);
    t.send('pointerdown', OUTSIDE, 2);
    const p = openItemInfo(itemHost(t.stage), ITEM);
    for (const at of [OUTSIDE, INSIDE, t.ok()]) t.send('pointerup', at, 2);
    expect(await settled(p)).toBe(false);
  });
});

describe('책략·도구 목록 창(282/242)', () => {
  const art = { stone: null, marble: null, cmdIcon: () => null };
  const build = (n: number, firstRow = 0) =>
    buildTableWindow(art, 196, [{ title: '책략명', width: 70 }], Array.from({ length: n }, (_, i) => ({ cells: [`t${i}`], onClick: () => undefined })), () => undefined, { name: '가후', mp: 1, maxMp: 1 }, undefined, firstRow);
  const shown = (w: { children: MenuChild[] }): string[] => w.children.filter((c) => c.visible && c.labelText?.startsWith('t')).map((c) => c.labelText!);

  it('줄 수만큼 길어지되 5~23줄, 넘으면 스크롤 막대(`0x467fcd`)', () => {
    expect(tableWindowRows(1)).toEqual({ visible: 5, scroll: false });
    expect(tableWindowRows(23)).toEqual({ visible: 23, scroll: false });
    expect(tableWindowRows(40)).toEqual({ visible: 23, scroll: true });
    const w = build(40);
    expect(w.h).toBeLessThanOrEqual(480);
    expect(w.h).toBe(build(23).h);
    expect(w.w).toBe(build(23).w + 16);
  });

  it('굴리면 보이는 줄만 창 안에 있고, 끝까지 가면 마지막 줄이 보인다', () => {
    const w = build(40);
    expect(shown(w)).toHaveLength(23);
    expect(w.setTop(3)).toBe(true);
    expect(shown(w)[0]).toBe('t3');
    w.setTop(99);
    expect(w.top()).toBe(17);
    expect(shown(w).at(-1)).toBe('t39');
    expect(w.setTop(99)).toBe(false);
    const last = w.children.find((c) => c.labelText === 't39')!;
    expect(last.y + last.menuH!).toBeLessThan(w.children.at(-1)!.y);
    expect(shown(build(40, 5))[0]).toBe('t5');
  });

  it('스크롤 막대: 화살표 한 줄, 궤도 한 쪽, 손잡이 끌기', () => {
    const w = build(40);
    const bar = w.children.find((c) => c.onPress)!;
    const H = bar.menuH!;
    expect(bar.onPress!(H - 2)).toBeNull();
    expect(w.top()).toBe(1);
    bar.onPress!(H - 20);
    expect(w.top()).toBe(17);
    bar.onPress!(2);
    expect(w.top()).toBe(16);
    w.setTop(0);
    const drag = bar.onPress!(18)!;
    drag(H);
    expect(w.top()).toBe(17);
    drag(0);
    expect(w.top()).toBe(0);
    for (const top of [0, 5, 17]) expect(scrollTopAt(359, 40, 23, scrollThumb(359, 40, 23, top).y)).toBe(top);
  });

  it('자리: 부대가 맵 화면 왼쪽 절반이면 +64, 아니면 −(폭 + 16). 세로 가운데 맞춤(`0x4681de`~, 영상 S_01 168s)', () => {
    const view = { w: 624, h: 384 };
    expect(battleMenuPosition({ x: 298, y: 250 }, 83, 116, view)).toEqual({ x: 362, y: 216 });
    expect(battleMenuPosition({ x: 400, y: 250 }, 83, 116, view)).toEqual({ x: 301, y: 216 });
    // 아래쪽 한계는 맵 화면 높이 384 이고 툴바 56 을 더하지 않는다(`0x4682cc`).
    expect(battleMenuPosition({ x: 298, y: 392 }, 83, 116, view).y).toBe(384 - 116);
    expect(battleMenuPosition({ x: 298, y: 56 }, 83, 116, view).y).toBe(22);
    // 책략 21줄 목록(영상 s45 2401 s): 툴바를 덮고 y 0 에서 시작해, 마지막 줄이 맵 아래 가장자리 스크롤 띠(48px) 밖에 온다.
    for (const y of [56, 250, 392]) expect(battleMenuPosition({ x: 298, y }, 197, 427, view).y).toBe(0);
  });
});

describe('지형 정보 일람(335)', () => {
  const row = (eff: number, cost: number): MoveRow => ({ terrainEffect: new Array(30).fill(eff), moveCost: new Array(30).fill(cost) });
  it('지형 효과 글자(`0x46ece3`)와 소비 이동력(`0x46edfe`)', () => {
    expect([13, 12, 11, 10, 9, 8].map((v) => terrainEffectCell(row(v, 1), 0).text)).toEqual(['★', '★', '◎', '○', '△', '×']);
    expect(terrainEffectCell(row(12, 0xff), 0).text).toBe('--'); // 못 들어가는 지형
    expect(terrainMoveCell(row(10, 3), 0).text).toBe('3');
    expect(terrainMoveCell(row(10, 0xff), 0).text).toBe('--');
  });
  it('속성 그림은 불·물·땅·바람 차례로 쓸 수 있는 것만(`0x46e97c`~)', () => {
    expect(terrainListIcons(0)).toEqual([0, 10]); // 평지: 불·바람
    expect(terrainListIcons(3)).toEqual([15, 10]); // 황무지: 땅·바람
    expect(terrainListIcons(12)).toEqual([]);
  });
  it('머리 정렬: 지형은 번호 순, 계열은 값이 큰 것부터(`0x46ebd6`)', () => {
    const t = [{ terrainEffect: [8, 12], moveCost: [1, 2] }];
    expect(compareTerrains('effect', t, 0, 0, 1)).toBeLessThan(0);
    expect(compareTerrains('effect', t, 1, 0, 1)).toBeGreaterThan(0);
  });
  it('목록에 초점이 있으면 위·아래·End·Home 으로 고른 줄이 움직이고 보이게 굴러간다(SysListView32)', async () => {
    const stage = new Container();
    const p = openTerrainListWindow({ stage, moveTable: [], terrainIcon: () => null, tacticIcon: () => null });
    const walk = (c: Container): Container[] => [c, ...c.children.flatMap((k) => walk(k as Container))];
    // 보이는 줄 가운데 고른 줄(띠가 켜진 줄)의 지형 번호.
    const state = (): { first: number; picked: number[] } => {
      const rows = walk(stage).filter((c) => c.label?.startsWith('terrain-row-') && c.parent!.parent!.visible);
      const n = (c: Container): number => Number(c.label.slice('terrain-row-'.length));
      return { first: n(rows[0]!), picked: rows.filter((c) => c.children[1]!.visible).map(n) };
    };
    expect(state()).toEqual({ first: 0, picked: [] });
    dispatchDialogKey('ArrowDown'); // 닫음 → 목록
    expect(state().picked).toEqual([]);
    dispatchDialogKey('ArrowDown');
    dispatchDialogKey('ArrowDown');
    expect(state()).toEqual({ first: 0, picked: [1] });
    dispatchDialogKey('End');
    expect(state().picked).toEqual([27]);
    expect(state().first).toBeGreaterThan(0);
    dispatchDialogKey('Home');
    expect(state()).toEqual({ first: 0, picked: [0] });
    dispatchDialogKey('Tab');
    expect(state().picked).toEqual([]); // 초점을 잃으면 푼다
    dispatchDialogKey('Escape');
    expect(await settled(p)).toBe(true);
  });
  it('창을 열고 Esc 로 닫는다', async () => {
    const p = openTerrainListWindow({ stage: new Container(), moveTable: [], terrainIcon: () => null, tacticIcon: () => null });
    dispatchDialogKey('Escape');
    expect(await settled(p)).toBe(true);
  });
});
