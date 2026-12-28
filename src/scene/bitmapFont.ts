// 원본 비트맵 글꼴(ALL_FONT.16P 한글·기호 16×14, ANKFONT.DAT 반각 ASCII 8×16) 렌더링.
//
// 포맷은 데이터 통계(파일 안 2바이트 코드가 0x1e=30바이트 간격으로 규칙적으로 늘어남)만으로는
// 확정할 수 없었다(가/나/다 같은 글자가 분명히 들어 있을 자리인데도 이상하게 깨져 보였다) — 최종적으로
// `ekd5/EKD5.EXE`를 objdump로 읽어 아래 두 함수에서 직접 확인했다[확인]:
//
// - `0x411782`(Font_GetGlyph): 코드(2바이트 값, 상위 바이트=완성형 lead, 하위 바이트=trail)를
//   0xA1A1~0xAEFE(기호, lead 0xA1~0xAE) 또는 0xB0A1~0xC8FE(한글 2350자, lead 0xB0~0xC8)
//   범위인지 먼저 검사한다(`0x4117ac`~`0x4117d2`). 범위 밖이면 ANKFONT 경로(`0x41186a`)로 빠진다 —
//   즉 한자는 ALL_FONT.16P에 없다(曹·操로 직접 확인: lead 0xF0이라 두 범위 모두 벗어난다).
// - 범위 안이면 `0x411730`에서 `col = trail-0xA1`, `row = lead<0xB0 ? lead-0xA1 : lead-0xA4`,
//   `idx = row*94 + col`를 계산하고, 파일 오프셋 `idx*30 + 2`(레코드 30바이트 중 앞 2바이트는
//   완성형 코드 자신이 그대로 박혀 있는 자기기술 필드 — 읽을 때는 건너뛴다)에서 28바이트를 읽는다
//   (`0x41181d`~`0x411830`: push 0x1c(28) 길이로 ReadAt 호출).
// - `0x411bef`(Text_DrawChar)가 코드<0x200이면 ANKFONT(너비 1바이트=8px, 높이 16행, `0x411c28`),
//   아니면 ALL_FONT(너비 2바이트=16px, 높이 14행, `0x411c4e`)로 분기하고, ALL_FONT 글자는 그릴 때
//   y를 1px 내린다(`0x411c58`) — 16px 줄 안에서 위아래로 1px씩 여백을 두고 14행만 쓰는 셈이다.
// - ANKFONT 쪽은 `0x41186a`에서 코드 0x20~0x7E면 idx=code-0x20(그 밖은 0=공백 글리프), 글리프는
//   1바이트/행 × 16행 = 16바이트. 이 부분은 실제 숫자/기호 글리프 모양으로도 교차검증했다
//   (ANKFONT.DAT 오프셋 0x100~0x13F가 또렷한 '0','1','2','3' 모양).
// - 두 포맷 모두 비트는 바이트 MSB가 왼쪽 픽셀(ANKFONT 숫자 모양으로 확인), 바이트 순서는 파일에
//   쓰인 그대로(가로로 이어 붙임) — 전용 블리터(`0x480638`)가 두 포맷을 너비(바이트수)만 다르게 받아
//   같은 경로로 그리므로 비트 해석 규칙이 다를 이유가 없다[확인/추정: 블리터 내부 픽셀 전개까지는
//   안 들어갔다].
//
// 검증 그림: ekd5-out/font-re/*.png (가·나·다·조·한·국·曹·操 글리프, ANKFONT 숫자/기호 시트).
import { CanvasSource, Container, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import { encodeCp949 } from '../data/codec.js';
import type { GameFiles } from '../data/fs.js';

export const ANK_GLYPH_W = 8;
export const ANK_GLYPH_H = 16;
export const ALL_GLYPH_W = 16;
export const ALL_GLYPH_H = 14;
/** ALL_FONT 글자를 그릴 때 y를 1px 내린다(0x411c58) — 16px 줄 안에서 위 1px 여백. */
export const ALL_GLYPH_Y_OFFSET = 1;
/** 글자 칸 단위(ekd5-scene-notes.md "글자 칸 8px 단위"). 반각=1칸, 한글/전각=2칸. */
export const CELL_W = 8;
/** 레코드 1개 = 완성형 코드 2바이트(자기기술, 읽을 때 건너뜀) + 글리프 28바이트. */
const ALL_RECORD_STRIDE = 30;
const ALL_RECORD_CODE_BYTES = 2;
const ALL_GLYPH_BYTES = ALL_GLYPH_H * 2; // 28
const ANK_GLYPH_BYTES = ANK_GLYPH_H; // 16

export interface FontData {
  /** ANKFONT.DAT 원본(반각 ASCII, 1.5KB). */
  ank: Uint8Array;
  /** ALL_FONT.16P 원본(한글·기호, ~102KB). */
  all: Uint8Array;
}

/** ANKFONT.DAT 글리프 인덱스(0x41186a). 0x20~0x7E 밖이면 0(공백 글리프)으로 대체한다. */
export function ankIndex(code: number): number {
  if (code < 0x20 || code > 0x7e) return 0;
  return code - 0x20;
}

export function ankGlyphBytes(ank: Uint8Array, idx: number): Uint8Array {
  const off = idx * ANK_GLYPH_BYTES;
  return ank.subarray(off, off + ANK_GLYPH_BYTES);
}

/**
 * ALL_FONT.16P 레코드 인덱스(0x411730). lead/trail은 CP949 완성형 2바이트.
 * 지원 범위 밖(한자 등)이면 null — ALL_FONT.16P에 글리프가 없다(0x4117ac~0x4117d2 범위 체크).
 */
export function allFontIndex(lead: number, trail: number): number | null {
  if (trail < 0xa1 || trail > 0xfe) return null;
  const inSymbolRange = lead >= 0xa1 && lead <= 0xae;
  const inHangulRange = lead >= 0xb0 && lead <= 0xc8;
  if (!inSymbolRange && !inHangulRange) return null;
  const col = trail - 0xa1;
  const row = lead < 0xb0 ? lead - 0xa1 : lead - 0xa4;
  return row * 94 + col;
}

export function allFontGlyphBytes(all: Uint8Array, idx: number): Uint8Array {
  const off = idx * ALL_RECORD_STRIDE + ALL_RECORD_CODE_BYTES;
  return all.subarray(off, off + ALL_GLYPH_BYTES);
}

/** 1bpp 바이트 묶음(행당 widthBytes바이트, MSB=왼쪽)을 [row][col] boolean 배열로 푼다. */
function bytesToBits(bytes: Uint8Array, widthBytes: number, rows: number): boolean[][] {
  const out: boolean[][] = [];
  for (let r = 0; r < rows; r++) {
    const row: boolean[] = [];
    for (let bi = 0; bi < widthBytes; bi++) {
      const b = bytes[r * widthBytes + bi] ?? 0;
      for (let k = 0; k < 8; k++) row.push(((b >> (7 - k)) & 1) === 1);
    }
    out.push(row);
  }
  return out;
}

export interface Glyph {
  /** [row][col], true=잉크. */
  bits: boolean[][];
  /** 글자 칸 수(8px 단위). 반각=1, 전각(한글/기호)=2. */
  cellW: 1 | 2;
  /** 줄 위쪽에서 그릴 때 더하는 y(px). */
  yOffset: number;
}

/**
 * 문자 하나의 글리프. 다음 경우 null(호출부가 Pixi Text로 폴백해야 함):
 * - 코드포인트가 서로게이트쌍 등 1코드유닛을 벗어남
 * - CP949로 인코드할 수 없음(예: 일부 특수기호)
 * - ALL_FONT.16P 범위 밖(한자 등)
 */
export function glyphFor(fonts: FontData, ch: string): Glyph | null {
  const cp = ch.codePointAt(0);
  if (cp === undefined || cp > 0xffff) return null;
  if (cp < 0x80) {
    const bytes = ankGlyphBytes(fonts.ank, ankIndex(cp));
    return { bits: bytesToBits(bytes, 1, ANK_GLYPH_H), cellW: 1, yOffset: 0 };
  }
  let encoded: Uint8Array;
  try {
    encoded = encodeCp949(ch);
  } catch {
    return null;
  }
  if (encoded.length === 1) {
    // cp949 싱글바이트 영역(0x80~0xff 일부) — ANKFONT 쪽은 0x7e까지만 쓰므로 빈칸 처리.
    const bytes = ankGlyphBytes(fonts.ank, ankIndex(encoded[0]!));
    return { bits: bytesToBits(bytes, 1, ANK_GLYPH_H), cellW: 1, yOffset: 0 };
  }
  if (encoded.length !== 2) return null;
  const idx = allFontIndex(encoded[0]!, encoded[1]!);
  if (idx === null) return null;
  const bytes = allFontGlyphBytes(fonts.all, idx);
  return { bits: bytesToBits(bytes, 2, ALL_GLYPH_H), cellW: 2, yOffset: ALL_GLYPH_Y_OFFSET };
}

/**
 * 테두리 글자의 바탕(`0x411920`): 글리프를 좌우 1px·위아래 1px 로 부풀린다. 원작은 전각 한 줄을 리틀엔디언 16비트 값으로 밀어서
 * 바이트 경계(8번째 칸)와 양 끝에서 한 점씩 어긋난다 — 그 비트 연산을 그대로 옮겼다.
 */
export function outlineBits(g: Glyph): boolean[][] {
  const bytes = g.cellW;
  const pack = (row: boolean[]): number => {
    let v = 0;
    for (let k = 0; k < bytes * 8; k++) if (row[k]) v |= 1 << ((k >> 3) * 8 + 7 - (k & 7));
    return v;
  };
  const rows = Array.from({ length: 16 }, (_, r) => (g.bits[r] ? pack(g.bits[r]!) : 0));
  for (let r = 0; r < 16; r++) {
    let v = rows[r]!;
    if (bytes === 2) {
      v |= ((v << 1) | (v >> 15)) & 0xfffe;
      v |= ((v >> 1) | (v << 15)) & 0xfffe;
    } else {
      v |= (v << 1) & 0xfe;
      v |= (v >> 1) & 0x7f;
    }
    rows[r] = v;
  }
  const n = bytes === 2 ? 13 : 15;
  for (let r = 0; r < n; r++) rows[r]! |= rows[r + 1]!;
  for (let r = 15; r > 15 - n; r--) rows[r]! |= rows[r - 1]!;
  return rows.slice(0, g.bits.length).map((v) => Array.from({ length: bytes * 8 }, (_, k) => ((v >> ((k >> 3) * 8 + 7 - (k & 7))) & 1) === 1));
}

/** 모든 글자가 비트맵 글꼴로 그려질 수 있는지(폴백 여부 판단용). 줄바꿈은 무시한다. */
export function canRenderAll(fonts: FontData, text: string): boolean {
  for (const ch of text) {
    if (ch === '\n') continue;
    if (glyphFor(fonts, ch) === null) return false;
  }
  return true;
}

/** 한 줄의 픽셀 폭(글자 칸 합 × 8px). 매핑 안 되는 글자는 1칸으로 어림한다. */
export function measureLine(fonts: FontData | null, line: string): number {
  let w = 0;
  for (const ch of line) {
    const g = fonts ? glyphFor(fonts, ch) : null;
    w += (g?.cellW ?? 1) * CELL_W;
  }
  return w;
}

/** 여러 줄 텍스트의 픽셀 폭(최댓값)·높이(줄 수 × lineHeight). */
export function measureText(fonts: FontData | null, text: string, lineHeight: number): { width: number; height: number; lines: number } {
  const lines = text.split('\n');
  const width = lines.reduce((m, l) => Math.max(m, measureLine(fonts, l)), 0);
  return { width: Math.max(1, width), height: Math.max(1, lines.length * lineHeight), lines: lines.length };
}

/** GameFiles에서 ALL_FONT.16P/ANKFONT.DAT를 읽는다. 하나라도 없으면 null(호출부는 Pixi Text로 폴백). */
export async function loadFontData(files: GameFiles): Promise<FontData | null> {
  try {
    const [all, ank] = await Promise.all([files.read('ALL_FONT.16P'), files.read('ANKFONT.DAT')]);
    return { all, ank };
  } catch {
    return null;
  }
}

function toHexColor(color: number): string {
  return `#${(color & 0xffffff).toString(16).padStart(6, '0')}`;
}

export interface BitmapFontTextOptions {
  fill: number;
  lineHeight?: number;
  /** 글자 테두리색(원작 글자 객체 +0x34 켜짐, 색 +0x20 — `0x411c67`). 생략하면 테두리 없음. */
  outline?: number;
}

/**
 * 비트맵 글꼴로 텍스트를 그리는 Pixi 노드. 캔버스에 픽셀 단위로 찍은 뒤 텍스처화한다.
 * DOM(canvas)이 없는 환경(vitest의 node 테스트 환경)에서는 그리지 않고 비워 둔다 —
 * 순수 로직(glyphFor/measureText 등)은 이 클래스 없이 직접 단위 테스트한다.
 */
export class BitmapFontText extends Container {
  private fonts: FontData | null;
  private fillColor: number;
  private readonly lineHeight: number;
  private readonly outline: number | undefined;
  private readonly spriteNode = new Sprite();
  private text_ = '';
  private canRenderFlag = false;
  private readonly hasDom: boolean = typeof document !== 'undefined';

  constructor(fonts: FontData | null, opts: BitmapFontTextOptions) {
    super();
    this.fonts = fonts;
    this.fillColor = opts.fill;
    this.lineHeight = opts.lineHeight ?? 20;
    this.outline = opts.outline;
    this.addChild(this.spriteNode);
    this.spriteNode.visible = false;
  }

  setFonts(fonts: FontData | null): void {
    this.fonts = fonts;
    this.redraw();
  }

  setFill(color: number): void {
    this.fillColor = color;
    this.redraw();
  }

  get text(): string {
    return this.text_;
  }

  set text(value: string) {
    this.text_ = value;
    this.redraw();
  }

  /** 지금 text가 비트맵 글꼴만으로 완전히 그려졌는지(false면 호출부가 Pixi Text로 보여줘야 함). */
  get canRender(): boolean {
    return this.canRenderFlag;
  }

  private redraw(): void {
    this.canRenderFlag = this.fonts !== null && canRenderAll(this.fonts, this.text_);
    if (!this.hasDom || !this.fonts || !this.canRenderFlag) {
      this.spriteNode.visible = false;
      return;
    }
    const { width, height } = measureText(this.fonts, this.text_, this.lineHeight);
    // 캔버스를 매번 새로 만든다: 기존 캔버스를 resize()만 해서 재사용했더니 Pixi가 들고 있던
    // GPU 쪽 텍스처가 새 크기로 다시 올라가지 않아(JS 쪽 width/height·ink 픽셀 수는 맞는데도
    // 화면엔 아무것도 안 보였다 — Narration 띠에서 처음 발견) 매번 새 캔버스 + 새 Texture로
    // 교체하는 쪽이 간단하고 확실하다(대사·내레이션 갱신 빈도라면 비용도 무시할 만하다).
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      this.spriteNode.visible = false;
      return;
    }
    const put = (bits: boolean[][], x: number, y: number, color: number): void => {
      ctx.fillStyle = toHexColor(color);
      bits.forEach((row, r) => row.forEach((on, c) => on && ctx.fillRect(x + c, y + r, 1, 1)));
    };
    const lines = this.text_.split('\n');
    lines.forEach((line, li) => {
      let x = 0;
      const y = li * this.lineHeight;
      for (const ch of line) {
        const g = glyphFor(this.fonts!, ch);
        if (g) {
          if (this.outline !== undefined) put(outlineBits(g), x, y + g.yOffset, this.outline);
          put(g.bits, x, y + g.yOffset, this.fillColor);
          x += g.cellW * CELL_W;
        } else {
          x += CELL_W;
        }
      }
    });
    const oldTexture = this.spriteNode.texture;
    this.spriteNode.texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
    if (oldTexture !== Texture.EMPTY) oldTexture.destroy(true);
    this.spriteNode.visible = true;
  }
}

/**
 * BitmapFontText + Pixi Text(폴백)를 함께 들고 있다가, 지금 text를 비트맵 글꼴로 완전히
 * 그릴 수 있으면 비트맵을, 아니면(폰트 파일 없음 또는 매핑 안 되는 글자 포함) Pixi Text를 보여준다.
 * 기존 코드가 `new Text({...})`를 쓰던 자리를 그대로 대체할 수 있게 `.text`/`.position`/
 * `.visible`/`.eventMode`/`.hitArea`/`.on(...)` 등 Container API를 그대로 쓴다.
 */
export class HybridText extends Container {
  private readonly bmp: BitmapFontText;
  readonly pixi: Text;

  constructor(fonts: FontData | null, pixiStyle: TextStyle, bmpOpts: BitmapFontTextOptions) {
    super();
    this.bmp = new BitmapFontText(fonts, bmpOpts);
    this.pixi = new Text({ text: '', style: pixiStyle });
    this.pixi.visible = false;
    this.addChild(this.bmp, this.pixi);
  }

  setFonts(fonts: FontData | null): void {
    this.bmp.setFonts(fonts);
    this.applyVisibility();
  }

  /** 글자 색 바꾸기(비트맵·폴백 둘 다). 원작 대사창은 창마다 색이 다르다(이름 파랑·본문 검정·가운데 창 남색). */
  setFill(color: number): void {
    this.bmp.setFill(color);
    this.pixi.style.fill = color;
  }

  get text(): string {
    return this.pixi.text;
  }

  set text(value: string) {
    this.bmp.text = value;
    this.pixi.text = value;
    this.applyVisibility();
  }

  private applyVisibility(): void {
    const useBitmap = this.bmp.canRender;
    this.bmp.visible = useBitmap;
    this.pixi.visible = !useBitmap;
  }
}
