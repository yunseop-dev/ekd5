// 원작 마을 대화상자(Win32 DIALOGEX, 굴림체 9pt)를 Pixi 로 흉내 내는 작은 위젯 모음.
// 좌표는 대화상자 단위(DLU)로 받는다 — 굴림체 9pt 의 대화상자 기준 단위가 가로 6px·세로 12px 이라
// 1 DLU = 가로 1.5px·세로 1.5px 이다(가로 = 평균 글자폭 6 ÷ 4, 세로 = 글자 높이 12 ÷ 8) [확인: EKD5.EXE RT_DIALOG
// 236/327/328/329 의 글꼴 항목 "굴림체 9pt", 출진 대화상자의 실제 패널 크기 400×296(0x48f8b8)과 DLU 환산이 맞다].
// 색은 Windows 95 기본 3D 색(버튼 면 C0C0C0, 밝은 테두리 FFFFFF, 그림자 808080, 제목 막대 000080).
import { DialogFocus, type FocusControl } from './dialogFocus.js';
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, TilingSprite, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import { SCREEN_WHITE } from '../../data/gfx.js';
import { INITIAL_SORT, type SortedColumn, sortByColumn } from '../../town/listSort.js';
import type { SeMode } from '../seChannel.js';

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

/** 창 무늬가 「타이프 2」면 글자에 흰 그림자(+1, +1)를 붙인다(`0x40b4a8` → `0x4733eb`). 흰 글자는 뺀다. */
let textShadow = false;
export function setTextShadow(on: boolean): void {
  textShadow = on;
}

export function textStyle(color: number = C.text, size = 12, bold = false): TextStyle {
  const style = new TextStyle({ fill: color, fontFamily: WIN_FONT, fontSize: size, fontWeight: bold ? 'bold' : 'normal' });
  if (textShadow) {
    // 글자색은 줄에 마우스를 올리면 흰색으로 바뀌기도 한다 — 바뀔 때마다 다시 본다.
    const sync = (): void => {
      const want = style.fill !== 0xffffff;
      if (want !== !!style.dropShadow) style.dropShadow = want ? { alpha: 1, angle: Math.PI / 4, blur: 0, color: 0xffffff, distance: Math.SQRT2 } : (false as never);
    };
    sync();
    style.on('update', sync);
  }
  return style;
}

export function label(text: string, x: number, y: number, opts: { color?: number; align?: 'left' | 'right' | 'center'; w?: number; size?: number; bold?: boolean; outline?: number } = {}): Text {
  const t = new Text({ text, style: textStyle(opts.color ?? C.text, opts.size ?? 12, opts.bold ?? false) });
  if (opts.outline !== undefined) t.style.stroke = { color: opts.outline, width: 2 };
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

// ---- 대화상자 키보드(Win32 대화상자 관리자) ----
// 원작 창은 모두 DialogBoxParam 모달이라 키 처리를 Windows 가 한다(EXE 에 액셀러레이터 표·IsDialogMessage·WM_KEYDOWN 처리가 없다):
// Esc = WM_COMMAND IDCANCEL(2), Enter = 초점 단추(처음에는 첫 탭 정지 단추, 없으면 기본 단추), Space = 초점 단추.
// 「장수 정보」(166)만 CreateDialogParam 모달리스(`0x47bd96`)이고 메시지 루프가 IsDialogMessage 를 부르지 않아 키가 듣지 않는다.
// 초점 이동(Tab·화살표)은 dialogFocus.ts — 창을 만든 뒤 Win.setFocus 로 컨트롤 차례를 넣는다. 넣지 않은 창은 단추가 하나뿐인 것과 같다.

export interface DialogKeyHandlers {
  /** Enter·Space: setFocus 를 부르지 않은 창에서 누르는 단추. */
  enter?: () => void;
  /** Esc: IDCANCEL. */
  escape?: () => void;
}
interface OpenDialog {
  root: Container;
  keys: DialogKeyHandlers;
  focus: DialogFocus | null;
}
/**
 * 모달이 아닌 창(「장수 정보」 하나뿐, battleUi/generalInfo.ts). 원작 모달 창은 본 창만 막으므로, 그 창이 덮개 밑에 보이는 자리의 누름은 그 창으로
 * 지나간다. 그 창이 활성이면 다른 창은 키를 받지 않고, 새 창이 열리면 활성을 내준다.
 */
export interface ModelessWindow {
  contains(x: number, y: number): boolean;
  active(): boolean;
  release(): void;
}
let modeless: ModelessWindow | null = null;
export function setModelessWindow(w: ModelessWindow | null): void {
  modeless = w;
}

const dialogStack: OpenDialog[] = [];
let dialogListening = false;

/** 키 하나를 맨 위 대화상자에 준다. 처리했으면 true. 누르고 있어 되풀이되는 키는 다음 창까지 누르지 않게 버린다. */
export function dispatchDialogKey(key: string, repeat = false, shift = false): boolean {
  if (modeless?.active()) return false;
  while (dialogStack.length && dialogStack[dialogStack.length - 1]!.root.destroyed) dialogStack.pop();
  const top = dialogStack[dialogStack.length - 1];
  if (top?.focus && (key === 'Escape' ? top.focus.current()?.key?.(key) : top.focus.key(key, shift, repeat))) return true;
  const act = key === 'Escape' ? top?.keys.escape : key === 'Enter' || key === ' ' ? top?.keys.enter : undefined;
  if (!act) return false;
  if (!repeat) act();
  return true;
}

function pushDialog(root: Container, keys: DialogKeyHandlers): OpenDialog {
  for (let i = dialogStack.length - 1; i >= 0; i--) if (dialogStack[i]!.root.destroyed) dialogStack.splice(i, 1);
  const dialog: OpenDialog = { root, keys, focus: null };
  dialogStack.push(dialog);
  if (dialogListening || typeof window === 'undefined') return dialog;
  dialogListening = true;
  window.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (dispatchDialogKey(e.key, e.repeat, e.shiftKey)) e.preventDefault();
  });
  return dialog;
}

/** 키를 듣지 않는 것(말풍선)이 떠 있는 동안 밑의 창도 키를 받지 않게 한다. */
export function blockDialogKeys(root: Container): void {
  pushDialog(root, {});
}

/** 창이 내는 소리(SE 번호)와 마지막 커서 자리(화면 640×480). 렌더러가 넣는다. */
let dialogSound: (se: number, mode: SeMode) => void = () => undefined;
export function setDialogSound(fn: (se: number, mode: SeMode) => void): void {
  dialogSound = fn;
}
/** 창의 단추·탭·콤보·목록은 다른 소리가 울리는 중이면 조용하다(`0x4768d3`). 앞 소리를 끊는 것만 mode 1 을 준다. */
export function playDialogSound(se: number, mode: SeMode = 'idle'): void {
  dialogSound(se, mode);
}

let dialogWait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
/** 창의 대기(개발용 배속이 걸리는 렌더러의 sleep). */
export function setDialogWait(fn: (ms: number) => Promise<void>): void {
  dialogWait = fn;
}
/**
 * 창을 닫는 단추 가운데 셋(출진 「결정」 `0x46098e`, 확인 상자 346 `0x46fd7a`, 수치 입력 320 의 「매각」 `0x470450`)은 창을 띄운 채 2틱을 기다렸다가
 * 소리를 내고 닫는다. 기다리는 동안 이 창은 입력을 받지 않는다 [추정: 원작은 메시지를 계속 처리한다].
 */
export async function playClosingSound(win: Win, se: number): Promise<void> {
  win.freeze();
  await dialogWait(2 * 50);
  playDialogSound(se, 1);
}
let dialogPointer = { x: 320, y: 240 };
export function setDialogPointer(p: { x: number; y: number }): void {
  dialogPointer = { x: p.x, y: p.y };
}

/**
 * 「아이템 정보」(167)·「책략 정보」(285) 창 자리(`0x471abc`): 왼쪽 위 = 커서. 커서가 화면 오른쪽 절반이면 창 폭만큼 왼쪽으로,
 * 세로는 커서 y − 커서 y × 창 높이 ÷ 화면 높이(MulDiv)를 0 ~ 화면 높이 − 창 높이 안으로.
 */
export function infoWindowPosition(cursor: { x: number; y: number }, w: number, h: number, screenW = 640, screenH = 480): { x: number; y: number } {
  const x = cursor.x > screenW / 2 ? cursor.x - w : cursor.x;
  const y = Math.max(0, Math.min(screenH - h, cursor.y - Math.round((cursor.y * h) / screenH)));
  return { x: Math.round(Math.max(0, Math.min(screenW - w, x))), y: Math.round(y) };
}

/** 열려 있는 정보 창들(나중에 연 것이 뒤). cancel = 오른쪽 단추로 닫기(SE01). */
let infoWindows: { root: Container; cancel: () => void }[] = [];

/** 맨 위 정보 창 하나를 오른쪽 단추로 닫은 것처럼 닫는다(캔버스 밖 창 위의 오른쪽 단추용). 열린 것이 없으면 false. */
export function cancelTopInfoWindow(): boolean {
  const top = infoWindows.findLast((w) => !w.root.destroyed);
  top?.cancel();
  return top !== undefined;
}

/**
 * 제목 없는 정보 창(167·285, `0x470931`): 열 때 SE00, 창 안팎(게임 화면) 오른쪽 단추 = 취소 + SE01, 바탕을 왼쪽 단추로 끌면 창이 움직인다.
 * 창 밖 오른쪽 단추: 원작은 소유자 창을 다시 켜 두고(`0x470a94`) 소유자 필터(`0x4704da`)가 0x205 를 받으면 정보 창에
 * WM_COMMAND(2,0)(`0x47059a`)를 보낸다. 소리는 `0x46f3a6`. 뒤의 목록은 남는다.
 * Esc·Enter 는 소리 없이 닫힌다.
 */
export function makeInfoWindow(stage: Container, wDlu: number, hDlu: number, close: () => void): Win {
  const at = infoWindowPosition(dialogPointer, dx(wDlu) + 6, dy(hDlu) + 6);
  const win = makeWindow(stage, '', wDlu, hDlu, 640, 480, { veilAlpha: 0, ...at, noTitle: true, enter: close, escape: close });
  playDialogSound(0);
  const frame = win.body.parent!;
  frame.eventMode = 'static';
  // 끄는 동안 커서는 네 방향 화살표(IDC_SIZEALL 0x7F86, `0x4709b8`)이고 떼면 되돌아온다.
  dragFrame(frame, frame, (p) => p, true);
  // rightclick 은 누름과 뗌이 모두 이 창 안일 때만 온다 — 누르는 순간 창을 여는 전투 목록의 그 뗌에는 닫히지 않는다.
  win.root.eventMode = 'static';
  const cancel = (): void => {
    playDialogSound(1);
    close();
  };
  win.root.on('rightclick', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    cancel();
  });
  infoWindows = [...infoWindows.filter((w) => !w.root.destroyed), { root: win.root, cancel }];
  return win;
}

// ---- 세로 스크롤 막대 ----

/** 스크롤 막대 손잡이(궤도 안 y·높이). 궤도 = 화살표 단추 둘을 뺀 길이. */
export function scrollThumb(track: number, total: number, visible: number, top: number): { y: number; h: number } {
  const h = Math.min(track, Math.max(10, Math.round((track * visible) / Math.max(1, total))));
  return { y: Math.round(((track - h) * top) / Math.max(1, total - visible)), h };
}
/** 손잡이를 끌어 놓은 자리(궤도 안 손잡이 위 끝 y) → 맨 윗줄 번호. */
export function scrollTopAt(track: number, total: number, visible: number, thumbY: number): number {
  const { h } = scrollThumb(track, total, visible, 0);
  const max = Math.max(0, total - visible);
  return track <= h ? 0 : Math.max(0, Math.min(max, Math.round((thumbY / (track - h)) * max)));
}
export const SCROLL_BAR_W = 16;
export function drawScrollBar(g: Graphics, x: number, y: number, h: number, total: number, visible: number, top: number): void {
  const W = SCROLL_BAR_W;
  g.rect(x, y, W, h).fill(0xe0e0e0);
  raised(g, x, y, W, W);
  raised(g, x, y + h - W, W, W);
  const t = scrollThumb(h - W * 2, total, visible, top);
  raised(g, x, y + W + t.y, W, t.h);
  g.poly([x + 4, y + 10, x + 12, y + 10, x + 8, y + 5]).fill(C.dark);
  g.poly([x + 4, y + h - 10, x + 12, y + h - 10, x + 8, y + h - 5]).fill(C.dark);
}
/**
 * 스크롤 막대 누름 하나를 다룬다(막대 안 y). 화살표 = 한 줄, 궤도 = 한 쪽, 손잡이 = 끌기 시작.
 * 돌려주는 값: 손잡이를 잡았으면 끌 때 부를 함수(막대 안 y → 이동), 아니면 null.
 */
export function pressScrollBar(y: number, h: number, total: number, visible: number, top: number, setTop: (top: number) => void): ((y: number) => void) | null {
  const W = SCROLL_BAR_W;
  const track = h - W * 2;
  const t = scrollThumb(track, total, visible, top);
  const at = y - W;
  if (at < 0) setTop(top - 1);
  else if (at >= track) setTop(top + 1);
  else if (at < t.y) setTop(top - visible);
  else if (at >= t.y + t.h) setTop(top + visible);
  else {
    const grab = at - t.y;
    return (yy) => setTop(scrollTopAt(track, total, visible, yy - W - grab));
  }
  return null;
}

/** 끌기로 옮긴 창 틀 자리: 제목 막대가 화면 밖으로 다 나가 다시 잡을 수 없게 되지 않도록 묶는다. */
export function clampDraggedFrame(p: { x: number; y: number }, frameW: number, screenW = 640, screenH = 480): { x: number; y: number } {
  const keep = 40;
  return { x: Math.max(keep - frameW, Math.min(screenW - keep, p.x)), y: Math.max(0, Math.min(screenH - TITLE_H - 3, p.y)) };
}

/** handle 을 왼쪽 단추로 끌면 frame 이 따라온다. 목록·콤보·단추는 틀의 자식이라 함께 움직이고 판정도 따라간다. */
let dragging: Container | null = null;
/** 제목 없는 정보 창(167·285)을 끄는 중인가 — 렌더러가 네 방향 화살표 커서를 건다. */
export const isDraggingInfoWindow = (): boolean => dragging !== null && !dragging.destroyed;

export function dragFrame(handle: Container, frame: Container, clamp: (p: { x: number; y: number }) => { x: number; y: number }, moveCursor: boolean): void {
  let grab: { x: number; y: number } | null = null;
  handle.on('pointerdown', (e: FederatedPointerEvent) => {
    if (e.button !== 0) return;
    const p = frame.parent!.toLocal(e.global);
    grab = { x: p.x - frame.x, y: p.y - frame.y };
    if (moveCursor) {
      handle.cursor = 'move';
      dragging = handle;
    }
  });
  handle.on('globalpointermove', (e: FederatedPointerEvent) => {
    if (!grab) return;
    const p = frame.parent!.toLocal(e.global);
    const at = clamp({ x: Math.round(p.x - grab.x), y: Math.round(p.y - grab.y) });
    frame.position.set(at.x, at.y);
  });
  const drop = (): void => {
    if (grab && moveCursor) {
      handle.cursor = 'default';
      dragging = null;
    }
    grab = null;
  };
  handle.on('pointerup', drop);
  handle.on('pointerupoutside', drop);
}

/** 제목 막대 오른쪽의 닫기(×) 단추. frameW = 창 틀 폭. */
export function closeBox(frameW: number, onClose?: () => void, disabled = false): Container {
  const cb = new Container();
  cb.label = 'close-box';
  const cg = raised(new Graphics(), 0, 0, 16, 14);
  const cross = (o: number, color: number): void => {
    cg.moveTo(4 + o, 3 + o).lineTo(11 + o, 10 + o).stroke({ color, width: 1.5 });
    cg.moveTo(11 + o, 3 + o).lineTo(4 + o, 10 + o).stroke({ color, width: 1.5 });
  };
  if (disabled) cross(1, C.light);
  cross(0, disabled ? C.shadow : C.dark);
  cb.addChild(cg);
  cb.position.set(frameW - 3 - 18, 5);
  cb.eventMode = 'static';
  cb.cursor = disabled ? 'default' : 'pointer';
  cb.hitArea = new Rectangle(0, 0, 16, 14);
  cb.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    if (e.button !== 2 && !disabled) onClose?.();
  });
  return cb;
}

export interface Win {
  root: Container;
  body: Container;
  /** 본문(제목 막대 아래) 크기(px). */
  w: number;
  h: number;
  /** 키보드 초점을 받을 컨트롤들(리소스 차례)을 넣는다. */
  setFocus(controls: () => FocusControl[], opts?: { initial?: string; def?: string }): DialogFocus;
  destroy(): void;
  /** 창은 그대로 두고 마우스와 키를 받지 않게 한다. */
  freeze(): void;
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

/**
 * 창 가운데 자리(클라이언트 px). `0x464386` 이 창을 게임 창(제목·메뉴 막대 포함) 가운데에 놓아, 메뉴 아래를 원점으로 하면 가로는 클라이언트의 반,
 * 세로는 201 이다 [확인: 코드 계산값과 영상의 출진·구입·장비 창 자리가 같다]. 전투는 클라이언트 폭이 624 라 312.
 */
let windowCenter = { x: 320, y: 201 };
export function setWindowClientWidth(clientW: number): void {
  if (windowCenter.x !== clientW / 2) windowCenter = { x: clientW / 2, y: 201 };
}

/** 높이 hDlu 인 창을 게임 창 가운데에 놓았을 때의 위 끝. */
export const centeredTop = (hDlu: number): number => Math.max(0, Math.round(windowCenter.y - (dy(hDlu) + TITLE_H + 6) / 2));

export interface WindowOptions {
  /** 바깥 덮개(뒤 클릭 막기)의 어둡기. 원작 모달 창은 뒤를 어둡게 하지 않는다. 기본 0. */
  veilAlpha?: number;
  /** 창 왼쪽 위(px). 없으면 가운데. */
  x?: number;
  y?: number;
  /** 바탕 무늬를 쓸지(기본 true). */
  pattern?: boolean;
  /** 제목 막대 오른쪽 닫기(×) 단추. 템플릿에 WS_SYSMENU 가 있는 창만 준다. */
  onClose?: () => void;
  /** 닫기 단추를 회색으로 끈다. */
  closeDisabled?: boolean;
  /** 제목 막대 없는 창(167·285). */
  noTitle?: boolean;
  /** Enter·Space 로 눌리는 단추(대화상자의 첫 탭 정지 단추). */
  enter?: () => void;
  /** Esc(IDCANCEL). */
  escape?: () => void;
}

/** 모달 창: 뒤의 누름을 막고 가운데(windowCenter)에 제목 막대 + 무늬 본문(DLU 크기)을 그린다. 제목 막대를 끌면 움직인다(WS_CAPTION 기본 동작). */
export function makeWindow(stage: Container, title: string, wDlu: number, hDlu: number, screenW = 640, screenH = 480, opts: WindowOptions = {}): Win {
  const w = dx(wDlu);
  const h = dy(hDlu);
  const root = new Container();
  const veil = new Graphics().rect(0, 0, screenW, screenH).fill({ color: 0x000000, alpha: opts.veilAlpha ?? 0 });
  veil.eventMode = 'static'; // 뒤(마을 화면) 클릭을 막는다
  root.addChild(veil);
  const frameW = w + 6;
  const titleH = opts.noTitle ? 0 : TITLE_H;
  const frameH = h + titleH + 6;
  const fx = opts.x ?? Math.max(0, Math.round(windowCenter.x - frameW / 2));
  const fy = opts.y ?? Math.max(0, Math.round(windowCenter.y - frameH / 2));
  const frame = new Container();
  frame.position.set(fx, fy);
  if (!opts.noTitle) {
    veil.hitArea = { contains: (x, y) => !modeless?.contains(x, y) || (x >= frame.x && x < frame.x + frameW && y >= frame.y && y < frame.y + frameH) };
  }
  modeless?.release();
  const g = raised(new Graphics(), 0, 0, frameW, frameH);
  if (!opts.noTitle) titleBar(g, 3, 3, frameW - 6, TITLE_H - 1);
  frame.addChild(g);
  if (opts.pattern !== false) patternFill(frame, 3, 3 + titleH, w, h);
  if (title) frame.addChild(label(title, 6, 4, { color: C.titleText, bold: true }));
  if (!opts.noTitle) {
    const grip = new Container();
    grip.label = 'title-bar';
    grip.eventMode = 'static';
    grip.hitArea = new Rectangle(3, 3, frameW - 6, TITLE_H - 1);
    dragFrame(grip, frame, (p) => clampDraggedFrame(p, frameW, screenW, screenH), false);
    frame.addChild(grip);
  }
  if (opts.onClose || opts.closeDisabled) frame.addChild(closeBox(frameW, opts.onClose, opts.closeDisabled));
  const body = new Container();
  body.position.set(3, 3 + titleH);
  frame.addChild(body);
  root.addChild(frame);
  stage.addChild(root);
  const dialog = pushDialog(root, { enter: opts.enter, escape: opts.escape });
  // 단추 등이 누름을 stopPropagation 으로 막으므로 잡기 단계에서 듣는다.
  root.on('pointerdowncapture', (e: FederatedPointerEvent) => {
    if (modeless?.active() && root.parent) root.parent.setChildIndex(root, root.parent.children.length - 1); // 누른 창이 맨 앞으로 온다
    dialog.focus?.focusAt(e.target as Container);
  });
  return {
    root,
    body,
    w,
    h,
    setFocus: (controls, focusOpts) => (dialog.focus = new DialogFocus(controls, focusOpts)),
    destroy: () => root.destroy({ children: true }),
    freeze: () => {
      root.interactiveChildren = false; // 덮개는 남아 뒤쪽 누름을 막는다
      root.eventMode = 'static';
      dialog.focus = null;
      dialog.keys = {};
    },
  };
}

export interface Button {
  view: Container;
  /** 키보드 초점 컨트롤. */
  focus(id: string, group?: number): FocusControl;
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
 * 누름 단추(BS_PUSHBUTTON). x,y,w,h 는 px. 이 단추에서 시작한 누름만 실행한다(다른 곳에서 누른 채 끌고 온 뗌은 버린다).
 * 오른쪽 단추로는 눌리지 않는다. 원작 대화상자가 오른쪽 단추를 보는 곳은 WM_SETCURSOR(vtable +4)뿐이고, 확인 상자(339·340·346)·
 * 수치 입력(320)·저장·불러오기(337·338)는 그 처리기가 빈 함수(`0x41e970`)라 아무 일도 없다. 167·285 는 창이 닫힌다(makeInfoWindow).
 * accepts(openGuard)를 주면 그것이 참일 때 시작한 누름만 받는다.
 * 누르는 순간 SE00: 대화상자마다 WM_CTLCOLORBTN 이 `0x473a60` → `0x473a93` 으로 모이고, 눌린(BM_GETSTATE & 4) 누름 단추를 그릴 때
 * `0x473da7` 이 낸다. 못 누르는 단추는 눌린 모양이 되지 않아 조용하다. silent = Button 이 아닌 것(위아래 단추 msctls_updown32, 스크롤).
 */
export function button(parent: Container, x: number, y: number, w: number, h: number, text: string, onClick: () => void, accepts?: () => boolean, silent = false): Button {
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
    armed = e.button !== 2 && (accepts ? accepts() : true);
    if (!enabled || !armed) return;
    draw(true);
    if (!silent) playDialogSound(0);
  });
  view.on('pointerupoutside', () => {
    armed = false;
    draw(false);
  });
  view.on('pointerup', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    draw(false);
    // 이 단추에서 누르기 시작한 뗌만 받는다(Win32 단추와 같다). 대사를 넘긴 누름의 뗌이 막 열린 창의 단추에 떨어질 수 있다.
    const pressed = armed;
    armed = false;
    if (enabled && pressed) onClick();
  });
  parent.addChild(view);
  return {
    view,
    focus: (id, group) => ({ id, view, w, h, group, enabled: () => enabled, press: onClick }),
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

/**
 * 막대 그리기 `0x46342f` 의 양식. 채운 부분 = MARK.E5 8×8 무늬(바이트 오프셋), 둘째 값(second)까지의 부분 = rest 무늬, 나머지 = 단추 면 색(C0C0C0).
 * 글자색은 채운 부분 위와 빈 부분 위가 다르다. 2·4 = 독·금책일 때의 HP·MP.
 */
export const GAUGE_STYLES = {
  1: { fill: 0x80, on: 0x0000ff, off: 0x000000 },
  2: { fill: 0x140, on: 0x0000ff, off: 0x000000 },
  3: { fill: 0x40, on: 0x0000ff, off: 0x000000 },
  4: { fill: 0x140, on: 0x0000ff, off: 0x000000 },
  5: { fill: 0x140, on: 0x0000ff, off: 0x000000 },
  6: { fill: 0xc0, on: 0xffff00, off: 0x000000 },
  7: { fill: 0xc0, on: 0xffff00, off: 0xffff00, rest: 0x00 },
  8: { fill: 0xc0, on: 0xffff00, off: 0x800000, rest: 0x100 },
  9: { fill: 0x40, on: 0x0000ff, off: 0xffff00, rest: 0x00 },
} as const satisfies Record<number, { fill: number; on: number; off: number; rest?: number }>;
export type GaugeStyle = keyof typeof GAUGE_STYLES;

let gaugeTile: (off: number) => Texture | null = () => null;
/** 막대 무늬(MARK.E5 8×8 타일). 렌더러가 원본 파일을 읽은 뒤 넣는다. */
export function setGaugeTile(f: (off: number) => Texture | null): void {
  gaugeTile = f;
}

/** 막대를 채울 폭: 안쪽 폭 × 값 ÷ 최대, 버림(`0x46342f`). */
export function gaugeWidth(inner: number, value: number, max: number): number {
  return max <= 0 ? 0 : Math.max(0, Math.min(inner, Math.floor((inner * value) / max)));
}
/** 막대 안 글자(`%3d/%3d ` · 최대가 없으면 `%3d `). Exp 가 다 찼으면(값 0xFF) 「MAX 」. */
export function gaugeText(value: number, max?: number): string {
  const p = (n: number): string => String(n).padStart(3, ' ');
  return max === undefined ? `${p(value)} ` : `${p(value)}/${p(max)} `;
}
export const expGauge = (exp: number): GaugeOptions => (exp >= 0xff ? { style: 5, value: 1, max: 1, text: 'MAX ' } : { style: 5, value: exp, max: 100, text: gaugeText(exp, 100) });

export interface GaugeOptions {
  style: GaugeStyle;
  value: number;
  max: number;
  /** 뒤에 까는 둘째 값(능력의 기본값 등, 양식 7·8). 둘째 폭 = 안쪽 폭 × second ÷ max, 첫째 폭 = 둘째 폭 × value ÷ second (`0x463742`~`0x4637ff`). */
  second?: number;
  /** 막대 안에 오른쪽 맞춤으로 쓰는 글자(끝의 공백까지). */
  text?: string;
}

/** 진행 막대(원작 장수 정보의 SS_SUNKEN 막대 1376~1386). ratio 0~1. gauge 를 주면 원작 무늬와 글자색으로 그린다(ratio·color 는 무늬가 없을 때의 대용). */
export function bar(parent: Container, x: number, y: number, w: number, h: number, ratio: number, color: number, gauge?: GaugeOptions): Graphics {
  const g = new Graphics();
  if (!gauge) {
    sunken(g, x, y, w, h, C.window);
    const fill = Math.max(0, Math.min(1, ratio));
    if (fill > 0) g.rect(x + 1, y + 1, Math.max(1, Math.round((w - 2) * fill)), h - 2).fill(color);
    parent.addChild(g);
    return g;
  }
  sunken(g, x, y, w, h, C.face);
  parent.addChild(g);
  const st: { fill: number; on: number; off: number; rest?: number } = GAUGE_STYLES[gauge.style];
  const inner = w - 2;
  const fw2 = gauge.second ? gaugeWidth(inner, gauge.second, gauge.max) : 0;
  const fw = gauge.second ? Math.min(fw2, Math.floor((fw2 * gauge.value) / gauge.second)) : gaugeWidth(inner, gauge.value, gauge.max);
  const paint = (x0: number, pw: number, off: number | undefined, fallback: number | null): void => {
    if (pw <= 0) return;
    const tex = off === undefined ? null : gaugeTile(off);
    if (tex) {
      const t = new TilingSprite({ texture: tex, width: pw, height: h - 2 });
      t.position.set(x0, y + 1);
      t.tilePosition.set(x + 1 - x0, 0);
      parent.addChild(t);
    } else if (fallback !== null) g.rect(x0, y + 1, pw, h - 2).fill(fallback);
  };
  paint(x + 1, fw, st.fill, color);
  paint(x + 1 + fw, fw2 - fw, st.rest, 0xc03020);
  if (gauge.text) {
    const text = gauge.text.trimEnd();
    const right = inner - (gauge.text.length - text.length) * 6;
    const half = (x0: number, pw: number, c: number): void => {
      if (pw <= 0) return;
      const t = label(text, x + 1, y + Math.round((h - 13) / 2), { align: 'right', w: right, color: c });
      const m = new Graphics().rect(x0, y + 1, pw, h - 2).fill(0xffffff);
      t.mask = m;
      parent.addChild(t, m);
    };
    half(x + 1, fw, st.on);
    half(x + 1 + fw, fw2 - fw, st.off);
    const end = Math.max(fw, fw2);
    half(x + 1 + end, inner - end, fw2 ? 0x000000 : st.off);
  }
  return g;
}

// ---- 리스트 뷰(SysListView32, 보고서 보기) ----

/**
 * 마우스를 올린 줄. 목록 창 공용 WM_SETCURSOR 처리 `0x466e64` 가 커서 아래 줄을 선택(LVIS_SELECTED|FOCUSED)하고 줄을 벗어나면 `0x466f62` 가 푼다.
 * 선택된 줄은 `0x46656f` 가 줄 전체를 칠한다: 고를 수 있는 줄 = 바탕 팔레트 0xAA + 흰 글자, 못 고르는 줄 = 바탕 0x14 + 회색 0x18 글자.
 */
export const ROW_HOVER = { fill: 0x106090, text: SCREEN_WHITE, disabledFill: 0xd0d0d0, disabledText: 0x909090 } as const;

/** 줄 바탕의 팔레트 번호(`0x465b8d`: +0x28 짝수 줄 0x13, +0x2c 홀수 줄 0x15 / `0x46656f`: 올린 줄 0xAA, 못 고르는 올린 줄 0x14). */
export type RowPaint = 0x13 | 0x14 | 0x15 | 0xaa;
/** 무늬가 없을 때(그림 파일이 없을 때)의 줄 바탕색. */
const ROW_FILL: Record<RowPaint, number> = { 0x13: 0xe0e0e0, 0x14: ROW_HOVER.disabledFill, 0x15: 0xc0c0c0, 0xaa: ROW_HOVER.fill };
/** 글자색(`0x465b8d` +0x30 짝수 줄 0x1E, +0x34 홀수 줄 0). 줄무늬가 없는 목록은 모든 줄이 0x1E(`0x40e650`). */
const ROW_TEXT = { even: 0x202020, odd: 0x000000 } as const;
/** 칸 오른쪽 끝 세로 선 색(`0x466683`): 어두운 줄(0x15) COLORREF 0xA4A0A0, 그 밖 0xC0C0C0. 칸 왼쪽 끝은 흰 선. */
const ROW_LINE = { dark: 0xa0a0a4, normal: 0xc0c0c0 } as const;

let rowPattern: (paint: RowPaint) => Texture | null = () => null;
/** 줄 바탕 무늬(`0x40ae29` 가 대리석 무늬를 색 번호로 물들인 48×48 타일). 렌더러가 원본 파일을 읽은 뒤 넣는다. */
export function setRowPattern(f: (paint: RowPaint) => Texture | null): void {
  rowPattern = f;
}
export function getRowPattern(paint: RowPaint): Texture | null {
  return rowPattern(paint);
}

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
  /** false = 못 고르는 줄(목록마다 `[+0x20]` 판정): 회색 글자로 그리고, 왼쪽 단추로 눌러도 아무 일도 하지 않는다(`0x46730d`). */
  enabled?: boolean;
  data: T;
}

export interface ListView<T> {
  view: Container;
  /** 키보드 초점 컨트롤: 위·아래·PageUp·PageDown·Home·End 로 고른 줄을 옮긴다(리스트 뷰 기본 동작, 미리보기는 `0x466cb2` 가 따라온다). */
  focus(id: string, group?: number): FocusControl;
  /** keepOrder = 넘긴 차례 그대로 둔다(기본은 머리로 정렬한 차례로 다시 놓는다). */
  setRows(rows: ListRow<T>[], keepOrder?: boolean): void;
  /** 지금 보이는 차례의 줄들. */
  rows(): T[];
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

/** 목록 머리 칸을 왼쪽 단추로 누르는 순간 SE00: 머리 컨트롤 창 처리 `0x4657f1` 이 0x201 을 받고 칸 위(`0x4658d9`)면 `0x465892` 가 낸다. */
export function playHeaderSound(e: FederatedPointerEvent): void {
  if (e.button !== 2) playDialogSound(0);
}

/**
 * 보고서 형식 리스트 뷰(원작 목록 창 공용 클래스 `0x490038`). 마우스를 올린 줄이 선택(onSelect, 벗어나면 null)되고, 왼쪽 단추를 한 번 누르면
 * 그 줄을 실행(onActivate), 오른쪽 단추를 누르면 정보(onInfo)다 — `0x466e64`(WM_SETCURSOR)·`0x4671f9`(WM_MOUSEMOVE) = 커서 밑 줄 선택,
 * `0x46728d` = 왼쪽 뗌 `[+0x20]`(고를 수 있는가) 뒤 `[+0x34]`, 오른쪽 뗌 `[+0x38]` [확인]. onActivate 를 주지 않은 목록(일람)은 왼쪽 단추도
 * onInfo 를 부른다(`0x40e690`: +0x34 기본값이 +0x38 을 부름).
 * 줄 바탕(`0x466683`): 줄마다 무늬를 칠하고 칸 왼쪽 끝에 흰 선, 오른쪽 끝에 회색 선을 긋는다. 빈 자리도 바닥까지 같은 방법으로 채운다(`0x466983`).
 * striped = 짝·홀 줄 바탕이 다른 목록(소유 아이템 일람·장수 일람·장수 정보의 책략). 구입·매각·장비는 모든 줄이 밝은 바탕이다(`0x40e650`).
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
    onInfo?: (row: T) => void;
    compare?: (column: number, a: T, b: T) => number;
    /** 처음 정렬 상태(넘긴 줄이 이미 그 열로 정렬돼 있을 때). 없으면 0번 열. */
    initialSort?: SortedColumn;
    /** 머리를 눌러 정렬한 뒤의 줄 순서와 정렬 상태. */
    onSort?: (rows: T[], sorted: SortedColumn) => void;
    striped?: boolean;
  } = {},
): ListView<T> {
  const view = new Container();
  view.position.set(x, y);
  const frame = new Graphics();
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
      hg.on('pointerdown', playHeaderSound);
      hg.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (e.button === 2) return;
        sortColumn(ci);
      });
    }
    header.addChild(hg, headerLabel(col.title, cx + 4, 2, { align: col.align ?? 'left', w: col.width - 8 }));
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
  // 마우스 판정은 줄 그림이 아니라 목록 바닥 전체가 한다 — 줄을 다시 그리거나 굴려도 커서 밑 줄이 그대로 선택된다.
  const hit = new Container();
  hit.label = 'list-body';
  hit.position.set(2, 2 + HEAD_H);
  hit.eventMode = 'static';
  view.addChild(hit);
  const scrollG = new Graphics();
  view.addChild(scrollG);

  let rows: ListRow<T>[] = [];
  let sel = -1;
  let top = 0;
  /** 커서 y(목록 바닥 안쪽 px). 밖이면 null. */
  let cursorY: number | null = null;
  const visible = Math.max(1, Math.floor(bodyH / ROW_H));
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
    render();
    handlers.onSort?.(rows.map((row) => row.data), sorted);
  };
  /** 다시 채운 줄도 지금 정렬대로 놓는다. */
  const inOrder = (next: ListRow<T>[]): ListRow<T>[] => {
    const o = order;
    return o ? sortByColumn(next, o.reverse ? o.column : null, o.column, (a, b) => handlers.compare!(o.column, a.data, b.data)).rows : next;
  };
  let painters = new Map<number, (on: boolean) => void>();

  /** 줄 하나의 바탕(무늬 + 칸 세로 선). 무늬는 창 바탕과 이어지고 줄과 함께 굴러간다(`0x466683` 의 원점 계산). */
  const rowBack = (index: number, paint: RowPaint, rowW: number): Container => {
    const c = new Container();
    const tex = rowPattern(paint);
    if (tex) {
      const t = new TilingSprite({ texture: tex, width: rowW, height: ROW_H });
      t.position.set(left, 0);
      t.tilePosition.set(-(x + 2 + left), -(y + 2 + HEAD_H + index * ROW_H));
      c.addChild(t);
    } else c.addChild(new Graphics().rect(left, 0, rowW, ROW_H).fill(ROW_FILL[paint]));
    const g = new Graphics();
    let lx = 0;
    for (const col of columns) {
      g.rect(lx, 0, 1, ROW_H).fill(0xffffff);
      lx += col.width;
      g.rect(lx - 1, 0, 1, ROW_H).fill(paint === 0x15 ? ROW_LINE.dark : ROW_LINE.normal);
    }
    c.addChild(g);
    return c;
  };

  const render = (): void => {
    for (const c of rowsLayer.removeChildren()) c.destroy({ children: true });
    painters = new Map();
    header.x = 2 - left;
    rowsLayer.x = 2 - left;
    const needScroll = rows.length > visible;
    const rowW = needScroll ? innerW - SCROLL_W : innerW;
    hit.hitArea = new Rectangle(0, 0, rowW, bodyH);
    for (let i = top; i < Math.max(top + Math.ceil(bodyH / ROW_H), top + visible); i++) {
      const rc = new Container();
      rc.position.set(0, (i - top) * ROW_H);
      rowsLayer.addChild(rc);
      const odd = !!handlers.striped && i % 2 === 1;
      const back = rowBack(i, odd ? 0x15 : 0x13, rowW);
      rc.addChild(back);
      const r = rows[i];
      if (!r) continue;
      rc.label = `list-row-${i}`;
      const enabled = r.enabled !== false;
      const over = rowBack(i, enabled ? 0xaa : 0x14, rowW);
      rc.addChild(over);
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
        const color = r.colors?.[ci] ?? (enabled ? (odd ? ROW_TEXT.odd : ROW_TEXT.even) : ROW_HOVER.disabledText);
        const t = label(r.cells[ci] ?? '', tx, 2, { color, align: col.align ?? 'left', w: col.width - (tx - colX) - 4 });
        texts.push({ t, color });
        rc.addChild(t);
        colX += col.width;
      });
      const paint = (on: boolean): void => {
        back.visible = !on;
        over.visible = on;
        // 못 고르는 줄의 짙은 빨강 칸(가격·×·---)은 올려도 그대로다(`0x469736` 의 0x80 은 선택 여부를 보지 않는다).
        for (const { t, color } of texts) t.style.fill = !on || (!enabled && color !== ROW_HOVER.disabledText) ? color : enabled ? ROW_HOVER.text : ROW_HOVER.disabledText;
      };
      paint(i === sel);
      painters.set(i, paint);
    }
    scrollG.clear();
    if (needScroll) {
      drawScrollBar(scrollG, 2 + innerW - SCROLL_W, 2 + HEAD_H, bodyH, rows.length, visible, top);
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
  /** 커서 밑 줄(없으면 -1). */
  const rowUnder = (): number => {
    if (cursorY === null || cursorY < 0 || cursorY >= bodyH) return -1;
    const i = top + Math.floor(cursorY / ROW_H);
    return i < rows.length ? i : -1;
  };
  const setSel = (index: number): void => {
    if (index === sel) return;
    painters.get(sel)?.(false);
    sel = index;
    painters.get(sel)?.(true);
    handlers.onSelect?.(rows[sel]?.data ?? null);
  };
  const track = (e: FederatedPointerEvent): void => {
    cursorY = hit.toLocal(e.global).y;
    setSel(rowUnder());
  };
  hit.on('pointerover', track);
  hit.on('pointermove', track);
  hit.on('pointerout', () => {
    cursorY = null;
    setSel(-1);
  });
  hit.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    if (e.button === 2) return;
    track(e);
    const r = rows[sel];
    if (!r || r.enabled === false) return;
    if (handlers.onActivate) handlers.onActivate(r.data);
    else handlers.onInfo?.(r.data);
  });
  hit.on('rightclick', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    track(e);
    const r = rows[sel];
    if (r) handlers.onInfo?.(r.data);
  });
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
      if (cursorY !== null) setSel(rowUnder());
    }
  };
  scrollG.eventMode = 'static';
  let drag: ((y: number) => void) | null = null;
  scrollG.on('pointerdown', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    const local = view.toLocal(e.global);
    const sy = 2 + HEAD_H;
    if (hScroll && local.y >= sy + bodyH) {
      scrollX(local.x < 2 + innerW / 2 ? -40 : 40);
      return;
    }
    drag = pressScrollBar(local.y - sy, bodyH, rows.length, visible, top, (t) => scrollBy(t - top));
  });
  scrollG.on('globalpointermove', (e: FederatedPointerEvent) => drag?.(view.toLocal(e.global).y - 2 - HEAD_H));
  const dropThumb = (): void => {
    drag = null;
  };
  scrollG.on('pointerup', dropThumb);
  scrollG.on('pointerupoutside', dropThumb);
  view.eventMode = 'static';
  view.on('wheel', (e: FederatedWheelEvent) => {
    e.stopPropagation();
    if (hScroll && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) scrollX((e.deltaX || e.deltaY) > 0 ? 40 : -40);
    else scrollBy(e.deltaY > 0 ? 3 : -3);
  });
  parent.addChild(view);
  render();
  const listKey = (key: string): boolean => {
    const next = listKeyTarget(key, sel, rows.length, visible);
    if (next === null) return key === 'ArrowLeft' || key === 'ArrowRight';
    if (next < 0) return true;
    if (next < top) top = next;
    else if (next >= top + visible) top = next - visible + 1;
    render();
    setSel(next);
    return true;
  };
  return {
    view,
    focus: (id, group) => ({ id, view, w, h, group, key: listKey, mark: () => null, blur: () => cursorY === null && setSel(-1) }),
    rows: () => rows.map((r) => r.data),
    setRows(next: ListRow<T>[], keepOrder = false) {
      const had = sel >= 0;
      rows = keepOrder ? next : inOrder(next);
      top = Math.max(0, Math.min(top, rows.length - visible));
      sel = cursorY !== null ? rowUnder() : Math.min(sel, rows.length - 1);
      render();
      // 줄이 바뀌면 커서 밑 줄로 미리보기를 다시 한다(장비 `0x46ddf7`~`0x46de10`).
      if (had || sel >= 0) handlers.onSelect?.(rows[sel]?.data ?? null);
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

/** 목록에 초점이 있을 때 키로 옮겨 갈 줄. 목록이 쓰지 않는 키면 null, 줄이 없으면 −1. */
export function listKeyTarget(key: string, sel: number, count: number, visible: number): number | null {
  const last = count - 1;
  switch (key) {
    case 'ArrowUp':
      return Math.min(last, Math.max(0, sel - 1));
    case 'ArrowDown':
      return Math.min(last, sel + 1);
    case 'PageUp':
      return Math.min(last, Math.max(0, sel - (visible - 1)));
    case 'PageDown':
      return Math.min(last, Math.max(0, sel) + visible - 1);
    case 'Home':
      return Math.min(last, 0);
    case 'End':
      return last;
    default:
      return null;
  }
}

/** 굴림체 9pt 의 대략 폭: 한글·전각 12px, 그 밖 6px(고정폭). 열 너비 계산(LVM_GETSTRINGWIDTH 대용)에 쓴다. */
export function textWidth(s: string): number {
  let w = 0;
  for (const ch of s) w += ch.charCodeAt(0) > 0x7f ? 12 : 6;
  return w;
}

/**
 * 한 줄 높이의 정적 칸(SS_LEFT)에 보이는 글: 칸보다 길면 넘치는 낱말이 다음 줄로 밀려 보이지 않는다. 의천검의 「공격 방어 보조 +15%」(114px)가
 * 108px 칸에서 「공격 방어 보조」로 보이는 까닭이다(영상 725s·2409s).
 */
export function staticLine(text: string, widthPx: number): string {
  let s = text;
  while (textWidth(s) > widthPx && s.includes(' ')) s = s.slice(0, s.lastIndexOf(' '));
  return s;
}

/** 글자 폭(굴림체 근사)으로 줄바꿈 — 원작 정적 칸(SS_LEFT)처럼 단어 중간에서도 끊는다. */
export function wrapByWidth(text: string, widthPx: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const ch of para) {
      if (textWidth(line + ch) > widthPx) {
        out.push(line);
        line = ch === ' ' ? '' : ch;
      } else line += ch;
    }
    out.push(line);
  }
  return out;
}

// ---- 탭(SysTabControl32) ----

export interface Tabs {
  view: Container;
  /** 키보드 초점 컨트롤: 왼쪽·오른쪽으로 탭을 바꾼다. */
  focus(id: string, group?: number): FocusControl;
  active(): number;
  setActive(i: number): void;
}

/** 탭 컨트롤의 초점: 왼쪽·오른쪽·Home·End 로 고른다. 위·아래는 아무 일도 하지 않는다. */
export function tabFocus(id: string, group: number | undefined, heads: Container, w: number, h: number, active: () => number, go: (i: number) => void): FocusControl {
  const view = heads.parent!;
  const count = heads.children.length;
  return {
    id,
    view,
    w,
    h,
    group,
    enabled: () => view.eventMode !== 'none',
    mark: () => {
      const head = heads.children[active()] as Container | undefined;
      const area = head?.hitArea as Rectangle | undefined;
      return head && area ? { view: head, w: area.width, h: area.height } : null;
    },
    key: (key) => {
      const next = ({ ArrowLeft: active() - 1, ArrowRight: active() + 1, Home: 0, End: count - 1 } as Record<string, number>)[key];
      if (next !== undefined) go(Math.max(0, Math.min(count - 1, next)));
      return next !== undefined || key === 'ArrowUp' || key === 'ArrowDown';
    },
  };
}

/** 탭 상자. 다른 탭으로 바뀔 때 SE00(TCN_SELCHANGE: 소유 아이템 `0x46a2d8`·구입 `0x46cf90`·매각 `0x46da7f`·지형 `0x470f09`), 고른 탭을 다시 누르면 조용하다. */
export function tabs(parent: Container, x: number, y: number, w: number, h: number, titles: string[], onChange: (i: number) => void): Tabs {
  const view = new Container();
  view.position.set(x, y);
  const g = new Graphics();
  view.addChild(g);
  const heads = new Container();
  view.addChild(heads);
  let act = 0;
  const TAB_H = 18;
  const go = (i: number): void => {
    if (act === i) return;
    playDialogSound(0);
    act = i;
    draw();
    onChange(i);
  };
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
      // 탭은 누르는 순간 바뀐다(표준 SysTabControl32).
      hc.on('pointerdown', (e: FederatedPointerEvent) => {
        if (e.button !== 2) go(i);
      });
      heads.addChild(hc);
      tx += tw;
    });
  };
  draw();
  parent.addChild(view);
  return {
    view,
    focus: (id, group) => tabFocus(id, group, heads, w, TAB_H, () => act, go),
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
  /** 키보드 초점 컨트롤(comboFocus). */
  focus(id: string, group?: number): FocusControl;
  setIndex(i: number): void;
}

/**
 * 펼침 목록 콤보의 초점: 화살표·Home·End 로 바로 바뀌고, 펼쳐져 있으면 Enter·Esc 로 접는다.
 * cancelled = Esc 로 접었을 때(CBN_SELENDCANCEL).
 */
export function comboFocus(
  id: string,
  group: number | undefined,
  o: { view: Container; w: number; h: number; count: number; index(): number; choose(i: number): void; isOpen(): boolean; close(): void; cancelled?(): void; enabled?(): boolean },
): FocusControl {
  return {
    id,
    view: o.view,
    w: o.w,
    h: o.h,
    group,
    enabled: o.enabled,
    // 초점을 잃으면(바깥을 누르거나 Tab) 고르지 않고 접힌다(CBN_SELENDCANCEL).
    blur: () => {
      if (!o.isOpen()) return;
      o.close();
      o.cancelled?.();
    },
    key: (key) => {
      if (o.isOpen() && (key === 'Enter' || key === 'Escape')) {
        o.close();
        if (key === 'Escape') o.cancelled?.();
        return true;
      }
      const cur = o.index();
      const next = ({ ArrowUp: cur - 1, ArrowLeft: cur - 1, ArrowDown: cur + 1, ArrowRight: cur + 1, Home: 0, End: o.count - 1 } as Record<string, number>)[key];
      if (next === undefined) return false;
      o.close();
      const to = Math.max(0, Math.min(o.count - 1, next));
      if (to !== cur) o.choose(to);
      return true;
    },
  };
}

/**
 * 장수 콤보(1098)의 소리(`0x46beb8`): 펼칠 때(CBN_DROPDOWN) SE00, 다른 장수로 바뀔 때(CBN_SELENDOK, 같은 장수면 조용함) SE00,
 * 고르지 않고 접을 때(CBN_SELENDCANCEL) SE01. 「앞/다음 장수로」 단추가 바꿀 때는 `0x46bb60` 이 창 핸들 0 으로 불러 단추 소리만 난다.
 */
export const PERSON_COMBO_SE = { open: 0, choose: 0, cancel: 1 } as const;

export const DROP_ROW_H = 16;
/**
 * 콤보의 펼친 목록. 커서가 올라간 줄이 강조되고, 줄 위에서 떼면 고른다(콤보를 누른 채 끌어다 놓아도 된다). 펼친 동안 마우스는 목록이 잡고 있어
 * 다른 컨트롤은 올림도 누름도 받지 않고, 목록 밖을 누르면 접히기만 한다.
 * drawRow(줄 그릴 곳, 번호, 강조). 돌려주는 값 = 접기.
 */
export function openDropList(o: {
  overlayHost: Container;
  anchor: Container;
  anchorH: number;
  w: number;
  count: number;
  current: number;
  drawRow(rc: Container, i: number, on: boolean): void;
  pick(i: number): void;
  /** 목록 밖을 눌렀다. onAnchor = 콤보 자신을 다시 눌렀다. */
  outside(onAnchor: boolean): void;
}): () => void {
  const capture = new Container();
  capture.label = 'drop-capture';
  capture.eventMode = 'static';
  capture.hitArea = new Rectangle(-2000, -2000, 5000, 5000);
  capture.on('pointerdown', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    const at = o.anchor.toLocal(e.global);
    o.outside(at.x >= 0 && at.y >= 0 && at.x < o.w && at.y < o.anchorH);
  });
  const p = new Container();
  p.label = 'drop-list';
  const pos = o.overlayHost.toLocal(o.anchor.toGlobal({ x: 0, y: o.anchorH }));
  p.position.set(pos.x, pos.y);
  const n = Math.min(o.count, 14);
  p.addChild(new Graphics().rect(0, 0, o.w, n * DROP_ROW_H + 2).fill(C.window).stroke({ color: C.dark, width: 1, alignment: 0 }));
  let start = Math.max(0, Math.min(o.current - Math.floor(n / 2), o.count - n));
  let hot = o.current;
  let painted: (() => void)[] = [];
  const drawRows = (): void => {
    for (const c of p.children.slice(1)) c.destroy({ children: true });
    painted = [];
    for (let i = start; i < start + n; i++) {
      const rc = new Container();
      rc.label = `drop-row-${i}`;
      rc.position.set(1, 1 + (i - start) * DROP_ROW_H);
      const paint = (): void => {
        for (const c of rc.removeChildren()) c.destroy({ children: true });
        o.drawRow(rc, i, i === hot);
      };
      paint();
      painted.push(paint);
      rc.eventMode = 'static';
      rc.cursor = 'pointer';
      rc.hitArea = new Rectangle(0, 0, o.w - 2, DROP_ROW_H);
      const track = (): void => {
        if (hot === i) return;
        const old = hot;
        hot = i;
        painted[old - start]?.();
        paint();
      };
      rc.on('pointerover', track);
      rc.on('pointermove', track);
      rc.on('pointerup', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (e.button !== 2) o.pick(i);
      });
      p.addChild(rc);
    }
  };
  drawRows();
  p.eventMode = 'static';
  p.on('wheel', (e: FederatedWheelEvent) => {
    e.stopPropagation();
    start = Math.max(0, Math.min(o.count - n, start + (e.deltaY > 0 ? 2 : -2)));
    drawRows();
  });
  o.overlayHost.addChild(capture, p);
  return () => {
    for (const c of [capture, p]) if (!c.destroyed) c.destroy({ children: true });
  };
}

/** sound = 구입·장비 창의 장수 콤보처럼 소리를 내는 콤보(환경설정의 콤보는 소리가 없다). */
export function combo(parent: Container, overlayHost: Container, x: number, y: number, w: number, items: string[], index: number, onChange: (i: number) => void, sound = false): Combo {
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
  let popup: (() => void) | null = null;
  const close = (): void => {
    popup?.();
    popup = null;
  };
  const cancelled = (): void => {
    if (sound) playDialogSound(PERSON_COMBO_SE.cancel);
  };
  const choose = (i: number): void => {
    if (sound) playDialogSound(PERSON_COMBO_SE.choose);
    cur = i;
    t.text = items[cur] ?? '';
    onChange(cur);
  };
  // 콤보는 누르는 순간 펼쳐진다(표준 COMBOBOX).
  view.on('pointerdown', (e: FederatedPointerEvent) => {
    if (e.button === 2) return;
    if (popup) {
      close();
      return;
    }
    if (sound) playDialogSound(PERSON_COMBO_SE.open);
    popup = openDropList({
      overlayHost,
      anchor: view,
      anchorH: H,
      w,
      count: items.length,
      current: cur,
      drawRow: (rc, i, on) => {
        if (on) rc.addChild(new Graphics().rect(0, 0, w - 2, DROP_ROW_H).fill(C.select));
        rc.addChild(label(items[i] ?? '', 3, 1, { color: on ? C.selectText : C.text }));
      },
      pick: (i) => {
        close();
        if (i !== cur) choose(i);
      },
      outside: (onAnchor) => {
        close();
        if (!onAnchor) cancelled();
      },
    });
  });
  parent.addChild(view);
  return {
    view,
    focus: (id, group) => comboFocus(id, group, { view, w, h: H, count: items.length, index: () => cur, choose, isOpen: () => popup !== null, close, cancelled }),
    setIndex(i: number) {
      cur = i;
      t.text = items[cur] ?? '';
    },
  };
}
