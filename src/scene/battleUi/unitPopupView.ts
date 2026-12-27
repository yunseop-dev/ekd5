// 반투명(맵이 비치는 어두운 덮개) 유닛 팝업(Pixi). 내용은 unitPopup.ts popupContent. 아이콘은 MARK.E5(하트·깃털·두루마리·칼·갑옷).
import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { POPUP_EXP_H, POPUP_H, POPUP_W, barSegments, type PopupContent } from './unitPopup.js';
import { PREVIEW_COLORS } from './preview.js';

const FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];
const BAR_X = 46;
const BAR_W = 136;

export interface PopupIcons {
  icon(name: 'heart' | 'feather' | 'scroll' | 'sword' | 'armor'): Texture | null;
}

/**
 * 팝업 바탕(유닛·지형 팝업 공용, D-B4). 원작 바탕은 정해진 녹색이 아니라 **맵이 비치는 어두운 덮개**다 — S_00(영천)이 녹색으로
 * 보인 것은 밑이 풀밭이어서이고, S_01(사수관) 흙 위에서는 갈색, 같은 S_01 에서도 풀밭 위(408s)는 어두운 녹갈색이다.
 * 영상 표본(S_01 156s 흙 123,114,71 → 81,63,19 / 408s 풀 41,71,31 → 32,36,20)에 맞춘 근사: 0x140000 을 40% 덮는다
 * [근사: 원작 합성 방식(`0x455bf7`·`0x47f3cd(0, 0x12, 0x1f)`)은 미해독]. 적이 아군을 칠 때는 붉은 덮개(영상 S_00 949s).
 */
export function drawPopupBg(g: Graphics, w: number, h: number, hostile = false): void {
  g.rect(0, 0, w, h).fill({ color: hostile ? 0x401008 : 0x140000, alpha: hostile ? 0.72 : 0.4 });
  g.rect(0.5, 0.5, w - 1, h - 1).stroke({ color: hostile ? 0xa06050 : 0x8a7a5a, width: 1 });
  g.rect(1.5, 1.5, w - 3, h - 3).stroke({ color: 0x000000, width: 1, alpha: 0.6 });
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
    drawPopupBg(this.bg.clear(), POPUP_W, h, c.hostileTint);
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
      if (seg.heal > 0) b.rect(BAR_X + seg.fill, y + 6, seg.heal, 6).fill(0x00ffff); // MARK.E5 +0x100 무늬(색 0x34)
      const t = txt(14);
      t.text = label ?? `${String(cur).padStart(3, ' ')} / ${String(max).padStart(3, ' ')}`;
      t.anchor.set(0.5, 0);
      t.position.set(BAR_X + BAR_W / 2, y - 2);
      this.texts.addChild(t);
    };
    row('heart', 30, c.hp, c.maxHp, 0x30d838, c.preview ? c.preview.hpAfter : undefined);
    row('feather', 54, c.mp, c.maxMp, 0xe8e030, c.preview?.mpAfter);
    if (c.kind === 'exp' && c.exp) {
      row('scroll', 78, c.exp.exp, 100, 0xff80d0, undefined, c.exp.exp >= 0xff ? 'MAX' : `${String(c.exp.exp).padStart(3, ' ')} / 100`);
      const put = (iconName: 'sword' | 'armor', x: number, v: number | null): void => {
        if (v === null) return;
        const tex = this.src.icon(iconName);
        if (tex) {
          const s = new Sprite(tex);
          s.position.set(x, 108);
          this.icons.addChild(s);
        }
        const t = txt(14);
        t.text = v === 0xff ? 'MAX' : String(v);
        t.position.set(x + 34, 106);
        this.texts.addChild(t);
      };
      put('sword', 14, c.exp.weapon);
      put('armor', 100, c.exp.armor);
    } else {
      const foot = c.preview ? (c.preview.foot ?? { left: '손해', leftColor: PREVIEW_COLORS.harm, value: String(c.preview.damage), right: '명중', rate: `${c.preview.hitRate}%` }) : null;
      const left = txt(14, foot ? foot.leftColor : c.footLeftColor);
      const right = txt(14, foot ? PREVIEW_COLORS.rate : 0x60e060);
      if (foot) {
        // 글자 칸(`0x442fea`, 8px 단위): 이름 → 이름 끝 + 1칸에 값(물리·책략 피해는 5칸째) → 오른쪽 이름 11칸 뒤 → 5칸 뒤 확률.
        left.text = foot.left;
        left.position.set(16, 74);
        right.text = foot.right ?? '';
        right.position.set(108, 74);
        const put = (s: string | null, x: number, anchor: number): void => {
          if (s === null) return;
          const t = txt(14);
          t.text = s;
          t.anchor.set(anchor, 0);
          t.position.set(x, 74);
          this.texts.addChild(t);
        };
        put(foot.value, foot.right === null ? left.x + left.width + 8 : 102, foot.right === null ? 0 : 1);
        put(foot.rate, POPUP_W - 10, 1);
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
