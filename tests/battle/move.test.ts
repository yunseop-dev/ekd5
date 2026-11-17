import { describe, expect, it } from 'vitest';
import { buildOccupancy, IMPASSABLE, inZoc, moveCostRow, moveRange, type MoveGrid } from '../../src/battle/move.js';
import { NO_UNIT } from '../../src/battle/types.js';

// 합성 격자: 지형 0 = 비용 1, 1 = 비용 2, 2 = 불가
const COSTS = [1, 2, IMPASSABLE];

function grid(rows: string[]): MoveGrid {
  const h = rows.length;
  const w = rows[0]!.length;
  const terrain = new Uint8Array(w * h);
  rows.forEach((r, y) => [...r].forEach((ch, x) => (terrain[y * w + x] = Number(ch))));
  return { w, h, terrain };
}

function occWith(g: MoveGrid, units: [number, number, number][]): Uint8Array {
  const occ = new Uint8Array(g.w * g.h).fill(NO_UNIT);
  for (const [slot, x, y] of units) occ[y * g.w + x] = slot;
  return occ;
}

const open7 = grid(Array.from({ length: 7 }, () => '0000000'));

describe('moveRange', () => {
  it('평지만: 이동력 2 → 맨해튼 거리 2 마름모(13칸)', () => {
    const r = moveRange(open7, occWith(open7, []), { slot: 0, x: 3, y: 3 }, 2, COSTS);
    expect(r.reachable).toHaveLength(13);
    expect(r.reachable[0]).toEqual({ x: 3, y: 3 });
    expect(r.canStop(5, 3)).toBe(true);
    expect(r.canStop(5, 4)).toBe(false);
  });

  it('지형 비용: 비용 2 칸은 이동력을 2 먹는다', () => {
    const g = grid(['00000', '01120', '00000']);
    const r = moveRange(g, occWith(g, []), { slot: 0, x: 0, y: 1 }, 3, COSTS);
    expect(r.dist[1 * 5 + 1]).toBe(2); // 비용 2 칸 하나
    expect(r.canStop(2, 1)).toBe(false); // 2 + 2 = 4 > 3
    expect(r.canStop(2, 0)).toBe(true); // 위로 돌면 1 + 1 + 1 = 3
    expect(r.canStop(3, 0)).toBe(false);
  });

  it('지형 비용: 불가 칸은 이동력이 충분해도 도달 불가, 최소 비용을 고른다', () => {
    const g = grid(['00000', '01120', '00000']);
    const r = moveRange(g, occWith(g, []), { slot: 0, x: 0, y: 1 }, 10, COSTS);
    expect(r.canStop(3, 1)).toBe(false);
    expect(r.dist[1 * 5 + 2]).toBe(4); // (1,1) 경유 2+2=4 < 위 우회 1+1+1+2=5
    expect(r.dist[1 * 5 + 4]).toBe(6); // 불가 칸을 돌아 (3,0)→(4,0)→(4,1): 1+1+1+1+1+1
  });

  it('ZOC: 적 옆 칸에 들어가면 거기서 멈춘다', () => {
    // 아군 슬롯 0 이 (0,3), 적 슬롯 40 이 (3,2). (3,3)은 ZOC 칸.
    const occ = occWith(open7, [[0, 0, 3], [40, 3, 2]]);
    expect(inZoc(open7, occ, 3, 3, 0)).toBe(true);
    const r = moveRange(open7, occ, { slot: 0, x: 0, y: 3 }, 5, COSTS);
    expect(r.canStop(3, 3)).toBe(true); // ZOC 칸 자체는 도착 가능
    // (4,3)은 ZOC 칸 (3,3)을 거쳐야 거리 4 — 하지만 (3,4) 아래로 우회하면 1+1+1+1(3,4)+1(4,4)+1(4,3)=6 > 5
    expect(r.canStop(4, 3)).toBe(false);
    // 돌격 이동이면 ZOC 무시
    const r2 = moveRange(open7, occ, { slot: 0, x: 0, y: 3 }, 5, COSTS, { ignoreZoc: true });
    expect(r2.canStop(4, 3)).toBe(true);
  });

  it('출발 칸이 ZOC 여도 첫 확장은 된다', () => {
    const occ = occWith(open7, [[0, 3, 3], [40, 3, 2]]);
    const r = moveRange(open7, occ, { slot: 0, x: 3, y: 3 }, 1, COSTS);
    expect(r.canStop(2, 3)).toBe(true);
    expect(r.canStop(3, 4)).toBe(true);
  });

  it('점유 칸: 적 칸은 통과 불가, 같은 그룹 칸은 통과만 되고 멈출 수 없다', () => {
    const corridor = grid(['22222', '00000', '22222']);
    // 적(슬롯 50)이 (2,1)을 막음 → 이동력 4여도 (3,1) 이후 불가
    const enemyOcc = occWith(corridor, [[0, 0, 1], [50, 2, 1]]);
    const r = moveRange(corridor, enemyOcc, { slot: 0, x: 0, y: 1 }, 4, COSTS, { ignoreZoc: true });
    expect(r.canStop(2, 1)).toBe(false);
    expect(r.canStop(3, 1)).toBe(false);
    // 우군(슬롯 20)은 통과 가능
    const friendOcc = occWith(corridor, [[0, 0, 1], [20, 2, 1]]);
    const r2 = moveRange(corridor, friendOcc, { slot: 0, x: 0, y: 1 }, 4, COSTS);
    expect(r2.canStop(2, 1)).toBe(false);
    expect(r2.canStop(3, 1)).toBe(true);
    expect(r2.pathTo(3, 1)).toEqual([
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
    ]);
  });

  it('험로 이동·비용 훅: 통과 가능한 칸을 1로', () => {
    const g = grid(['01112']);
    const base = moveRange(g, occWith(g, []), { slot: 0, x: 0, y: 0 }, 3, COSTS);
    expect(base.canStop(2, 0)).toBe(false);
    const rough = moveRange(g, occWith(g, []), { slot: 0, x: 0, y: 0 }, 3, COSTS, { roughTerrain: true });
    expect(rough.canStop(3, 0)).toBe(true);
    expect(rough.canStop(4, 0)).toBe(false); // 불가 칸은 여전히 불가
    const hook = moveRange(g, occWith(g, []), { slot: 0, x: 0, y: 0 }, 1, COSTS, { costOverride: () => 1 });
    expect(hook.canStop(1, 0)).toBe(true);
  });

  it('pathTo: 도달 못 하는 칸은 null, 경로 비용 합 = dist', () => {
    const g = grid(['0100', '0000']);
    const r = moveRange(g, occWith(g, []), { slot: 0, x: 0, y: 0 }, 4, COSTS);
    const p = r.pathTo(3, 0)!;
    expect(p[0]).toEqual({ x: 0, y: 0 });
    expect(p.at(-1)).toEqual({ x: 3, y: 0 });
    const sum = p.slice(1).reduce((a, c) => a + COSTS[g.terrain[c.y * 4 + c.x]!]!, 0);
    expect(sum).toBe(r.dist[3]);
    expect(r.pathTo(9, 9)).toBeNull();
  });
});

describe('buildOccupancy / moveCostRow', () => {
  it('맵 위 유닛만 점유에 들어간다', () => {
    const occ = buildOccupancy(3, 1, [
      { slot: 1, x: 0, y: 0, status: 2 },
      { slot: 40, x: 2, y: 0, status: 1 },
    ] );
    expect(Array.from(occ)).toEqual([1, NO_UNIT, NO_UNIT]);
  });

  it('계열 ≥ 27(병과 ≥ 53)이면 전부 불가', () => {
    const table = [{ terrainEffect: [], moveCost: [1, 2, 3] }];
    expect(moveCostRow(table, 0)).toEqual([1, 2, 3]);
    expect(moveCostRow(table, 60).every((c) => c === IMPASSABLE)).toBe(true);
  });
});
