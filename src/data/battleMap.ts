// 전투 맵 데이터 로더: HEXZMAP.E5(지형 격자) / HMxx.E5(배경 타일) / SPALET.E5(전투 팔레트) / SMLMAP.E5(미니맵).
// 포맷은 ekd5-battle-notes-map.md 0.1. 격자는 정사각(48×48 px 칸), 이웃은 상하좌우 4방향.
// 조립 힌트: 전투 화면은 loadHexzmap()[k] 로 w·h·지형을 얻고, 같은 k 의 HM 파일(hmFileName(k))을
// getTile()/expandBattleMap() 으로, 팔레트는 loadSpalet()[k], 미니맵은 loadSmlmap(..)[k] 로 꺼낸다.
import type { RGB } from './gfx.js';
import { load } from './ls12.js';

/** 전투 수(S_00~S_57). HEXZMAP/SPALET/SMLMAP 엔트리 수와 같다. */
export const BATTLE_COUNT = 58;
/** 배경 타일(=칸) 한 변 픽셀 수. */
export const TILE_PX = 48;
/** 타일 하나의 바이트 수(48×48 8bpp). */
export const TILE_BYTES = TILE_PX * TILE_PX;
/** 미니맵에서 칸 하나의 픽셀 수(배경의 1/8). */
export const SML_PX = 6;

/** 지형 30종. 인덱스 = HEXZMAP 지형 값 = 이동 테이블(MoveRow.terrainEffect/moveCost) 열 번호. */
export const TERRAIN_NAMES: readonly string[] = [
  '평지', '초원', '숲', '황무지', '산지', '바위산', '벼랑', '설원', '다리', '여울',
  '습지', '연못', '강', '대하', '울타리', '성벽', '성내', '성문', '성', '관문',
  '요새', '마을', '병영', '가옥', '보물고', '도랑', '불', '배', '제단', '지중',
];

/** 전투 하나의 지형 격자. terrain[y*w + x] = 지형 값(0~29). */
export interface BattleGrid {
  w: number;
  h: number;
  terrain: Uint8Array;
}

/** 엔트리 하나(`u8 W16, u8 H16, u8 지형[w*h]`)를 해석한다. W16·H16 은 16px 단위라 /3 이 칸 수. */
export function parseHexzmapEntry(e: Uint8Array): BattleGrid {
  const w = Math.floor(e[0]! / 3);
  const h = Math.floor(e[1]! / 3);
  if (e.length - 2 < w * h) throw new Error(`HEXZMAP 엔트리 크기 부족: ${e.length - 2} < ${w}×${h}`);
  return { w, h, terrain: e.subarray(2, 2 + w * h) };
}

/** HEXZMAP.E5 원본 바이트 → 전투 58개의 지형 격자. */
export function loadHexzmap(data: Uint8Array): BattleGrid[] {
  return load(data).map(parseHexzmapEntry);
}

/** 전투 번호 k 의 배경 파일 이름(`HM00.E5` 형식, Ls12 아님·무압축). */
export function hmFileName(k: number): string {
  return `HM${String(k).padStart(2, '0')}.E5`;
}

/** HM 파일에서 칸 (tx, ty)의 48×48 8bpp 타일(행 우선)을 꺼낸다. 타일은 (ty*w+tx)*2304 부터 연속. */
export function getTile(hmData: Uint8Array, w: number, tx: number, ty: number): Uint8Array {
  const off = (ty * w + tx) * TILE_BYTES;
  if (tx < 0 || tx >= w || off + TILE_BYTES > hmData.length) {
    throw new Error(`HM 타일 범위 밖: (${tx}, ${ty}), w=${w}, 파일 ${hmData.length}B`);
  }
  return hmData.subarray(off, off + TILE_BYTES);
}

/** HM 파일 전체를 타일 배열 [ty][tx] 로 나눈다(복사 없이 subarray). */
export function loadBattleTiles(hmData: Uint8Array, w: number, h: number): Uint8Array[][] {
  const rows: Uint8Array[][] = [];
  for (let ty = 0; ty < h; ty++) {
    const row: Uint8Array[] = [];
    for (let tx = 0; tx < w; tx++) row.push(getTile(hmData, w, tx, ty));
    rows.push(row);
  }
  return rows;
}

/** HM 파일 전체를 (w*48)×(h*48) 선형 8bpp 이미지 하나로 펼친다. */
export function expandBattleMap(hmData: Uint8Array, w: number, h: number): Uint8Array {
  const pw = w * TILE_PX;
  const out = new Uint8Array(pw * h * TILE_PX);
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const tile = getTile(hmData, w, tx, ty);
      for (let y = 0; y < TILE_PX; y++) {
        const dst = (ty * TILE_PX + y) * pw + tx * TILE_PX;
        out.set(tile.subarray(y * TILE_PX, (y + 1) * TILE_PX), dst);
      }
    }
  }
  return out;
}

/** 팔레트 엔트리(738B=246색 또는 768B=256색, B,R,G 순서) → RGB 256색. gfx.ts palette() 와 같은 재배열. */
export function parsePaletteEntry(p: Uint8Array): RGB[] {
  const n = Math.min(256, Math.floor(p.length / 3));
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) out.push([p[i * 3 + 1]!, p[i * 3 + 2]!, p[i * 3]!]);
  // 추정: 원작은 246색 파일이면 나머지 10색을 이전 팔레트 그대로 둔다(노트 [추정]). 이전 상태가 없으니 검정으로 채운다.
  while (out.length < 256) out.push([0, 0, 0]);
  return out;
}

/** SPALET.E5 원본 바이트 → 전투 58개의 팔레트(각 256색). */
export function loadSpalet(data: Uint8Array): RGB[][] {
  return load(data).map(parsePaletteEntry);
}

/**
 * SMLMAP.E5 원본 바이트 → 전투별 미니맵(무압축 선형 8bpp, (w*6)×(h*6)).
 * grids 를 주면 각 엔트리 크기를 w*h*36 과 대조하고 정확히 그 길이로 자른다.
 */
export function loadSmlmap(data: Uint8Array, grids?: readonly { w: number; h: number }[]): Uint8Array[] {
  const es = load(data);
  if (!grids) return es;
  return es.map((e, k) => {
    const g = grids[k];
    if (!g) return e;
    const size = g.w * SML_PX * g.h * SML_PX;
    if (e.length < size) throw new Error(`SMLMAP[${k}] 크기 부족: ${e.length} < ${size}`);
    return e.subarray(0, size);
  });
}
