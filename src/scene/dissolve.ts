// 화면 팔레트 그림 한 장을 원작 셈으로 밝히거나 배경에 섞는 짧은 연출(`0x432970`·`0x43230a`). 단계마다 그림을 다시 만들어 갈아 끼운다.
import { BufferImageSource, type Sprite, Texture } from 'pixi.js';
import { brightenRgba, encodeBlend } from '../data/fxBlend.js';
import type { RGB } from '../data/gfx.js';
import { blendFilter, encodedTexture } from './fxBlendFilter.js';

/** 텍스처가 들고 있는 RGBA(BufferImageSource 한 장짜리). 다른 종류면 null. */
export function textureRgba(tex: Texture): Uint8Array | null {
  const r = tex.source.resource as unknown;
  const { width, height } = tex.source;
  return r instanceof Uint8Array && r.length >= width * height * 4 ? r : null;
}

export function rgbaTexture(resource: Uint8Array, width: number, height: number): Texture {
  return new Texture({ source: new BufferImageSource({ resource, width, height, scaleMode: 'nearest' }) });
}

/** 스며들며 나타나는 배경 비율(`0x4304f5`·`0x435175`): 15 → 1. 그 뒤 그림을 그대로 붙인다. */
export const APPEAR_LEVELS: readonly number[] = Array.from({ length: 15 }, (_, i) => 15 - i);
/** 배경으로 사라지는 배경 비율(`0x4440f3`·`0x41f140`·`0x43460e`·`0x4352d4`): 0 → 15. 그 뒤 지운다. */
export const VANISH_LEVELS: readonly number[] = Array.from({ length: 16 }, (_, i) => i);

/** sprite 를 levels(배경 비율 0~16)마다 배경과 섞어 tick 만큼씩 보인다. 끝나면 원래 그림으로 돌려놓는다. */
export async function dissolve(sprite: Sprite, pal: readonly RGB[], levels: readonly number[], tick: () => Promise<void>): Promise<void> {
  const base = sprite.texture;
  const rgba = textureRgba(base);
  const made: Texture[] = [];
  for (const k of levels) {
    if (rgba && !sprite.destroyed) {
      const t = encodedTexture(encodeBlend(rgba, k), base.source.width, base.source.height);
      made.push(t);
      sprite.texture = t;
      sprite.filters = [blendFilter(pal)];
    }
    await tick();
  }
  if (!sprite.destroyed) {
    sprite.filters = [];
    sprite.texture = base;
  }
  for (const t of made) t.destroy(true);
}

/**
 * sprite 의 그림을 단계마다 밝힌다. cumulative = 앞 단계 결과에 거듭 더함(원작이 같은 버퍼를 고쳐 쓰는 곳), 아니면 매번 원본에서.
 * 마지막 그림은 그대로 남기고, 만든 텍스처를 돌려준다(부른 쪽이 sprite 를 치운 뒤 destroy 한다).
 */
export async function whiten(sprite: Sprite, pal: readonly RGB[], levels: readonly number[], cumulative: boolean, tick: (i: number) => Promise<void>): Promise<Texture[]> {
  const { width, height } = sprite.texture.source;
  const base = textureRgba(sprite.texture);
  const made: Texture[] = [];
  let cur = base;
  for (const [i, n] of levels.entries()) {
    if (base && cur && !sprite.destroyed) {
      const next = brightenRgba(cumulative ? cur : base, n, pal);
      if (cumulative) cur = next;
      const t = rgbaTexture(next, width, height);
      made.push(t);
      sprite.texture = t;
    }
    await tick(i);
  }
  return made;
}
