import { describe, expect, it } from 'vitest';
import { Faction, NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import { countUnits, isDefeat, isTurnLimitExceeded, isVictory, turnLimitRetreatSlots } from '../../src/battle/victory.js';

interface U {
  slot: number;
  personId: number;
  faction: Faction;
  status: UnitStatus;
  x: number;
  y: number;
}
const u = (slot: number, personId: number, faction: Faction, status: UnitStatus, x = 0, y = 0): U => ({
  slot,
  personId,
  faction,
  status,
  x,
  y,
});

describe('isVictory', () => {
  it('적 총대장이 퇴각/사망하면 승리', () => {
    const units = [u(0, 0, 0, 2), u(35, 100, 2, 4), u(36, 101, 2, 2)];
    expect(isVictory(units, 100)).toBe(true);
    expect(isVictory(units, 101)).toBe(false);
  });

  it('총대장이 없으면 맵 위 적·제3세력 0명일 때 승리(숨김 유닛은 안 셈, 우군은 무관)', () => {
    expect(isVictory([u(0, 0, 0, 2), u(35, 100, 2, 3), u(36, 101, 3, 1), u(37, 102, 1, 2)], null)).toBe(true);
    expect(isVictory([u(0, 0, 0, 2), u(36, 101, 3, 2)], null)).toBe(false);
  });
});

describe('isDefeat', () => {
  it('아군 총대장 퇴각이면 패배', () => {
    expect(isDefeat([u(0, 0, 0, 3), u(1, 1, 0, 2)], 0)).toBe(true);
  });

  it('슬롯 0이 조조: 슬롯 0~15 상태 1·2 가 0명이면 패배(숨김 대기도 생존으로 셈)', () => {
    expect(isDefeat([u(0, 0, 0, 3), u(1, 5, 0, 1)], null)).toBe(false);
    expect(isDefeat([u(0, 0, 0, 3), u(1, 5, 0, 4), u(16, 20, 1, 2)], null)).toBe(true);
    expect(isDefeat([u(0, 0, 0, 3), u(15, 20, 1, 2)], null)).toBe(false); // 슬롯 15 포함
    expect(isDefeat([u(0, 0, 0, 3), u(1, NO_PERSON, 0, 2)], null)).toBe(true);
  });

  it('슬롯 0이 조조가 아니면 맵 위 진영 0 유닛 0명일 때 패배', () => {
    expect(isDefeat([u(0, 3, 0, 1), u(15, 20, 1, 2)], null)).toBe(true);
    expect(isDefeat([u(0, 3, 0, 2)], null)).toBe(false);
  });
});

describe('제한 턴', () => {
  it('turn(0부터) ≥ limit 이면 초과', () => {
    expect(isTurnLimitExceeded(19, 20)).toBe(false);
    expect(isTurnLimitExceeded(20, 20)).toBe(true);
  });

  it('조조만 퇴각하고(0x450f91), 조조가 없으면 맵 위의 슬롯 0(0x450fbe)', () => {
    expect(turnLimitRetreatSlots([u(0, 0, 0, 2), u(1, 2, 0, 2), u(20, 9, 1, 2), u(35, 100, 2, 2)])).toEqual([0]);
    expect(turnLimitRetreatSlots([u(0, 3, 0, 2), u(20, 0, 1, 2)])).toEqual([20]);
    expect(turnLimitRetreatSlots([u(0, 3, 0, 2), u(1, 2, 0, 2)])).toEqual([0]);
    expect(turnLimitRetreatSlots([u(0, 0, 0, 3), u(1, 2, 0, 2)])).toEqual([]); // 조조가 이미 퇴각
    expect(turnLimitRetreatSlots([u(0, 3, 0, 1), u(1, 2, 0, 2)])).toEqual([]); // 슬롯 0 이 숨김
  });
});

describe('countUnits', () => {
  it('진영 필터·영역', () => {
    const units = [u(0, 0, 0, 2, 1, 1), u(15, 1, 1, 2, 5, 5), u(35, 2, 2, 2, 2, 2), u(36, 3, 3, 1, 2, 2)];
    expect(countUnits(units, 4)).toBe(2);
    expect(countUnits(units, 5)).toBe(1);
    expect(countUnits(units, 6)).toBe(3);
    expect(countUnits(units, 0, { x1: 3, y1: 3, x2: 0, y2: 0 })).toBe(1);
    expect(countUnits(units, 1, { x1: 0, y1: 0, x2: 3, y2: 3 })).toBe(0);
  });
});
