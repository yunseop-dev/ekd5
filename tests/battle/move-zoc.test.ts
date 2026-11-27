// ZOC 와 같은 편(아군·우군) 점유 칸(사용자 보고 5번 "우군/아군이 앞을 막으면 이동이 제한된다"). 근거: 원작 `0x43a4a8`·`0x439ef9`·
// `0x442309`·`0x43f7ca`, ekd5-battle-notes-map.md 10절. 원작은 ZOC 를 그 칸의 4방향 이웃만 보고 정한다 — 칸 위에 누가 서 있는지는
// 보지 않는다. 그래서 적 옆에 선 아군·우군 칸을 지나가면 거기서 더 나아가지 못한다(같은 편 칸이라도 ZOC 칸이면 확장 중단).
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { IMPASSABLE, buildOccupancy, moveCostRow, moveRange, type MoveGrid } from '../../src/battle/move.js';
import { NO_UNIT, UnitStatus } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

const COSTS = [1, 2, IMPASSABLE];
const open = (w: number, h: number): MoveGrid => ({ w, h, terrain: new Uint8Array(w * h) });
function occWith(g: MoveGrid, units: [number, number, number][]): Uint8Array {
  const occ = new Uint8Array(g.w * g.h).fill(NO_UNIT);
  for (const [slot, x, y] of units) occ[y * g.w + x] = slot;
  return occ;
}
const cells = (r: { reachable: { x: number; y: number }[] }) => r.reachable.map((c) => `${c.x},${c.y}`).sort();

describe('ZOC 와 같은 편 점유 칸(0x43a4a8)', () => {
  it('적 옆이 아닌 아군·우군 칸은 지나갈 수 있고 멈출 수만 없다', () => {
    const g = open(9, 3);
    for (const friend of [1, 20]) {
      const occ = occWith(g, [[0, 0, 1], [friend, 1, 1]]);
      const r = moveRange(g, occ, { slot: 0, x: 0, y: 1 }, 3, COSTS);
      expect(r.dist[1 * 9 + 1]).toBe(1);
      expect(r.canStop(1, 1)).toBe(false);
      expect(r.canStop(3, 1)).toBe(true);
    }
  });

  it('적 옆(ZOC)에 선 아군 칸: 칸이 비어 있을 때와 다른 칸의 도달 여부가 똑같다(점유는 ZOC 판정에 안 쓰인다)', () => {
    // 1줄 복도 위아래는 막힘. 적(40)이 (3,0)… 아니라 복도 옆 (2,0)에 있어 (2,1)이 ZOC.
    const g: MoveGrid = { w: 7, h: 3, terrain: Uint8Array.from([2, 2, 0, 2, 2, 2, 2, 0, 0, 0, 0, 0, 0, 0, 2, 2, 2, 2, 2, 2, 2]) };
    const enemy: [number, number, number] = [40, 2, 0];
    const empty = moveRange(g, occWith(g, [[0, 0, 1], enemy]), { slot: 0, x: 0, y: 1 }, 6, COSTS);
    for (const friend of [3, 25]) {
      const withFriend = moveRange(g, occWith(g, [[0, 0, 1], enemy, [friend, 2, 1]]), { slot: 0, x: 0, y: 1 }, 6, COSTS);
      // ZOC 칸 (2,1)에서 확장이 끊기므로 (3,1) 너머는 어느 쪽이든 못 간다.
      expect(empty.canStop(2, 1)).toBe(true);
      expect(empty.canStop(3, 1)).toBe(false);
      expect(withFriend.canStop(3, 1)).toBe(false);
      // 차이는 점유된 (2,1)에 멈출 수 없다는 것 하나뿐.
      expect(withFriend.canStop(2, 1)).toBe(false);
      expect(cells(withFriend)).toEqual(cells(empty).filter((c) => c !== '2,1'));
    }
  });

  it('적 칸은 지나갈 수 없다(ZOC 를 무시하는 돌격 이동이어도)', () => {
    const g = open(5, 1);
    const r = moveRange(g, occWith(g, [[0, 0, 0], [40, 2, 0]]), { slot: 0, x: 0, y: 0 }, 4, COSTS, { ignoreZoc: true });
    expect(r.canStop(3, 0)).toBe(false);
  });

  it('우군 슬롯이 움직일 때도 같다: 아군(슬롯 < 15)은 같은 편, 적(≥ 35)만 막는다', () => {
    const g = open(5, 1);
    const r = moveRange(g, occWith(g, [[20, 0, 0], [2, 1, 0]]), { slot: 20, x: 0, y: 0 }, 3, COSTS);
    expect(r.canStop(1, 0)).toBe(false);
    expect(r.canStop(2, 0)).toBe(true);
  });
});

class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

describe.skipIf(!hasDataDir)('S_00 실제 배치: 조조가 우군 사이를 지나간다', () => {
  it('2턴 조조(10,6) 이동 범위 42칸 — 우군(10,7)·(9,7)을 지나 남쪽으로, 적 옆 (11,10)에서 멈춘다', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    let err: unknown = null;
    let got: { sou: number[]; reach: string[]; dist: Record<string, number>; stop: Record<string, boolean>; slot107: number; withoutAllies: number } | null = null;
    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        if (got || session.turn !== 1) return; // 조조는 2턴(曹操軍登場)에 나온다.
        try {
          const sou = session.unitOfPerson(0)!;
          const g = session.grid!;
          const r = session.moveRangeOf(0)!;
          const at = (x: number, y: number) => r.dist[y * g.w + x]!;
          // 우군을 모두 치운 점유로 같은 이동력·비용을 다시 계산한다.
          const allies = new Set(session.units.filter((u) => u.status === UnitStatus.OnMap && u.slot >= 15 && u.slot < 35).map((u) => u.slot));
          const occ = buildOccupancy(g.w, g.h, session.units.filter((u) => !allies.has(u.slot)));
          const movePower = Math.max(...r.reachable.map((c) => at(c.x, c.y)));
          const without = moveRange(g, occ, sou, movePower, moveCostRow(session.getMoveTable(), sou.classId));
          got = {
            sou: [sou.slot, sou.x, sou.y],
            reach: r.reachable.map((c) => `${c.x},${c.y}`),
            dist: { '10,7': at(10, 7), '10,8': at(10, 8), '9,8': at(9, 8) },
            stop: { '10,7': r.canStop(10, 7), '11,10': r.canStop(11, 10), '11,11': r.canStop(11, 11) },
            slot107: session.unitAt(10, 7)!.slot,
            withoutAllies: without.reachable.length,
          };
        } catch (e) {
          err = e;
        }
        controls.forceOutcome('win');
      },
    });
    await runGameLoop(new StopAtR01(), renderer, state, {}).catch((e: unknown) => (err = e));
    expect(got, String(err)).not.toBeNull();
    const v = got!;
    expect(v.sou).toEqual([0, 10, 6]);
    expect(v.reach).toEqual(
      '10,6 10,0 9,1 10,1 11,1 8,2 9,2 10,2 11,2 12,2 7,3 8,3 9,3 10,3 11,3 12,3 13,3 7,4 8,4 9,4 10,4 11,4 12,4 13,4 9,5 10,5 11,5 8,7 11,7 7,8 8,8 9,8 10,8 11,8 12,8 7,9 8,9 9,9 10,9 11,9 12,9 11,10'.split(' '),
    );
    expect(v.slot107).toBe(22); // 우군
    expect(v.dist).toEqual({ '10,7': 1, '10,8': 2, '9,8': 3 });
    // (10,7) 우군 칸은 지나가기만, (11,10)은 적 47(12,10)·36(10,11) 옆 ZOC 칸 — 멈출 수 있지만 그 너머 (11,11)은 못 간다.
    expect(v.stop).toEqual({ '10,7': false, '11,10': true, '11,11': false });
    // 우군을 모두 치우면 늘어나는 칸은 우군이 서 있던 5칸뿐이다(우군은 길을 막지 않는다).
    expect(v.withoutAllies).toBe(47);
  });
});
