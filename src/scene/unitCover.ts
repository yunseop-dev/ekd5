// 지형이 유닛의 아랫부분을 가리는 그림과 나룻배(EKD5.EXE `0x45335c` — 맵 위 유닛 그림을 찍는 공용 함수).
// 대기·걷기(`0x444170`)·공격·맞기(`0x403eef`·`0x404849`)·책략·도구·연출(`0x459408`)·등장·퇴장(`0x443b0b`)이 모두 이 함수로 찍으므로
// 어느 모습이든 똑같이 적용된다. 병종 예외는 없다(지형 번호만 본다).
//  - 지형 = 유닛 칸(+6)의 지형 격자 값(`0x437b31`). 걷는 동안 유닛 칸은 한 칸을 다 걸은 뒤에 바뀌므로 떠나는 칸의 지형이다.
//  - `0x432fb7(그림, 가림, w, h, 0)`: 가림 그림(MARK.E5)의 0 이 아닌 화소 자리에서 유닛 그림을 0(투명)으로 만든다.
//  - 대하(13)는 가림이 방향마다 다르고 전투 틱 B+5 의 홀짝으로 2장이 번갈며, 그 위에 48×48 나룻배 그림을 그림 가운데에 맞춰 덧그린다.
//    방향 표 `0x4538d3`(가림)·`0x4538e3`(배): 0 위, 2 아래, 3 왼쪽, 1 오른쪽 = 왼쪽 그림의 좌우 반전(`0x421403`).
//  - 상태 색(독·행동 끝 어둡게)은 이 함수 앞(`0x440c8f`)에서 유닛 그림에만 입히므로 배에는 물들지 않는다.
import { BufferImageSource, Texture } from 'pixi.js';
import type { Direction } from '../battle/types.js';

/** 지형 번호(HEXZMAP). */
const GREAT_RIVER = 13;

export interface CoverMark {
  /** MARK.E5 안 위치. */
  offset: number;
  flip: boolean;
}

/** 지형 → 가림 그림 [48×48, 64×64] 위치(`0x4533a8`~`0x4534ea`): 9 여울·10 습지, 2 숲, 1 초원, 7 설원. */
const STILL_COVER: Record<number, readonly [number, number]> = {
  1: [0x39c0, 0x6bc0],
  2: [0x30c0, 0x5bc0],
  7: [0x42c0, 0x7bc0],
  9: [0x27c0, 0x4bc0],
  10: [0x27c0, 0x4bc0],
};
/** 대하의 가림 그림 [48×48, 64×64], 배 그림 — 방향 그림 0 위 / 1 옆(왼쪽) / 2 아래. */
const RIVER_COVER = { up: [0x109c0, 0x14dc0], side: [0x11bc0, 0x16dc0], down: [0xf7c0, 0x12dc0] } as const;
const BOAT = { up: 0xd3c0, side: 0xe5c0, down: 0xc1c0 } as const;
const BOAT_BYTES = 48 * 48;

const facing = (dir: Direction): 'up' | 'side' | 'down' => (dir === 0 ? 'up' : dir === 2 ? 'down' : 'side');

/** 지형이 유닛 그림을 가리는 그림. 가리지 않는 지형이면 null. */
export function coverMark(terrain: number | null, size: 48 | 64, dir: Direction, tick: number): CoverMark | null {
  if (terrain === null) return null;
  const big = size === 64 ? 1 : 0;
  if (terrain === GREAT_RIVER) return { offset: RIVER_COVER[facing(dir)][big] + (tick & 1) * size * size, flip: dir === 1 };
  const at = STILL_COVER[terrain];
  return at ? { offset: at[big], flip: false } : null;
}

/** 유닛 위에 덧그리는 나룻배(대하만). */
export function boatMark(terrain: number | null, dir: Direction, tick: number): CoverMark | null {
  return terrain === GREAT_RIVER ? { offset: BOAT[facing(dir)] + (tick & 1) * BOAT_BYTES, flip: dir === 1 } : null;
}

/**
 * RGBA 그림에서 가림 자리를 투명하게 만든 새 그림. mirrored = 그림이 좌우로 뒤집혀 그려진다(가림은 화면 기준이므로 뒤집어 댄다).
 */
export function coverRgba(rgba: Uint8Array, mark: Uint8Array, size: number, mirrored: boolean): Uint8Array {
  const out = new Uint8Array(rgba);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) if (mark[y * size + (mirrored ? size - 1 - x : x)]) out[(y * size + x) * 4 + 3] = 0;
  return out;
}

/** 가린 유닛 그림의 텍스처 캐시. 원본 텍스처는 BufferImageSource(RGBA) 한 장짜리다. */
export class UnitCover {
  private readonly cache = new Map<Texture, Map<string, Texture>>();
  private readonly mark: () => Uint8Array | null;

  /** mark = MARK.E5 바이트(아직 못 읽었으면 null). */
  constructor(mark: () => Uint8Array | null) {
    this.mark = mark;
  }

  /** 원본 그림이 바뀌는 때(전투 시작의 팔레트 교체)에 부른다. */
  clear(): void {
    for (const m of this.cache.values()) for (const t of m.values()) t.destroy(true);
    this.cache.clear();
  }

  /** 지형에 가린 모습. flip = 이 텍스처를 좌우로 뒤집어 그린다. 가릴 것이 없으면 원본 그대로. */
  apply(tex: Texture, terrain: number | null, dir: Direction, tick: number, flip: boolean): Texture {
    const size = tex.source.width;
    if (size !== 48 && size !== 64) return tex;
    const c = coverMark(terrain, size, dir, tick);
    const m = this.mark();
    const rgba = tex.source.resource as Uint8Array | undefined;
    if (!c || !m || m.length < c.offset + size * size || !rgba || rgba.length < size * size * 4) return tex;
    const mirrored = c.flip !== flip;
    const key = `${c.offset}:${mirrored}`;
    let per = this.cache.get(tex);
    if (!per) this.cache.set(tex, (per = new Map()));
    let t = per.get(key);
    if (!t) {
      const resource = coverRgba(rgba, m.subarray(c.offset, c.offset + size * size), size, mirrored);
      t = new Texture({ source: new BufferImageSource({ resource, width: size, height: size, scaleMode: 'nearest' }) });
      per.set(key, t);
    }
    return t;
  }
}
