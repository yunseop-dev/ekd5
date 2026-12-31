// 메뉴로 여는 창(D20): 환경설정(KANKYOU 189×219)·소유 아이템 일람(325 288×209)·보물 도감(333 + 칸 334 109×40)·
// 장수 일람(186 397×177)·버전 정보(348). 배치는 RT_DIALOG 좌표(DLU × 1.5) 그대로, 바탕은 대리석 무늬(winKit).
// 영상 [확인]: 2385s 환경설정(체크 5개·라디오 2묶음·「대화 상자의 상태 타이프 1」·OK/취소), 705s 소유 아이템 일람(탭 「무기 일람」
// 「도구 일람」, 열 「이름/소유자/속성/효과/Lv/Exp/특수효과」, 「의천검 조조 검 +16 1 0 있음」), 725s 보물 도감(3열 칸 「No. 3: 의천검 /
// 공격 방어 보조」, 못 찾은 칸 「No. 1: 미발견」 연한 글씨, 아래 「지금까지 발견한 보물: 1 / 50」·닫음).
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import type { Item } from '../../data/master.js';
import { INITIAL_SORT, type SortedColumn, stretchColumns } from '../../town/listSort.js';
import { COLUMNS, type ItemRow, LIST_COLUMNS, itemRowCompare, ownedEquipRows, ownedToolRows } from '../../town/shopModel.js';
import { itemEfficacyName } from '../../town/shop.js';
import type { BattleSession } from '../../battle/session.js';
import { GENERAL_COLUMNS, type GeneralRow, battleGeneralRows, compareGenerals, generalCells, generalColors, partyGeneralRows, sortGenerals } from '../../town/generalList.js';
import type { GameState } from '../../vm/state.js';
import { treasureIds } from '../../vm/systemRecord.js';
import type { FocusControl } from '../town/dialogFocus.js';
import { C, button, combo, dx, dy, groupBox, label, listClientWidth, listView, makeWindow, playDialogSound, sunken, tabs, type ListView } from '../town/winKit.js';
import { itemInfoData, openItemInfo } from '../itemInfo.js';
import { DEFAULT_SETTINGS, DIALOG_TYPE_NAMES, type DialogType, type GameSettings, getSettings, saveSettings } from './gameSettings.js';

export interface WindowHost {
  stage: Container;
  state: GameState;
  itemIcon(itemId: number, size: 16 | 32): Promise<Texture | null>;
  /** 전투 중이면 그 전투(장수 일람이 싸움터의 부대를 보인다). */
  battle?: BattleSession | null;
  /** 장수 일람의 줄을 누르면 여는 「장수 정보」 창. */
  generalInfo?(row: GeneralRow): Promise<void>;
  /** 이제부터 만드는 창의 무늬(환경설정 창의 미리 보기). */
  previewWindowType?(type: DialogType): void;
}

/** 짙은 빨강 글자(COLORREF 0x80). */
const DARK_RED = 0x800000;

// ---- 작은 위젯 ----

function checkBox(parent: Container, x: number, y: number, text: string, value: boolean, onChange: (v: boolean) => void): (id: string, group: number) => FocusControl {
  const c = new Container();
  c.position.set(x, y);
  const g = new Graphics();
  let v = value;
  const draw = (): void => {
    g.clear();
    sunken(g, 0, 2, 13, 13, C.window);
    if (v) g.moveTo(3, 8).lineTo(5, 11).lineTo(10, 4).stroke({ color: C.dark, width: 2 });
  };
  draw();
  c.addChild(g, label(text, 18, 1));
  c.eventMode = 'static';
  c.cursor = 'pointer';
  c.hitArea = new Rectangle(0, 0, 18 + text.length * 12, 16);
  const toggle = (): void => {
    v = !v;
    draw();
    onChange(v);
  };
  c.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    toggle();
  });
  parent.addChild(c);
  return (id, group) => ({ id, view: c, w: 18 + text.length * 12, h: 16, group, toggle });
}

function radioGroup(parent: Container, items: { x: number; y: number; text: string }[], value: number, onChange: (i: number) => void): (id: string, group: number) => FocusControl[] {
  let cur = value;
  const gs: Graphics[] = [];
  const draw = (): void =>
    gs.forEach((g, i) => {
      g.clear().circle(6, 8, 6).fill(C.window).stroke({ color: C.shadow, width: 1 });
      if (i === cur) g.circle(6, 8, 2.5).fill(C.dark);
    });
  const go = (i: number): void => {
    cur = i;
    draw();
    onChange(i);
  };
  const views = items.map((it, i) => {
    const c = new Container();
    c.position.set(it.x, it.y);
    const g = new Graphics();
    gs.push(g);
    c.addChild(g, label(it.text, 16, 1));
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.hitArea = new Rectangle(0, 0, 60, 16);
    c.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      if (e.button === 2) return;
      go(i);
    });
    parent.addChild(c);
    return c;
  });
  draw();
  // 자동 라디오(BS_AUTORADIOBUTTON)는 고른 것만 탭 정지다.
  return (id, group) => views.map((view, i) => ({ id: `${id}${i}`, view, w: 60, h: 16, group, radio: true, tab: i === cur, toggle: () => go(i) }));
}

// ---- 환경설정 ----

/**
 * 환경설정 창 왼쪽 위(클라이언트 px, B05). KANKYOU 대화상자 템플릿은 x,y = 0,0 + DS_CENTER(style 0x80c808c0) — 게임 창이 아니라
 * 모니터 작업 영역 가운데에 뜬다. 원작 영상(1280×720, 게임 창은 왼쪽 940 px)에서 창 틀이 (435,159)~(865,686)이고
 * 클라이언트 x = (영상 x − 10) / 1.487, y = (영상 y − 60) / 1.487 → (286, 67) [근사: 영상 1615 s 실측].
 * 모달 대화상자라 바탕(툴바 포함)을 어둡게 하지 않는다 — 원작은 창이 떠 있어도 툴바 색이 그대로다.
 */
export const SETTINGS_WINDOW_POS = { x: 286, y: 67 } as const;

/** 환경설정(KANKYOU). OK 면 저장한 값, 취소면 null. */
export function openSettingsWindow(host: WindowHost): Promise<GameSettings | null> {
  return new Promise((resolve) => buildSettingsWindow(host, { ...DEFAULT_SETTINGS, ...getSettings() }, resolve));
}

/**
 * 창 하나를 만든다. 「대화 상자의 상태」를 바꾸면 그 무늬로 이 창만 다시 그린다(`0x41e127`~`0x41e2b9`: 그릴 때만 고른 무늬를 읽고 되돌린다).
 * 다른 창은 OK 뒤에 바뀐다(`0x41e041`).
 */
function buildSettingsWindow(host: WindowHost, s: GameSettings, resolve: (v: GameSettings | null) => void, focus?: string): void {
  host.previewWindowType?.(s.dialogType);
  const win = makeWindow(host.stage, '환경설정', 189, 219, 640, 480, { ...SETTINGS_WINDOW_POS, veilAlpha: 0, enter: () => done(true), escape: () => done(false) });
  const b = win.body;
  b.addChild(label('항목을 누르고 설정해 주십시오.', dx(9), dy(3)));
  b.addChild(label('설정을 종료한 후「OK」를 선택해 주십시오.', dx(9), dy(16)));
  const bgm = checkBox(b, dx(9), dy(34), '게임 중의 BGM을 듣는다', s.bgm, (v) => (s.bgm = v));
  const se = checkBox(b, dx(9), dy(49), '게임 중의 효과음을 듣는다', s.se, (v) => (s.se = v));
  const maximize = checkBox(b, dx(9), dy(64), '전투시에 윈도우를 자동적으로 최대화', s.autoMaximize, (v) => (s.autoMaximize = v));
  const minimap = checkBox(b, dx(9), dy(79), '전투시에 축소 전장도를 자동적으로 표시', s.autoMinimap, (v) => (s.autoMinimap = v));
  const keep = checkBox(b, dx(9), dy(94), '클릭할 때가지 대화창을 닫지 않는다', s.keepDialog, (v) => (s.keepDialog = v));
  groupBox(b, dx(9), dy(113), dx(170), dy(22), '메시지 대기시간');
  const wait = radioGroup(b, [{ x: dx(29), y: dy(122), text: '길다' }, { x: dx(82), y: dy(122), text: '보통' }, { x: dx(135), y: dy(122), text: '짧다' }], s.messageWait, (i) => (s.messageWait = i as 0 | 1 | 2));
  groupBox(b, dx(9), dy(142), dx(170), dy(22), '장수 이동 속도');
  const speed = radioGroup(b, [{ x: dx(29), y: dy(151), text: '빠름' }, { x: dx(82), y: dy(151), text: '보통' }, { x: dx(135), y: dy(151), text: '느림' }], s.moveSpeed, (i) => (s.moveSpeed = i as 0 | 1 | 2));
  b.addChild(label('대화 상자의 상태', dx(9), dy(176)));
  const state = combo(b, b, dx(98), dy(174), dx(69), [...DIALOG_TYPE_NAMES], s.dialogType, (i) => {
    s.dialogType = i as DialogType;
    win.destroy();
    buildSettingsWindow(host, s, resolve, 'state');
  });
  const done = (ok: boolean): void => {
    win.destroy();
    if (ok) saveSettings(s);
    resolve(ok ? s : null);
  };
  const ok = button(b, dx(35), dy(196), dx(50), dy(14), 'OK', () => done(true));
  const cancel = button(b, dx(104), dy(196), dx(50), dy(14), '취소', () => done(false));
  // 차례·묶음은 리소스 KANKYOU 그대로(이동 속도가 대기시간보다 앞).
  win.setFocus(() => [ok.focus('ok', 1), cancel.focus('cancel', 1), bgm('bgm', 2), se('se', 2), maximize('max', 2), ...speed('speed', 3), ...wait('wait', 4), minimap('map', 5), keep('keep', 5), state.focus('state', 6)], { def: 'ok', initial: focus });
  host.previewWindowType?.(getSettings().dialogType);
}

// ---- 소유 아이템 일람 ----

export function openItemListWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const close = (): void => {
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '소유 아이템 일람', 288, 209, 640, 480, { enter: close, escape: close });
    const b = win.body;
    const page = new Container();
    const tabBar = tabs(b, dx(1), dy(1), dx(286), dy(190), ['무기 일람', '도구 일람'], (i) => draw(i));
    b.addChild(page);
    let list: ListView<ItemRow> | null = null;
    const draw = (i: number): void => {
      for (const c of page.removeChildren()) c.destroy({ children: true });
      const kinds = i === 0 ? LIST_COLUMNS.ownedWeapons : LIST_COLUMNS.ownedTools;
      const rows: ItemRow[] = i === 0 ? ownedEquipRows(host.state) : ownedToolRows(host.state);
      const w = dx(i === 0 ? 283 : 213);
      const h = dy(173);
      const cols = stretchColumns(kinds.map((k) => COLUMNS[k]), listClientWidth(w, h, rows.length));
      list = listView<ItemRow>(page, dx(2), dy(15), w, h, cols, {
        compare: itemRowCompare(host.state, kinds),
        striped: true,
        // 줄을 누르면(왼쪽·오른쪽 모두) 아이템 정보(`0x4696ed`).
        onInfo: (r) => void openItemInfo(host, itemInfoData(host.state.items, host.state.classes, host.state.imsg, r.itemId, r.level, r.exp ?? 0)),
      });
      // 「창고」와 특수효과 「있음」은 짙은 빨강(COLORREF 0x80, `0x469cfc`·`0x469d68`).
      list.setRows(rows.map((r) => ({ cells: r.cells, colors: r.cells.map((c, k) => ((kinds[k] === 'owner' && c === '창고') || (kinds[k] === 'special' && c === '있음') ? DARK_RED : undefined)), icon: host.itemIcon(r.itemId, 16), data: r })));
    };
    draw(0);
    const closeBtn = button(b, dx(235), dy(194), dx(50), dy(14), '닫음', close);
    win.setFocus(() => [closeBtn.focus('close', 1), list!.focus('list', 1), tabBar.focus('tab', 1)]);
  });
}

// ---- 보물 도감 ----

export function treasureCellText(no: number, item: Item | undefined, found: boolean): { title: string; sub: string } {
  const n = no < 10 ? ` ${no}` : String(no);
  if (!found || !item) return { title: `No.${n}: 미발견`, sub: '' };
  return { title: `No.${n}: ${item.name}`, sub: itemEfficacyName(item) };
}

export function openTreasureWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const ids = treasureIds(host.state.items);
    const found = new Set(ids.filter((id) => host.state.record.hasTreasure(id))); // 지금 없어도 한 번 얻었으면 남는다(`0x472743`)
    const CW = dx(109) + 4;
    const CH = dy(40) + 4;
    const VIS = 6;
    const close = (): void => {
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '보물도감', (CW * 3 + 22) / 1.5, (CH * VIS + 34) / 1.5, 640, 480, { enter: close, escape: close });
    const b = win.body;
    const grid = new Container();
    grid.position.set(2, 2);
    const mask = new Graphics().rect(2, 2, CW * 3, CH * VIS).fill(0xffffff);
    grid.mask = mask;
    b.addChild(grid, mask);
    let top = 0;
    const rows = Math.ceil(ids.length / 3);
    const draw = (): void => {
      for (const c of grid.removeChildren()) c.destroy({ children: true });
      for (let r = top; r < Math.min(rows, top + VIS); r++)
        for (let k = 0; k < 3; k++) {
          const i = r * 3 + k;
          const id = ids[i];
          if (id === undefined) continue;
          const cell = new Container();
          cell.position.set(k * CW, (r - top) * CH);
          const g = new Graphics();
          g.rect(0, 0, CW - 2, CH - 2).stroke({ color: C.shadow, width: 1, alignment: 0 });
          g.rect(1, 1, CW - 2, CH - 2).stroke({ color: C.light, width: 1, alignment: 0 });
          sunken(g, dx(7), dy(8), 32, 32);
          cell.addChild(g);
          const isFound = found.has(id);
          const t = treasureCellText(i + 1, host.state.items[id], isFound);
          cell.addChild(label(t.title, dx(32), dy(7), { color: isFound ? C.text : 0x9a9a9a }));
          if (t.sub) cell.addChild(label(t.sub, dx(32), dy(25)));
          if (isFound) {
            const sp = new Sprite();
            sp.position.set(dx(7), dy(8));
            cell.addChild(sp);
            void host.itemIcon(id, 32).then((tex) => {
              if (tex && !sp.destroyed) sp.texture = tex;
            });
            // 찾은 보물의 칸을 누르면 아이템 정보(레벨 1·경험치 0, `0x472442`~`0x472460`).
            cell.eventMode = 'static';
            cell.cursor = 'pointer';
            cell.hitArea = new Rectangle(0, 0, CW, CH);
            cell.on('pointertap', (e: FederatedPointerEvent) => {
              e.stopPropagation();
              void openItemInfo(host, itemInfoData(host.state.items, host.state.classes, host.state.imsg, id, 1, 0));
            });
          }
          grid.addChild(cell);
        }
    };
    draw();
    // 세로 스크롤(▲·▼·바퀴).
    const sx = CW * 3 + 4;
    const sg = new Graphics();
    sg.rect(sx, 2, 16, CH * VIS).fill(0xe0e0e0);
    b.addChild(sg);
    const scroll = (d: number): void => {
      top = Math.max(0, Math.min(rows - VIS, top + d));
      draw();
    };
    button(b, sx, 2, 16, 16, '▲', () => scroll(-1), undefined, true);
    button(b, sx, 2 + CH * VIS - 16, 16, 16, '▼', () => scroll(1), undefined, true);
    b.eventMode = 'static';
    b.on('wheel', (e: FederatedWheelEvent) => scroll(e.deltaY > 0 ? 1 : -1));
    b.addChild(label(`지금까지 발견한 보물: ${ids.filter((id) => found.has(id)).length} / ${ids.length}`, 8, CH * VIS + 12));
    button(b, win.w - dx(50) - 8, CH * VIS + 8, dx(50), dy(14), '닫음', close);
  });
}

// ---- 장수 일람 ----

/** 장수 일람(대화상자 186) 창. 열 11개·정렬 = generalList.ts. 전투 중이면 왼쪽 아래 「아군 / 적군」 라디오로 편을 바꾼다. */
export function openGeneralListWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const close = (): void => {
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '장수 일람', 397, 177, 640, 480, { enter: close, escape: close });
    const layer = new Container();
    win.body.addChild(layer);
    const w = dx(389);
    const h = dy(153);
    let sorted: SortedColumn = INITIAL_SORT;
    const draw = (allies: boolean): void => {
      for (const c of layer.removeChildren()) c.destroy({ children: true });
      const rows = sortGenerals(host.battle ? battleGeneralRows(host.battle, host.state, allies) : partyGeneralRows(host.state), sorted);
      const list = listView<GeneralRow>(layer, dx(4), dy(2), w, h, stretchColumns(GENERAL_COLUMNS, listClientWidth(w, h, rows.length)), { compare: compareGenerals, initialSort: sorted, striped: true, onInfo: (r) => void host.generalInfo?.(r) });
      list.setRows(rows.map((r) => ({ cells: generalCells(r), colors: generalColors(r), data: r })));
      current = list;
    };
    let current: ListView<GeneralRow> | null = null;
    draw(true);
    let allies = true;
    let side: ((id: string, group: number) => FocusControl[]) | null = null;
    if (host.battle) {
      side = radioGroup(win.body, [{ x: dx(13), y: dy(161), text: '아군' }, { x: dx(53), y: dy(161), text: '적군' }], 0, (i) => {
        if (allies === (i === 0)) return;
        allies = i === 0;
        playDialogSound(0); // 편이 바뀔 때만(`0x47d067` → `0x47d070`)
        sorted = current?.sortedColumn() ?? null;
        draw(allies);
      });
    }
    const closeBtn = button(win.body, dx(343), dy(159), dx(50), dy(13), '닫음', close);
    win.setFocus(() => [closeBtn.focus('close', 1), current!.focus('list', 1), ...(side?.('side', 2) ?? [])]);
  });
}

// ---- 버전 정보 ----

export function openVersionWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const close = (): void => {
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '버전 정보', 134, 70, 640, 480, { enter: close, escape: close });
    win.body.addChild(label('三國志曹操傳 (웹 재구현)', dx(8), dy(10)));
    win.body.addChild(label('ekd5-web', dx(8), dy(26)));
    button(win.body, dx(42), dy(48), dx(50), dy(14), 'OK', close);
  });
}
