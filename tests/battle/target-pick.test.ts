// 공용 대상 고르기 루틴(`0x45731d`)의 공격(모드 1)·도구(모드 4) 판정.
import { describe, expect, it } from 'vitest';
import {
  MSG_PICK_NO_ALLY_IN_RANGE,
  MSG_PICK_NO_ENEMY_IN_RANGE,
  MSG_PICK_OUT_OF_RANGE,
  MSG_PICK_TARGET_IS_ALLY,
  MSG_PICK_TARGET_IS_ENEMY,
  PickMode,
  noPickCandidateMessage,
  pickCellsWithSelf,
  pickModeTargetsAllies,
  pickTargetCell,
} from '../../src/battle/targetPick.js';
import { type BattleUnit, Faction, emptyEquipState } from '../../src/battle/types.js';
import { attackCells } from '../../src/battle/attackRange.js';

function unit(p: Partial<BattleUnit>): BattleUnit {
  return {
    slot: 0,
    personId: 0,
    classId: 0,
    level: 1,
    faction: Faction.Player,
    x: 0,
    y: 0,
    dir: 0,
    status: 2,
    hp: 100,
    maxHp: 100,
    mp: 30,
    maxMp: 30,
    actionDone: false,
    moveDone: false,
    buffs: [3, 3, 3, 3, 3, 3],
    ailments: 0,
    aiMode: 7,
    aiTargetPerson: 0xffff,
    aiTargetX: 0,
    aiTargetY: 0,
    chargeMove: false,
    roughMove: false,
    aptitudes: [41, 49, 46, 40, 42],
    hpBase: 100,
    mpBase: 30,
    exp: 0,
    equip: emptyEquipState(),
    ...p,
  };
}

const me = unit({ slot: 0 });
const ally = unit({ slot: 20 }); // 우군도 같은 편(슬롯 < 35, `0x406a90`)
const enemy = unit({ slot: 40 });

describe('모드 → 고르는 편(`0x45738b`~`0x45739e`: 3·4 만 아군)', () => {
  it('공격(1)·적 책략(2)은 적, 아군 책략(3)·도구(4)는 아군', () => {
    expect(pickModeTargetsAllies(PickMode.Attack)).toBe(false);
    expect(pickModeTargetsAllies(PickMode.EnemyTactic)).toBe(false);
    expect(pickModeTargetsAllies(PickMode.AllyTactic)).toBe(true);
    expect(pickModeTargetsAllies(PickMode.Item)).toBe(true);
  });
});

describe('공격 대상 고르기(모드 1, `0x43fc1e`)', () => {
  const allies = pickModeTargetsAllies(PickMode.Attack);
  it('범위 안 빈 칸은 무시 — 행동 메뉴로 돌아가지 않는다(0x457599)', () => {
    expect(pickTargetCell(allies, me, null, true)).toEqual({ kind: 'ignore' });
  });
  it('범위 밖은 유닛이 있든 없든 「범위내가 아닙니다.」 뒤 계속 고른다(0x457665)', () => {
    expect(pickTargetCell(allies, me, null, false)).toEqual({ kind: 'reject', message: MSG_PICK_OUT_OF_RANGE });
    expect(pickTargetCell(allies, me, enemy, false)).toEqual({ kind: 'reject', message: MSG_PICK_OUT_OF_RANGE });
  });
  it('같은 편(아군·우군)은 「아군 부대는 공격할 수 없습니다.」(0x457647), 적은 확정', () => {
    expect(pickTargetCell(allies, me, ally, true)).toEqual({ kind: 'reject', message: MSG_PICK_TARGET_IS_ALLY });
    expect(pickTargetCell(allies, me, enemy, true)).toEqual({ kind: 'ok' });
  });
  it('적 후보가 없으면 「범위내에 적군 부대가 없습니다.」 — 메뉴 공격 단추를 끄는 조건(0x440383)과 같다', () => {
    expect(noPickCandidateMessage(allies, me, [])).toBe(MSG_PICK_NO_ENEMY_IN_RANGE);
    expect(noPickCandidateMessage(allies, me, [ally])).toBe(MSG_PICK_NO_ENEMY_IN_RANGE);
    expect(noPickCandidateMessage(allies, me, [unit({ slot: 41, hp: 0 })])).toBe(MSG_PICK_NO_ENEMY_IN_RANGE);
    expect(noPickCandidateMessage(allies, me, [ally, enemy])).toBeNull();
  });
  it('적 편이 고르면 편이 뒤집힌다(적 기준 아군 = 슬롯 ≥ 35)', () => {
    expect(pickTargetCell(allies, enemy, me, true)).toEqual({ kind: 'ok' });
    expect(pickTargetCell(allies, enemy, unit({ slot: 41 }), true)).toEqual({ kind: 'reject', message: MSG_PICK_TARGET_IS_ALLY });
  });
});

describe('도구 대상 고르기(모드 4, `0x41f259` 등)', () => {
  const allies = pickModeTargetsAllies(PickMode.Item);
  it('범위 안 빈 칸은 무시(0x457599)', () => {
    expect(pickTargetCell(allies, me, null, true)).toEqual({ kind: 'ignore' });
  });
  it('범위 밖은 「범위내가 아닙니다.」(0x457665)', () => {
    expect(pickTargetCell(allies, me, ally, false)).toEqual({ kind: 'reject', message: MSG_PICK_OUT_OF_RANGE });
  });
  it('적은 「적군 부대입니다.」(0x4575e7) 뒤 계속 고르고, 자기·아군·우군은 확정', () => {
    expect(pickTargetCell(allies, me, enemy, true)).toEqual({ kind: 'reject', message: MSG_PICK_TARGET_IS_ENEMY });
    expect(pickTargetCell(allies, me, me, true)).toEqual({ kind: 'ok' });
    expect(pickTargetCell(allies, me, ally, true)).toEqual({ kind: 'ok' });
  });
  it('후보 판정: 자기 칸이 범위에 들어가므로(`0x439ba4`) 보통은 늘 후보가 있다', () => {
    expect(noPickCandidateMessage(allies, me, [me])).toBeNull();
    expect(noPickCandidateMessage(allies, me, [enemy])).toBe(MSG_PICK_NO_ALLY_IN_RANGE);
  });
});

describe('고르기 표시 격자의 자기 칸(`0x438726` 플래그 비트 0 → `0x439ba4`)', () => {
  const me = { x: 5, y: 5 };
  it('아군 고르기(모드 3 회복 책략·모드 4 도구)는 사정 패턴에 없어도 자기 칸을 넣는다', () => {
    const pattern = attackCells(6, 5, 5, 20, 20); // 거리 1~2 마름모(소보급 류), 자기 칸 없음
    expect(pattern.some((c) => c.x === 5 && c.y === 5)).toBe(false);
    const cells = pickCellsWithSelf(pickModeTargetsAllies(PickMode.AllyTactic), me, pattern);
    expect(cells[0]).toEqual({ x: 5, y: 5 });
    expect(cells).toHaveLength(pattern.length + 1);
    expect(pickCellsWithSelf(pickModeTargetsAllies(PickMode.Item), me, attackCells(1, 5, 5, 20, 20))).toHaveLength(9);
  });
  it('적 고르기(모드 1 공격·모드 2 적 책략)는 자기 칸을 넣지 않는다', () => {
    const pattern = attackCells(6, 5, 5, 20, 20);
    expect(pickCellsWithSelf(pickModeTargetsAllies(PickMode.EnemyTactic), me, pattern)).toEqual(pattern);
    expect(pickCellsWithSelf(pickModeTargetsAllies(PickMode.Attack), me, pattern)).toEqual(pattern);
  });
  it('자기 칸 클릭은 아군 고르기에서 확정된다', () => {
    const caster = unit({ slot: 3, x: 5, y: 5 });
    expect(pickTargetCell(true, caster, caster, true)).toEqual({ kind: 'ok' });
  });
});
