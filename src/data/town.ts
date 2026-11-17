// 마을 맵(R 장면) 렌더링에 필요한 유틸. ekd5-scene-notes.md 0·1·2절.
// 참고 재현: ekd5-out/scene-re/scene_render.py
import { load } from './ls12.js';

const BG_W = 640;
const BG_H = 400;
const TILE = 8;
const TILES_X = 80;
const TILES_Y = 50;
const TILE_COUNT = TILES_X * TILES_Y; // 4000

/** MMAP.E5[v+40](마을 배경)은 8x8 타일 4000장(80x50 순서)이다. 선형으로 읽으면 깨진다. */
export function decodeTownBg(mmapE5: Uint8Array, v: number): Uint8Array {
  const entry = load(mmapE5)[v + 40]!;
  const out = new Uint8Array(BG_W * BG_H);
  for (let k = 0; k < TILE_COUNT; k++) {
    const tx = (k % TILES_X) * TILE;
    const ty = Math.floor(k / TILES_X) * TILE;
    for (let yy = 0; yy < TILE; yy++) {
      for (let xx = 0; xx < TILE; xx++) {
        out[(ty + yy) * BG_W + (tx + xx)] = entry[k * 64 + yy * 8 + xx]!;
      }
    }
  }
  return out;
}

/** CG(MMAP[0..39])·중국 전도(MMAP[114])는 선형 640x400. */
export function decodeLinearBg(mmapE5: Uint8Array, entryIdx: number): Uint8Array {
  return load(mmapE5)[entryIdx]!.subarray(0, BG_W * BG_H);
}

export interface PmapGrid {
  w: number;
  h: number;
  z: number;
  /** (z*h+y)*w+x 인덱스 집합. true면 지나갈 수 없음. */
  blocked: Uint8Array;
}

function u16le(d: Uint8Array, p: number): number {
  return d[p]! | (d[p + 1]! << 8);
}

/** PMAP.E5[v] 파싱. 헤더 u16[8] = {맵번호, W, H, Z, 200, 100, 1, ?}, 칸 0xFFFF=통행 가능.
 * entry는 load()가 돌려주는 subarray라 byteOffset이 짝수가 아닐 수 있어 TypedArray 뷰 대신 수동으로 읽는다. */
export function parsePmap(pmapE5: Uint8Array, v: number): PmapGrid {
  const entry = load(pmapE5)[v]!;
  const w = u16le(entry, 2);
  const h = u16le(entry, 4);
  const z = u16le(entry, 6);
  const n = w * h * z;
  const blocked = new Uint8Array(n);
  for (let i = 0; i < n; i++) blocked[i] = u16le(entry, 16 + i * 2) === 0xffff ? 0 : 1;
  return { w, h, z, blocked };
}

export function isBlocked(grid: PmapGrid, x: number, y: number, z = 0): boolean {
  if (x < 0 || y < 0 || x >= grid.w || y >= grid.h) return true;
  const idx = (z * grid.h + y) * grid.w + x;
  return grid.blocked[idx] === 1;
}

/** Town_GridToScreen(0x429995) + 마을 진입 스크롤 고정(60, 25): 배경(640x400) 좌표. */
export function gridToBg(x: number, y: number, z = 0): [number, number] {
  return [8 * (x - y) + 312, 4 * (x + y) - 8 * z - 192];
}

/** 방향 0~3: 0=-y(우상) 1=+x(우하) 2=+y(좌하) 3=-x(좌상). */
export type Dir = 0 | 1 | 2 | 3;
const DIR_DELTA: Record<Dir, [number, number]> = { 0: [0, -1], 1: [1, 0], 2: [0, 1], 3: [-1, 0] };

/** 포즈 -> 프레임 번호 표(0x495c58). 0 = 걷기 순환, 1~17 = p+2 고정. */
export function poseFrames(pose: number): number[] {
  if (pose === 0) return [0, 1, 0, 2];
  if (pose >= 1 && pose <= 17) return [pose + 2];
  return [0];
}

/** PMAPOBJ.E5[2g]/[2g+1] 에서 48x64 프레임 하나를 꺼낸다. dir 1/3은 좌우 반전. */
export function personFrame(pmapobjE5: Uint8Array, g: number, dir: Dir, frame: number): Uint8Array {
  const entries = load(pmapobjE5);
  const entry = dir === 0 || dir === 3 ? entries[2 * g + 1]! : entries[2 * g]!;
  const FRAME_W = 48;
  const FRAME_H = 64;
  const raw = entry.subarray(frame * FRAME_W * FRAME_H, (frame + 1) * FRAME_W * FRAME_H);
  if (dir !== 1 && dir !== 3) return raw;
  const out = new Uint8Array(FRAME_W * FRAME_H);
  for (let r = 0; r < FRAME_H; r++) {
    for (let c = 0; c < FRAME_W; c++) out[r * FRAME_W + c] = raw[r * FRAME_W + (FRAME_W - 1 - c)]!;
  }
  return out;
}

export interface PathStep {
  x: number;
  y: number;
  dir: Dir;
}

/** 두 칸 사이의 단순 BFS 경로(격자 100x100 기준, 막힌 칸 회피). 시작 칸은 포함하지 않는다. */
export function buildPath(grid: PmapGrid, x0: number, y0: number, x1: number, y1: number): PathStep[] {
  if (x0 === x1 && y0 === y1) return [];
  const w = grid.w;
  const h = grid.h;
  const key = (x: number, y: number) => y * w + x;
  const visited = new Uint8Array(w * h);
  const prev = new Int32Array(w * h).fill(-1);
  const prevDir = new Int8Array(w * h).fill(-1);
  const queue: number[] = [key(x0, y0)];
  visited[key(x0, y0)] = 1;
  const dirs: Dir[] = [0, 1, 2, 3];
  let found = x0 === x1 && y0 === y1;
  let qi = 0;
  while (qi < queue.length && !found) {
    const cur = queue[qi++]!;
    const cx = cur % w;
    const cy = Math.floor(cur / w);
    for (const d of dirs) {
      const [dx, dy] = DIR_DELTA[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      const nk = key(nx, ny);
      if (visited[nk]) continue;
      if (isBlocked(grid, nx, ny) && !(nx === x1 && ny === y1)) continue;
      visited[nk] = 1;
      prev[nk] = cur;
      prevDir[nk] = d;
      queue.push(nk);
      if (nx === x1 && ny === y1) {
        found = true;
        break;
      }
    }
  }
  const targetKey = key(x1, y1);
  if (!visited[targetKey]) {
    // 경로가 없으면 직선으로 한 칸씩 이동(막힌 칸은 무시하고 그래도 진행 — 시나리오 좌표는 대부분 뚫려 있다)
    const steps: PathStep[] = [];
    let cx = x0;
    let cy = y0;
    while (cx !== x1 || cy !== y1) {
      let d: Dir = 0;
      if (cx < x1) d = 1;
      else if (cx > x1) d = 3;
      else if (cy < y1) d = 2;
      else if (cy > y1) d = 0;
      const [dx, dy] = DIR_DELTA[d];
      cx += dx;
      cy += dy;
      steps.push({ x: cx, y: cy, dir: d });
    }
    return steps;
  }
  const steps: PathStep[] = [];
  let k = targetKey;
  while (k !== key(x0, y0)) {
    const d = prevDir[k] as Dir;
    const x = k % w;
    const y = Math.floor(k / w);
    steps.push({ x, y, dir: d });
    k = prev[k]!;
  }
  steps.reverse();
  return steps;
}
