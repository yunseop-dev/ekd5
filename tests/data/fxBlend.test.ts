// 효과 혼합. 기댓값은 EKD5.EXE 의 `0x432276`(색 큐브)·`0x43230a`(투명 단계)·`0x432678`(마스크) 기계어를 x86 에뮬레이터에서
// 그대로 돌려 얻은 결과다. 입력은 모두 합성 값(게임 데이터 아님).
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { colorCube, encodeFxStep, fxIsPlainCopy, mixFxPixel, palette4 } from '../../src/data/fxBlend.js';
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
