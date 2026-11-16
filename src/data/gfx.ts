// 그래픽 추출. ekd5-tools/ekd5_gfx.py 포팅(ekd5-analysis.md 3.9).
// 팔레트: PMPALET.E5. 3바이트가 B,R,G 순서로 저장된다(0x409b8d 가 RGBQUAD 를 그렇게 채움).
import { load } from './ls12.js';
import gfxTablesJson from './gfx-tables.json';

const UNIQUE_GFX: Record<number, number[]> = Object.fromEntries(
  Object.entries(gfxTablesJson.UNIQUE_GFX as Record<string, number[]>).map(([k, v]) => [Number(k), v]),
);
export const CLASS_GFX: number[] = gfxTablesJson.CLASS_GFX;

export type RGB = [number, number, number];

const FACE_W = 64;
const FACE_H = 80;
const MOV_W = 48;
const MOV_H = 48;
const MOV_FRAMES = 11;
const ATK_W = 64;
const ATK_H = 64;
const ATK_FRAMES = 12;
const SPC_W = 48;
const SPC_H = 48;
const SPC_FRAMES = 5;
const MMAP_W = 640;
const MMAP_H = 400;

/** PMPALET.E5 원본 바이트 + 인덱스를 받아 256색 팔레트를 돌려준다(부족분은 검정으로 채움). */
export function palette(pmpaletE5: Uint8Array, idx: number): RGB[] {
  const p = load(pmpaletE5)[idx]!;
  const n = Math.floor(p.length / 3);
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) out.push([p[i * 3 + 1]!, p[i * 3 + 2]!, p[i * 3]!]);
  while (out.length < 256) out.push([0, 0, 0]);
  return out;
}

/** FACE.E5 원본 바이트에서 idx 번째 64×80 인덱스 이미지를 꺼낸다. */
export function decodeFace(faceE5: Uint8Array, idx: number): Uint8Array {
  return load(faceE5)[idx]!.subarray(0, FACE_W * FACE_H);
}

export type SpriteKind = 'MOV' | 'ATK' | 'SPC';
const SPRITE_DIMS: Record<SpriteKind, { w: number; h: number; frames: number }> = {
  MOV: { w: MOV_W, h: MOV_H, frames: MOV_FRAMES },
  ATK: { w: ATK_W, h: ATK_H, frames: ATK_FRAMES },
  SPC: { w: SPC_W, h: SPC_H, frames: SPC_FRAMES },
};

/** UNIT_MOV/ATK/SPC.E5 원본 바이트에서 세트 setIdx, 프레임 frameIdx 의 인덱스 이미지를 꺼낸다. */
export function unitFrame(kind: SpriteKind, unitE5: Uint8Array, setIdx: number, frameIdx: number): Uint8Array {
  const { w, h } = SPRITE_DIMS[kind];
  const set = load(unitE5)[setIdx]!;
  return set.subarray(frameIdx * w * h, (frameIdx + 1) * w * h);
}

/** MMAP.E5 원본 바이트에서 entryIdx 번째 640×400 배경 인덱스 이미지를 꺼낸다. */
export function decodeMmap(mmapE5: Uint8Array, entryIdx: number): Uint8Array {
  return load(mmapE5)[entryIdx]!.subarray(0, MMAP_W * MMAP_H);
}

/** FACE.E5 번호(0x407997 Person_GetFaceIndex). 조조(pid=0)는 0~7, 그 외는 마스터 0x0D~0x0E + 7. */
export function faceIndex(pid: number, personsBlock: Uint8Array): number {
  if (pid === 0) return 0;
  const base = personsBlock[pid * 32 + 0x0d]! | (personsBlock[pid * 32 + 0x0e]! << 8);
  return base + 7;
}

/** 0x406ce7: 전용 그래픽 번호가 있으면 그것(병과 단계 0/1/2), 없으면 병과 기본값. */
export function unitGfx(pid: number, cls: number): number {
  const u = UNIQUE_GFX[pid];
  if (u) {
    const g = u[cls < 39 ? cls % 3 : 0];
    if (g !== undefined) return g;
  }
  return cls < 53 ? CLASS_GFX[cls]! : 0x45;
}

/** 0x441da9: g<0x22 면 일반 병과 스프라이트(진영 0~2 색), 아니면 전용 세트 g+0x44. */
export function spriteSet(g: number, side = 0): number {
  return g < 0x22 ? g * 3 + Math.min(side, 2) : g + 0x44;
}

/** 인덱스 이미지 → RGBA. transparentIndex 와 같은 픽셀은 alpha 0. */
export function toRGBA(indexed: Uint8Array, pal: RGB[], transparentIndex?: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(indexed.length * 4);
  for (let i = 0; i < indexed.length; i++) {
    const c = indexed[i]!;
    const [r, g, b] = pal[c]!;
    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;
    out[i * 4 + 3] = transparentIndex !== undefined && c === transparentIndex ? 0 : 255;
  }
  return out;
}
