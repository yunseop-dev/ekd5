// AI 목적지 이동이 맨해튼 거리가 아니라 이동 비용 경로를 따른다(`0x43a4a8` flags 2 → `0x439fce` 걷기 → `0x43a318` 가중 →
// `0x43c619` 칸 평가). S_18 관도: (15,30) 진격 명령을 받은 심배·곽도가 원소 진영 울타리 안에서 멈춰 있던 문제.
import { describe, expect, it } from 'vitest';
import type { Class, Item, MoveRow } from '../../src/data/master.js';
import { planAiAction } from '../../src/battle/ai.js';
import { Rng } from '../../src/battle/rng.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

const WALL = 14;
const FOREST = 4;
const CASTLE = 20;
// 지형 0 = 평지(비용 1, 효과 10), 4 = 숲(비용 1, 효과 8), 14 = 울타리(통과 불가), 20 = 요새(비용 1).
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => {
  const moveCost = new Array(30).fill(1);
  moveCost[WALL] = 255;
  const terrainEffect = new Array(30).fill(10);
  terrainEffect[FOREST] = 8;
  return { terrainEffect, moveCost };
});
const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const ITEMS: Item[] = [];
const RNG = new Rng(1);

function person(id: number) {
  return { name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40] as [number, number, number, number, number], hpBase: 100, mpBase: 10, classId: 3, level: 1, exp: 0, weaponId: 0, armorId: 0 };
}

/**
 * 12×12 맵. 적(4,4) 아래쪽 y=6 줄에 x 0~8 울타리를 친다 — 남쪽(목표)으로 가려면 오른쪽 끝(x 9~11)으로 돌아가야 한다.
 * 맨해튼 거리로는 울타리 바로 위(y=5)가 목표에 가장 가까워 예전 구현은 거기서 멈췄다.
 */
function wallSession(aiMode: number, extraTerrain?: (t: Uint8Array, w: number) => void): BattleSession {
  const w = 12;
  const h = 12;
  const terrain = new Uint8Array(w * h).fill(0);
  for (let x = 0; x <= 8; x++) terrain[6 * w + x] = WALL;
  extraTerrain?.(terrain, w);
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 0, y: 11, faction: Faction.Player };
  records[35] = { ...emptyDeployRecord(), personId: 1, x: 4, y: 5, faction: Faction.Enemy, aiMode };
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w, h, terrain },
    persons: [person(0), person(1)],
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items: ITEMS,
  });
}

describe('목표 좌표 추적(스크립트 4 → 내부 0)은 벽을 돌아가는 경로를 따른다', () => {
  it('울타리 바로 위에서 멈추지 않고 열린 쪽(오른쪽)으로 이동력만큼 간다', () => {
    const s = wallSession(4);
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 4;
    enemy.aiTargetY = 10;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    // (4,5) 에서 이동력 4: 경로상 (8,5) 까지(오른쪽으로 4칸). 맨해튼 기준이면 제자리(울타리 위)였다.
    expect(plan.moveTo).toEqual({ x: 8, y: 5 });
  });

  it('맵 위에 적이 하나도 없어도 목표로 간다(`0x43ceef`~`0x43d447` 에 적 수 검사가 없다)', () => {
    for (const mode of [4, 6]) {
      const s = wallSession(mode);
      s.units[0]!.status = 1;
      const enemy = s.unitOfPerson(1)!;
      enemy.aiTargetPerson = 0xffff;
      enemy.aiTargetX = 4;
      enemy.aiTargetY = 10;
      expect(planAiAction(s, enemy.slot, RNG)).toEqual({ moveTo: { x: 8, y: 5 }, action: 'wait', targetSlot: null });
    }
  });

  // S_17 식량대3: 목표 (12,21) 은 10 점, 그 너머 성 칸(지형 18) (11,21) 은 9 + 8 = 17 점이라 (13,21) 에서 목표를 지나쳐 선다. EXE 도 같다.
  it('목표 바로 옆에 성·요새·마을 칸(지형 18~22, +8)이 있으면 목표가 아니라 그 칸에 선다(`0x43c5af`)', () => {
    const s = wallSession(6, (t, w) => (t[5 * w + 5] = CASTLE));
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 6;
    enemy.aiTargetY = 5;
    enemy.x = 7;
    expect(planAiAction(s, enemy.slot, RNG).moveTo).toEqual({ x: 5, y: 5 });
  });

  it('공격 안 하는 추적(스크립트 6 → 내부 4)도 같은 경로를 따른다', () => {
    const s = wallSession(6);
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 4;
    enemy.aiTargetY = 10;
    expect(planAiAction(s, enemy.slot, RNG).moveTo).toEqual({ x: 8, y: 5 });
  });

  it('경로가 아예 없으면(목표 좌표가 막힌 곳) 모드 1 길로 가장 가까운 적 쪽 경로를 탄다', () => {
    const s = wallSession(4, (t, w) => {
      // (4,10) 을 울타리로 둘러싸 닿을 수 없게 만든다.
      for (const [x, y] of [[4, 9], [3, 10], [5, 10], [4, 11]] as const) t[y * w + x] = WALL;
    });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 4;
    enemy.aiTargetY = 10;
    const plan = planAiAction(s, enemy.slot, RNG);
    // 아군(0,11)까지도 오른쪽으로 돌아가야 한다 → 오른쪽으로 이동.
    expect(plan.moveTo).not.toBeNull();
    expect(plan.moveTo!.x).toBeGreaterThan(4);
  });
});

describe('적극 공격(내부 1)도 칠 적이 없으면 경로로 다가간다(`0x43c8b9`)', () => {
  it('울타리 너머 아군 쪽으로 돌아서 이동', () => {
    const s = wallSession(1);
    const enemy = s.unitOfPerson(1)!;
    const plan = planAiAction(s, enemy.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo).toEqual({ x: 8, y: 5 });
  });
});

describe('지형 점수(`0x43c5af`): 성·요새류 칸 8, 그 밖은 현재 칸 지형 효과 기준이라 음수가 없다', () => {
  it('목적지(숲 칸)에 감점이 없어 목적지 칸에 선다', () => {
    // 목적지 (8,5) 가중 10, 이웃 9. 예전 식(후보 칸 효과 − 10)이면 숲 목적지가 10 − 2 = 8 로 이웃 (7,5)(9점)에 졌다.
    const s = wallSession(4, (t, w) => {
      t[5 * w + 8] = FOREST;
    });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 8;
    enemy.aiTargetY = 5;
    expect(planAiAction(s, enemy.slot, RNG).moveTo).toEqual({ x: 8, y: 5 });
  });

  it('요새 칸은 8점이라 목적지 이웃(9) + 8 = 17 로 제자리(10 + 1)보다 높다', () => {
    const s = wallSession(4, (t, w) => {
      t[5 * w + 5] = CASTLE;
    });
    const enemy = s.unitOfPerson(1)!;
    enemy.aiTargetPerson = 0xffff;
    enemy.aiTargetX = 4;
    enemy.aiTargetY = 5;
    expect(planAiAction(s, enemy.slot, RNG).moveTo).toEqual({ x: 5, y: 5 });
  });
});
