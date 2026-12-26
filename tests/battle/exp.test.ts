// 경험치·레벨업·클래스업. 근거: formula-notes 0.6.
import { describe, expect, it } from 'vitest';
import {
  EXP_ELIGIBLE_MAX_ID,
  MAX_LEVEL,
  addExp,
  canClassUp,
  classUp,
  physAttackExp,
  physArmorExp,
  physWeaponExp,
  tacticExp,
} from '../../src/battle/exp.js';
import { emptyEquipState, Faction, type BattleUnit } from '../../src/battle/types.js';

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
    mp: 10,
    maxMp: 10,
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
    aptitudes: [40, 40, 40, 40, 40],
    hpBase: 100,
    mpBase: 10,
    exp: 0,
    equip: emptyEquipState(),
    ...p,
  };
}

describe('물리 경험치(Exp_PhysAttack 0x403afb) — 노트 0.12/0.6 예시', () => {
  it('같은 레벨: 맞혔지만 못 쓰러뜨림 8, 처치 32', () => {
    expect(physAttackExp(1, 1, false, false)).toBe(8);
    expect(physAttackExp(1, 1, true, false)).toBe(32);
  });
  it('장보(Lv5) 를 Lv1 이 처치: min(8*4+32,200)=64, 총대장이면 128', () => {
    expect(physAttackExp(1, 5, true, false)).toBe(64);
    expect(physAttackExp(1, 5, true, true)).toBe(128);
  });
  it('연상 대상 비처치: La<Lt -> min(2Δ+8,100)', () => {
    expect(physAttackExp(1, 5, false, false)).toBe(16); // 2*4+8
  });
  it('하한·상한', () => {
    expect(physAttackExp(50, 1, true, false)).toBe(10); // max(sat(32-4*49),10)
    expect(physAttackExp(1, 50, true, false)).toBe(200); // min(8*49+32,200) 상한
  });
});

describe('무기·방어구 경험치', () => {
  it('무기: 명중 3(같은 레벨), La>Lt 면 2, 빗나가면 1', () => {
    expect(physWeaponExp(1, 1, true)).toBe(3);
    expect(physWeaponExp(5, 1, true)).toBe(2);
    expect(physWeaponExp(1, 1, false)).toBe(1);
  });
  it('방어구: 맞으면 4(La<Lt면 3), 빗나가면 1', () => {
    expect(physArmorExp(1, 1, true)).toBe(4);
    expect(physArmorExp(1, 5, true)).toBe(3);
    expect(physArmorExp(1, 1, false)).toBe(1);
  });
});

describe('책략 경험치(Exp_Tactic 0x423593)', () => {
  it('HP 피해 책략은 물리 kill 식과 같다', () => {
    expect(tacticExp(1, 1, 'hpDamageKill', false)).toBe(32);
    expect(tacticExp(1, 5, 'hpDamageKill', true)).toBe(128);
  });
  it('비피해/지원: La<Lt -> min(4Δ+10,100), 그 외 -> max(sat(10-Δ/2),5)', () => {
    expect(tacticExp(1, 5, 'hpDamageNonKill', false)).toBe(26); // 4*4+10
    expect(tacticExp(5, 1, 'hpDamageNonKill', false)).toBe(8); // sat(10-2)=8
  });
  it('날씨(진영2, 0x4238f0): 고정 20', () => {
    expect(tacticExp(1, 1, 'weather', false)).toBe(20);
    expect(tacticExp(9, 1, 'weather', false)).toBe(20);
  });
  it('회복·능력 증감·상태이상(진영0 비피해·진영1)은 20 이 아니라 지원 식(0x4237b8·0x423876)', () => {
    expect(tacticExp(5, 5, 'other', false)).toBe(10);
    expect(tacticExp(7, 3, 'other', false)).toBe(8); // sat(10-2)
    expect(tacticExp(20, 3, 'other', false)).toBe(5); // 하한 5
    expect(tacticExp(3, 6, 'other', false)).toBe(22); // 4*3+10
    expect(tacticExp(1, 40, 'other', false)).toBe(100); // 상한 100
  });
});

describe('레벨업(addExp, Person_AddExp 0x408d42)', () => {
  it('exp 100 마다 레벨 1 오른다', () => {
    const u = unit({ exp: 90, level: 10 });
    const ups = addExp(u, 30);
    expect(ups).toBe(1);
    expect(u.level).toBe(11);
    expect(u.exp).toBe(20);
  });
  it('여러 번 오를 수 있다(exp 250 추가 -> 레벨 2 오름, exp 50 남음... 단 시작 exp 반영)', () => {
    const u = unit({ exp: 0, level: 10 });
    const ups = addExp(u, 250);
    expect(ups).toBe(2);
    expect(u.level).toBe(12);
    expect(u.exp).toBe(50);
  });
  it(`장수 ID > ${EXP_ELIGIBLE_MAX_ID} 면 아무 일도 없다`, () => {
    const u = unit({ personId: EXP_ELIGIBLE_MAX_ID + 1, exp: 50, level: 10 });
    addExp(u, 100);
    expect(u.level).toBe(10);
    expect(u.exp).toBe(50);
  });
  it(`레벨 ${MAX_LEVEL} 도달하면 exp 가 0xFF 로 고정되고 더 이상 오르지 않는다`, () => {
    const u = unit({ exp: 90, level: MAX_LEVEL - 1 });
    addExp(u, 1000);
    expect(u.level).toBe(MAX_LEVEL);
    expect(u.exp).toBe(0xff);
    const before = u.level;
    addExp(u, 1000); // 이미 상한 -> Person_AddExp 가드로 아무 일도 없음
    expect(u.level).toBe(before);
  });
});

describe('클래스 업(0.6)', () => {
  it('Lv15 미만이면 불가, 15 이상이면 2단계로', () => {
    expect(canClassUp(0, 14)).toBe(false);
    expect(canClassUp(0, 15)).toBe(true);
    expect(classUp(0)).toBe(1);
  });
  it('3단계(병과%3==2)는 더 이상 불가', () => {
    expect(canClassUp(2, 100)).toBe(false);
  });
  it('병과 사슬이 없는 병과(>38)는 불가', () => {
    expect(canClassUp(45, 100)).toBe(false);
  });
});
