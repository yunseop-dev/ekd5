// 빈 칸 커서 지형 팝업(D-B3, Pixi). 내용·자리는 terrainPopup.ts.
import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { TERRAIN_PIC, TERRAIN_POPUP_H, TERRAIN_POPUP_W, type TerrainPopupContent } from './terrainPopup.js';
import { type RGB, SCREEN_WHITE } from '../../data/gfx.js';
import { PopupBg } from './unitPopupView.js';

const FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];

export interface TerrainPopupArt {
  /** MARK.E5 16×16 아이콘(grey = 못 쓰는 속성). */
  icon(markOff: number, grey: boolean): Texture | null;
  /** 전투 팔레트 색(0xRRGGBB). */
  color(index: number, fallback: number): number;
  palette(): readonly RGB[];
}

export class TerrainPopupView {
  readonly container = new Container();
  private readonly bg = new PopupBg();
  private readonly pic = new Sprite();
  private readonly picFrame = new Graphics();
  private readonly name = new Text({ text: '', style: new TextStyle({ fill: SCREEN_WHITE, fontFamily: FONT, fontSize: 15, stroke: { color: 0x000000, width: 2 } }) });
  private readonly note = new Text({ text: '', style: new TextStyle({ fill: SCREEN_WHITE, fontFamily: FONT, fontSize: 15, stroke: { color: 0x000000, width: 2 } }) });
  private readonly icons = new Container();
  private content: TerrainPopupContent | null = null;
  private readonly art: TerrainPopupArt;

  constructor(art: TerrainPopupArt) {
    this.art = art;
    this.name.resolution = 2;
    this.container.addChild(this.bg, this.pic, this.picFrame, this.name, this.note, this.icons);
    this.note.resolution = 2;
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
    this.picFrame.clear().rect(TERRAIN_PIC.x - 0.5, TERRAIN_PIC.y - 0.5, TERRAIN_PIC.size + 1, TERRAIN_PIC.size + 1).stroke({ color: 0x000000, width: 1, alpha: 0.5 });
    this.name.text = c.name;
    // 글자 칸 (0x40, 0x0c)·(0x40, 0x28), 둘째 줄 색 = 회복 0x35 / 이동 불가 0x15(`0x45798d`~`0x457a2e`).
    this.name.position.set(64, 12);
    this.note.text = c.note;
    this.note.style.fill = c.note === '회복있음' ? this.art.color(0x35, 0x40ff40) : this.art.color(0x15, 0xc0c0c0);
    this.note.position.set(64, 40);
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
