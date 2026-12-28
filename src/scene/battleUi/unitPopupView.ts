// 밑의 화면을 어둡게 한 유닛 팝업(Pixi). 내용은 unitPopup.ts popupContent. 아이콘은 MARK.E5(하트·깃털·두루마리·칼·갑옷).
import { Container, type Filter, Graphics, Sprite, type Texture } from 'pixi.js';
import type { RGB } from '../../data/gfx.js';
import type { FontData } from '../bitmapFont.js';
import { CELL_PX } from '../battleView.js';
import { createDimFilter } from '../fxBlendFilter.js';
import { clearTexts, palHex, popupText } from './popupText.js';
import { BAR_W, type BarTile, POPUP_CELLS_W, type PopupContent, popupCellsH, popupLayout } from './unitPopup.js';

export interface PopupIcons {
  icon(name: 'heart' | 'feather' | 'scroll' | 'sword' | 'armor'): Texture | null;
  barTile(kind: BarTile): Texture | null;
  fonts(): FontData | null;
  /** 전투 화면 팔레트. */
  palette(): readonly RGB[];
}

/** 팝업 바탕 `0x455bf7` 이 화면에서 빼는 밝기(`0x455ca9`). */
const POPUP_DIM = 4;
/** 오른쪽·아래 세 줄(안쪽부터)과 왼쪽·위 한 줄의 팔레트 번호(`0x455d1c`·`0x455da2`). */
const POPUP_SHADE = [0x1d, 0x1e, 0x1f] as const;
const POPUP_LIGHT = 0x18;

/** 팝업 바탕 테두리 줄 [x, y, w, h, 팔레트 번호]. 그리는 순서대로(`0x455d02` 고리: 단계마다 아래 → 오른쪽 → 첫 단계만 위 → 왼쪽). */
export function popupFrameLines(w: number, h: number): readonly (readonly [number, number, number, number, number])[] {
  const out: [number, number, number, number, number][] = [];
  POPUP_SHADE.forEach((color, i) => {
    out.push([0, h - 3 + i, w, 1, color], [w - 3 + i, 0, 1, h, color]);
    if (i === 0) out.push([0, 0, w, 1, POPUP_LIGHT], [0, 0, 1, h, POPUP_LIGHT]);
  });
  return out;
}

/**
 * 팝업 바탕(유닛·지형 팝업 공용, `0x455bf7`). 반투명 색을 덮는 것이 아니라 밑의 화면을 떠서(`0x480506`) `0x432a30(4)` 로 어둡게 바꿔 되붙이고
 * 테두리 줄을 긋는다. 적이 아군을 칠 때 붉게 보이던 것(영상 S_00 949s)은 밑에 깔린 빨간 범위 무늬가 비친 것이다(범위 밖 칸은 같은 창 안에서도 초록이다) — 이 함수에 편 구분은 없다.
 */
export class PopupBg extends Container {
  private readonly dim = new Graphics();
  private readonly lines = new Graphics();
  private readonly filterOf = new WeakMap<readonly RGB[], Filter>();

  constructor() {
    super();
    this.addChild(this.dim, this.lines);
  }

  draw(w: number, h: number, pal: readonly RGB[]): void {
    let f = this.filterOf.get(pal);
    if (!f) this.filterOf.set(pal, (f = createDimFilter(pal, POPUP_DIM)));
    this.dim.clear().rect(0, 0, w, h).fill(0x000000);
    this.dim.filters = [f];
    this.lines.clear();
    for (const [x, y, lw, lh, color] of popupFrameLines(w, h)) {
      const c = pal[color] ?? [0, 0, 0];
      this.lines.rect(x, y, lw, lh).fill((c[0] << 16) | (c[1] << 8) | c[2]);
    }
  }
}

export class UnitPopupView {
  readonly container = new Container();
  private readonly bg = new PopupBg();
  private readonly bars = new Graphics();
  private readonly tiles = new Container();
  private readonly icons = new Container();
  private readonly texts = new Container();
  private content: PopupContent | null = null;

  private readonly src: PopupIcons;
  constructor(src: PopupIcons) {
    this.src = src;
    this.container.addChild(this.bg, this.bars, this.tiles, this.icons, this.texts);
    this.container.visible = false;
    this.container.eventMode = 'none';
  }

  get visible(): boolean {
    return this.container.visible;
  }

  get current(): PopupContent | null {
    return this.container.visible ? this.content : null;
  }

  show(c: PopupContent, x: number, y: number): void {
    this.content = c;
    const pal = this.src.palette();
    this.bg.draw(POPUP_CELLS_W * CELL_PX, popupCellsH(c.kind) * CELL_PX, pal);
    for (const layer of [this.icons, this.tiles]) for (const o of layer.removeChildren()) o.destroy();
    clearTexts(this.texts);
    const b = this.bars.clear();
    const place = (layer: Container, t: Texture | null, px: number, py: number, w?: number): void => {
      if (!t) return;
      const s = new Sprite(t);
      s.position.set(px, py);
      if (w !== undefined) s.width = w;
      layer.addChild(s);
    };
    const lay = popupLayout(c);
    for (const bar of lay.bars) {
      b.rect(bar.x, bar.y, BAR_W, 8).fill(palHex(pal, 0x1f));
      // 무늬는 줄마다 한 색이라 옆으로 늘려도 같은 그림이다.
      for (const seg of bar.segs) if (seg.len > 0) place(this.tiles, this.src.barTile(seg.tile), bar.x, bar.y, seg.len);
    }
    for (const i of lay.icons) place(this.icons, this.src.icon(i.name), i.x, i.y);
    for (const t of lay.texts) {
      const o = popupText(this.src.fonts(), pal, t.text, t.color, t.edge);
      o.position.set(t.x, t.y);
      this.texts.addChild(o);
    }
    this.container.position.set(Math.round(x), Math.round(y));
    this.container.visible = true;
  }

  hide(): void {
    this.container.visible = false;
    this.content = null;
  }
}
