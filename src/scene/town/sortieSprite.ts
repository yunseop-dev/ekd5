// 출진 창 유닛 그림의 어둡게·흐리게(EKD5.EXE `0x45e119`·`0x45ee6d`). 셈은 data/fxBlend.ts 의 원작 4비트 계산을 그대로 쓴다.
import type { Sprite, Texture } from 'pixi.js';
import { dimRgba, encodeBlend } from '../../data/fxBlend.js';
import type { RGB } from '../../data/gfx.js';
import { rgbaTexture, textureRgba } from '../dissolve.js';
import { blendFilter, encodedTexture } from '../fxBlendFilter.js';

/** 강제 출진 장수(`0x45e277`~`0x45e29d` → `0x432a30(…, 6)`): 창을 열 때 그림 자체를 6 만큼 어둡게 — 격자·출진장수 칸 모두 어둡다. */
const FORCED_DIM = 6;
/** 격자에서 고른 장수(`0x45efda` → `0x4328be(…, b2 0xb, 0, 0, b3 6)`): 바탕에 녹아드는 흐린 모습. */
const SELECTED_BLEND = { b2: 0xb, b3: 6 } as const;

export interface SortieSprites {
  /** 격자에서 고르기 전·출진장수 칸의 그림. */
  plain: Texture;
  /** 격자에서 고른 뒤의 부호화 그림. blendFilter(pal) 를 건 스프라이트로만 그린다. null = 그림 바이트를 읽을 수 없음. */
  faded: Texture | null;
  pal: readonly RGB[];
}

export function sortieSprites(tex: Texture, forced: boolean, pal: readonly RGB[]): SortieSprites {
  const src = textureRgba(tex);
  if (!src) return { plain: tex, faded: null, pal };
  const { width, height } = tex.source;
  const base = forced ? dimRgba(src, FORCED_DIM, pal) : src;
  return {
    plain: forced ? rgbaTexture(base, width, height) : tex,
    faded: encodedTexture(encodeBlend(base, SELECTED_BLEND.b2, SELECTED_BLEND.b3), width, height),
    pal,
  };
}

export function showSortieSprite(sp: Sprite, t: SortieSprites, selected: boolean): void {
  sp.texture = selected && t.faded ? t.faded : t.plain;
  sp.filters = selected && t.faded ? [blendFilter(t.pal)] : [];
}
