// 이미지 목록 마스크(`0x40a97a(0)`): ItemIcon.dll·CmdIcon.dll 은 8bpp 팔레트 번호 0 인 점이 투명이다.
// 예전 구현은 왼쪽 위 점 색을 투명색으로 써서, 검은 테두리가 모서리에 닿는 그림(돌보검 등 15개)에 자홍 바탕이 남았다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { extractBitmapResource, imageListMaskedRgba } from '../../src/data/peResources.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const read = (n: string): Uint8Array => new Uint8Array(readFileSync(`${DATA_DIR}/${n}`));

describe.skipIf(!hasDataDir)('ItemIcon.dll 마스크 = 팔레트 번호 0', () => {
  it('돌보검 작은·큰 그림: 번호 0(자홍 바탕)은 투명, 왼쪽 위 검은 테두리 점은 남는다', () => {
    const items = parseMaster(read('DATA.E5')).items;
    const item = items.find((i) => i.name === '돌보검');
    expect(item).toBeDefined();
    const dll = read('ITEMICON.DLL');
    for (const big of [0, 1]) {
      const bmp = extractBitmapResource(dll, 100 + item!.icon * 2 + big)!;
      expect(bmp.bitCount).toBe(8);
      const rgba = imageListMaskedRgba(bmp);
      let zero = 0;
      for (let i = 0; i < bmp.indices!.length; i++) {
        if (bmp.indices![i] === 0) {
          zero++;
          expect(rgba[i * 4 + 3]).toBe(0);
        } else expect(rgba[i * 4 + 3]).toBe(255);
      }
      expect(zero).toBeGreaterThan(0);
      if (bmp.indices![0] !== 0) expect(rgba[3]).toBe(255);
    }
  });
});
