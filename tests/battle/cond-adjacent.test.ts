// COND_ADJACENT(A, B, 태그38)(`0x45cfc3`) — 주변 8칸(표 `0x498778`), 셋째 인자 0 이면 서로의 공격 범위 안(`0x45d2a1`).
import { describe, expect, it } from 'vitest';
import type { Class, Item, MoveRow } from '../../src/data/master.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));
const cls = (attackRange: number): Class => ({ move: 4, attackRange, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) });
// 병과 3 = 보병 계열(1, 십자 0번 패턴), 6 = 궁병 계열(2, 패턴 2 거리2 고리), 39 = 서량기병(주변 8칸 1번 패턴).
const CLASSES: Class[] = new Array(53).fill(null).map(() => cls(1));
CLASSES[3] = cls(0);
CLASSES[6] = cls(2);
const ITEMS: Item[] = [];

function person(id: number, classId: number) {
  return { name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40] as [number, number, number, number, number], hpBase: 100, mpBase: 10, classId, level: 1, exp: 0, weaponId: 0, armorId: 0 };
}

function make(a: [number, number, number], b: [number, number, number]): BattleSession {
  const persons = [person(0, a[2]), person(1, b[2])];
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: a[0], y: a[1], faction: Faction.Player };
  records[35] = { ...emptyDeployRecord(), personId: 1, x: b[0], y: b[1], faction: Faction.Enemy, aiMode: 1 };
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 10, h: 10, terrain: new Uint8Array(100) },
    persons,
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items: ITEMS,
  });
}

describe('COND_ADJACENT', () => {
  it('셋째 인자 1: 대각선도 인접(S_01 화웅 트리거)', () => {
    const s = make([5, 5, 39], [6, 6, 39]);
    expect(s.isAdjacent(1, 0, 1)).toBe(true);
    expect(s.isAdjacent(1, 0x401, 1)).toBe(true); // B = 아군 아무나
    expect(s.isAdjacent(1, 0, 0)).toBe(true); // 둘 다 주변 8칸 공격 → 서로 닿음
  });
  it('두 칸 떨어지면 거짓', () => {
    const s = make([5, 5, 39], [7, 5, 39]);
    expect(s.isAdjacent(1, 0, 1)).toBe(false);
  });
  it('셋째 인자 0: 대각선이라도 한쪽이 십자 공격이면 거짓, 상하좌우면 참', () => {
    expect(make([5, 5, 3], [6, 6, 39]).isAdjacent(0, 1, 0)).toBe(false);
    expect(make([5, 5, 3], [6, 6, 39]).isAdjacent(0, 1, 1)).toBe(true);
    expect(make([5, 5, 3], [6, 5, 39]).isAdjacent(0, 1, 0)).toBe(true);
  });
  it('셋째 인자 0: 궁병 계열은 범위를 주변 8칸으로 본다', () => {
    expect(make([5, 5, 6], [6, 6, 39]).isAdjacent(0, 1, 0)).toBe(true);
  });
  it('B 가 그룹이면 셋째 인자 0 이어도 8칸만 본다', () => {
    expect(make([5, 5, 3], [6, 6, 39]).isAdjacent(1, 0x401, 0)).toBe(true);
  });
});
