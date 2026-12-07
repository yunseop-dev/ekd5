// 짙은 녹색 반투명 유닛 팝업(Pixi). 내용은 unitPopup.ts popupContent. 아이콘은 MARK.E5(하트·깃털·두루마리·칼·갑옷).
import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { POPUP_EXP_H, POPUP_H, POPUP_W, barSegments, type PopupContent } from './unitPopup.js';

const FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];
const BAR_X = 46;
const BAR_W = 136;

export interface PopupIcons {
  icon(name: 'heart' | 'feather' | 'scroll' | 'sword' | 'armor'): Texture | null;
}

function txt(size = 14, color = 0xffffff): Text {
  const t = new Text({ text: '', style: new TextStyle({ fill: color, fontFamily: FONT, fontSize: size, stroke: { color: 0x000000, width: 2 } }) });
  t.resolution = 2;
  return t;
}

export class UnitPopupView {
  readonly container = new Container();
  private readonly bg = new Graphics();
  private readonly bars = new Graphics();
  private readonly icons = new Container();
  private readonly texts = new Container();
  private content: PopupContent | null = null;

  private readonly src: PopupIcons;
  constructor(src: PopupIcons) {
    this.src = src;
    this.container.addChild(this.bg, this.bars, this.icons, this.texts);
    this.container.visible = false;
    this.container.eventMode = 'none';
  }

  get visible(): boolean {
    return this.container.visible;
  }

  get current(): PopupContent | null {
    return this.container.visible ? this.content : null;
  }

  height(c: PopupContent): number {
    return c.kind === 'exp' ? POPUP_EXP_H : POPUP_H;
  }

  show(c: PopupContent, x: number, y: number): void {
    this.content = c;
    const h = this.height(c);
    const g = this.bg.clear();
    g.rect(0, 0, POPUP_W, h).fill({ color: c.hostileTint ? 0x401008 : 0x0c2a0c, alpha: 0.72 });
    g.rect(0.5, 0.5, POPUP_W - 1, h - 1).stroke({ color: c.hostileTint ? 0xa06050 : 0x7a9a6a, width: 1 });
    g.rect(1.5, 1.5, POPUP_W - 3, h - 3).stroke({ color: 0x000000, width: 1, alpha: 0.6 });
    for (const o of this.icons.removeChildren()) o.destroy();
    for (const o of this.texts.removeChildren()) o.destroy();
    const b = this.bars.clear();
    const name = txt(15, c.nameColor);
    name.text = c.name;
    name.position.set(8, 6);
    const head = txt(15);
    head.text = c.headline;
    head.anchor.set(1, 0);
    head.position.set(POPUP_W - 10, 6);
    this.texts.addChild(name, head);
    const row = (iconName: 'heart' | 'feather' | 'scroll', y: number, cur: number, max: number, color: number, after?: number, label?: string): void => {
      const tex = this.src.icon(iconName);
      if (tex) {
        const s = new Sprite(tex);
        s.position.set(12, y - 4);
        this.icons.addChild(s);
      }
      const seg = barSegments(cur, max, BAR_W, after);
      b.rect(BAR_X, y + 6, BAR_W, 6).fill({ color: 0x000000, alpha: 0.7 });
      if (seg.fill > 0) b.rect(BAR_X, y + 6, seg.fill, 6).fill(color);
      if (seg.damage > 0) b.rect(BAR_X + seg.fill, y + 6, seg.damage, 6).fill(0xe8401c);
      const t = txt(14);
      t.text = label ?? `${String(cur).padStart(3, ' ')} / ${String(max).padStart(3, ' ')}`;
      t.anchor.set(0.5, 0);
      t.position.set(BAR_X + BAR_W / 2, y - 2);
      this.texts.addChild(t);
    };
    row('heart', 30, c.hp, c.maxHp, 0x30d838, c.preview ? c.preview.hpAfter : undefined);
    row('feather', 54, c.mp, c.maxMp, 0xe8e030);
    if (c.kind === 'exp' && c.exp) {
      row('scroll', 78, c.exp.exp, 100, 0xff80d0, undefined, `${String(c.exp.exp).padStart(3, ' ')} / 100`);
      const put = (iconName: 'sword' | 'armor', x: number, v: number): void => {
        const tex = this.src.icon(iconName);
        if (tex) {
          const s = new Sprite(tex);
          s.position.set(x, 108);
          this.icons.addChild(s);
        }
        const t = txt(14);
        t.text = String(v);
        t.position.set(x + 34, 106);
        this.texts.addChild(t);
      };
      put('sword', 14, c.exp.weaponGain);
      put('armor', 100, c.exp.armorGain);
    } else {
      const left = txt(14, c.preview ? 0x60e060 : c.footLeftColor);
      const right = txt(14, c.preview ? 0x60e060 : 0x60e060);
      if (c.preview) {
        left.text = '손해';
        right.text = '명중';
        const lv = txt(14);
        lv.text = String(c.preview.damage);
        lv.position.set(70, 74);
        const rv = txt(14);
        rv.text = `${c.preview.hitRate}%`;
        rv.anchor.set(1, 0);
        rv.position.set(POPUP_W - 10, 74);
        this.texts.addChild(lv, rv);
        left.position.set(24, 74);
        right.position.set(112, 74);
      } else {
        left.text = c.footLeft;
        right.text = c.footRight;
        left.position.set(12, 74);
        right.anchor.set(1, 0);
        right.position.set(POPUP_W - 10, 74);
      }
      this.texts.addChild(left, right);
    }
    this.container.position.set(Math.round(x), Math.round(y));
    this.container.visible = true;
  }

  hide(): void {
    this.container.visible = false;
    this.content = null;
  }
}
