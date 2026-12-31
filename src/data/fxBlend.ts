// 효과 그림의 혼합(EKD5.EXE). 화면은 256색이고 셈은 모두 4비트(0~15) 색 성분으로 한다.
// - 팔레트 `0x4a1ee8`: PMPALET 바이트(B, R, G)를 `shr 4` 한 값(`0x420754`). 화면 팔레트는 이 값 `shl 4`(`0x409c91`).
// - 색 큐브 `0x4bc2a0`(4096칸, `0x432276`): 4비트 B·R·G 색마다 가장 가까운 팔레트 번호(`0x4320c0`).
// - 투명 단계 혼합 `0x43230a`, 마스크 혼합 `0x432678`. 결과는 언제나 큐브를 거친 팔레트 번호다.
// - 한 단계 그리기 `0x4025df`(소환 `0x403015`): 방식 1 → `0x432678`, 방식 0 이고 b2·팔레트가 모두 없으면 그대로 붙이기(`0x480345`), 아니면 `0x43230a`.
// 값은 실행 파일의 두 함수를 그대로 돌린 결과와 대조한다(tests/data/fxBlend.test.ts).
import type { FxAnim, FxStep } from './meff.js';
import type { RGB } from './gfx.js';

/** 팔레트 → 4비트 성분 256 × (B, R, G). */
export function palette4(pal: readonly RGB[]): Uint8Array {
  const out = new Uint8Array(768);
  for (let i = 0; i < 256; i++) {
    const c = pal[i] ?? [0, 0, 0];
    out[i * 3] = c[2] >> 4;
    out[i * 3 + 1] = c[0] >> 4;
    out[i * 3 + 2] = c[1] >> 4;
  }
  return out;
}

/** 가장 큰 성분의 자리(같으면 앞, 모두 0 이면 0). */
function dominant(a: number, b: number, c: number): number {
  if (b > a) return c > b ? 2 : 1;
  return c > a ? 2 : 0;
}

/**
 * 색 큐브(`0x432276` → `0x4320c0`). 후보는 10~245 번, 가장 큰 성분의 자리가 같아야 하고, 성분 차의 최댓값과 합이 **둘 다** 지금까지보다
 * 크지 않으면 바꾼다(같으면 뒤 번호). 후보가 없으면 0.
 */
export function colorCube(p4: Uint8Array): Uint8Array {
  const cube = new Uint8Array(4096);
  const dom = Array.from({ length: 256 }, (_, i) => dominant(p4[i * 3]!, p4[i * 3 + 1]!, p4[i * 3 + 2]!));
  for (let n = 0; n < 4096; n++) {
    const c0 = n >> 8;
    const c1 = (n >> 4) & 15;
    const c2 = n & 15;
    const d = dominant(c0, c1, c2);
    let bestMax = 0xffff;
    let bestSum = 0xffff;
    let best = 0;
    for (let i = 10; i <= 245; i++) {
      if (dom[i] !== d) continue;
      const e0 = Math.abs(c0 - p4[i * 3]!);
      const e1 = Math.abs(c1 - p4[i * 3 + 1]!);
      const e2 = Math.abs(c2 - p4[i * 3 + 2]!);
      const max = Math.max(e0, e1, e2);
      const sum = e0 + e1 + e2;
      if (max > bestMax || sum > bestSum) continue;
      best = i;
      bestMax = max;
      bestSum = sum;
    }
    cube[n] = best;
  }
  return cube;
}

/** 배경·그림의 비율(/256). 둘을 더하면 256 을 넘을 수 있다(밝은 점이 더해진다). null = 배경 그대로, bg 0 = 그림 색 그대로. */
export interface FxWeights {
  bg: number;
  src: number;
}

/** 점 하나의 비율. lum = 그림 색 성분 합 / 3(버림), mask = 방식 1 의 마스크 값. 그림 번호 0 은 부르기 전에 걸러 낸다. */
export function fxWeights(st: Pick<FxStep, 'mode' | 'b2' | 'b3'>, lum: number, mask: number): FxWeights | null {
  let w: number;
  if (st.mode !== 0) {
    if (mask === 0 && st.b3 === 0) return null;
    w = ((256 - mask) * (256 - lum * st.b3)) >> 8;
    if (mask === 255) w = 0;
  } else {
    if (st.b2 === 0) return { bg: 0, src: 256 };
    if (st.b2 === 16 && st.b3 === 0) return null;
    w = (st.b2 * (256 - lum * st.b3)) >> 4;
  }
  return { bg: w, src: 256 - ((w * (16 - st.b3)) >> 4) };
}

/** 부호화한 점의 종류(G 바이트 아래 4비트). */
export const FX_CLEAR = 0;
export const FX_SOLID = 1;
export const FX_MIX = 2;

/** 이 단계가 혼합 없이 그림을 그대로 붙이는가(`0x402714`). */
export function fxIsPlainCopy(anim: FxAnim, st: FxStep): boolean {
  return st.mode === 0 && st.b2 === 0 && st.palette >= anim.palettes.length;
}

/**
 * 한 단계 그림을 셰이더(scene/fxBlendFilter.ts)가 읽는 RGBA 로 바꾼다: R = c0<<4|c1, G = c2<<4|종류, B = 배경 비율 − 1, A = 그림 비율 − 1.
 * c0~c2 는 그림 색의 4비트 B·R·G. 섞는 점은 두 비율이 늘 1~256 이라 1 을 빼면 한 바이트에 들어간다.
 */
export function encodeFxStep(anim: FxAnim, st: FxStep, p4: Uint8Array): Uint8Array {
  const frame = anim.frames[st.frame]!;
  const own = anim.palettes[st.palette];
  const pal = own ?? p4;
  const mask = st.mode !== 0 ? anim.masks[st.b2] : undefined;
  const out = new Uint8Array(frame.length * 4);
  for (let i = 0; i < frame.length; i++) {
    const c = frame[i]! * 3;
    if (c === 0) continue;
    const c0 = pal[c]!;
    const c1 = pal[c + 1]!;
    const c2 = pal[c + 2]!;
    const w = fxWeights(st, Math.trunc((c0 + c1 + c2) / 3), mask?.[i] ?? 0);
    if (!w) continue;
    out[i * 4] = (c0 << 4) | c1;
    out[i * 4 + 1] = (c2 << 4) | (w.bg === 0 ? FX_SOLID : FX_MIX);
    out[i * 4 + 2] = w.bg === 0 ? 0 : w.bg - 1;
    out[i * 4 + 3] = w.src - 1;
  }
  return out;
}

/** 부호화한 점 하나를 배경(팔레트 번호) 위에 그린 결과 번호. 셰이더와 같은 식. */
export function mixFxPixel(enc: ArrayLike<number>, bgIndex: number, p4: Uint8Array, cube: Uint8Array): number {
  const kind = enc[1]! & 15;
  if (kind === FX_CLEAR) return bgIndex;
  const src = [enc[0]! >> 4, enc[0]! & 15, enc[1]! >> 4];
  if (kind === FX_SOLID) return cube[(src[0]! << 8) | (src[1]! << 4) | src[2]!]!;
  let n = 0;
  for (let k = 0; k < 3; k++) n = (n << 4) | Math.min(15, (p4[bgIndex * 3 + k]! * (enc[2]! + 1) + src[k]! * (enc[3]! + 1)) >> 8);
  return cube[n]!;
}

// ---- 화면 팔레트 색으로 된 RGBA 그림에 거는 셈(유닛·얼굴·아이콘). 0 번(알파 0)은 건너뛰고, 결과가 0 번이면 투명하다. ----

/** 화면 팔레트 하나의 셈 표. */
export interface ScreenColors {
  pal: readonly RGB[];
  p4: Uint8Array;
  cube: Uint8Array;
}

const colorTables = new WeakMap<readonly RGB[], ScreenColors>();

/** 팔레트의 4비트 표와 색 큐브(팔레트 배열마다 한 번만 만든다). */
export function screenColors(pal: readonly RGB[]): ScreenColors {
  let t = colorTables.get(pal);
  if (!t) {
    const p4 = palette4(pal);
    colorTables.set(pal, (t = { pal, p4, cube: colorCube(p4) }));
  }
  return t;
}

/** 점마다 4비트 (B, R, G) 를 바꿔 큐브로 팔레트 색에 맞춘 새 그림. */
function mapColors(rgba: Uint8Array, pal: readonly RGB[], f: (c: number, sum: number, k: 0 | 1 | 2) => number): Uint8Array {
  const { cube } = screenColors(pal);
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const b = rgba[i + 2]! >> 4;
    const r = rgba[i]! >> 4;
    const g = rgba[i + 1]! >> 4;
    const sum = b + r + g;
    const at = cube[(f(b, sum, 0) << 8) | (f(r, sum, 1) << 4) | f(g, sum, 2)]!;
    if (at === 0) continue;
    const c = pal[at]!;
    out[i] = c[0];
    out[i + 1] = c[1];
    out[i + 2] = c[2];
    out[i + 3] = 255;
  }
  return out;
}

/** 밝히기 `0x432970`: 성분마다 +n(15 에서 멈춤). */
export const brightenRgba = (rgba: Uint8Array, n: number, pal: readonly RGB[]): Uint8Array => mapColors(rgba, pal, (c) => Math.min(15, c + n));

/** 어둡게 `0x432a30`: 성분마다 −n(0 에서 멈춤). */
export const dimRgba = (rgba: Uint8Array, n: number, pal: readonly RGB[]): Uint8Array => mapColors(rgba, pal, (c) => Math.max(0, c - n));

/** 색조 `0x432aee(빨강, 초록, 파랑)`: 인자 v > 7 이면 +(2v − 14), 0 이면 −15, 그 밖은 −(7 − v)·2. */
export function tintRgba(rgba: Uint8Array, r: number, g: number, b: number, pal: readonly RGB[]): Uint8Array {
  const add = [b, r, g].map((v) => (v > 7 ? 2 * v - 14 : v === 0 ? -15 : -(7 - v) * 2));
  return mapColors(rgba, pal, (c, _, k) => Math.max(0, Math.min(15, c + add[k]!)));
}

/**
 * 한 색으로 물들이기 `0x432c5a(빨강, 초록, 파랑, 기준 번호)`: 점마다 성분 = 점의 4비트 합 × 색(8비트) ÷ (기준 색의 4비트 합 × 16) 을 반올림
 * (MulDiv)하고 15 에서 멈춘다. 기준 색보다 밝은 점일수록 더 밝아진다.
 */
export function dyeRgba(rgba: Uint8Array, r: number, g: number, b: number, base: number, pal: readonly RGB[]): Uint8Array {
  const { p4 } = screenColors(pal);
  const color = [b, r, g];
  const div = (p4[base * 3]! + p4[base * 3 + 1]! + p4[base * 3 + 2]!) << 4 || 1;
  return mapColors(rgba, pal, (_, sum, k) => Math.min(15, Math.floor((sum * color[k]!) / div + 0.5)));
}

/** 회색 `0x432e2a`: 세 성분을 모두 합 / 3(버림)으로. */
export const greyRgba = (rgba: Uint8Array, pal: readonly RGB[]): Uint8Array => mapColors(rgba, pal, (_, sum) => Math.trunc(sum / 3));

/** 화면 팔레트 그림을 `0x43230a(b2, b3)` 로 섞는 부호화 그림(encodeFxStep 과 같은 형식). b2 = 배경 비율(0 그림만 ~ 16 배경만). */
export function encodeBlend(rgba: Uint8Array, b2: number, b3 = 0): Uint8Array {
  const out = new Uint8Array(rgba.length);
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const c0 = rgba[i + 2]! >> 4;
    const c1 = rgba[i]! >> 4;
    const c2 = rgba[i + 1]! >> 4;
    const w = fxWeights({ mode: 0, b2, b3 }, Math.trunc((c0 + c1 + c2) / 3), 0);
    if (!w) continue;
    out[i] = (c0 << 4) | c1;
    out[i + 1] = (c2 << 4) | (w.bg === 0 ? FX_SOLID : FX_MIX);
    out[i + 2] = w.bg === 0 ? 0 : w.bg - 1;
    out[i + 3] = w.src - 1;
  }
  return out;
}

/** 화면 전체 페이드의 단계 수(10 = 그대로, 0 = 검정). */
export const FADE_FULL = 10;

/** 페이드 한 단계의 화면 성분(`0x4207e1`·`0x4209b5`): 4비트 성분 × 단계 × 10 / 100 을 버림하고 `<< 4`. */
export const fadeLevel = (v: number, step: number): number => Math.trunc(((v >> 4) * step * 10) / 100) << 4;
