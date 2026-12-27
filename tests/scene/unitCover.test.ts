// 지형에 가린 유닛 그림·나룻배(`0x45335c`).
import { describe, expect, it } from 'vitest';
import { boatMark, coverMark, coverRgba } from '../../src/scene/unitCover.js';

describe('지형 가림(0x45335c)', () => {
  it('가리는 지형은 숲·초원·설원·여울·습지·대하뿐', () => {
    const covered = Array.from({ length: 30 }, (_, t) => t).filter((t) => coverMark(t, 48, 2, 0));
    expect(covered).toEqual([1, 2, 7, 9, 10, 13]);
    expect(coverMark(null, 48, 2, 0)).toBeNull();
    expect(coverMark(9, 64, 0, 1)).toEqual({ offset: 0x4bc0, flip: false });
  });
  it('대하는 방향·틱 홀짝마다 다른 그림, 오른쪽은 왼쪽 그림의 반전', () => {
    expect(coverMark(13, 48, 0, 0)).toEqual({ offset: 0x109c0, flip: false });
    expect(coverMark(13, 48, 0, 1)).toEqual({ offset: 0x109c0 + 48 * 48, flip: false });
    expect(coverMark(13, 64, 1, 3)).toEqual({ offset: 0x16dc0 + 64 * 64, flip: true });
  });
  it('나룻배는 대하에서만', () => {
    expect([0, 1, 2, 3].map((d) => boatMark(13, d as 0 | 1 | 2 | 3, 0))).toEqual([
      { offset: 0xd3c0, flip: false },
      { offset: 0xe5c0, flip: true },
      { offset: 0xc1c0, flip: false },
      { offset: 0xe5c0, flip: false },
    ]);
    expect(boatMark(13, 2, 1)!.offset).toBe(0xc1c0 + 0x900);
    expect(boatMark(9, 2, 0)).toBeNull();
  });
  it('0 아닌 화소 자리만 투명하게, 뒤집힌 그림은 가림도 뒤집어 댄다', () => {
    const img = new Uint8Array(2 * 2 * 4).fill(255);
    const alpha = (m: boolean): number[] => {
      const o = coverRgba(img, new Uint8Array([7, 0, 0, 0]), 2, m);
      return [3, 7, 11, 15].map((i) => o[i]!);
    };
    expect(alpha(false)).toEqual([0, 255, 255, 255]);
    expect(alpha(true)).toEqual([255, 0, 255, 255]);
    expect(img.every((v) => v === 255)).toBe(true);
  });
});
