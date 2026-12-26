// 전투 중 PERSON_MOVE(0x32) = `0x45b467`: 유닛에 0x80 을 켜고 AI 경로로 걷는다(battle/scriptMove.ts). 예전에는 순간이동했다.
// 칸 놓기 `0x4411b0` 과 AI 칸 점수 바이트(`0x43c619`·`0x43b37c`)도 여기서 본다.
import { describe, expect, it } from 'vitest';
import { cellScoreByte, scriptMovePath, tacticCandidateByte } from '../../src/battle/ai.js';
import { scriptMoveUnit } from '../../src/battle/scriptMove.js';
import { BattleSession } from '../../src/battle/session.js';
import { Ailment, emptyDeployRecord, Faction, NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import type { Class, MoveRow } from '../../src/data/master.js';

const WALL = 14;
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => {
  const moveCost = new Array(30).fill(1);
  moveCost[WALL] = 255;
  return { terrainEffect: new Array(30).fill(10), moveCost };
});
const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);

function person(id: number) {
  return { name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40] as [number, number, number, number, number], hpBase: 100, mpBase: 10, classId: 3, level: 1, exp: 0, weaponId: 0, armorId: 0 };
}

/**
 * 10×10 맵, y=5 줄에 x 0~7 울타리. 아군 0(장수 0) (1,2), 적 35(장수 1)·36(장수 2) 는 인자로.
 */
function session(enemies: { x: number; y: number }[] = [], wall = true): BattleSession {
  const w = 10;
  const h = 10;
  const terrain = new Uint8Array(w * h).fill(0);
  if (wall) for (let x = 0; x <= 7; x++) terrain[5 * w + x] = WALL;
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 1, y: 2, faction: Faction.Player };
  enemies.forEach((e, i) => {
    records[35 + i] = { ...emptyDeployRecord(), personId: 1 + i, x: e.x, y: e.y, faction: Faction.Enemy, aiMode: 0 };
  });
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w, h, terrain },
    persons: [person(0), person(1), person(2), person(3)],
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items: [],
  });
}

const contiguous = (path: { x: number; y: number }[]): boolean =>
  path.every((c, i) => i === 0 || Math.abs(c.x - path[i - 1]!.x) + Math.abs(c.y - path[i - 1]!.y) === 1);

describe('전투 중 PERSON_MOVE(0x45b467) — AI 경로로 걷기', () => {
  it('울타리를 돌아 이동 비용 경로로 한 칸씩 걷는다(순간이동·직선 아님)', () => {
    const s = session();
    const r = scriptMoveUnit(s, 0, 1, 8, null)!;
    expect(r.slot).toBe(0);
    expect(r.path[0]).toEqual({ x: 1, y: 2 });
    expect(r.path.at(-1)).toEqual({ x: 1, y: 8 });
    expect(contiguous(r.path)).toBe(true);
    expect(r.path.some((c) => c.x >= 8 && c.y === 5)).toBe(true); // 울타리 끝(x 8~9) 으로 돌아간다
    expect(r.path.every((c) => !(c.y === 5 && c.x <= 7))).toBe(true);
    expect({ x: s.units[0]!.x, y: s.units[0]!.y }).toEqual({ x: 1, y: 8 });
    expect(s.units[0]!.dir).toBe(2); // 태그 43 없음 → 마지막 걸음(아래)
  });

  it('길이 적 유닛으로 막혀 있으면 ZOC 없는 두 번째 홍수(0x80)로 적 칸을 지나간다(0x43a959)', () => {
    // 울타리 틈 (8,5)·(9,5) 을 적 둘이 막는다.
    const s = session([{ x: 8, y: 5 }, { x: 9, y: 5 }]);
    const r = scriptMoveUnit(s, 0, 8, 8, 3)!;
    expect(r.path.at(-1)).toEqual({ x: 8, y: 8 });
    expect(contiguous(r.path)).toBe(true);
    expect(r.path.some((c) => (c.x === 8 || c.x === 9) && c.y === 5)).toBe(true);
    expect(s.units[0]!.dir).toBe(3); // 태그 43 = 3 이면 그 방향
  });

  it('목적지에 유닛이 있으면 0x4411b0 규칙(중심 → 4 이웃 위·오른쪽·아래·왼쪽)으로 옆 칸, 비어 있으면 그 칸', () => {
    const s = session([{ x: 4, y: 2 }], false);
    const r = scriptMoveUnit(s, 0, 4, 2, null)!;
    expect(r.path.at(-1)).toEqual({ x: 4, y: 1 }); // 방향 0(위) 이웃 먼저
  });

  it('비어 있지만 그 병과가 못 들어가는 칸이면 홍수가 닿지 않아 제자리', () => {
    const s = session();
    const r = scriptMoveUnit(s, 0, 3, 5, null)!;
    expect(r.path).toEqual([{ x: 1, y: 2 }]);
    expect({ x: s.units[0]!.x, y: s.units[0]!.y }).toEqual({ x: 1, y: 2 });
  });

  it('혼란이면 AI 본체가 바로 돌아와 움직이지 않는다(`0x406a60(8)`)', () => {
    const s = session();
    s.units[0]!.ailments |= Ailment.Confusion;
    expect(scriptMoveUnit(s, 0, 1, 3, null)!.path).toEqual([{ x: 1, y: 2 }]);
  });

  it('퇴각(상태 3) 유닛은 걷지 않고 그 좌표만 갖는다(`0x45b4a7`)', () => {
    const s = session();
    s.units[0]!.status = UnitStatus.Retreated;
    expect(scriptMoveUnit(s, 0, 6, 7, null)).toBeNull();
    expect({ x: s.units[0]!.x, y: s.units[0]!.y }).toEqual({ x: 6, y: 7 });
  });

  it('AI 모드·목표 좌표는 되돌리고 목표 유닛만 지운다(`0x4447e1` 이 +0x08 을 0xFF 로)', () => {
    const s = session([{ x: 8, y: 8 }]);
    const e = s.unitOfPerson(1)!;
    e.aiMode = 1;
    e.aiTargetPerson = 0;
    e.aiTargetX = 3;
    e.aiTargetY = 4;
    scriptMoveUnit(s, 1, 8, 6, null);
    expect({ x: e.x, y: e.y }).toEqual({ x: 8, y: 6 });
    expect(e.aiMode).toBe(1);
    expect([e.aiTargetX, e.aiTargetY]).toEqual([3, 4]);
    expect(e.aiTargetPerson).toBe(NO_PERSON);
  });

  it('맵 밖 목적지는 아무것도 안 한다', () => {
    const s = session();
    expect(scriptMoveUnit(s, 0, 10, 2, null)).toBeNull();
    expect(scriptMovePath(s, s.units[0]!, { x: 10, y: 2 })).toEqual([{ x: 1, y: 2 }]);
  });
});

describe('칸 놓기 0x4411b0', () => {
  it('중심과 그 4 이웃만 보고, 다음 중심은 위 → 오른쪽 → 아래로 한 칸씩 옮긴다', () => {
    const s = session([], false);
    // (5,5) 와 그 이웃을 모두 막는다 → 다음 중심 (5,4) 의 이웃 중 처음 비는 (5,3)
    const block = new Set(['5,5', '5,4', '6,5', '5,6', '4,5']);
    const taken = (x: number, y: number) => block.has(`${x},${y}`);
    expect(s.nearestFreeCell(5, 5, 0, taken)).toEqual({ x: 5, y: 3 });
  });

  it('그 병과가 못 지나가는 지형은 빈 칸으로 보지 않는다', () => {
    const s = session();
    // (3,5) 는 울타리 → 위 (3,4)
    expect(s.nearestFreeCell(3, 5, 0, () => false)).toEqual({ x: 3, y: 4 });
  });
});

describe('AI 칸 점수 바이트(0x43c619·0x43b37c)', () => {
  it('공격·책략 점수는 바이트에 그냥 더해 넘치고, 지형·자기 칸 +1 은 255 에서 멈춘다', () => {
    expect(cellScoreByte(20, 250, 10, false)).toBe(((20 + 250) & 0xff) + 10); // 270 → 14 → 24
    expect(cellScoreByte(200, 50, 10, false)).toBe(255); // 250 + 10 → 255 에서 멈춤
    expect(cellScoreByte(255, 0, 0, true)).toBe(255);
    expect(cellScoreByte(0, 0, 10, true)).toBe(11);
  });

  it('책략 후보: 최고 바이트 < 값이면 값의 낮은 8 비트(255 + 10 → 9), 같거나 작으면 그대로', () => {
    expect(tacticCandidateByte(null, 265)).toBe(9);
    expect(tacticCandidateByte(9, 50)).toBe(50); // 넘친 9 는 뒤의 더 작은 후보에게 진다
    expect(tacticCandidateByte(50, 50)).toBeNull();
    expect(tacticCandidateByte(null, 0)).toBeNull(); // 처음 최고 = 0
  });
});
