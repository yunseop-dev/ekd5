import { describe, expect, it } from 'vitest';
import { ATTACK_ALL, type Offset, attackCells, attackOffsets } from '../../src/battle/attackRange.js';

const COUNTS: Record<number, number> = { 0: 4, 1: 8, 2: 8, 3: 20, 4: 36, 5: 8, 6: 12, 7: 16, 8: 36, 9: 4, 11: 0, 12: 24, 13: 40, 14: 12, 15: 20 };

describe('attackOffsets', () => {
  it('패턴별 칸 수가 노트 0.5 표와 같다', () => {
    for (const [p, n] of Object.entries(COUNTS)) {
      const offs = attackOffsets(Number(p));
      expect(offs, `패턴 ${p}`).not.toBe(ATTACK_ALL);
      expect((offs as readonly unknown[]).length, `패턴 ${p}`).toBe(n);
    }
    expect(attackOffsets(10)).toBe(ATTACK_ALL);
    expect(attackOffsets(99)).toEqual([]);
  });

  it('모양: 2 = 거리 2 고리, 7 = 거리 4 고리만, 9 = 직선 2칸', () => {
    const d = (o: readonly (readonly [number, number])[]): number[] => o.map(([x, y]) => Math.abs(x) + Math.abs(y));
    expect(new Set(d(attackOffsets(2) as readonly Offset[]))).toEqual(new Set([2]));
    expect(new Set(d(attackOffsets(7) as readonly Offset[]))).toEqual(new Set([4]));
    expect(attackOffsets(9)).toEqual([
      [-2, 0],
      [2, 0],
      [0, -2],
      [0, 2],
    ]);
    expect(attackOffsets(1)).toContainEqual([1, 1]);
    expect(attackOffsets(0)).not.toContainEqual([1, 1]);
  });
});

describe('후보 순서(`0x438726` 을 패턴별로 직접 돌려 뽑은 값)', () => {
  it('0·1 은 상우하좌 → 대각선, 3·4·12·13 은 안쪽부터, 7·8 은 행 우선 고리', () => {
    expect(attackOffsets(1)).toEqual([[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]]);
    expect(attackOffsets(3)).toEqual([
      [1, -1], [1, 1], [-1, 1], [-1, -1], [-1, -2], [-1, 2], [0, -2], [0, 2], [1, -2], [1, 2],
      [2, -1], [-2, -1], [2, 0], [-2, 0], [2, 1], [-2, 1], [-3, 0], [3, 0], [0, -3], [0, 3],
    ]);
    expect((attackOffsets(4) as readonly Offset[]).slice(16)).toEqual([
      [-1, -3], [-1, 3], [0, -3], [0, 3], [1, -3], [1, 3], [3, -1], [-3, -1], [3, 0], [-3, 0], [3, 1], [-3, 1],
      [-2, -2], [2, 2], [2, -2], [-2, 2], [-4, 0], [4, 0], [0, -4], [0, 4],
    ]);
    expect((attackOffsets(8) as readonly Offset[]).slice(0, 8)).toEqual([[0, -4], [-1, -3], [1, -3], [-2, -2], [2, -2], [-3, -1], [3, -1], [-4, 0]]);
  });
});

describe('attackCells', () => {
  it('맵 밖 칸은 잘라낸다', () => {
    expect(attackCells(0, 0, 0, 5, 5)).toEqual([
      { x: 1, y: 0 },
      { x: 0, y: 1 },
    ]);
  });

  it('패턴 10 = 자기 칸 뺀 맵 전체', () => {
    expect(attackCells(10, 1, 1, 3, 3)).toHaveLength(8);
  });
});
