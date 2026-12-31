// 「지형 정보 일람」 창(메뉴 40150, RT_DIALOG 335 393×253 DLU). 초기화 `0x470da8`: 탭 「지형 효과」「소비 이동력」(문자열 표 `0x48fd30`)마다
// 목록 하나(1026 = 지형 효과, 1027 = 소비 이동력). 목록은 지형 28줄 × 14칸(`0x46e5a9`), 그리기 `0x46e80e`.
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import { TacticEffect, terrainAllowsTarget } from '../battle/tactics.js';
import { TERRAIN_NAMES } from '../data/battleMap.js';
import type { MoveRow } from '../data/master.js';
import { INITIAL_SORT, type SortedColumn, sortByColumn, stretchColumns } from '../town/listSort.js';
import type { FocusControl } from './town/dialogFocus.js';
import { C, ROW_HOVER, SCROLL_BAR_W, WIN_FONT, button, drawScrollBar, dx, dy, getRowPattern, headerLabel, label, listKeyTarget, makeWindow, patternFill, playHeaderSound, pressScrollBar, raised, sunken, tabs } from './town/winKit.js';

/** 목록에 오르는 지형 수(이미지 목록 MAPATR.DLL 100~127, 48×48 × 28, `0x46e6e2`). 제단(28)·지중(29)은 없다. */
export const TERRAIN_LIST_ROWS = 28;
/** 열 이름(`0x48fc08`, 5바이트 간격): 지형 + 이동 계열 13개. */
export const TERRAIN_LIST_COLUMNS = ['지형', '군주', '보병', '궁병', '기병', '궁기', '포차', '무도', '적병', '책사', '풍수', '도사', '기책', '무희'] as const;
export type TerrainListTab = 'effect' | 'move';

export interface TerrainCell {
  value: number;
  text: string;
  color: number;
}

// 글자색은 PALETTEINDEX(0x10000nn) — 전투 팔레트의 그 번호 색(16단계).
const COLOR = { none: 0x202020, star: 0xf09020, great: 0xf06000, good: 0x009000, fair: 0x0000a0, bad: 0x704080 } as const;

/** 지형 효과 칸(`0x46ec80`·`0x46ece3`): 못 들어가는 지형(이동력 255)과 0 은 「--」, 12 이상 ★, 11 ◎, 10 ○, 9 △, 그 아래 ×. */
export function terrainEffectCell(row: MoveRow | undefined, terrain: number): TerrainCell {
  const value = !row || row.moveCost[terrain] === 0xff ? 0 : (row.terrainEffect[terrain] ?? 0);
  if (value <= 0) return { value, text: '--', color: COLOR.none };
  if (value >= 12) return { value, text: '★', color: COLOR.star };
  if (value >= 11) return { value, text: '◎', color: COLOR.great };
  if (value >= 10) return { value, text: '○', color: COLOR.good };
  if (value >= 9) return { value, text: '△', color: COLOR.fair };
  return { value, text: '×', color: COLOR.bad };
}

/** 소비 이동력 칸(`0x46edcc`·`0x46edfe`): 숫자, 255 는 「--」. 1 남색·2 초록·3 주황. */
export function terrainMoveCell(row: MoveRow | undefined, terrain: number): TerrainCell {
  const value = row?.moveCost[terrain] ?? 0xff;
  const color = value === 1 ? COLOR.fair : value === 2 ? COLOR.good : value === 3 ? COLOR.great : COLOR.none;
  return { value, text: value === 0xff ? '--' : String(value), color };
}

/** 이름 칸 아래의 책략 속성 그림(`0x46e97c`~`0x46eaad`): 쓸 수 있는 것만 불·물·바람·땅 순서로 17px 간격. 값 = 그림을 빌리는 책략 번호. */
export const TERRAIN_LIST_ICONS: readonly { effect: number; tacticId: number }[] = [
  { effect: TacticEffect.Fire, tacticId: 0 },
  { effect: TacticEffect.Water, tacticId: 5 },
  { effect: TacticEffect.Earth, tacticId: 15 },
  { effect: TacticEffect.Wind, tacticId: 10 },
];
export function terrainListIcons(terrain: number): number[] {
  return TERRAIN_LIST_ICONS.filter((i) => terrainAllowsTarget(i.effect, terrain)).map((i) => i.tacticId);
}

/** 머리 정렬 비교(`0x46ebd6`): 지형 열은 번호 순, 나머지는 그 계열의 값이 큰 것부터. */
export function compareTerrains(tab: TerrainListTab, moveTable: readonly MoveRow[], column: number, a: number, b: number): number {
  if (column === 0) return a - b;
  const of = tab === 'effect' ? terrainEffectCell : terrainMoveCell;
  return of(moveTable[column - 1], b).value - of(moveTable[column - 1], a).value;
}

export interface TerrainListHost {
  stage: Container;
  moveTable: readonly MoveRow[];
  /** MAPATR.DLL 48×48 지형 그림. */
  terrainIcon(terrain: number): Texture | null;
  /** 책략 번호의 16×16 그림. */
  tacticIcon(tacticId: number): Texture | null;
}

const HEAD_H = 17;
/** 이미지 목록 48px + 1. */
export const TERRAIN_ROW_H = 49;

/** 보고서 목록 하나(줄 높이가 달라 winKit listView 를 쓰지 않는다). */
function terrainTable(host: TerrainListHost, tab: TerrainListTab): { view: Container; focus: FocusControl } {
  const w = dx(382);
  const h = dy(216);
  const view = new Container();
  view.position.set(dx(5), dy(17));
  patternFill(view, 2, 2, w - 4, h - 4);
  const frame = sunken(new Graphics(), 0, 0, w, h);
  frame.rect(1, 1, w - 2, h - 2).stroke({ color: C.dark, width: 1, alignment: 0 });
  view.addChild(frame);
  const bodyH = h - 4 - HEAD_H;
  const visible = Math.floor(bodyH / TERRAIN_ROW_H);
  const rowW = w - 4 - SCROLL_BAR_W;
  // 열 너비(`0x46e527`): 지형 = max(「보물고」 폭 + 5, 51) + 54, 계열 = 「군주」 폭 + 10 → 목록 폭에 맞춰 늘린다(`0x4660a3`).
  const cols = stretchColumns(TERRAIN_LIST_COLUMNS.map((title, i) => ({ title, width: i === 0 ? 105 : 34 })), rowW);
  let order = Array.from({ length: TERRAIN_LIST_ROWS }, (_, i) => i);
  let sorted: SortedColumn = INITIAL_SORT;
  let top = 0;
  let hover = -1;
  let cursorY: number | null = null;
  const head = new Container();
  head.position.set(2, 2);
  let cx = 0;
  cols.forEach((c, i) => {
    const g = raised(new Graphics(), cx, 0, c.width, HEAD_H);
    g.eventMode = 'static';
    g.on('pointerdown', playHeaderSound);
    g.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      if (e.button === 2) return;
      const r = sortByColumn(order, sorted, i, (a, b) => compareTerrains(tab, host.moveTable, i, a, b));
      order = r.rows;
      sorted = r.sorted;
      render();
    });
    head.addChild(g, headerLabel(c.title, cx + 4, 2, { align: i === 0 ? 'left' : 'center', w: c.width - 8 }));
    cx += c.width;
  });
  head.addChild(raised(new Graphics(), cx, 0, w - 4 - cx, HEAD_H));
  view.addChild(head);
  const rows = new Container();
  rows.position.set(2, 2 + HEAD_H);
  const mask = new Graphics().rect(2, 2 + HEAD_H, rowW, bodyH).fill(0xffffff);
  rows.mask = mask;
  view.addChild(rows, mask);
  const bar = new Graphics();
  view.addChild(bar);
  const paints: ((on: boolean) => void)[] = [];
  const bold = (color: number): TextStyle => new TextStyle({ fill: color, fontFamily: WIN_FONT, fontSize: 12, fontWeight: 'bold' });
  const of = tab === 'effect' ? terrainEffectCell : terrainMoveCell;
  function render(): void {
    for (const c of rows.removeChildren()) c.destroy({ children: true });
    paints.length = 0;
    for (let i = top; i < Math.min(order.length, top + Math.ceil(bodyH / TERRAIN_ROW_H)); i++) {
      const terrain = order[i]!;
      const rc = new Container();
      rc.label = `terrain-row-${terrain}`;
      rc.position.set(0, (i - top) * TERRAIN_ROW_H);
      const back = new Container();
      patternFill(back, 0, 0, rowW, TERRAIN_ROW_H, getRowPattern(0x13) ?? undefined);
      const lines = new Graphics();
      let lx = 0;
      for (const c of cols) {
        lx += c.width;
        lines.rect(lx - 1, 0, 1, TERRAIN_ROW_H).fill(0xc0c0c0);
      }
      const mark = new Graphics().rect(0, 0, rowW, TERRAIN_ROW_H).fill(ROW_HOVER.fill);
      rc.addChild(back, mark, lines);
      const pic = host.terrainIcon(terrain);
      if (pic) {
        const sp = new Sprite(pic);
        sp.position.set(1, 0);
        rc.addChild(sp);
      }
      terrainListIcons(terrain).forEach((id, k) => {
        const t = host.tacticIcon(id);
        if (!t) return;
        const sp = new Sprite(t);
        sp.position.set(50 + k * 17, 32);
        rc.addChild(sp);
      });
      const name = label(TERRAIN_NAMES[terrain] ?? '', 58, 18);
      rc.addChild(name);
      let x = cols[0]!.width;
      for (let c = 1; c < cols.length; c++) {
        const cell = of(host.moveTable[c - 1], terrain);
        const t = new Text({ text: cell.text, style: bold(cell.color) });
        t.resolution = 2;
        t.anchor.set(0.5);
        t.position.set(x + cols[c]!.width / 2, TERRAIN_ROW_H / 2);
        rc.addChild(t);
        x += cols[c]!.width;
      }
      const paint = (on: boolean): void => {
        mark.visible = on;
        name.style.fill = on ? ROW_HOVER.text : C.text;
      };
      paint(i === hover);
      paints[i] = paint;
      rows.addChild(rc);
    }
    bar.clear();
    drawScrollBar(bar, 2 + rowW, 2 + HEAD_H, bodyH, order.length, visible, top);
  }
  // 고른 줄은 하나뿐이다: 커서가 닿으면 그 줄(`0x466e64`), 목록에 초점이 있으면 키로 옮긴 줄.
  const setHover = (i = cursorY === null || cursorY < 0 || cursorY >= bodyH ? -1 : top + Math.floor(cursorY / TERRAIN_ROW_H)): void => {
    if (i === hover) return;
    paints[hover]?.(false);
    hover = i;
    paints[hover]?.(true);
  };
  const scrollBy = (n: number): void => {
    const next = Math.max(0, Math.min(order.length - visible, top + n));
    if (next === top) return;
    top = next;
    render();
    if (cursorY !== null) setHover();
  };
  rows.eventMode = 'static';
  rows.hitArea = new Rectangle(0, 0, rowW, bodyH);
  const track = (e: FederatedPointerEvent): void => {
    cursorY = rows.toLocal(e.global).y;
    setHover();
  };
  rows.on('pointerover', track);
  rows.on('pointermove', track);
  rows.on('pointerout', () => {
    cursorY = null;
    setHover();
  });
  let drag: ((y: number) => void) | null = null;
  const drop = (): void => {
    drag = null;
  };
  bar.eventMode = 'static';
  bar.on('pointerdown', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    drag = pressScrollBar(view.toLocal(e.global).y - 2 - HEAD_H, bodyH, order.length, visible, top, (t) => scrollBy(t - top));
  });
  bar.on('globalpointermove', (e: FederatedPointerEvent) => drag?.(view.toLocal(e.global).y - 2 - HEAD_H));
  bar.on('pointerup', drop);
  bar.on('pointerupoutside', drop);
  view.eventMode = 'static';
  view.on('wheel', (e: FederatedWheelEvent) => {
    e.stopPropagation();
    scrollBy(e.deltaY > 0 ? 3 : -3);
  });
  render();
  // 다른 목록 창과 같은 SysListView32 다: 위·아래·PageUp·PageDown·Home·End 로 고른 줄이 움직이고 보이게 굴러간다.
  const key = (k: string): boolean => {
    const next = listKeyTarget(k, hover, order.length, visible);
    if (next === null) return k === 'ArrowLeft' || k === 'ArrowRight';
    if (next < top) top = next;
    else if (next >= top + visible) top = next - visible + 1;
    render();
    setHover(next);
    return true;
  };
  const focus: FocusControl = { id: 'list', view, w, h, tab: false, group: 1, mark: () => null, key, blur: () => cursorY === null && setHover(-1) };
  return { view, focus };
}

export function openTerrainListWindow(host: TerrainListHost): Promise<void> {
  return new Promise((resolve) => {
    const close = (): void => {
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '지형 정보 일람', 393, 253, 640, 480, { onClose: close, enter: close, escape: close });
    const pages: Container[] = [];
    // 탭을 바꾸면 SE00(tabs) 뒤 다른 목록을 보인다(`0x470ecc`). 두 목록은 처음부터 있어 스크롤·정렬 상태가 따로 남는다.
    const tabBar = tabs(win.body, dx(4), dy(2), dx(385), dy(233), ['지형 효과', '소비 이동력'], (i) => {
      pages.forEach((p, k) => (p.visible = k === i));
    });
    const tables = (['effect', 'move'] as const).map((tab) => terrainTable(host, tab));
    for (const t of tables) pages.push(win.body.addChild(t.view));
    pages[1]!.visible = false;
    const closeBtn = button(win.body, dx(339), dy(237), dx(50), dy(14), '닫음', close);
    // 목록·탭은 탭 정지가 아니라(0x50800445·0x50002000) 화살표나 마우스로만 초점을 받는다. WS_GROUP 이 하나도 없어 셋이 한 묶음이다.
    win.setFocus(() => {
      const at = Math.max(0, pages.findIndex((p) => p.visible));
      return [closeBtn.focus('close', 1), tables[at]!.focus, { ...tabBar.focus('tab', 1), tab: false }];
    });
  });
}
