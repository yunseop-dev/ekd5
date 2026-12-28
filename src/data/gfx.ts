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

/** 팔레트 엔트리(B, R, G 3바이트 × n) → 파일에 적힌 8비트 색 그대로(부족분은 검정). 화면에는 쓰지 않는다 — screenPalette. */
export function rawPalette(entry: Uint8Array): RGB[] {
  const n = Math.min(256, Math.floor(entry.length / 3));
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) out.push([entry[i * 3 + 1]!, entry[i * 3 + 2]!, entry[i * 3]!]);
  while (out.length < 256) out.push([0, 0, 0]);
  return out;
}

/** 원작 화면에 나가는 성분: 읽을 때 `>> 4`(`0x420754`), 화면 색 표에 넣을 때 `<< 4`(`0x480cce`, DIB 는 `0x409c91`). 흰색은 0xF0 이다. */
export const screenLevel = (v: number): number => v & 0xf0;

/** 팔레트 0x12 번(흰색)이 화면에 나가는 색. 원작이 번호로 찍는 흰 글자·선에 쓴다. */
export const SCREEN_WHITE = 0xf0f0f0;

/**
 * 팔레트 엔트리 → 원작 화면 색(성분마다 16단계). PMPALET·SPALET·LOGO_P 가 모두 같은 읽기 함수 `0x420600`(모드 0·1·2)을 거친다.
 * 0~9·246~255 번은 원작에서 Windows 고정 색이지만(`0x480c7e`~`0x480ca8` 가 10~245 로 자름) 그 번호를 그대로 찍는 그림이 없다.
 */
export function screenPalette(entry: Uint8Array): RGB[] {
  return rawPalette(entry).map(([r, g, b]) => [screenLevel(r), screenLevel(g), screenLevel(b)]);
}

/** PMPALET.E5 원본 바이트 + 인덱스를 받아 256색 화면 팔레트를 돌려준다. */
export function palette(pmpaletE5: Uint8Array, idx: number): RGB[] {
  return screenPalette(load(pmpaletE5)[idx]!);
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

const ITEM_ICON_W = 32;
const ITEM_ICON_H = 32;

/**
 * ITEM.E5 엔트리(이미 Ls12 unpack됨) 하나에서 32×32 인덱스 아이콘을 꺼낸다(Ls12 104엔트리×1024B =
 * 32×32×8bpp[확인, 크기 일치]). 팔레트는 PMPALET.E5 0번을 쓴다 — 얼굴·유닛 스프라이트와 같은 전역
 * 팔레트(`ekd5-analysis.md` 3.9 "0~173번은 맵 팔레트 114개에서 모두 같다")를 그대로 따른 것으로,
 * 아이콘 전용 팔레트 번호를 가리키는 별도 근거는 찾지 못했다[추정].
 */
export function decodeItemIconFromEntries(itemE5Entries: Uint8Array[], idx: number): Uint8Array {
  return itemE5Entries[idx]!.subarray(0, ITEM_ICON_W * ITEM_ICON_H);
}

export function decodeItemIcon(itemE5: Uint8Array, idx: number): Uint8Array {
  return decodeItemIconFromEntries(load(itemE5), idx);
}

/** FACE.E5 번호(0x407997 Person_GetFaceIndex). 조조(pid=0)는 0~7, 그 외는 마스터 0x0D~0x0E + 7.
 * 얼굴 변형(의상이 아니라 표정·상태)을 반영하지 않는 옛 버전 — VM에서는 faceIndexFor를 쓴다. */
export function faceIndex(pid: number, personsBlock: Uint8Array): number {
  if (pid === 0) return 0;
  const base = personsBlock[pid * 32 + 0x0d]! | (personsBlock[pid * 32 + 0x0e]! << 8);
  return base + 7;
}

/** 조조(0)의 FACE.E5 인덱스 — 나이 단계와 표정(하위 4비트)에 따른 8종. */
function caoCaoFaceIndex(nibble: number, ageStage: number): number {
  if (ageStage < 2) {
    if (nibble === 1) return 1;
    if (nibble === 2) return 2;
    if (nibble === 3) return 3;
    return 0;
  }
  if (nibble === 1) return 5;
  if (nibble === 2) return 6;
  if (nibble === 3) return 7;
  return 4;
}

/**
 * `0x407997 Person_GetFaceIndex` 재현.
 * - personId: 장수 ID. base: 마스터 0x0D~0x0E(faceBase, +7 전). FACE.E5 기본 번호 = base+7
 * - faceFlags: FACE_VARIANT_FLAGS(상태+0x11, op 0x20이 갱신). ageStage: 나이 단계(상태+6, op 0x67이 갱신)
 * - 조조(0): 하위 4비트 = **표정**(의상 아님). ageStage<2면 {1,2,3}→{1,2,3}·그 외 0, 아니면 {1,2,3}→{5,6,7}·그 외 4
 * - 하후돈(1): 하위 4비트==4 → 0xe0(붕대), 0x80 꺼짐 → 0xdf(두 눈), 켜짐 → 기본(base+7, 안대)
 * - 제갈양(0x23): 0x10 비트 → 0xd6(사악한 얼굴). 조비(8): 0x20 비트 → 0xe2. 조창(4): 0x40 비트 → 0xe3
 * - 그 밖에는 모두 base+7
 */
export function faceIndexFor(personId: number, base: number, faceFlags: number, ageStage: number): number {
  const nibble = faceFlags & 0x0f;
  if (personId === 0) return caoCaoFaceIndex(nibble, ageStage);
  if (personId === 1) {
    if (nibble === 4) return 0xe0;
    if ((faceFlags & 0x80) === 0) return 0xdf;
    return base + 7;
  }
  if (personId === 0x23 && (faceFlags & 0x10) !== 0) return 0xd6;
  if (personId === 8 && (faceFlags & 0x20) !== 0) return 0xe2;
  if (personId === 4 && (faceFlags & 0x40) !== 0) return 0xe3;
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
