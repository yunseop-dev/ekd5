// 「전장 지도」 창의 상태·입력(그림 없음). 계산은 minimap.ts, 화면은 게임 캔버스 밖 DOM 요소(minimapWindow.ts)이고 그 요소의 포인터
// 이벤트가 pointerDown/Move/Up 으로 온다. 원작도 본 창이 소유한 따로 뜬 창(WS_POPUP, 창 프로시저 `0x462381`)이라 창이 덮은 칸은
// 맵으로 누를 수 없다.
//
// 자리: 프로그램이 창을 옮기는 곳(MoveWindow)은 `0x44c9cf` 하나이고, 전투 시작·불러오기(`0x451099`)에서만 불린다. 그래서 끌어 옮긴
// 자리는 닫았다 다시 열어도, 턴이 바뀌어도 남고 다음 전투·불러오기에서 기본 자리로 돌아간다.
//
// 창 안 클릭(`0x462381`): WM_LBUTTONDOWN 은 아군 차례(전투 상태 +0x520, `0x450ebc`~`0x450edb` 동안 1)이면서 창의 입력 스위치
// (`[0x4c06f8+4]`, `0x44bf57` 이 켜고 끈다)가 켜져 있을 때만 본다(`0x462479`~`0x462493`) — 부대를 고르기 전에만 켜져 있다.
//  - 흰 사각형(지금 보이는 영역) 안을 누르면 끌기 시작(`0x462c71`, SetCapture). 밖을 누르면 아무 일도 없다 — 누른 곳으로
//    화면이 옮겨 가지 않는다.
//  - 끄는 동안(`0x462e82`) 사각형은 6 px(= 한 칸) 단위로 따라오고 지도 밖으로는 안 나간다. 포인터가 지도 밖으로 나가면 끌기를
//    그만둔다(`0x463098`~`0x4630c6`).
//  - 놓으면(`0x463117`) 그 사각형 자리로 맵을 옮긴다((사각형 − 지도 원점) × 48 / 6).
import { MINIMAP_BORDER as B, MINIMAP_CELL, MINIMAP_SCALE, MINIMAP_TITLE_H, minimapDefaultPos, minimapFrameSize, minimapSize, minimapViewport } from './minimap.js';
import type { BattleUnit } from '../../battle/types.js';

/** 닫기(×) 단추: 창 왼쪽 위 기준. 제목 막대 오른쪽 끝에서 2 px 안쪽, 16×14. */
export function minimapCloseRect(frameW: number): { x: number; y: number; w: number; h: number } {
  return { x: frameW - B - 2 - 16, y: B + 2, w: 16, h: 14 };
}

export interface MinimapHost {
  grid(): { w: number; h: number } | null;
  scroll(): { x: number; y: number };
  units(): readonly BattleUnit[];
  setScroll(x: number, y: number): void;
  /** 브라우저에 보이는 영역(원작의 화면)을 캔버스 좌표로. */
  screen(): ScreenRect;
  /** 지도 왼쪽 누름을 받을 때인가(원작 전투 상태 +0x520 과 `[0x4c06f8+4]` 가 모두 1). 없으면 늘 받는다. */
  acceptsInput?(): boolean;
}

export interface ScreenRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** 흰 사각형 끌기(`0x462c71`/`0x462e82`/`0x463117`). 좌표는 지도 안(축소 px). */
export interface ViewportDrag {
  sx: number;
  sy: number;
  base: { x: number; y: number };
  cur: { x: number; y: number };
}

/** 브라우저 폭이 줄어 옮긴 창이 화면 옆으로 다 벗어나면 이만큼은 보이게 당긴다(다시 잡을 수 있게). */
const KEEP_VISIBLE = 40;

/** 창의 상태와 입력(좌표는 모두 캔버스 640×480 좌표 — 캔버스 밖이면 624 이상·음수도 된다). 그리기는 minimapWindow.ts. */
export class MinimapView {
  private open = false;
  private hidden = false;
  private size = { w: 0, h: 0 };
  private frame = { w: 0, h: 0 };
  private pos = { x: 0, y: 0 };
  private drag: { dx: number; dy: number } | null = null;
  private vpDrag: ViewportDrag | null = null;
  private closeDown = false;
  /** 사용자가 끌어 놓은 자리(null = 기본 자리). 전투를 새로 시작하거나 불러올 때까지 남는다. */
  private movedTo: { x: number; y: number } | null = null;
  /** 활성 창인가(제목 막대 색). 지도를 누르면 켜지고 게임 화면을 누르면 꺼진다. */
  active = false;

  private readonly host: MinimapHost;
  constructor(host: MinimapHost) {
    this.host = host;
  }

  get visible(): boolean {
    return this.open;
  }

  /** 지금 화면에 보이는가(열려 있고 가려지지 않음). */
  get shown(): boolean {
    return this.open && !this.hidden;
  }

  show(): void {
    const g = this.host.grid();
    if (!g) return;
    this.size = minimapSize(g.w, g.h);
    this.frame = minimapFrameSize(g.w, g.h);
    this.open = true;
    this.layout();
  }

  /**
   * 창 자리를 지금 브라우저 크기에 맞춘다. 원작은 전투 시작 때(`0x44c9cf`) 한 번만 자리를 잡지만 화면 크기가 바뀌지 않는다 — 웹은
   * 브라우저 폭이 바뀌면 기본 자리를 다시 셈한다. 끌어 옮긴 창은 그 자리에 두되 화면 옆으로 완전히 벗어나지는 않게 한다.
   */
  layout(): void {
    const g = this.host.grid();
    if (!this.open || !g) return;
    const s = this.host.screen();
    if (this.movedTo) {
      const { x, y } = this.movedTo;
      const inX = x >= s.right ? s.right - KEEP_VISIBLE : x + this.frame.w <= s.left ? s.left + KEEP_VISIBLE - this.frame.w : x;
      this.pos = { x: Math.round(inX), y };
    } else {
      this.pos = minimapDefaultPos(g.w, g.h, s.right);
    }
  }

  hide(): void {
    this.open = false;
    this.active = false;
    this.cancelDrag();
  }

  /** 끌기·단추 누름을 버린다(창이 가려지거나 브라우저가 포인터를 빼앗았을 때). */
  cancelDrag(): void {
    this.drag = null;
    this.vpDrag = null;
    this.closeDown = false;
  }

  /**
   * 메뉴·툴바 「전장 지도」(명령 108 → `0x44bf07`): 닫혀 있으면 그려서 연다(ShowWindow 5), 이미 열려 있으면 앞으로 올릴 뿐
   * 닫지 않는다(BringWindowToTop `0x44bf2a`). 닫기는 창의 × 단추로만 한다.
   */
  openFromMenu(): void {
    this.show();
    this.active = this.open; // SW_SHOW·BringWindowToTop 은 창을 활성으로 만든다(자동 표시는 SW_SHOWNA `0x451160`)
  }

  /**
   * 전투 중 선택지(CHOICE `0x414189`, 게임 모드 3 일 때 `0x4142e2~0x41436c`): 고르기 전에 열림 여부를 기억하고 전장 지도를
   * 열어(`0x44bf07`) 둔 채 고르게 한 뒤, 원래 닫혀 있었으면 다시 닫는다(ShowWindow 0 `0x414359`).
   */
  async duringChoice<T>(run: () => Promise<T>): Promise<T> {
    const wasOpen = this.visible;
    this.show(); // 연 뒤 곧바로 본 창을 다시 활성으로 돌린다(`0x414307`)
    try {
      return await run();
    } finally {
      if (!wasOpen) this.hide();
    }
  }

  reset(): void {
    this.hide();
    this.movedTo = null;
  }

  /**
   * 불러온 전투의 창: 원작 세이브에는 창 상태가 없고, 전투 시작과 같은 함수(`0x451099` → `0x451145~0x451168`)가 환경설정
   * 「축소 전장도를 자동적으로 표시」(비트 0x8000, autoShow)만 보고 연다. 저장할 때 닫았든 옮겼든 상관없이 기본 자리.
   */
  restore(autoShow: boolean): void {
    this.reset();
    if (autoShow) this.show();
  }

  private local(x: number, y: number): { x: number; y: number } {
    return { x: x - this.pos.x, y: y - this.pos.y };
  }

  /**
   * 잠깐 가리기(D-B5·D-B12·C09·C11): 일기토 화면·전투 결과(작전 종료·보상금) 동안은 그리지도 클릭을 받지도 않는다.
   * 열림 상태(visible)는 그대로 두어 끝나면 다시 보인다. 원작의 이 창은 맵 뷰의 자식 창이라 그 화면들 위에 남지 않는다
   * [근사: 원작은 영상 구간에서 창을 닫아 두어 직접 비교 장면 없음].
   */
  setSuppressed(on: boolean): void {
    if (this.hidden === on) return;
    this.hidden = on;
    if (on) this.cancelDrag();
  }

  get suppressed(): boolean {
    return this.hidden;
  }

  contains(x: number, y: number): boolean {
    if (!this.shown) return false;
    const p = this.local(x, y);
    return p.x >= 0 && p.y >= 0 && p.x < this.frame.w && p.y < this.frame.h;
  }

  private overClose(x: number, y: number): boolean {
    const p = this.local(x, y);
    const c = minimapCloseRect(this.frame.w);
    return p.x >= c.x && p.x < c.x + c.w && p.y >= c.y && p.y < c.y + c.h;
  }

  /** 왼쪽 단추를 눌렀다. true = 이 창이 클릭을 먹었다. */
  pointerDown(x: number, y: number): boolean {
    if (!this.contains(x, y)) return false;
    this.active = true;
    const p = this.local(x, y);
    if (p.y < B + MINIMAP_TITLE_H) {
      if (this.overClose(x, y)) this.closeDown = true;
      else this.drag = { dx: p.x, dy: p.y };
      return true;
    }
    if (this.host.acceptsInput && !this.host.acceptsInput()) return true;
    const m = this.mapLocal(x, y);
    const v = minimapViewport(this.host.scroll());
    // 사각형 안(`0x462c71`): 왼쪽·위 ≤ 누른 곳 ≤ 오른쪽·아래(포함, = x + w − 1).
    if (m.x >= v.x && m.x < v.x + v.w && m.y >= v.y && m.y < v.y + v.h) {
      this.vpDrag = { sx: m.x, sy: m.y, base: { x: v.x, y: v.y }, cur: { x: v.x, y: v.y } };
    }
    return true;
  }

  /** 창 좌표 → 지도 안 좌표(축소 px). */
  private mapLocal(x: number, y: number): { x: number; y: number } {
    const p = this.local(x, y);
    return { x: p.x - B, y: p.y - B - MINIMAP_TITLE_H };
  }

  /**
   * 끄는 동안 사각형 자리(`0x462e82`): 한 칸(6 px) 단위(idiv 버림), 지도 밖이면 가장자리에 붙인다 — 오른쪽(포함) ≤ 지도 오른쪽
   * (`0x462e2b`: 원점 + 맵 px × 6 / 48 − 1). 그래서 끌어서 갈 수 있는 스크롤 상한은 (맵 px − 624, 맵 px − 384)이다. 화면 맞춤
   * 상한(W − 13, H − 8 칸, `0x45701f`)보다 16 px 작고 칸 단위가 아니다(놓을 때 `0x463117` 이 그 값 그대로 스크롤에 쓴다).
   */
  private dragTo(m: { x: number; y: number }): void {
    const d = this.vpDrag!;
    const v = minimapViewport(this.host.scroll());
    const { w, h } = this.size;
    const snap = (n: number): number => Math.trunc(n / MINIMAP_CELL) * MINIMAP_CELL;
    let nx = d.base.x + snap(m.x - d.sx);
    if (nx < 0) nx = 0;
    else if (nx + v.w > w) nx = w - v.w;
    let ny = d.base.y + snap(m.y - d.sy);
    if (ny < 0) ny = 0;
    else if (ny + v.h > h) ny = h - v.h;
    d.cur = { x: nx, y: ny };
  }

  /** true = 끌기 중이라 이동을 먹었다. */
  pointerMove(x: number, y: number): boolean {
    if (this.drag) {
      // 제목 막대 끌기: 창 프로시저(`0x462381`)가 WM_NCHITTEST·WM_MOVING 을 따로 받지 않아(→ `0x481392` → DefWindowProc) 보통 창처럼
      // 화면 어디로든 옮긴다. 원작에서 포인터가 화면을 벗어나지 못하는 것과 같이 브라우저에 보이는 영역 안의 자리로 묶는다.
      const s = this.host.screen();
      const px = Math.max(s.left, Math.min(s.right - 1, x));
      const py = Math.max(s.top, Math.min(s.bottom - 1, y));
      this.movedTo = { x: Math.round(px - this.drag.dx), y: Math.round(py - this.drag.dy) };
      this.layout();
      return true;
    }
    if (this.vpDrag) {
      const m = this.mapLocal(x, y);
      if (m.x < 0 || m.y < 0 || m.x >= this.size.w || m.y >= this.size.h) {
        this.vpDrag = null; // 지도(0 ~ 크기 − 1) 밖으로 나가면 끌기를 그만둔다(`0x463060`~`0x4630c6`)
      } else {
        this.dragTo(m);
      }
      return true;
    }
    return false;
  }

  /** 단추를 놓았다. 닫기는 × 단추 위에서 누르고 그 위에서 놓을 때(SC_CLOSE → WM_CLOSE → 숨김 `0x46240b`). */
  pointerUp(x: number, y: number): void {
    const d = this.vpDrag;
    const close = this.closeDown && this.overClose(x, y);
    this.cancelDrag();
    if (close) this.hide();
    if (d && (d.cur.x !== d.base.x || d.cur.y !== d.base.y)) {
      // 놓은 자리로 맵을 옮긴다(`0x463117`: (사각형 − 지도 원점) × 48 / 6).
      this.host.setScroll(d.cur.x * MINIMAP_SCALE, d.cur.y * MINIMAP_SCALE);
    }
  }

  /** 끄는 중인 사각형(원작은 XOR 사각형 `0x4631ba`). 아직 안 움직였으면 null. */
  get viewportDrag(): { x: number; y: number } | null {
    const d = this.vpDrag;
    return d && (d.cur.x !== d.base.x || d.cur.y !== d.base.y) ? d.cur : null;
  }

  get closePressed(): boolean {
    return this.closeDown;
  }

  /** 창 바깥 테두리(캔버스 좌표). */
  frameRect(): { x: number; y: number; w: number; h: number } {
    return { ...this.pos, ...this.frame };
  }

  /** x·y = 창 왼쪽 위, w·h = 지도 크기, map = 지도 왼쪽 위(모두 캔버스 좌표 — 창이 게임 화면 밖이면 x ≥ 624). */
  debugState(): { visible: boolean; suppressed: boolean; x: number; y: number; w: number; h: number; map: { x: number; y: number } } {
    const map = { x: this.pos.x + B, y: this.pos.y + B + MINIMAP_TITLE_H };
    return { visible: this.visible, suppressed: this.suppressed, x: this.pos.x, y: this.pos.y, w: this.size.w, h: this.size.h, map };
  }
}
