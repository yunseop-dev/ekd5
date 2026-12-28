// 출진 창 유닛 그림(`0x45e119`·`0x45ee6d`). 셈 자체는 tests/data/fxBlend.test.ts 가 원작 기계어 결과와 대조한다.
import { BufferImageSource, Sprite, Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { encodeBlend } from '../../src/data/fxBlend.js';
import type { RGB } from '../../src/data/gfx.js';
import { showSortieSprite, sortieSprites } from '../../src/scene/town/sortieSprite.js';

const pal: RGB[] = Array.from({ length: 256 }, () => [0, 0, 0]);
pal[20] = [0xc0, 0, 0];
pal[21] = [0x60, 0, 0];
const texture = (px: number[]): Texture => new Texture({ source: new BufferImageSource({ resource: new Uint8Array(px), width: px.length / 4, height: 1 }) });

describe('출진 창 유닛 그림', () => {
  const tex = texture([0xc0, 0, 0, 255, 9, 9, 9, 0]);

  it('강제 장수만 고르기 전 그림도 6 만큼 어둡다(투명은 그대로)', () => {
    expect(sortieSprites(tex, false, pal).plain).toBe(tex);
    expect([...(sortieSprites(tex, true, pal).plain.source.resource as Uint8Array)]).toEqual([0x60, 0, 0, 255, 0, 0, 0, 0]);
  });

  it('고른 장수는 b2 11·b3 6 으로 배경과 섞는 그림이고, 풀면 원래 그림으로 돌아간다', () => {
    const s = sortieSprites(tex, false, pal);
    expect(s.faded!.source.resource).toEqual(encodeBlend(tex.source.resource as Uint8Array, 11, 6));
    const sp = new Sprite();
    showSortieSprite(sp, s, false);
    expect(sp.texture).toBe(tex);
    expect(sp.filters ?? []).toHaveLength(0);
  });
});
