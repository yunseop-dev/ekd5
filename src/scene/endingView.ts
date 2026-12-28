// 엔딩 스태프롤 화면 그리기(자리·순서는 endingPlan.ts). pixiRenderer.showEnding 이 원작 순서대로 부른다.
import { BufferImageSource, CanvasSource, Container, Sprite, TextStyle, Texture } from 'pixi.js';
import type { RGB } from '../data/gfx.js';
import { HybridText, type FontData } from './bitmapFont.js';
import { BIG_FONT } from './mapOverlay.js';
import {
  BIG_TEXT_COLOR,
  type BigText,
  type EndingPerson,
  ENDING_WAIT,
  FACE_DISSOLVE_STEPS,
  FACE_SLIDE_X,
  FACE_Y,
  type FaceLook,
  SECRET_FACE_COLOR,
  SMALL_OUTLINE_COLOR,
  type SmallText,
  endingPersonCard,
  layoutStaffPage,
} from './endingPlan.js';
import { TICK_MS } from './dialogLayout.js';

const num = (c: RGB | undefined): number => (c ? (c[0] << 16) | (c[1] << 8) | c[2] : 0);
const css = (c: RGB | undefined): string => `#${num(c).toString(16).padStart(6, '0')}`;

/**
 * 굴림체는 고정폭(반각 h/2, 전각 h)이라 글자마다 칸에 맞춰 찍는다. 굴림체가 없는 컴퓨터에서 대신 쓰이는 비례 글꼴은
 * 칸보다 넓은 글자만 가로로 줄인다.
 */
function bigTextSprite(t: BigText, pal: RGB[]): Sprite {
  const cells = [...t.text].map((ch) => ({ ch, w: ch.charCodeAt(0) < 0x80 ? t.h / 2 : t.h }));
  const canvas = document.createElement('canvas');
  canvas.width = cells.reduce((n, c) => n + c.w, 0) + 4;
  canvas.height = t.h + 8;
  const ctx = canvas.getContext('2d')!;
  ctx.font = `bold ${t.h}px ${BIG_FONT.map((f) => (f === 'sans-serif' ? f : `"${f}"`)).join(', ')}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const [d, color] of [...t.shadows, [0, BIG_TEXT_COLOR] as const]) {
    ctx.fillStyle = css(pal[color]);
    let x = d;
    for (const c of cells) {
      const w = ctx.measureText(c.ch).width;
      ctx.save();
      ctx.translate(x + c.w / 2, d + t.h * 0.86);
      if (w > c.w) ctx.scale(c.w / w, 1);
      ctx.fillText(c.ch, 0, 0);
      ctx.restore();
      x += c.w;
    }
  }
  return Object.assign(new Sprite(new Texture({ source: new CanvasSource({ resource: canvas }) })), { x: t.x, y: t.y });
}

/** 64×80 얼굴. grey = 성분 평균(`0x432e2a`), secret = 색 0x1f 한 가지(`0x4341bd`). */
function faceSprite(indexed: Uint8Array, pal: RGB[], look: FaceLook): Sprite {
  const out = new Uint8Array(64 * 80 * 4);
  for (let i = 0; i < 64 * 80; i++) {
    const idx = look === 'secret' ? SECRET_FACE_COLOR : (indexed[i] ?? 0);
    let [r, g, b] = pal[idx] ?? [0, 0, 0];
    if (look === 'grey') r = g = b = Math.floor(((r >> 4) + (g >> 4) + (b >> 4)) / 3) * 17;
    out.set([r, g, b, 255], i * 4);
  }
  return new Sprite(new Texture({ source: new BufferImageSource({ resource: out, width: 64, height: 80, scaleMode: 'nearest' }) }));
}

export class EndingView {
  readonly root = new Container();
  private readonly staff = new Container();
  private readonly card = new Container();

  private readonly pal: RGB[];
  private readonly fonts: FontData | null;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(pal: RGB[], fonts: FontData | null, sleep: (ms: number) => Promise<void>) {
    this.pal = pal;
    this.fonts = fonts;
    this.sleep = sleep;
    this.root.addChild(this.staff, this.card);
  }

  addBig(t: BigText): void {
    this.staff.addChild(bigTextSprite(t, this.pal));
  }

  clear(): void {
    for (const box of [this.staff, this.card]) for (const c of box.removeChildren()) c.destroy({ children: true, texture: true, textureSource: true });
  }

  private small(t: SmallText): HybridText {
    const fill = num(this.pal[BIG_TEXT_COLOR]);
    const outline = t.outline ? num(this.pal[SMALL_OUTLINE_COLOR]) : undefined;
    const style = new TextStyle({ fill, fontFamily: BIG_FONT, fontSize: 15 });
    if (outline !== undefined) style.stroke = { color: outline, width: 2 };
    const node = new HybridText(this.fonts, style, { fill, lineHeight: 16, outline });
    node.text = t.text;
    node.position.set(t.x, t.y);
    return node;
  }

  /** 스태프롤 한 쪽(`0x433a56` + `0x434125`). face = FACE.E5 그림(없으면 글자만). */
  async page(lines: readonly string[], person: EndingPerson, face: Uint8Array | undefined): Promise<void> {
    this.clear();
    for (const t of layoutStaffPage(lines)) this.addBig(t);
    const card = endingPersonCard(person);
    const sprite = face ? faceSprite(face, this.pal, card.look) : null;
    if (sprite) this.card.addChild(sprite);
    for (const x of FACE_SLIDE_X) {
      sprite?.position.set(x, FACE_Y);
      await this.sleep(TICK_MS);
    }
    const texts = new Container();
    this.card.addChild(texts);
    texts.addChild(this.small(card.name));
    await this.sleep(ENDING_WAIT.afterName);
    for (const t of card.records) texts.addChild(this.small(t));
    await this.sleep(ENDING_WAIT.record);
    texts.destroy({ children: true });
    for (let i = 0; i < FACE_DISSOLVE_STEPS; i++) {
      if (sprite) sprite.alpha = 1 - i / FACE_DISSOLVE_STEPS;
      await this.sleep(TICK_MS);
    }
    if (sprite) sprite.visible = false;
  }
}
