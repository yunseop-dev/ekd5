// 이동 범위·경로(0x43a4a8 / 0x442309 / 0x439fce). 근거: ekd5-battle-notes-map.md 0.5.
// 조립 힌트: 화면 단계는 buildOccupancy(units) 로 점유 격자를 만들고, 선택 유닛마다
// moveRange(grid, occ, unit, effectiveMovePower(..), moveCostRow(moveTable, classId), opts) 를 불러
// result.reachable 로 파란 칸을 칠하고, 클릭한 칸으로 result.pathTo(x, y) 를 따라 걷게 한다.
import type { MoveRow } from '../data/master.js';
import { INVALID_FAMILY, familyOf } from './family.js';
import { type BattleUnit, DIR_OFFSETS, NO_UNIT, UnitStatus, isAllySide } from './types.js';

/** 통과 불가 비용. */
export const IMPASSABLE = 255;
const UNREACHED = 0xffff;

export interface MoveGrid {
  w: number;
  h: number;
  terrain: ArrayLike<number>; // [y*w+x] = 지형 0~29
}

/** 점유 격자: [y*w+x] = 유닛 슬롯, 빈 칸은 NO_UNIT(0xFF). */
export type Occupancy = Uint8Array;

/**
 * 유닛 배열 → 점유 격자. 맵 위(상태 2) 유닛만 넣는다.
 * 추정: 숨김(상태 1) 유닛은 맵에 없으므로 점유·ZOC 에서 뺀다. 원작 점유 배열(0x4b92b0+0xc80)에 숨김 유닛이
 * 들어 있는지는 미확인이고, 노트의 "도착 가능 = 빈 칸 또는 숨김 유닛 칸"은 그 경우를 위한 예외로 보인다.
 */
export function buildOccupancy(
  w: number,
  h: number,
  units: readonly Pick<BattleUnit, 'slot' | 'x' | 'y' | 'status'>[],
): Occupancy {
  const occ = new Uint8Array(w * h).fill(NO_UNIT);
  for (const u of units) {
    if (u.status !== UnitStatus.OnMap) continue;
    if (u.x < 0 || u.y < 0 || u.x >= w || u.y >= h) continue;
    occ[u.y * w + u.x] = u.slot;
  }
  return occ;
}

/** 병과의 지형별 이동 비용 행(길이 30). 계열 ≥ 27 이면 전부 불가(0x441930). */
export function moveCostRow(moveTable: readonly MoveRow[], classId: number): readonly number[] {
  const f = familyOf(classId);
  if (f >= INVALID_FAMILY || !moveTable[f]) return new Array<number>(30).fill(IMPASSABLE);
  return moveTable[f].moveCost;
}

export interface MoveOptions {
  /** 돌격 이동(장비 효과 0x21): ZOC 무시. 기본 꺼짐. */
  ignoreZoc?: boolean;
  /** 험로 이동(장비 효과 0x22): 통과 가능한 칸 비용을 1로. 기본 꺼짐. */
  roughTerrain?: boolean;
  /** 지형 비용 덮어쓰기 훅(phase 2 장비 효과용). 기본 비용(255 = 불가)을 받아 최종 비용을 돌려준다. */
  costOverride?: (terrain: number, baseCost: number) => number;
}

export interface Cell {
  x: number;
  y: number;
}

export interface MoveRangeResult {
  /** [y*w+x] = 출발점부터 비용, 도달 못 하면 0xFFFF. */
  dist: Uint16Array;
  /** 멈출 수 있는 칸(출발 칸 포함, 출발 칸이 먼저). */
  reachable: Cell[];
  canStop(x: number, y: number): boolean;
  /** 출발 칸 → (x, y) 칸 목록(양 끝 포함). 멈출 수 없는 칸이면 null. */
  pathTo(x: number, y: number): Cell[] | null;
}

/** ZOC(0x439ef9): 4방향 이웃 중 다른 그룹(슬롯 < 35 ↔ ≥ 35) 유닛이 있으면 참. */
export function inZoc(grid: MoveGrid, occ: Occupancy, x: number, y: number, slot: number): boolean {
  const ally = isAllySide(slot);
  for (const [dx, dy] of DIR_OFFSETS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= grid.w || ny >= grid.h) continue;
    const o = occ[ny * grid.w + nx]!;
    if (o !== NO_UNIT && isAllySide(o) !== ally) return true;
  }
  return false;
}

/**
 * 이동 범위(0x43a4a8). 비용 층별 확장(level = 0..이동력)으로 다익스트라와 같은 결과.
 * - ZOC 칸(출발 칸 제외)에 들어가면 거기서 더 확장하지 않는다(돌격 이동이면 무시). [확인 `0x43a7ec`~`0x43a816`]
 *   ZOC 는 그 칸의 4방향 이웃만 본다(`0x439ef9`) — 칸 위에 아군·우군이 서 있어도 적 옆이면 확장이 끊긴다(점유 검사 없음).
 *   그래서 적과 맞붙은 아군·우군을 "밟고 넘어가는" 이동은 원작에서도 안 된다(map 노트 10절, 사용자 보고 5번 검토).
 * - 다른 그룹 유닛 칸은 통과 불가, 같은 그룹(슬롯 < 35 = 아군·우군, `0x406a90`) 유닛 칸은 통과만 가능(멈출 수 없음). [확인 `0x43a927`~`0x43a957`]
 *   원작에는 "ZOC 플래그 0 + 유닛 +0xd & 0x80 이면 적 칸도 통과" 갈래가 있지만 AI 의 두 번째 시도(`0x43c9cc` 등)만 쓴다 — 미구현.
 */
export function moveRange(
  grid: MoveGrid,
  occ: Occupancy,
  unit: { slot: number; x: number; y: number },
  movePower: number,
  costs: ArrayLike<number>,
  opts: MoveOptions = {},
): MoveRangeResult {
  const { w, h } = grid;
  const n = w * h;
  const dist = new Uint16Array(n).fill(UNREACHED);
  const parent = new Int32Array(n).fill(-1);
  const ally = isAllySide(unit.slot);
  const start = unit.y * w + unit.x;

  const cost = (idx: number): number => {
    const t = grid.terrain[idx]!;
    let c = costs[t] ?? IMPASSABLE;
    if (opts.roughTerrain && c !== IMPASSABLE) c = 1;
    if (opts.costOverride) c = opts.costOverride(t, c);
    return c;
  };

  dist[start] = 0;
  for (let level = 0; level <= movePower; level++) {
    for (let c = 0; c < n; c++) {
      if (dist[c] !== level) continue;
      const cx = c % w;
      const cy = (c - cx) / w;
      if (c !== start && !opts.ignoreZoc && inZoc(grid, occ, cx, cy, unit.slot)) continue;
      for (const [dx, dy] of DIR_OFFSETS) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const ni = ny * w + nx;
        if (dist[ni] !== UNREACHED) continue;
        const k = cost(ni);
        if (k >= IMPASSABLE || level + k > movePower) continue;
        const o = occ[ni]!;
        if (o !== NO_UNIT && isAllySide(o) !== ally) continue;
        dist[ni] = level + k;
        parent[ni] = c;
      }
    }
  }

  // 도착 가능 = 도달했고 빈 칸(또는 자기 칸). 같은 그룹 유닛 칸은 지나가기만 한다.
  // 확인: `Move_CanStopAt 0x442309`(빈 칸 또는 숨김 유닛 칸) + 플레이어 명령 `0x43f7ca`(그 검사 + 비용 격자 도달).
  const stop = (i: number): boolean => dist[i] !== UNREACHED && (i === start || occ[i] === NO_UNIT);
  const reachable: Cell[] = [{ x: unit.x, y: unit.y }];
  for (let i = 0; i < n; i++) if (i !== start && stop(i)) reachable.push({ x: i % w, y: Math.floor(i / w) });

  const inside = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < w && y < h;
  return {
    dist,
    reachable,
    canStop: (x, y) => inside(x, y) && stop(y * w + x),
    pathTo: (x, y) => {
      if (!inside(x, y) || !stop(y * w + x)) return null;
      // 추정: 원작은 목표에서 dist 가 줄어드는 이웃을 거슬러 올라간다(동점 시 순서 미확인). 여기선 확장 때 기록한 부모를 따른다.
      const path: Cell[] = [];
      for (let i = y * w + x; i !== -1; i = parent[i]!) path.push({ x: i % w, y: Math.floor(i / w) });
      return path.reverse();
    },
  };
}
