// 빈 칸 커서 지형 팝업(D-B3, Pixi). 내용·자리는 terrainPopup.ts.
import { Container, Sprite, type Texture } from 'pixi.js';
import { TERRAIN_PIC, TERRAIN_POPUP_H, TERRAIN_POPUP_W, type TerrainPopupContent } from './terrainPopup.js';
import type { RGB } from '../../data/gfx.js';
import type { FontData } from '../bitmapFont.js';
import { clearTexts, popupText } from './popupText.js';
import { PopupBg } from './unitPopupView.js';

export interface TerrainPopupArt {
  /** MARK.E5 16×16 아이콘(grey = 못 쓰는 속성). */
  icon(markOff: number, grey: boolean): Texture | null;
  fonts(): FontData | null;
  palette(): readonly RGB[];
}

export class TerrainPopupView {
  readonly container = new Container();
  private readonly bg = new PopupBg();
  private readonly pic = new Sprite();
  private readonly texts = new Container();
  private readonly icons = new Container();
  private content: TerrainPopupContent | null = null;
  private readonly art: TerrainPopupArt;

  constructor(art: TerrainPopupArt) {
    this.art = art;
    this.container.addChild(this.bg, this.pic, this.texts, this.icons);
    this.container.visible = false;
    this.container.eventMode = 'none';
  }

  get current(): TerrainPopupContent | null {
    return this.container.visible ? this.content : null;
  }

  /** picture = 커서 칸 맵 그림(48×48). */
  show(c: TerrainPopupContent, picture: Texture | null, x: number, y: number): void {
    this.content = c;
    this.bg.draw(TERRAIN_POPUP_W, TERRAIN_POPUP_H, this.art.palette());
    this.pic.texture = picture ?? this.pic.texture;
    this.pic.visible = !!picture;
    this.pic.position.set(TERRAIN_PIC.x, TERRAIN_PIC.y);
    this.pic.width = TERRAIN_PIC.size;
    this.pic.height = TERRAIN_PIC.size;
    // 글자 칸 (0x40, 0x0c)·(0x40, 0x28), 테두리 없음. 둘째 줄 색 = 회복 0x35 / 이동 불가 0x15(`0x457956`~`0x457a2e`).
    clearTexts(this.texts);
    for (const [text, y, color] of [[c.name, 12, 0x12], [c.note, 40, c.note === '회복있음' ? 0x35 : 0x15]] as const) {
      if (!text) continue;
      const t = popupText(this.art.fonts(), this.art.palette(), text, color);
      t.position.set(64, y);
      this.texts.addChild(t);
    }
    for (const o of this.icons.removeChildren()) o.destroy();
    for (const ic of c.icons) {
      const t = this.art.icon(ic.markOff, !ic.allowed);
      if (!t) continue;
      const s = new Sprite(t);
      s.position.set(ic.x, ic.y);
      this.icons.addChild(s);
    }
    this.container.position.set(Math.round(x), Math.round(y));
    this.container.visible = true;
  }

  hide(): void {
    this.container.visible = false;
    this.content = null;
  }
}
