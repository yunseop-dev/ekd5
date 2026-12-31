// 효과 혼합. 기댓값은 EKD5.EXE 의 `0x432276`(색 큐브)·`0x43230a`(투명 단계)·`0x432678`(마스크) 기계어를 x86 에뮬레이터에서
// 그대로 돌려 얻은 결과다. 입력은 모두 합성 값(게임 데이터 아님).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  brightenRgba,
  colorCube,
  dimRgba,
  dyeRgba,
  encodeBlend,
  encodeFxStep,
  fadeLevel,
  fxIsPlainCopy,
  greyRgba,
  mixFxPixel,
  palette4,
  screenColors,
} from '../../src/data/fxBlend.js';
import type { RGB } from '../../src/data/gfx.js';
import type { FxAnim, FxStep } from '../../src/data/meff.js';

const p4 = Uint8Array.from({ length: 768 }, (_, n) => {
  const i = Math.floor(n / 3);
  return (i * 7 + (i >> 4) * 3 + (n % 3) * (i % 11)) & 15;
});
const own4 = Uint8Array.from({ length: 768 }, (_, n) => {
  const i = Math.floor(n / 3);
  return (i * 5 + (i >> 5) + (n % 3) * (i % 7) * 3) & 15;
});
const cube = colorCube(p4);
const N = 1024;
const src = Uint8Array.from({ length: N }, (_, i) => i & 255);
const bg = Uint8Array.from({ length: N }, (_, i) => (i * 37 + (i >> 8) * 91 + 5) & 255);
const mask = Uint8Array.from({ length: N }, (_, i) => (i < 256 ? 0 : i < 768 ? ((i - 256) * 5 + 1) & 255 : 255));
const anim: FxAnim = { stepMs: 50, w: N, h: 1, se: 0, steps: [], frames: [src], masks: [mask], palettes: [own4] };

function draw(mode: number, b2: number, b3: number, palette = 0xff): Uint8Array {
  const st: FxStep = { frame: 0, palette, b2, b3, mode, dx: 0, dy: 0, mark: 0 };
  const enc = encodeFxStep(anim, st, p4);
  return bg.map((b, i) => mixFxPixel(enc.subarray(i * 4, i * 4 + 4), b, p4, cube));
}
const sha = (parts: Uint8Array[]): string => {
  const h = createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('hex');
};

describe('효과 혼합 = 원작 기계어 결과', () => {
  it('색 큐브 `0x432276` 4096칸', () => {
    expect([...cube.subarray(0x5a0, 0x5b0)]).toEqual([83, 237, 237, 161, 161, 52, 52, 65, 65, 65, 65, 179, 179, 81, 81, 81]);
    expect(sha([cube])).toBe('c5735986d87d4065486446b4608c28f0fdaddb37945a0d8b93faef022b3538f7');
  });

  it('투명 단계 `0x43230a`: 날씨 효과가 쓰는 b2·b3', () => {
    expect([...draw(0, 11, 3).subarray(0, 24)]).toEqual([5, 64, 17, 16, 238, 114, 160, 208, 243, 80, 65, 160, 19, 130, 68, 224, 65, 162, 18, 98, 66, 36, 129, 210]);
    expect([...draw(0, 4, 0).subarray(0, 24)]).toEqual([5, 177, 180, 114, 193, 114, 193, 116, 19, 131, 32, 66, 34, 130, 112, 48, 114, 193, 18, 132, 131, 32, 242, 34]);
  });

  it('투명 단계 `0x43230a`: b2·b3 0~16 전부 × 화면 팔레트·그림 팔레트', () => {
    const parts: Uint8Array[] = [];
    for (let b2 = 0; b2 <= 16; b2++) for (let b3 = 0; b3 <= 16; b3++) parts.push(draw(0, b2, b3), draw(0, b2, b3, 0));
    expect(sha(parts)).toBe('a970a0e6a45ab1adbeaebd427731df9d077e53a8dfa9ac1a655df04c008e9a2f');
  });

  it('마스크 `0x432678`: b3 0~16 전부 × 화면 팔레트·그림 팔레트', () => {
    expect([...draw(1, 0, 13).subarray(256, 280)]).toEqual([96, 35, 51, 35, 227, 192, 160, 192, 208, 20, 164, 209, 52, 130, 130, 224, 114, 236, 18, 64, 20, 208, 35, 112]);
    const parts: Uint8Array[] = [];
    for (let b3 = 0; b3 <= 16; b3++) parts.push(draw(1, 0, b3), draw(1, 0, b3, 0));
    expect(sha(parts)).toBe('343abd8c747954d47d618e5de9850b0433b6639c6d339847a35b065a9ee305fa');
  });

  it('b2 = 0 이고 그림 팔레트가 없으면 큐브를 거치지 않고 그대로 붙인다(`0x402714`)', () => {
    const st: FxStep = { frame: 0, palette: 0xff, b2: 0, b3: 0, mode: 0, dx: 0, dy: 0, mark: 0 };
    expect(fxIsPlainCopy(anim, st)).toBe(true);
    expect(fxIsPlainCopy(anim, { ...st, palette: 0 })).toBe(false);
    expect(fxIsPlainCopy(anim, { ...st, b2: 1 })).toBe(false);
    expect(fxIsPlainCopy(anim, { ...st, mode: 1 })).toBe(false);
  });

  it('팔레트는 B·R·G 순서의 위 4비트(`0x420754`)', () => {
    expect([...palette4([[0x1f, 0x2f, 0x3f]]).subarray(0, 3)]).toEqual([3, 1, 2]);
  });
});

describe('화면 팔레트 그림에 거는 셈 = 원작 기계어 결과', () => {
  const pal: RGB[] = Array.from({ length: 256 }, (_, i) => [p4[i * 3 + 1]! << 4, p4[i * 3 + 2]! << 4, p4[i * 3]! << 4]);
  const rgbaOf = (idx: ArrayLike<number>): Uint8Array => {
    const out = new Uint8Array(idx.length * 4);
    for (let i = 0; i < idx.length; i++) if (idx[i] !== 0) out.set([...pal[idx[i]!]!, 255], i * 4);
    return out;
  };
  const all = rgbaOf(Uint8Array.from({ length: 256 }, (_, i) => i));

  it('밝히기 `0x432970`·어둡게 `0x432a30`: n 0~15 전부', () => {
    const n = [...Array(16).keys()];
    expect(sha(n.map((k) => brightenRgba(all, k, pal)))).toBe('b77010de6f4ef026fc9d685e1ca7e496ec29170fa343a151b6ebb1fb09e444a5');
    expect(sha(n.map((k) => dimRgba(all, k, pal)))).toBe('da231f2becba61fd3ce1a68f75cd3483cc06d5a41417254023cfd49e2eaa516d');
  });

  it('회색 `0x432e2a`', () => {
    expect(sha([greyRgba(all, pal)])).toBe('6e37a693ea1b6384b83c428ed6026b234cb8e5d46fdb07f8f129e71e18a1874f');
  });

  it('퇴장 때 하얗게(`0x443fd1`): 같은 그림에 i/2 + 1 을 16번 거듭', () => {
    let cur = all;
    const parts = Array.from({ length: 16 }, (_, i) => (cur = brightenRgba(cur, (i >> 1) + 1, pal)));
    expect(sha(parts)).toBe('3f65bbe9baa4462776c916d4f20ddfe5565566044cbea1ffedfaf1bdab0b9d2b');
  });

  it('배경으로 사라지기 `0x43230a(b2 0~16, b3 0)`·고른 출진 장수(b2 11, b3 6)', () => {
    const back = Uint8Array.from({ length: 256 }, (_, i) => (i * 37 + 5) & 255 || 1);
    const step = (b2: number, b3: number): Uint8Array => {
      const enc = encodeBlend(all, b2, b3);
      return rgbaOf(back.map((b, i) => mixFxPixel(enc.subarray(i * 4, i * 4 + 4), b, p4, cube)));
    };
    const parts = [...Array(17).keys()].map((k) => step(k, 0));
    expect(sha([...parts, step(11, 6)])).toBe('ef7db3f4e60c367807df1805300033e41cb2e7f7ba35ee2d773adae17292a3f2');
  });

  it('팔레트마다 표를 한 번만 만든다', () => {
    expect(screenColors(pal)).toBe(screenColors(pal));
  });

  it('화면 페이드(`0x4207e1`·`0x4209b5`): 4비트 성분 × 단계 / 10 을 버림', () => {
    expect([10, 9, 5, 1, 0].map((s) => fadeLevel(0xf0, s))).toEqual([0xf0, 0xd0, 0x70, 0x10, 0]);
    expect(fadeLevel(0x90, 1)).toBe(0);
  });
});

describe('한 색으로 물들이기 `0x432c5a`', () => {
  const pal: RGB[] = Array.from({ length: 256 }, (_, i) => [(i * 7) & 255, (i * 29) & 255, (i * 53) & 255] as unknown as RGB);
  const { p4: t4, cube: c4 } = screenColors(pal);
  /** 4비트 (B, R, G) 에 가장 가까운 팔레트 색. */
  const near = (b: number, r: number, g: number): number[] => [...(pal[c4[(b << 8) | (r << 4) | g]!] as unknown as number[]), 255];
  it('성분 = 점의 4비트 합 × 색 ÷ (기준 색의 4비트 합 × 16), 15 에서 멈추고 투명한 점은 비운다', () => {
    const base = Array.from({ length: 256 }, (_, i) => i).find((i) => t4[i * 3]! + t4[i * 3 + 1]! + t4[i * 3 + 2]! === 20)!;
    const px = (v: number, a = 255): number[] => [v, v, v, a];
    // 합 30·12·45·24, 기준 합 20, 색 (R 0, G 0x70, B 0xF0) → B = 합×240/320, G = 합×112/320 반올림.
    const out = dyeRgba(Uint8Array.from([...px(0xa0), ...px(0x40), ...px(0xf0), ...px(0x80, 0)]), 0, 0x70, 0xf0, base, pal);
    expect([...out]).toEqual([...near(15, 0, 11), ...near(9, 0, 4), ...near(15, 0, 15), 0, 0, 0, 0]);
  });
});
