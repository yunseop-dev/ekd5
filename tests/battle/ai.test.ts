// AI 이동·공격 계획(합성 맵). 근거: formula-notes 0.11.
import { describe, expect, it } from 'vitest';
import type { Class, Item, MoveRow } from '../../src/data/master.js';
import { planAiAction } from '../../src/battle/ai.js';
import { Rng } from '../../src/battle/rng.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

function flatMap(w: number, h: number) {
  return { w, h, terrain: new Uint8Array(w * h).fill(0) };
}

const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));
// 1 보병(인접 8칸 공격) 클래스 사슬 자리에 move4/attackRange1 을 넣는다. 실제 familyOf(classId)=floor(classId/3).
const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const ITEMS: Item[] = [];
const RNG = new Rng(1);

function person(id: number, classId: number) {
  return { name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40] as [number, number, number, number, number], hpBase: 100, mpBase: 10, classId, level: 1, exp: 0, weaponId: 0, armorId: 0 };
}

function makeSession(opts: { playerXY: [number, number]; enemyXY: [number, number]; aiMode: number; w?: number; h?: number }): BattleSession {
  const w = opts.w ?? 10;
  const h = opts.h ?? 10;
  const persons = [person(0, 1), person(1, 1)];
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: opts.playerXY[0], y: opts.playerXY[1], faction: Faction.Player };
  records[35] = {
    ...emptyDeployRecord(),
    personId: 1,
    x: opts.enemyXY[0],
    y: opts.enemyXY[1],
    faction: Faction.Enemy,
    aiMode: opts.aiMode,
  };
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: flatMap(w, h),
    persons,
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items: ITEMS,
  });
}

describe('AI 모드 2(제자리 공격만)', () => {
  it('인접하면 이동 없이 공격', () => {
    const s = makeSession({ playerXY: [5, 5], enemyXY: [5, 6], aiMode: 2 });
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('attack');
    expect(plan.moveTo).toBeNull();
    expect(plan.targetSlot).toBe(0);
  });
  it('멀리 떨어져 있으면 공격도 이동도 안 한다', () => {
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 2 });
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo).toBeNull();
  });
});

describe('스크립트 AI 0 → 내부 3(`0x43d39e`): 이동 범위 안에서 칠 수 있을 때만 움직여 공격, 아니면 제자리', () => {
  it('이동 범위 안에 적이 있으면 다가가 공격', () => {
    // 이동력4, 공격범위(패턴1=주변8칸) — (5,5)에서 2칸 이동하면 (5,3)의 적과 인접 가능.
    const s = makeSession({ playerXY: [5, 5], enemyXY: [5, 2], aiMode: 0 });
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('attack');
    expect(plan.targetSlot).toBe(0);
  });
  it('이동 범위 밖이면 제자리 대기(가장 가까운 적을 쫓지 않는다 — S_02 호로관 C07)', () => {
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 0 });
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo).toBeNull();
  });
});

describe('스크립트 AI 3·4 → 내부 0(`0x43d0c4`): 목표 유닛/좌표 쪽으로 이동, 도중 공격', () => {
  it('3: 목표 장수 쪽으로 다가간다(공격 기회 없음)', () => {
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 3, w: 20, h: 20 });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0; // 플레이어 장수
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo).not.toBeNull();
    expect(plan.moveTo!.x + plan.moveTo!.y).toBeLessThan(18);
  });
  it('4: 목표 좌표 쪽으로 다가간다(적과 반대 방향이어도)', () => {
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 4, w: 20, h: 20 });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 19;
    enemy.aiTargetY = 19;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.moveTo).not.toBeNull();
    expect(plan.moveTo!.x + plan.moveTo!.y).toBeGreaterThan(18);
  });
  it('공격할 수 있으면 공격', () => {
    const s = makeSession({ playerXY: [5, 5], enemyXY: [5, 2], aiMode: 4 });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 9;
    enemy.aiTargetY = 0;
    expect(planAiAction(s, enemy.slot, RNG).action).toBe('attack');
  });
});

describe('AI 모드 1(적극 공격)', () => {
  it('공격 기회가 있으면 공격', () => {
    const s = makeSession({ playerXY: [5, 5], enemyXY: [5, 2], aiMode: 1 });
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('attack');
  });
  it('공격 기회가 없으면 가장 가까운 적을 향해 이동(공격 안 함)', () => {
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 1, w: 20, h: 20 });
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo).not.toBeNull();
    // 적(0,0) 쪽으로 다가가므로 x+y 가 줄어들어야 한다.
    expect(plan.moveTo!.x + plan.moveTo!.y).toBeLessThan(9 + 9);
  });
});

describe('AI 모드 4(목표 추적, 공격 안 함) — 스크립트 모드 5·6 이 내부 모드 4로 바뀐다', () => {
  it('목표 좌표로 이동만 하고 공격하지 않는다(적이 공격 범위 안에 있어도)', () => {
    const s = makeSession({ playerXY: [5, 5], enemyXY: [5, 2], aiMode: 5 });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetX = 9;
    enemy.aiTargetY = 9;
    enemy.aiTargetPerson = 0xffff;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo).not.toBeNull();
  });
});

describe('혼란 상태면 AI 루틴을 건너뛴다(0.11)', () => {
  it('항상 wait', () => {
    const s = makeSession({ playerXY: [5, 5], enemyXY: [5, 6], aiMode: 2 });
    const enemy = s.unitOfPerson(1)!;
    enemy.ailments |= 0x08;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan).toEqual({ moveTo: null, action: 'wait', targetSlot: null });
  });
});

describe('모드 전환(`0x43cea4` 목표 소실 → 1, `0x4423b3` 목표 좌표 도착 → 3)', () => {
  it('목표 유닛이 맵에 없으면 목표를 지우고 내부 1', async () => {
    const { dropLostAiTarget } = await import('../../src/battle/ai.js');
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 3 });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 77; // 없는 장수
    dropLostAiTarget(s, enemy);
    expect(enemy.aiMode).toBe(1);
    expect(enemy.aiTargetPerson).toBe(0xffff);
  });
  it('목표 좌표에 도착하면 내부 3', async () => {
    const { arriveAtAiTarget } = await import('../../src/battle/ai.js');
    const s = makeSession({ playerXY: [0, 0], enemyXY: [9, 9], aiMode: 6 });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 8;
    enemy.aiTargetY = 9;
    arriveAtAiTarget(enemy);
    expect(enemy.aiMode).toBe(4);
    enemy.x = 8;
    arriveAtAiTarget(enemy);
    expect(enemy.aiMode).toBe(3);
  });
});
