// 밑의 화면을 어둡게 한 유닛 팝업(Pixi). 내용은 unitPopup.ts popupContent. 아이콘은 MARK.E5(하트·깃털·두루마리·칼·갑옷).
import { Container, type Filter, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { type RGB, SCREEN_WHITE } from '../../data/gfx.js';
import { createDimFilter } from '../fxBlendFilter.js';
import { POPUP_EXP_H, POPUP_H, POPUP_W, barSegments, type PopupContent } from './unitPopup.js';
import { PREVIEW_COLORS } from './preview.js';

const FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];
const BAR_X = 46;
const BAR_W = 136;

export interface PopupIcons {
  icon(name: 'heart' | 'feather' | 'scroll' | 'sword' | 'armor'): Texture | null;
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
 * 테두리 줄을 긋는다. 적이 아군을 칠 때 붉게 보이던 것(영상 S_00 949s)은 밑에 깔린 빨간 범위 무늬가 비친 것이다 — 이 함수에 편 구분은 없다.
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

function txt(size = 14, color = SCREEN_WHITE): Text {
  const t = new Text({ text: '', style: new TextStyle({ fill: color, fontFamily: FONT, fontSize: size, stroke: { color: 0x000000, width: 2 } }) });
  t.resolution = 2;
  return t;
}

export class UnitPopupView {
  readonly container = new Container();
  private readonly bg = new PopupBg();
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
    this.bg.draw(POPUP_W, h, this.src.palette());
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
      if (seg.heal > 0) b.rect(BAR_X + seg.fill, y + 6, seg.heal, 6).fill(0x00f0f0); // MARK.E5 +0x100 무늬(색 0x34)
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
