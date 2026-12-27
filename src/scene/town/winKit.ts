// 원작 마을 대화상자(Win32 DIALOGEX, 굴림체 9pt)를 Pixi 로 흉내 내는 작은 위젯 모음.
// 좌표는 대화상자 단위(DLU)로 받는다 — 굴림체 9pt 의 대화상자 기준 단위가 가로 6px·세로 12px 이라
// 1 DLU = 가로 1.5px·세로 1.5px 이다(가로 = 평균 글자폭 6 ÷ 4, 세로 = 글자 높이 12 ÷ 8) [확인: EKD5.EXE RT_DIALOG
// 236/327/328/329 의 글꼴 항목 "굴림체 9pt", 출진 대화상자의 실제 패널 크기 400×296(0x48f8b8)과 DLU 환산이 맞다].
// 색은 Windows 95 기본 3D 색(버튼 면 C0C0C0, 밝은 테두리 FFFFFF, 그림자 808080, 제목 막대 000080).
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, TilingSprite, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import { INITIAL_SORT, type SortedColumn, sortByColumn } from '../../town/listSort.js';
import { quantityEditValue } from '../../town/shop.js';

export const DLU_X = 1.5;
export const DLU_Y = 1.5;
export const dx = (v: number): number => Math.round(v * DLU_X);
export const dy = (v: number): number => Math.round(v * DLU_Y);

export const C = {
  face: 0xc0c0c0,
  light: 0xffffff,
  shadow: 0x808080,
  dark: 0x000000,
  title: 0x000080,
  titleText: 0xffffff,
  text: 0x000000,
  disabled: 0x808080,
  window: 0xffffff,
  select: 0x000080,
  selectText: 0xffffff,
} as const;

export const WIN_FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];
export const TITLE_H = 18;

export function textStyle(color: number = C.text, size = 12, bold = false): TextStyle {
  return new TextStyle({ fill: color, fontFamily: WIN_FONT, fontSize: size, fontWeight: bold ? 'bold' : 'normal' });
}

export function label(text: string, x: number, y: number, opts: { color?: number; align?: 'left' | 'right' | 'center'; w?: number; size?: number; bold?: boolean } = {}): Text {
  const t = new Text({ text, style: textStyle(opts.color ?? C.text, opts.size ?? 12, opts.bold ?? false) });
  t.resolution = 2;
  const align = opts.align ?? 'left';
  if (align === 'left') t.position.set(x, y);
  else if (align === 'right') {
    t.anchor.set(1, 0);
    t.position.set(x + (opts.w ?? 0), y);
  } else {
    t.anchor.set(0.5, 0);
    t.position.set(x + (opts.w ?? 0) / 2, y);
  }
  return t;
}

/** 머리 칸 글자. 글자가 클릭을 가로채면 그 위를 눌렀을 때 아래 칸(정렬)이 받지 못한다. */
export function headerLabel(...args: Parameters<typeof label>): Text {
  const t = label(...args);
  t.eventMode = 'none';
  return t;
}

/** 볼록(raised) 3D 테두리. */
export function raised(g: Graphics, x: number, y: number, w: number, h: number, fill: number = C.face): Graphics {
  g.rect(x, y, w, h).fill(fill);
  g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: C.light, width: 1, alignment: 0 });
  g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: C.dark, width: 1, alignment: 0 });
  g.moveTo(x + w - 2, y + 1).lineTo(x + w - 2, y + h - 2).lineTo(x + 1, y + h - 2).stroke({ color: C.shadow, width: 1, alignment: 0 });
  return g;
}

/** 오목(sunken) 3D 테두리(SS_SUNKEN 정적 컨트롤·리스트 뷰 바깥). */
export function sunken(g: Graphics, x: number, y: number, w: number, h: number, fill?: number): Graphics {
  if (fill !== undefined) g.rect(x, y, w, h).fill(fill);
  g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: C.shadow, width: 1, alignment: 0 });
  g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: C.light, width: 1, alignment: 0 });
  return g;
}

/** 그룹 상자(BS_GROUPBOX): 홈 파인 테두리 + 왼쪽 위 제목(제목 자리는 선을 끊는다 — 무늬 바탕 위에서도 비치게). */
export function groupBox(parent: Container, x: number, y: number, w: number, h: number, title: string): void {
  const g = new Graphics();
  const top = y + 6;
  const t = title ? label(title, x + 8, y - 1) : null;
  const gapL = x + 6;
  const gapR = t ? x + 10 + t.width : x;
  const edge = (ox: number, color: number): void => {
    const L = x + ox;
    const T = top + ox;
    const R = x + w - 2 + ox;
    const B = top + h - 8 + ox;
    if (t) {
      g.moveTo(gapL, T).lineTo(L, T).lineTo(L, B).lineTo(R, B).lineTo(R, T).lineTo(gapR, T);
    } else {
      g.rect(L, T, R - L, B - T);
    }
    g.stroke({ color, width: 1, alignment: 0 });
  };
  edge(0, C.shadow);
  edge(1, C.light);
  parent.addChild(g);
  if (t) parent.addChild(t);
}

export interface Win {
  root: Container;
  body: Container;
  /** 본문(제목 막대 아래) 크기(px). */
  w: number;
  h: number;
  destroy(): void;
}

/**
 * 대화상자 바탕 무늬(LOGO.E5[8], 봉황 원 무늬 대리석 48×48) [확인: 영상 환경설정 2385s·장수 정보 711s·장비 2409s 의 바탕이 같은 그림].
 * 렌더러가 원본 파일을 읽은 뒤 한 번 넣는다. null 이면 단색(C0C0C0).
 */
let windowPattern: Texture | null = null;
export function setWindowPattern(tex: Texture | null): void {
  windowPattern = tex;
}
export function getWindowPattern(): Texture | null {
  return windowPattern;
}

/** 무늬 바탕 칠하기(없으면 단색). */
export function patternFill(parent: Container, x: number, y: number, w: number, h: number, tex: Texture | null = windowPattern): void {
  if (tex) {
    const t = new TilingSprite({ texture: tex, width: w, height: h });
    t.position.set(x, y);
    parent.addChild(t);
  } else {
    parent.addChild(new Graphics().rect(x, y, w, h).fill(C.face));
  }
}

/** 제목 막대(Win98 그러데이션 남색 → 하늘색, 영상 2385s). */
export function titleBar(g: Graphics, x: number, y: number, w: number, h: number): void {
  const steps = Math.max(1, Math.floor(w / 4));
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    const r = Math.round(0x00 + t * 0x10);
    const gg = Math.round(0x00 + t * 0x84);
    const b = Math.round(0x80 + t * 0x50);
    g.rect(x + Math.floor((i * w) / steps), y, Math.ceil(w / steps) + 1, h).fill((r << 16) | (gg << 8) | b);
  }
}

export interface WindowOptions {
  /** 바깥 덮개(뒤 클릭 막기)의 어둡기. 기본 0.25. */
  veilAlpha?: number;
  /** 창 왼쪽 위(px). 없으면 가운데. */
  x?: number;
  y?: number;
  /** 바탕 무늬를 쓸지(기본 true). */
  pattern?: boolean;
  /** 제목 막대 오른쪽 닫기(×) 단추. */
  onClose?: () => void;
}

/** 모달 창: 화면을 살짝 어둡게 덮고 가운데에 제목 막대 + 무늬 본문(DLU 크기)을 그린다. */
export function makeWindow(stage: Container, title: string, wDlu: number, hDlu: number, screenW = 640, screenH = 480, opts: WindowOptions = {}): Win {
  const w = dx(wDlu);
  const h = dy(hDlu);
  const root = new Container();
  const veil = new Graphics().rect(0, 0, screenW, screenH).fill({ color: 0x000000, alpha: opts.veilAlpha ?? 0.25 });
  veil.eventMode = 'static'; // 뒤(마을 화면) 클릭을 막는다
  root.addChild(veil);
  const frameW = w + 6;
  const frameH = h + TITLE_H + 6;
  const fx = opts.x ?? Math.max(0, Math.round((screenW - frameW) / 2));
  const fy = opts.y ?? Math.max(0, Math.round((screenH - frameH) / 2));
  const frame = new Container();
  frame.position.set(fx, fy);
  const g = raised(new Graphics(), 0, 0, frameW, frameH);
  titleBar(g, 3, 3, frameW - 6, TITLE_H - 1);
  frame.addChild(g);
  if (opts.pattern !== false) patternFill(frame, 3, 3 + TITLE_H, w, h);
  if (title) frame.addChild(label(title, 6, 4, { color: C.titleText, bold: true }));
  if (opts.onClose) {
    const onClose = opts.onClose;
    const cb = new Container();
    const cg = raised(new Graphics(), 0, 0, 16, 14);
    cg.moveTo(4, 3).lineTo(11, 10).stroke({ color: C.dark, width: 1.5 });
    cg.moveTo(11, 3).lineTo(4, 10).stroke({ color: C.dark, width: 1.5 });
    cb.addChild(cg);
    cb.position.set(frameW - 3 - 18, 5);
    cb.eventMode = 'static';
    cb.cursor = 'pointer';
    cb.hitArea = new Rectangle(0, 0, 16, 14);
    cb.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      onClose();
    });
    frame.addChild(cb);
  }
  const body = new Container();
  body.position.set(3, 3 + TITLE_H);
  frame.addChild(body);
  root.addChild(frame);
  stage.addChild(root);
  return {
    root,
    body,
    w,
    h,
    destroy: () => root.destroy({ children: true }),
  };
}

export interface Button {
  view: Container;
  setEnabled(v: boolean): void;
  setText(t: string): void;
}

/**
 * 방금 연 확인·알림 상자의 단추를 잠깐 막는 판정. 상자를 연 클릭이 더블클릭이면 둘째 클릭이 「예」 위에 떨어져 확인 없이 저장·구입이
 * 되기 때문이다(원작 Win32 에서는 일어나지 않는다). 상자를 열 때 만들고, 돌려받은 함수는 지금 누름을 받아도 되는지를 돌려준다.
 */
export function openGuard(delayMs: number = DOUBLE_CLICK_MS): () => boolean {
  const openedAt = performance.now();
  return () => performance.now() - openedAt >= delayMs;
}

/**
 * 누름 단추(BS_PUSHBUTTON). x,y,w,h 는 px. accepts(openGuard)를 주면 그것이 참일 때 이 단추에서 시작한 누름만 실행한다
 * (막힌 때에 누르기 시작했거나 다른 곳에서 눌러 끌고 온 뗌은 버린다).
 */
export function button(parent: Container, x: number, y: number, w: number, h: number, text: string, onClick: () => void, accepts?: () => boolean): Button {
  const view = new Container();
  view.position.set(x, y);
  const g = new Graphics();
  const t = label(text, 0, Math.round((h - 13) / 2), { align: 'center', w });
  let enabled = true;
  let armed = false;
  const draw = (pressed: boolean): void => {
    g.clear();
    if (pressed) sunken(g, 0, 0, w, h, C.face).rect(1, 1, w - 2, h - 2).stroke({ color: C.dark, width: 1, alignment: 0 });
    else raised(g, 0, 0, w, h);
  };
  draw(false);
  view.addChild(g, t);
  view.eventMode = 'static';
  view.cursor = 'pointer';
  view.hitArea = new Rectangle(0, 0, w, h);
  view.on('pointerdown', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    armed = accepts ? accepts() : true;
    if (enabled && armed) draw(true);
  });
  view.on('pointerupoutside', () => {
    armed = false;
    draw(false);
  });
  view.on('pointerup', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    draw(false);
    const pressed = !accepts || armed;
    armed = false;
    if (enabled && pressed) onClick();
  });
  parent.addChild(view);
  return {
    view,
    setEnabled(v: boolean) {
      enabled = v;
      t.style.fill = v ? C.text : C.disabled;
      view.cursor = v ? 'pointer' : 'default';
    },
    setText(s: string) {
      t.text = s;
    },
  };
}

/** 진행 막대(원작 장수 정보의 SS_SUNKEN 막대 1376~1386). ratio 0~1. */
export function bar(parent: Container, x: number, y: number, w: number, h: number, ratio: number, color: number): Graphics {
  const g = new Graphics();
  sunken(g, x, y, w, h, C.window);
  const fill = Math.max(0, Math.min(1, ratio));
  if (fill > 0) g.rect(x + 1, y + 1, Math.max(1, Math.round((w - 2) * fill)), h - 2).fill(color);
  parent.addChild(g);
  return g;
}

// ---- 리스트 뷰(SysListView32, 보고서 보기) ----

/**
 * 마우스를 올린 줄. 목록 창 공용 WM_SETCURSOR 처리 `0x466e64` 가 커서 아래 줄을 선택(LVIS_SELECTED|FOCUSED)하고 줄을 벗어나면 `0x466f62` 가 푼다.
 * 선택된 줄은 `0x46656f` 가 줄 전체를 칠한다: 고를 수 있는 줄 = 바탕 팔레트 0xAA + 흰 글자, 못 고르는 줄 = 바탕 0x14 + 회색 0x18 글자.
 */
export const ROW_HOVER = { fill: 0x11609d, text: 0xffffff, disabledFill: 0xdddddd, disabledText: 0x999999 } as const;

export interface ListColumn {
  title: string;
  width: number;
  align?: 'left' | 'right' | 'center';
}

export interface ListRow<T> {
  cells: string[];
  /** 0번 칸 왼쪽의 16×16 아이콘(원작 ItemIcon.dll 작은 그림, 이미지 목록 0x49d590). */
  icon?: Promise<Texture | null> | null;
  /** 칸별 글자색(없으면 검정). 원작은 금이 모자란 상품의 가격 등을 회색으로 칠한다(0x469aaf). */
  colors?: (number | undefined)[];
  data: T;
}

export interface ListView<T> {
  view: Container;
  setRows(rows: ListRow<T>[]): void;
  selected(): T | null;
  selectedIndex(): number;
  select(index: number): void;
  /** 직전에 오름차순으로 정렬한 열(거꾸로 정렬했으면 null). */
  sortedColumn(): SortedColumn;
}

const ROW_H = 17;
const HEAD_H = 17;
const SCROLL_W = 16;

/** 목록 안쪽 폭(세로 스크롤 막대가 생기면 그만큼 뺀다) — 열 너비를 맞추는 데 쓴다(stretchColumns). */
export function listClientWidth(w: number, h: number, rowCount: number): number {
  return w - 4 - (rowCount > Math.max(1, Math.floor((h - 4 - HEAD_H) / ROW_H)) ? SCROLL_W : 0);
}

/** Windows 기본 더블클릭 간격(GetDoubleClickTime 기본값 500ms). */
export const DOUBLE_CLICK_MS = 500;

/** 목록의 직전 클릭. activated = 그 클릭이 실행(onActivate)까지 했는지. */
export interface ListClick {
  index: number;
  at: number;
  activated: boolean;
}

export const NO_LIST_CLICK: ListClick = { index: -1, at: 0, activated: false };

/**
 * 줄 클릭 하나의 판정(listView·shopListView 공용). 선택 안 된 줄의 첫 클릭 = 선택, 같은 줄의 다음 클릭 = 실행(더블클릭 포함).
 * 선택된 줄을 더블클릭하면 첫 클릭이 이미 실행했으므로 둘째 클릭은 버린다 — 두 번 실행하면 장비 창에서는 방금 벗긴 장비를
 * 도로 끼워 아무 일도 없던 것처럼 보인다.
 */
export function listClick(prev: ListClick, selected: number, index: number, now: number): ListClick {
  const same = prev.index === index;
  const quick = same && now - prev.at < DOUBLE_CLICK_MS;
  const activated = same && (selected === index || quick) && !(quick && prev.activated);
  return { index, at: now, activated };
}

/**
 * 보고서 형식 리스트 뷰. 단일 클릭 = 선택(onSelect), 더블클릭 또는 선택된 줄을 다시 클릭 = 실행(onActivate).
 * 원작 열 너비 = LVM_GETSTRINGWIDTH(표본 문자열) + 여백(`0x468e7b`) — 호출 쪽이 넘긴다.
 */
export function listView<T>(
  parent: Container,
  x: number,
  y: number,
  w: number,
  h: number,
  columns: ListColumn[],
  handlers: {
    onSelect?: (row: T | null) => void;
    onActivate?: (row: T) => void;
    compare?: (column: number, a: T, b: T) => number;
    /** 처음 정렬 상태(넘긴 줄이 이미 그 열로 정렬돼 있을 때). 없으면 0번 열. */
    initialSort?: SortedColumn;
    /** true = 마우스를 올린 줄을 줄 전체로 강조(`0x466e64`·`0x46656f`). */
    hover?: boolean;
  } = {},
): ListView<T> {
  const view = new Container();
  view.position.set(x, y);
  const frame = new Graphics();
  // 원작 리스트 뷰 바탕도 대화상자와 같은 무늬다(영상 705s 소유 아이템 일람·2409s 창고 일람) — 무늬가 있으면 그것을 깐다.
  if (windowPattern) patternFill(view, 2, 2, w - 4, h - 4);
  sunken(frame, 0, 0, w, h, windowPattern ? undefined : C.window);
  frame.rect(1, 1, w - 2, h - 2).stroke({ color: C.dark, width: 1, alignment: 0 });
  view.addChild(frame);
  const innerW = w - 4;
  const header = new Container();
  header.position.set(2, 2);
  let cx = 0;
  for (const [ci, col] of columns.entries()) {
    const hg = raised(new Graphics(), cx, 0, col.width, HEAD_H);
    if (handlers.compare) {
      hg.eventMode = 'static';
      hg.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        sortColumn(ci);
      });
    }
    header.addChild(hg, headerLabel(col.title, cx + 4, 2, { align: col.align === 'right' ? 'right' : 'left', w: col.width - 8 }));
    cx += col.width;
  }
  if (cx < innerW) header.addChild(raised(new Graphics(), cx, 0, innerW - cx, HEAD_H));
  // 열 너비 합이 목록보다 넓으면 원작 리스트 뷰처럼 가로 스크롤 막대가 생긴다(도구상 목록 189 DLU 등).
  const totalW = cx;
  const hScroll = totalW > innerW;
  let left = 0;
  const headerMask = new Graphics().rect(2, 2, innerW, HEAD_H).fill(0xffffff);
  header.mask = headerMask;
  view.addChild(header, headerMask);
  const bodyH = h - 4 - HEAD_H - (hScroll ? SCROLL_W : 0);
  const rowsLayer = new Container();
  rowsLayer.position.set(2, 2 + HEAD_H);
  const rowsMask = new Graphics().rect(2, 2 + HEAD_H, innerW, bodyH).fill(0xffffff);
  rowsLayer.mask = rowsMask;
  view.addChild(rowsLayer, rowsMask);
  const scrollG = new Graphics();
  view.addChild(scrollG);

  let rows: ListRow<T>[] = [];
  let sel = -1;
  let top = 0;
  const visible = Math.max(1, Math.floor(bodyH / ROW_H));
  let lastClick = NO_LIST_CLICK;
  // 머리 클릭 정렬(`0x466df3`, town/listSort.ts). 고른 줄은 줄을 따라간다.
  let sorted: SortedColumn = handlers.initialSort === undefined ? INITIAL_SORT : handlers.initialSort;
  let order: { column: number; reverse: boolean } | null = null;
  const sortColumn = (column: number): void => {
    const picked = rows[sel];
    order = { column, reverse: sorted === column };
    const r = sortByColumn(rows, sorted, column, (a, b) => handlers.compare!(column, a.data, b.data));
    rows = r.rows;
    sorted = r.sorted;
    sel = picked ? rows.indexOf(picked) : -1;
    lastClick = NO_LIST_CLICK;
    render();
  };
  /** 다시 채운 줄도 지금 정렬대로 놓는다. */
  const inOrder = (next: ListRow<T>[]): ListRow<T>[] => {
    const o = order;
    return o ? sortByColumn(next, o.reverse ? o.column : null, o.column, (a, b) => handlers.compare!(o.column, a.data, b.data)).rows : next;
  };
  // 선택이 바뀔 때는 줄을 새로 만들지 않고 색만 바꾼다. 새 줄은 다음 화면 갱신 전까지 클릭을 받지 못해, 간격이 짧은
  // 더블클릭(트랙패드 두 번 탭)의 둘째 클릭이 사라진다.
  let painters = new Map<number, (on: boolean) => void>();

  const render = (): void => {
    for (const c of rowsLayer.removeChildren()) c.destroy({ children: true });
    painters = new Map();
    header.x = 2 - left;
    rowsLayer.x = 2 - left;
    const needScroll = rows.length > visible;
    const rowW = needScroll ? innerW - SCROLL_W : innerW;
    for (let i = top; i < Math.min(rows.length, top + visible); i++) {
      const r = rows[i]!;
      const rc = new Container();
      rc.position.set(0, (i - top) * ROW_H);
      let highlight: Graphics | null = null;
      let first: Text | null = null;
      const mark = handlers.hover ? new Graphics().rect(left, 0, rowW, ROW_H).fill(ROW_HOVER.fill) : null;
      if (mark) {
        mark.visible = false;
        rc.addChild(mark);
      }
      const texts: { t: Text; color: number }[] = [];
      let colX = 0;
      columns.forEach((col, ci) => {
        let tx = colX + 3;
        if (ci === 0 && r.icon !== undefined) {
          const sp = new Sprite();
          sp.position.set(colX + 2, 0);
          sp.width = 16;
          sp.height = 16;
          rc.addChild(sp);
          void r.icon?.then((tex) => {
            if (tex && !sp.destroyed) {
              sp.texture = tex;
              sp.width = 16;
              sp.height = 16;
            }
          });
          tx = colX + 2 + 17;
        }
        const text = r.cells[ci] ?? '';
        if (ci === 0) {
          const tw = Math.min(col.width - (tx - colX), textWidth(text) + 4);
          highlight = new Graphics().rect(tx - 2, 0, tw, ROW_H - 1).fill(C.select);
          rc.addChild(highlight);
        }
        const t = label(text, tx, 2, { color: r.colors?.[ci] ?? C.text, align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left', w: col.width - (tx - colX) - 4 });
        if (ci === 0) first = t;
        texts.push({ t, color: r.colors?.[ci] ?? C.text });
        rc.addChild(t);
        colX += col.width;
      });
      rc.eventMode = 'static';
      rc.cursor = 'pointer';
      rc.hitArea = new Rectangle(left, 0, rowW, ROW_H);
      const idx = i;
      const paint = (on: boolean): void => {
        if (highlight) highlight.visible = on;
        if (first) first.style.fill = on ? C.selectText : (r.colors?.[0] ?? C.text);
      };
      paint(idx === sel);
      painters.set(idx, paint);
      if (mark) {
        const hover = (on: boolean): void => {
          mark.visible = on;
          for (const { t, color } of texts) t.style.fill = on ? ROW_HOVER.text : color;
        };
        rc.on('pointerover', () => hover(true));
        rc.on('pointerout', () => hover(false));
      }
      rc.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        lastClick = listClick(lastClick, sel, idx, performance.now());
        const { activated } = lastClick;
        if (sel !== idx) {
          painters.get(sel)?.(false);
          sel = idx;
          paint(true);
          handlers.onSelect?.(rows[idx]!.data);
        }
        if (activated) handlers.onActivate?.(rows[idx]!.data);
      });
      rowsLayer.addChild(rc);
    }
    scrollG.clear();
    if (needScroll) {
      const sx = 2 + innerW - SCROLL_W;
      const sy = 2 + HEAD_H;
      scrollG.rect(sx, sy, SCROLL_W, bodyH).fill(0xe0e0e0);
      raised(scrollG, sx, sy, SCROLL_W, SCROLL_W);
      raised(scrollG, sx, sy + bodyH - SCROLL_W, SCROLL_W, SCROLL_W);
      const track = bodyH - SCROLL_W * 2;
      const thumbH = Math.max(10, Math.round((track * visible) / rows.length));
      const maxTop = rows.length - visible;
      const thumbY = sy + SCROLL_W + Math.round(((track - thumbH) * top) / Math.max(1, maxTop));
      raised(scrollG, sx, thumbY, SCROLL_W, thumbH);
      // 화살표
      scrollG.poly([sx + 4, sy + 10, sx + 12, sy + 10, sx + 8, sy + 5]).fill(C.dark);
      scrollG.poly([sx + 4, sy + bodyH - 10, sx + 12, sy + bodyH - 10, sx + 8, sy + bodyH - 5]).fill(C.dark);
    }
    if (hScroll) {
      const hx = 2;
      const hy = 2 + HEAD_H + bodyH;
      const hw = innerW - (needScroll ? SCROLL_W : 0);
      scrollG.rect(hx, hy, hw, SCROLL_W).fill(0xe0e0e0);
      raised(scrollG, hx, hy, SCROLL_W, SCROLL_W);
      raised(scrollG, hx + hw - SCROLL_W, hy, SCROLL_W, SCROLL_W);
      const track = hw - SCROLL_W * 2;
      const thumbW = Math.max(10, Math.round((track * innerW) / totalW));
      const maxLeft = totalW - innerW;
      raised(scrollG, hx + SCROLL_W + Math.round(((track - thumbW) * left) / Math.max(1, maxLeft)), hy, thumbW, SCROLL_W);
      scrollG.poly([hx + 10, hy + 4, hx + 10, hy + 12, hx + 5, hy + 8]).fill(C.dark);
      scrollG.poly([hx + hw - 10, hy + 4, hx + hw - 10, hy + 12, hx + hw - 5, hy + 8]).fill(C.dark);
    }
  };
  const scrollX = (n: number): void => {
    const next = Math.max(0, Math.min(Math.max(0, totalW - innerW), left + n));
    if (next !== left) {
      left = next;
      render();
    }
  };
  const scrollBy = (n: number): void => {
    const maxTop = Math.max(0, rows.length - visible);
    const next = Math.max(0, Math.min(maxTop, top + n));
    if (next !== top) {
      top = next;
      render();
    }
  };
  scrollG.eventMode = 'static';
  scrollG.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    const local = view.toLocal(e.global);
    const sy = 2 + HEAD_H;
    if (hScroll && local.y >= sy + bodyH) {
      scrollX(local.x < 2 + innerW / 2 ? -40 : 40);
      return;
    }
    if (local.y < sy + SCROLL_W) scrollBy(-1);
    else if (local.y > sy + bodyH - SCROLL_W) scrollBy(1);
    else scrollBy(local.y < sy + bodyH / 2 ? -visible : visible);
  });
  view.eventMode = 'static';
  view.on('wheel', (e: FederatedWheelEvent) => {
    e.stopPropagation();
    if (hScroll && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) scrollX((e.deltaX || e.deltaY) > 0 ? 40 : -40);
    else scrollBy(e.deltaY > 0 ? 3 : -3);
  });
  parent.addChild(view);
  render();
  return {
    view,
    setRows(next: ListRow<T>[]) {
      rows = inOrder(next);
      if (sel >= rows.length) sel = rows.length - 1;
      top = Math.max(0, Math.min(top, rows.length - visible));
      render();
    },
    selected: () => (sel >= 0 ? (rows[sel]?.data ?? null) : null),
    selectedIndex: () => sel,
    sortedColumn: () => sorted,
    select(index: number) {
      sel = index;
      render();
      handlers.onSelect?.(sel >= 0 ? (rows[sel]?.data ?? null) : null);
    },
  };
}

/** 굴림체 9pt 의 대략 폭: 한글·전각 12px, 그 밖 6px(고정폭). 열 너비 계산(LVM_GETSTRINGWIDTH 대용)에 쓴다. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 0x7f ? 12 : 6;
  return w;
}

// ---- 탭(SysTabControl32) ----

export interface Tabs {
  view: Container;
  active(): number;
  setActive(i: number): void;
}

export function tabs(parent: Container, x: number, y: number, w: number, h: number, titles: string[], onChange: (i: number) => void): Tabs {
  const view = new Container();
  view.position.set(x, y);
  const g = new Graphics();
  view.addChild(g);
  const heads = new Container();
  view.addChild(heads);
  let act = 0;
  const TAB_H = 18;
  const draw = (): void => {
    g.clear();
    raised(g, 0, TAB_H, w, h - TAB_H);
    for (const c of heads.removeChildren()) c.destroy({ children: true });
    let tx = 2;
    titles.forEach((title, i) => {
      const tw = textWidth(title) + 16;
      const isAct = i === act;
      const hc = new Container();
      hc.position.set(isAct ? tx - 2 : tx, isAct ? 0 : 2);
      const hg = new Graphics();
      const hh = isAct ? TAB_H + 1 : TAB_H - 2;
      const ww = isAct ? tw + 4 : tw;
      hg.rect(0, 0, ww, hh).fill(C.face);
      hg.moveTo(0, hh).lineTo(0, 0).lineTo(ww - 1, 0).stroke({ color: C.light, width: 1, alignment: 0 });
      hg.moveTo(ww - 1, 0).lineTo(ww - 1, hh).stroke({ color: C.dark, width: 1, alignment: 0 });
      hc.addChild(hg, label(title, 8 + (isAct ? 2 : 0), 3));
      hc.eventMode = 'static';
      hc.cursor = 'pointer';
      hc.hitArea = new Rectangle(0, 0, ww, hh);
      hc.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (act !== i) {
          act = i;
          draw();
          onChange(i);
        }
      });
      heads.addChild(hc);
      tx += tw;
    });
  };
  draw();
  parent.addChild(view);
  return {
    view,
    active: () => act,
    setActive(i: number) {
      act = i;
      draw();
    },
  };
}

// ---- 콤보 상자(CBS_DROPDOWNLIST) ----

export interface Combo {
  view: Container;
  setIndex(i: number): void;
}

export function combo(parent: Container, overlayHost: Container, x: number, y: number, w: number, items: string[], index: number, onChange: (i: number) => void): Combo {
  const view = new Container();
  view.position.set(x, y);
  const H = 20;
  const g = new Graphics();
  sunken(g, 0, 0, w, H, C.window);
  raised(g, w - 17, 2, 15, H - 4);
  g.poly([w - 13, 8, w - 6, 8, w - 9.5, 12]).fill(C.dark);
  const t = label(items[index] ?? '', 4, 3);
  view.addChild(g, t);
  view.eventMode = 'static';
  view.cursor = 'pointer';
  view.hitArea = new Rectangle(0, 0, w, H);
  let cur = index;
  let popup: Container | null = null;
  const close = (): void => {
    popup?.destroy({ children: true });
    popup = null;
  };
  view.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    if (popup) {
      close();
      return;
    }
    const p = new Container();
    const pos = overlayHost.toLocal(view.toGlobal({ x: 0, y: H }));
    p.position.set(pos.x, pos.y);
    const rowH = 16;
    const n = Math.min(items.length, 14);
    const pg = new Graphics().rect(0, 0, w, n * rowH + 2).fill(C.window).stroke({ color: C.dark, width: 1, alignment: 0 });
    p.addChild(pg);
    let start = Math.max(0, Math.min(cur - Math.floor(n / 2), items.length - n));
    const drawRows = (): void => {
      for (const c of p.children.slice(1)) c.destroy({ children: true });
      for (let i = start; i < start + n; i++) {
        const rc = new Container();
        rc.position.set(1, 1 + (i - start) * rowH);
        if (i === cur) rc.addChild(new Graphics().rect(0, 0, w - 2, rowH).fill(C.select));
        rc.addChild(label(items[i] ?? '', 3, 1, { color: i === cur ? C.selectText : C.text }));
        rc.eventMode = 'static';
        rc.cursor = 'pointer';
        rc.hitArea = new Rectangle(0, 0, w - 2, rowH);
        const idx = i;
        rc.on('pointertap', (ev: FederatedPointerEvent) => {
          ev.stopPropagation();
          close();
          if (idx !== cur) {
            cur = idx;
            t.text = items[cur] ?? '';
            onChange(cur);
          }
        });
        p.addChild(rc);
      }
    };
    drawRows();
    p.eventMode = 'static';
    p.on('wheel', (ev: FederatedWheelEvent) => {
      ev.stopPropagation();
      start = Math.max(0, Math.min(items.length - n, start + (ev.deltaY > 0 ? 2 : -2)));
      drawRows();
    });
    overlayHost.addChild(p);
    popup = p;
  });
  parent.addChild(view);
  return {
    view,
    setIndex(i: number) {
      cur = i;
      t.text = items[cur] ?? '';
    },
  };
}

// ---- 확인·수량 입력 상자 ----

/** "구입해도 좋습니까?" 같은 예/아니오 상자(원작 MessageBox). true = 예. */
export function confirmBox(stage: Container, title: string, message: string): Promise<boolean> {
  return new Promise((resolve) => {
    const lines = message.split('\n');
    const wPx = Math.max(200, ...lines.map((l) => textWidth(l) + 70));
    const win = makeWindow(stage, title, wPx / DLU_X, (lines.length * 16 + 56) / DLU_Y);
    win.root.children[0]!.alpha = 0; // 바깥 덮개는 투명(이미 한 겹 덮여 있다)
    const icon = new Graphics().circle(22, 20, 12).fill(0x0000ff);
    win.body.addChild(icon, label('?', 22, 12, { color: 0xffffff, bold: true, align: 'center', w: 0, size: 14 }));
    lines.forEach((l, i) => win.body.addChild(label(l, 46, 12 + i * 16)));
    const by = win.h - 30;
    const done = (v: boolean): void => {
      win.destroy();
      resolve(v);
    };
    const accepts = openGuard();
    button(win.body, Math.round(win.w / 2) - 80, by, 72, 22, '예', () => done(true), accepts);
    button(win.body, Math.round(win.w / 2) + 8, by, 72, 22, '아니오', () => done(false), accepts);
  });
}

/** 알림(확인 단추 하나). */
export function alertBox(stage: Container, title: string, message: string): Promise<void> {
  return new Promise((resolve) => {
    const wPx = Math.max(180, textWidth(message) + 60);
    const win = makeWindow(stage, title, wPx / DLU_X, 70 / DLU_Y);
    win.root.children[0]!.alpha = 0;
    win.body.addChild(label(message, 20, 12));
    button(win.body, Math.round(win.w / 2) - 36, win.h - 30, 72, 22, '확인', () => {
      win.destroy();
      resolve();
    }, openGuard());
  });
}

/**
 * 수치 입력(대화상자 320 「수치 입력」: "구입수 ( %d - %d ):" + 편집칸(ES_NUMBER — 숫자 키·Backspace) + 위아래 단추 + OK/취소) [확인: 리소스].
 * 취소면 null.
 */
export function quantityBox(stage: Container, prompt: string, min: number, max: number): Promise<number | null> {
  return new Promise((resolve) => {
    const win = makeWindow(stage, '수치 입력', 131, 53);
    win.root.children[0]!.alpha = 0;
    let v = min;
    let text = String(min);
    win.body.addChild(label(prompt, dx(7), dy(11)));
    const box = new Graphics();
    sunken(box, dx(81), dy(7), dx(29), dy(16), C.window);
    const vt = label(text, dx(81) + 4, dy(7) + 5, { align: 'right', w: dx(29) - 8 });
    win.body.addChild(box, vt);
    let okBtn: Button | null = null;
    const show = (n: number): void => {
      v = n;
      text = n > 0 ? String(n) : '';
      vt.text = text;
      okBtn?.setEnabled(n > 0);
    };
    const set = (n: number): void => show(Math.max(min, Math.min(max, n)));
    // 숫자 입력(편집칸 1437 = ES_NUMBER): 원작 EN_CHANGE 처리(`0x47027e`)와 같이 고친다 — 0·빈 칸이면 확인 단추를 끈다.
    const typeText = (next: string): void => show(quantityEditValue(next === '' ? 0 : Number(next), max));
    button(win.body, dx(111), dy(7), dx(12), dy(8), '▲', () => set(v + 1));
    button(win.body, dx(111), dy(15), dx(12), dy(8), '▼', () => set(v - 1));
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'ArrowUp') set(v + 1);
      else if (e.key === 'ArrowDown') set(v - 1);
      else if (/^[0-9]$/.test(e.key)) {
        if (text.length < 9) typeText(text + e.key);
      } else if (e.key === 'Backspace') typeText(text.slice(0, -1));
      else if (e.key === 'Enter') {
        if (v > 0) done(v);
      } else if (e.key === 'Escape') done(null);
      else return;
      e.preventDefault();
    };
    const hasWindow = typeof window !== 'undefined';
    if (hasWindow) window.addEventListener('keydown', onKey);
    const done = (r: number | null): void => {
      if (hasWindow) window.removeEventListener('keydown', onKey);
      win.destroy();
      resolve(r);
    };
    const accepts = openGuard();
    okBtn = button(win.body, dx(12), dy(31), dx(50), dy(14), 'OK', () => done(v), accepts);
    button(win.body, dx(71), dy(31), dx(50), dy(14), '취소', () => done(null), accepts);
  });
}
