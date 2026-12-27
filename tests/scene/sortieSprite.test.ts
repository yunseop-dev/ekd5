// 출진 창 유닛 그림(`0x45e119`·`0x45ee6d`).
import { BufferImageSource, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { dimForced, fadeSelected, sortieSprites } from '../../src/scene/town/sortieSprite.js';

describe('출진 창 유닛 그림', () => {
  it('강제 출진: 4비트 성분에서 6 을 뺀다(투명은 그대로)', () => {
    expect([...dimForced(new Uint8Array([240, 96, 32, 255, 9, 9, 9, 0]))]).toEqual([144, 0, 0, 255, 0, 0, 0, 0]);
  });
  it('고른 장수: 어두운 점일수록 바탕이 비치고 밝은 점은 남는다', () => {
    const [r, , , a, r2, , , a2, ...clear] = fadeSelected(new Uint8Array([240, 240, 240, 255, 0, 0, 0, 255, 1, 1, 1, 0]));
    expect([r, a]).toEqual([(240 * 185) >> 8, 255 - 114]);
    expect([r2, a2]).toEqual([0, 255 - 176]);
    expect(clear).toEqual([0, 0, 0, 0]);
  });
  it('강제 장수만 고르기 전 그림도 어둡게 바꾼다', () => {
    const tex = new Texture({ source: new BufferImageSource({ resource: new Uint8Array([200, 0, 0, 255]), width: 1, height: 1 }) });
    expect(sortieSprites(tex, false).plain).toBe(tex);
    const forced = sortieSprites(tex, true).plain.source.resource as Uint8Array;
    expect(forced[0]).toBe(104);
  });
});
