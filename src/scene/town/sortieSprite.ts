// 출진 창 유닛 그림의 어둡게·흐리게(EKD5.EXE `0x45e119`·`0x45ee6d`). 색은 4비트(0~15) 성분으로 계산하고 PMPALET 색으로 다시 맞추는데,
// 여기서는 8비트 색을 그대로 쓴다.
import { BufferImageSource, Texture } from 'pixi.js';

/** 강제 출진 장수(`0x45e277`~`0x45e29d` → `0x432a30(…, 6)`): 창을 열 때 그림 자체의 색 성분에서 6(4비트)을 뺀다 — 격자·출진장수 칸 모두 어둡다. */
export function dimForced(rgba: Uint8Array): Uint8Array {
  return rgba.map((v, i) => (i % 4 === 3 ? v : Math.max(0, v - (6 << 4))));
}

/**
 * 격자에서 고른 장수(`0x45efda` → `0x43230a(…, 0xb, 0, …, 6)`): 바탕에 녹아드는 흐린 모습. 밝기 m = 성분 평균(0~15),
 * 바탕 비율 a = 11·(256 − 6m)/16, 그림 비율 b = 256 − a·10/16, 결과 = (바탕·a + 그림·b)/256.
 * 돌려주는 값은 미리 곱한 알파: 색 = 그림·b/256, 알파 = 1 − a/256.
 */
export function fadeSelected(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const m = Math.floor((rgba[i]! + rgba[i + 1]! + rgba[i + 2]!) / 3 / 16);
    const a = (11 * (256 - 6 * m)) >> 4;
    const b = 256 - ((a * 10) >> 4);
    for (let k = 0; k < 3; k++) out[i + k] = (rgba[i + k]! * b) >> 8;
    out[i + 3] = 255 - a;
  }
  return out;
}

export interface SortieSprites {
  /** 격자에서 고르기 전·출진장수 칸의 그림. */
  plain: Texture;
  /** 격자에서 고른 뒤의 그림. */
  faded: Texture;
}

export function sortieSprites(tex: Texture, forced: boolean): SortieSprites {
  const src = tex.source.resource as Uint8Array | undefined;
  const { width, height } = tex.source;
  if (!src || src.length < width * height * 4) return { plain: tex, faded: tex };
  const make = (resource: Uint8Array, premultiplied: boolean): Texture =>
    new Texture({
      source: new BufferImageSource({ resource, width, height, scaleMode: 'nearest', ...(premultiplied ? { alphaMode: 'premultiplied-alpha' as const } : {}) }),
    });
  const base = forced ? dimForced(new Uint8Array(src)) : new Uint8Array(src);
  return { plain: forced ? make(base, false) : tex, faded: make(fadeSelected(base), true) };
}
