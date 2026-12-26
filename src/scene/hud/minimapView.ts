// 「전장 지도」 자식 창(Pixi). 계산은 minimap.ts. 입력은 PixiRenderer 의 캔버스 DOM 핸들러가 pointerDown/Move/Up 으로 넘긴다
// (전투 맵 클릭보다 먼저 — 창 위 클릭은 맵으로 새지 않는다).
import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { MINIMAP_TITLE_H, minimapDefaultPos, minimapDots, minimapSize, minimapViewport, scrollForMinimapClick, type MinimapSavedState } from './minimap.js';
import type { BattleUnit } from '../../battle/types.js';

const FACE = 0xc0c0c0;
const FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];
const B = 3; // 창 테두리

export interface MinimapHost {
  grid(): { w: number; h: number } | null;
  scroll(): { x: number; y: number };
  units(): readonly BattleUnit[];
  setScroll(x: number, y: number): void;
  viewOrigin(): { x: number; y: number };
}

export class MinimapView {
  readonly container = new Container();
  private readonly frame = new Graphics();
  private readonly map = new Sprite();
  private readonly overlay = new Graphics();
  private readonly title = new Text({ text: '전장 지도', style: new TextStyle({ fill: 0xffffff, fontFamily: FONT, fontSize: 12, fontWeight: 'bold' }) });
  private size = { w: 0, h: 0 };
  private drag: { dx: number; dy: number } | null = null;
  private scrubbing = false;
  private placed = false;

  private readonly host: MinimapHost;
  constructor(host: MinimapHost) {
    this.host = host;
    this.title.resolution = 2;
    this.container.addChild(this.frame, this.map, this.overlay, this.title);
    this.container.visible = false;
  }

  get visible(): boolean {
    return this.container.visible;
  }

  /** 전투가 바뀌면 그림·자리를 새로. */
  setMapTexture(tex: Texture | null): void {
    this.map.texture = tex ?? this.map.texture;
    this.placed = false;
  }

  show(): void {
    const g = this.host.grid();
    if (!g) return;
    this.size = minimapSize(g.w, g.h);
    if (!this.placed) {
      const o = this.host.viewOrigin();
      const p = minimapDefaultPos(g.w, g.h, o.x, o.y);
      this.container.position.set(p.x, p.y);
      this.placed = true;
    }
    this.drawFrame();
    this.container.visible = true;
    this.update();
  }

  hide(): void {
    this.container.visible = false;
    this.drag = null;
    this.scrubbing = false;
  }

  toggle(): void {
    if (this.visible) this.hide();
    else this.show();
  }

  /**
   * 메뉴·툴바 「전장 지도」(명령 108 → `0x44bf07`): 닫혀 있으면 그려서 연다(ShowWindow 5), 이미 열려 있으면 앞으로 올릴 뿐
   * 닫지 않는다(BringWindowToTop `0x44bf2a`). 닫기는 창의 × 단추로만 한다.
   */
  openFromMenu(): void {
    this.show();
  }

  /**
   * 전투 중 선택지(CHOICE `0x414189`, 게임 모드 3 일 때 `0x4142e2~0x41436c`): 고르기 전에 열림 여부를 기억하고 전장 지도를
   * 열어(`0x44bf07`) 둔 채 고르게 한 뒤, 원래 닫혀 있었으면 다시 닫는다(ShowWindow 0 `0x414359`).
   */
  async duringChoice<T>(run: () => Promise<T>): Promise<T> {
    const wasOpen = this.visible;
    this.openFromMenu();
    try {
      return await run();
    } finally {
      if (!wasOpen) this.hide();
    }
  }

  reset(): void {
    this.hide();
    this.placed = false;
  }

  /** 전투 중 저장에 담는 창 상태. 한 번도 뜨지 않았으면 자리가 없다(pos null). */
  savedState(): MinimapSavedState {
    return { open: this.visible, pos: this.placed ? { x: this.container.x, y: this.container.y } : null };
  }

  /**
   * 불러온 전투의 창 상태를 되돌린다: 닫아 둔 창은 닫힌 채, 옮겨 둔 창은 그 자리. 상태가 없는 옛 저장은 전투 시작 때와 같이
   * 환경설정 「축소 전장도를 자동적으로 표시」(autoShow)를 따른다.
   */
  restore(saved: MinimapSavedState | undefined, autoShow: boolean): void {
    if (saved?.pos) {
      this.container.position.set(saved.pos.x, saved.pos.y);
      this.placed = true;
    }
    if (saved?.open ?? autoShow) this.show();
    else this.hide();
  }

  private drawFrame(): void {
    const { w, h } = this.size;
    const W = w + B * 2;
    const H = h + MINIMAP_TITLE_H + B * 2;
    const g = this.frame.clear();
    g.rect(0, 0, W, H).fill(FACE);
    g.moveTo(0, H - 1).lineTo(0, 0).lineTo(W - 1, 0).stroke({ color: 0xdfdfdf, width: 1, alignment: 0 });
    g.moveTo(1, H - 2).lineTo(1, 1).lineTo(W - 2, 1).stroke({ color: 0xffffff, width: 1, alignment: 0 });
    g.moveTo(W - 1, 0).lineTo(W - 1, H - 1).lineTo(0, H - 1).stroke({ color: 0x000000, width: 1, alignment: 0 });
    g.moveTo(W - 2, 1).lineTo(W - 2, H - 2).lineTo(1, H - 2).stroke({ color: 0x808080, width: 1, alignment: 0 });
    // 제목 막대(작은 창: WS_EX_TOOLWINDOW 모양, 남색 → 하늘색 그러데이션).
    const tw = W - B * 2;
    for (let i = 0; i < tw; i++) {
      const t = i / tw;
      const r = Math.round(0x00 + t * 0x10);
      const gg = Math.round(0x00 + t * 0x84);
      const b = Math.round(0x80 + t * 0x50);
      g.rect(B + i, B, 1, MINIMAP_TITLE_H - 1).fill((r << 16) | (gg << 8) | b);
    }
    // 닫기 단추(×).
    const cx = W - B - 14;
    const cy = B + 1;
    g.rect(cx, cy, 13, 12).fill(FACE);
    g.moveTo(cx, cy + 11).lineTo(cx, cy).lineTo(cx + 12, cy).stroke({ color: 0xffffff, width: 1, alignment: 0 });
    g.moveTo(cx + 12, cy).lineTo(cx + 12, cy + 11).lineTo(cx, cy + 11).stroke({ color: 0x000000, width: 1, alignment: 0 });
    g.moveTo(cx + 3, cy + 3).lineTo(cx + 9, cy + 8).stroke({ color: 0x000000, width: 1.5 });
    g.moveTo(cx + 9, cy + 3).lineTo(cx + 3, cy + 8).stroke({ color: 0x000000, width: 1.5 });
    this.title.position.set(B + 4, B + 1);
    this.map.position.set(B, B + MINIMAP_TITLE_H);
    this.map.width = w;
    this.map.height = h;
    this.overlay.position.set(B, B + MINIMAP_TITLE_H);
  }

  /** 매 프레임: 유닛 점·현재 영역 사각형. */
  update(): void {
    if (!this.container.visible) return;
    const g = this.overlay.clear();
    for (const d of minimapDots(this.host.units())) g.rect(d.x, d.y, d.size, d.size).fill(d.color);
    const v = minimapViewport(this.host.scroll());
    g.rect(v.x + 0.5, v.y + 0.5, Math.min(v.w, this.size.w) - 1, Math.min(v.h, this.size.h) - 1).stroke({ color: 0xffffff, width: 1 });
  }

  private local(x: number, y: number): { x: number; y: number } {
    return { x: x - this.container.x, y: y - this.container.y };
  }

  /**
   * 잠깐 가리기(D-B5·D-B12·C09·C11): 일기토 화면·전투 결과(작전 종료·보상금) 동안은 그리지도 클릭을 받지도 않는다.
   * 열림 상태(visible)는 그대로 두어 끝나면 다시 보인다. 원작의 이 창은 맵 뷰의 자식 창이라 그 화면들 위에 남지 않는다
   * [근사: 원작은 영상 구간에서 창을 닫아 두어 직접 비교 장면 없음].
   */
  setSuppressed(on: boolean): void {
    if (this.container.renderable === !on) return;
    this.container.renderable = !on;
    if (on) this.pointerUp();
  }

  get suppressed(): boolean {
    return !this.container.renderable;
  }

  contains(x: number, y: number): boolean {
    if (!this.container.visible || !this.container.renderable) return false;
    const p = this.local(x, y);
    return p.x >= 0 && p.y >= 0 && p.x < this.size.w + B * 2 && p.y < this.size.h + MINIMAP_TITLE_H + B * 2;
  }

  /** true = 이 창이 클릭을 먹었다. */
  pointerDown(x: number, y: number): boolean {
    if (!this.contains(x, y)) return false;
    const p = this.local(x, y);
    const W = this.size.w + B * 2;
    if (p.y < B + MINIMAP_TITLE_H) {
      if (p.x >= W - B - 14 && p.x < W - B - 1) this.hide();
      else this.drag = { dx: p.x, dy: p.y };
      return true;
    }
    this.scrubbing = true;
    this.scrubTo(p);
    return true;
  }

  private scrubTo(p: { x: number; y: number }): void {
    const g = this.host.grid();
    if (!g) return;
    const s = scrollForMinimapClick(p.x - B, p.y - B - MINIMAP_TITLE_H, g.w, g.h);
    this.host.setScroll(s.x, s.y);
    this.update();
  }

  /** true = 끌기 중이라 이동을 먹었다. */
  pointerMove(x: number, y: number): boolean {
    if (this.drag) {
      const nx = Math.max(-this.size.w, Math.min(640 - 20, x - this.drag.dx));
      const ny = Math.max(0, Math.min(480 - 20, y - this.drag.dy));
      this.container.position.set(nx, ny);
      return true;
    }
    if (this.scrubbing) {
      this.scrubTo(this.local(x, y));
      return true;
    }
    return false;
  }

  pointerUp(): void {
    this.drag = null;
    this.scrubbing = false;
  }

  debugState(): { visible: boolean; suppressed: boolean; x: number; y: number; w: number; h: number } {
    return { visible: this.visible, suppressed: this.suppressed, x: this.container.x, y: this.container.y, w: this.size.w, h: this.size.h };
  }
}
