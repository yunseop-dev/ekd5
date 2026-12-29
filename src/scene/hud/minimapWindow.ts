// 「전장 지도」 창의 화면: 게임 캔버스 밖에 따로 뜬 DOM 요소. 상태·입력 규칙은 minimapView.ts.
// 원작처럼 본 창 오른쪽 바로 옆에 놓이고 브라우저 폭이 모자라면 왼쪽으로 당겨져 게임 화면과 겹친다. 겹쳤을 때 이 창보다 나중에 뜬 창
// (행동 메뉴·확인 상자·대화상자·유닛 팝업)은 이 창 위에 보여야 하는데, 그 창들은 캔버스 안에 그려진다 — 겹치는 자리만 이 요소를
// clip-path 로 뚫어 캔버스가 비치고 클릭도 캔버스로 가게 한다.
import { MINIMAP_BORDER as B, MINIMAP_TITLE_H, minimapDots, minimapViewport } from './minimap.js';
import { minimapCloseRect, type MinimapHost, type MinimapView, type ScreenRect } from './minimapView.js';

const FACE = '#c0c0c0';
/** 제목 막대 그러데이션(왼쪽 → 오른쪽)과 글자색. 게임 창을 쓰는 동안은 비활성 회색이다(영천 영상 267 s). */
const CAPTION = {
  active: { from: '#000080', to: '#1084d0', text: '#ffffff' },
  inactive: { from: '#808080', to: '#c0c0c0', text: '#d4d0c8' },
} as const;
const ICON = 16;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 브라우저에 보이는 영역을 캔버스 좌표로(canvas = getBoundingClientRect, scale = CSS px / 캔버스 px). */
export function screenInStage(canvas: { left: number; top: number }, scale: number, viewW: number, viewH: number): ScreenRect {
  return { left: -canvas.left / scale, top: -canvas.top / scale, right: (viewW - canvas.left) / scale, bottom: (viewH - canvas.top) / scale };
}

/** 창(frame)에서 위에 뜬 창들(above)과 겹치는 자리를 뺀 clip-path. 겹치지 않으면 ''. 좌표는 캔버스 좌표, 결과는 CSS px. */
export function clipHoles(frame: Rect, above: readonly Rect[], scale: number): string {
  // evenodd 에서는 구멍끼리 겹친 자리가 도로 메워지므로 서로 겹치지 않는 조각으로 나눈다.
  const holes: Rect[] = [];
  for (const a of above) {
    const x0 = Math.max(0, a.x - frame.x);
    const y0 = Math.max(0, a.y - frame.y);
    const x1 = Math.min(frame.w, a.x + a.w - frame.x);
    const y1 = Math.min(frame.h, a.y + a.h - frame.y);
    if (x1 > x0 && y1 > y0) subtractInto(holes, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  if (!holes.length) return '';
  const box = (r: Rect): string => `M${r.x * scale} ${r.y * scale}h${r.w * scale}v${r.h * scale}h${-r.w * scale}z`;
  return `path(evenodd, "${[{ x: 0, y: 0, w: frame.w, h: frame.h }, ...holes].map(box).join('')}")`;
}

/** r 에서 이미 있는 조각들과 겹치는 부분을 빼고 남은 조각을 out 에 더한다. */
function subtractInto(out: Rect[], r: Rect): void {
  let rest = [r];
  for (const o of [...out]) {
    rest = rest.flatMap((p) => {
      const x0 = Math.max(p.x, o.x);
      const y0 = Math.max(p.y, o.y);
      const x1 = Math.min(p.x + p.w, o.x + o.w);
      const y1 = Math.min(p.y + p.h, o.y + o.h);
      if (x1 <= x0 || y1 <= y0) return [p];
      return [
        { x: p.x, y: p.y, w: p.w, h: y0 - p.y },
        { x: p.x, y: y1, w: p.w, h: p.y + p.h - y1 },
        { x: p.x, y: y0, w: x0 - p.x, h: y1 - y0 },
        { x: x1, y: y0, w: p.x + p.w - x1, h: y1 - y0 },
      ].filter((q) => q.w > 0 && q.h > 0);
    });
  }
  out.push(...rest);
}

export interface Pixels {
  rgba: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export class MinimapWindow {
  private readonly view: MinimapView;
  private readonly host: Pick<MinimapHost, 'scroll' | 'units'>;
  private readonly game: HTMLCanvasElement;
  private readonly el = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly ctx: CanvasRenderingContext2D;
  private map: HTMLCanvasElement | null = null;
  private icon: HTMLCanvasElement | null = null;
  private drawn = '';
  /** 그림이 바뀔 때마다 올려 다시 그리게 한다. */
  private art = 0;

  constructor(game: HTMLCanvasElement, view: MinimapView, host: Pick<MinimapHost, 'scroll' | 'units'>, onPress: () => void, onRightClick: () => void) {
    this.game = game;
    this.view = view;
    this.host = host;
    this.ctx = this.canvas.getContext('2d')!;
    this.el.id = 'ekd5-minimap';
    this.el.setAttribute('role', 'dialog');
    this.el.setAttribute('aria-label', '전장 지도');
    // 저장 패널(z 500)·메뉴바 펼침(400)보다 아래, 게임 화면보다 위.
    Object.assign(this.el.style, { position: 'fixed', display: 'none', zIndex: '300', cursor: 'default', touchAction: 'none', userSelect: 'none' });
    Object.assign(this.canvas.style, { display: 'block', width: '100%', height: '100%', imageRendering: 'pixelated' });
    this.el.appendChild(this.canvas);
    this.el.addEventListener('contextmenu', (e) => e.preventDefault());
    // 오른쪽 단추는 이 창 위에서 누르고 뗐을 때만(auxclick) 알린다 — 전투 목록은 누르는 순간 정보 창을 열어, 그 뗌이 여기로 와도 닫지 않게.
    this.el.addEventListener('auxclick', (e) => {
      if (e.button === 2) onRightClick();
    });
    this.el.addEventListener('pointerdown', (e) => {
      onPress();
      if (e.button !== 0) return;
      const p = this.toStage(e);
      if (!this.view.pointerDown(p.x, p.y)) return;
      this.el.setPointerCapture(e.pointerId);
      this.sync();
    });
    this.el.addEventListener('pointermove', (e) => {
      const p = this.toStage(e);
      if (this.view.pointerMove(p.x, p.y)) this.sync();
    });
    this.el.addEventListener('pointerup', (e) => {
      if (e.button !== 0) return;
      const p = this.toStage(e);
      this.view.pointerUp(p.x, p.y);
      this.sync();
    });
    this.el.addEventListener('pointercancel', () => this.view.cancelDrag());
    // 스크롤은 다음 프레임을 기다리지 않고 바로 따라간다.
    window.addEventListener('scroll', () => this.sync(), { passive: true });
  }

  setMap(p: Pixels): void {
    this.map = toCanvas(p);
    this.art += 1;
  }

  setIcon(p: Pixels | null): void {
    this.icon = p && toCanvas(p);
    this.art += 1;
  }

  private scale(): number {
    const w = this.game.getBoundingClientRect().width;
    return w > 0 ? w / this.game.width : 1;
  }

  /** 브라우저에 보이는 영역(캔버스 좌표). 세로 스크롤 막대는 뺀다. */
  screen(): ScreenRect {
    const doc = document.documentElement;
    return screenInStage(this.game.getBoundingClientRect(), this.scale(), doc.clientWidth, doc.clientHeight);
  }

  private toStage(e: PointerEvent): { x: number; y: number } {
    const r = this.game.getBoundingClientRect();
    const k = this.scale();
    return { x: (e.clientX - r.left) / k, y: (e.clientY - r.top) / k };
  }

  private above: readonly Rect[] = [];

  /** 매 프레임: 자리·보임·구멍·그림을 상태에 맞춘다. above = 이 창 위에 뜬 창들(캔버스 좌표). */
  sync(above: readonly Rect[] = this.above): void {
    this.above = above;
    const st = this.el.style;
    if (!this.view.shown || !this.game.parentElement) {
      if (st.display !== 'none') st.display = 'none';
      return;
    }
    // 게임 캔버스 뒤에 붙인다 — 캔버스를 처음 것으로 찾는 도구가 게임 화면을 계속 집게.
    if (this.el.parentElement !== this.game.parentElement) this.game.parentElement.appendChild(this.el);
    this.view.layout();
    const f = this.view.frameRect();
    const r = this.game.getBoundingClientRect();
    const k = this.scale();
    // 반 px 자리에 놓이면 흐려지므로 CSS px 로 내림한다.
    st.left = `${Math.floor(r.left + f.x * k)}px`;
    st.top = `${Math.floor(r.top + f.y * k)}px`;
    st.width = `${f.w * k}px`;
    st.height = `${f.h * k}px`;
    st.clipPath = clipHoles(f, above, k);
    st.display = 'block';
    this.draw(f);
  }

  private draw(f: Rect): void {
    const dots = minimapDots(this.host.units());
    const v = minimapViewport(this.host.scroll());
    const d = this.view.viewportDrag;
    const look = this.view.active ? CAPTION.active : CAPTION.inactive;
    const key = JSON.stringify([f.w, f.h, dots, v, d, this.view.active, this.view.closePressed, this.art]);
    if (key === this.drawn) return;
    this.drawn = key;
    const c = this.ctx;
    const { w: W, h: H } = f;
    if (this.canvas.width !== W || this.canvas.height !== H) {
      this.canvas.width = W;
      this.canvas.height = H;
    }
    c.imageSmoothingEnabled = false;
    c.fillStyle = FACE;
    c.fillRect(0, 0, W, H);
    edge(c, 0, 0, W, H, '#dfdfdf', '#000000');
    edge(c, 1, 1, W - 2, H - 2, '#ffffff', '#808080');
    // 제목 막대: 작은 그림(#137, 창 클래스 아이콘 `0x461c78`)·제목·닫기.
    const grad = c.createLinearGradient(B, 0, W - B, 0);
    grad.addColorStop(0, look.from);
    grad.addColorStop(1, look.to);
    c.fillStyle = grad;
    c.fillRect(B, B, W - B * 2, MINIMAP_TITLE_H - 1);
    if (this.icon) c.drawImage(this.icon, B + 2, B + 1, ICON, ICON);
    c.fillStyle = look.text;
    c.font = "bold 12px GulimChe, 굴림체, Gulim, 굴림, 'Malgun Gothic', sans-serif";
    c.textBaseline = 'middle';
    c.fillText('전장 지도', B + 2 + ICON + 3, B + 10);
    const x = minimapCloseRect(W);
    const down = this.view.closePressed;
    c.fillStyle = FACE;
    c.fillRect(x.x, x.y, x.w, x.h);
    edge(c, x.x, x.y, x.w, x.h, down ? '#000000' : '#ffffff', down ? '#ffffff' : '#000000');
    c.fillStyle = '#000000';
    const o = down ? 1 : 0;
    for (let i = 0; i < 7; i++) {
      c.fillRect(x.x + 4 + i + o, x.y + 3 + i + o, 2, 1);
      c.fillRect(x.x + 10 - i + o, x.y + 3 + i + o, 2, 1);
    }
    // 지도 + 유닛 점 + 보이는 영역.
    const mw = W - B * 2;
    const mh = H - B * 2 - MINIMAP_TITLE_H;
    c.save();
    c.translate(B, B + MINIMAP_TITLE_H);
    c.fillStyle = '#000000';
    c.fillRect(0, 0, mw, mh);
    if (this.map) c.drawImage(this.map, 0, 0, mw, mh);
    for (const p of dots) {
      c.fillStyle = `#${p.color.toString(16).padStart(6, '0')}`;
      c.fillRect(p.x, p.y, p.size, p.size);
    }
    const w = Math.min(v.w, mw) - 1;
    const h = Math.min(v.h, mh) - 1;
    c.lineWidth = 1;
    c.strokeStyle = '#ffffff';
    c.strokeRect(v.x + 0.5, v.y + 0.5, w, h);
    if (d) {
      c.strokeStyle = '#ffff00';
      c.strokeRect(d.x + 0.5, d.y + 0.5, w, h);
    }
    c.restore();
  }
}

/** 튀어나온 테두리 한 겹(왼쪽·위 밝게, 오른쪽·아래 어둡게). */
function edge(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, light: string, dark: string): void {
  c.fillStyle = light;
  c.fillRect(x, y, w, 1);
  c.fillRect(x, y, 1, h);
  c.fillStyle = dark;
  c.fillRect(x, y + h - 1, w, 1);
  c.fillRect(x + w - 1, y, 1, h);
}

function toCanvas(p: Pixels): HTMLCanvasElement {
  const cv = document.createElement('canvas');
  cv.width = p.width;
  cv.height = p.height;
  cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(p.rgba), p.width, p.height), 0, 0);
  return cv;
}
