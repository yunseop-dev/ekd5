// 비트맵 글꼴(ALL_FONT.16P/ANKFONT.DAT) 디코더 단위 테스트. 포맷은 ekd5/EKD5.EXE
// 디스어셈블(Font_GetGlyph 0x411782, Text_DrawChar 0x411bef)로 확인했다(src/scene/bitmapFont.ts 머리말,
// ekd5-scene-notes.md 3.6). Pixi/DOM이 필요한 BitmapFontText/HybridText 클래스는 node 테스트
// 환경(vitest.config.ts environment: 'node')에서 캔버스가 없어 직접 인스턴스화해 그림을 검증하지
// 않는다(hoverTip.test.ts와 같은 선택) — 순수 로직(glyphFor/measureText/allFontIndex 등)만 검증한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  ALL_GLYPH_H,
  ALL_GLYPH_W,
  ALL_GLYPH_Y_OFFSET,
  ANK_GLYPH_H,
  ANK_GLYPH_W,
  CELL_W,
  allFontGlyphBytes,
  allFontIndex,
  ankGlyphBytes,
  ankIndex,
  canRenderAll,
  glyphFor,
  measureLine,
  measureText,
  type FontData,
} from '../../src/scene/bitmapFont.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

function loadRealFonts(): FontData {
  const all = readFileSync(`${DATA_DIR}/ALL_FONT.16P`);
  const ank = readFileSync(`${DATA_DIR}/ANKFONT.DAT`);
  return {
    all: new Uint8Array(all.buffer, all.byteOffset, all.byteLength),
    ank: new Uint8Array(ank.buffer, ank.byteOffset, ank.byteLength),
  };
}

describe('ankIndex (ANKFONT.DAT, 0x41186a)', () => {
  it('0x20(space)는 인덱스 0', () => {
    expect(ankIndex(0x20)).toBe(0);
  });
  it("'A'(0x41)는 인덱스 0x21", () => {
    expect(ankIndex(0x41)).toBe(0x21);
  });
  it('0x7e(~)는 인덱스 0x5e(마지막 글리프)', () => {
    expect(ankIndex(0x7e)).toBe(0x5e);
  });
  it('범위 밖(0x1f, 0x7f, 0x100)은 0(공백 글리프)으로 대체', () => {
    expect(ankIndex(0x1f)).toBe(0);
    expect(ankIndex(0x7f)).toBe(0);
    expect(ankIndex(0x100)).toBe(0);
  });
});

describe('allFontIndex (ALL_FONT.16P, 0x411730)', () => {
  it('가(cp949 B0 A1) → row=0x0c(B0-0xA4) col=0 → idx=12*94+0=1128', () => {
    expect(allFontIndex(0xb0, 0xa1)).toBe(1128);
  });
  it('기호 범위 시작(0xA1,0xA1) → row=0 col=0 → idx=0', () => {
    expect(allFontIndex(0xa1, 0xa1)).toBe(0);
  });
  it('기호 범위 끝(0xAE,0xFE) → row=13 col=93 → idx=13*94+93=1315', () => {
    expect(allFontIndex(0xae, 0xfe)).toBe(1315);
  });
  it('한글 범위 끝(0xC8,0xFE) → row=36 col=93 → idx=36*94+93=3477(마지막 레코드)', () => {
    expect(allFontIndex(0xc8, 0xfe)).toBe(3477);
  });
  it('0xAF(기호·한글 사이 빈 lead)는 null — 0x4117be~0x4117d2 범위 체크가 걸러낸다', () => {
    expect(allFontIndex(0xaf, 0xa1)).toBeNull();
  });
  it('한자(曹=cp949 F0 C7, 操=F0 C3)는 lead 0xF0이 두 범위 밖이라 null', () => {
    expect(allFontIndex(0xf0, 0xc7)).toBeNull();
    expect(allFontIndex(0xf0, 0xc3)).toBeNull();
  });
  it('trail이 0xA1 미만/0xFE 초과면 null', () => {
    expect(allFontIndex(0xb0, 0xa0)).toBeNull();
    expect(allFontIndex(0xb0, 0xff)).toBeNull();
  });
});

describe('glyphFor / 아틀라스 치수 (실제 ekd5 데이터 필요)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  const fonts = loadRealFonts();

  it("'A'(ANKFONT 경로) 글리프는 8×16, 1칸", () => {
    const g = glyphFor(fonts, 'A');
    expect(g).not.toBeNull();
    expect(g!.cellW).toBe(1);
    expect(g!.bits.length).toBe(ANK_GLYPH_H);
    expect(g!.bits[0]!.length).toBe(ANK_GLYPH_W);
    expect(g!.yOffset).toBe(0);
  });

  it("'가'(ALL_FONT 경로) 글리프는 16×14, 2칸, y오프셋 1", () => {
    const g = glyphFor(fonts, '가');
    expect(g).not.toBeNull();
    expect(g!.cellW).toBe(2);
    expect(g!.bits.length).toBe(ALL_GLYPH_H);
    expect(g!.bits[0]!.length).toBe(ALL_GLYPH_W);
    expect(g!.yOffset).toBe(ALL_GLYPH_Y_OFFSET);
    // 빈 글리프(전부 0)가 아니어야 함 — 실제 잉크가 있다.
    const inkCount = g!.bits.flat().filter(Boolean).length;
    expect(inkCount).toBeGreaterThan(0);
  });

  it("'조' 글리프도 매핑됨(allFontIndex 2747)", () => {
    expect(allFontIndex(0xc1, 0xb6)).toBe(2747);
    const g = glyphFor(fonts, '조');
    expect(g).not.toBeNull();
    expect(g!.cellW).toBe(2);
  });

  it("한자 '曹'는 ALL_FONT.16P에 없음 → glyphFor가 null(호출부 폴백 신호)", () => {
    expect(glyphFor(fonts, '曹')).toBeNull();
  });

  it('allFontGlyphBytes가 레코드 30바이트 중 뒤 28바이트(코드 2바이트는 건너뜀)를 돌려준다', () => {
    const idx = allFontIndex(0xb0, 0xa1)!; // 가
    const bytes = allFontGlyphBytes(fonts.all, idx);
    expect(bytes.length).toBe(28);
    // 파일에서 직접 슬라이스한 것과 동일해야 한다(오프셋 공식 재검증).
    const off = idx * 30 + 2;
    expect(Array.from(bytes)).toEqual(Array.from(fonts.all.subarray(off, off + 28)));
  });

  it('ankGlyphBytes가 16바이트 글리프를 돌려준다', () => {
    const bytes = ankGlyphBytes(fonts.ank, ankIndex(0x41));
    expect(bytes.length).toBe(16);
  });

  it('canRenderAll: ASCII+한글만 있으면 true, 한자가 섞이면 false(폴백 신호)', () => {
    expect(canRenderAll(fonts, '조조가 말했다. Hello!')).toBe(true);
    expect(canRenderAll(fonts, '曹操가 말했다')).toBe(false);
  });

  it('measureLine: 반각 1칸(8px)·전각 2칸(16px) 합산', () => {
    expect(measureLine(fonts, 'AB')).toBe(2 * CELL_W);
    expect(measureLine(fonts, '가')).toBe(2 * CELL_W);
    expect(measureLine(fonts, 'A가')).toBe(1 * CELL_W + 2 * CELL_W);
  });

  it('measureText: 줄바꿈마다 lineHeight씩 높이가 늘고 폭은 가장 넓은 줄 기준', () => {
    const m = measureText(fonts, '가\nAB', 20);
    expect(m.lines).toBe(2);
    expect(m.height).toBe(40);
    expect(m.width).toBe(Math.max(2 * CELL_W, 2 * CELL_W));
  });

  it('fonts가 null이면 모든 글자를 1칸으로 어림한다(폰트 파일 없음 폴백)', () => {
    expect(measureLine(null, '가A')).toBe(2 * CELL_W);
  });
});
