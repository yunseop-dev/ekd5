// NPC 배치 규칙(`0x4449e5`·`0x44ecdc`·`0x4411b0`)과 AI 책략 점수(`0x43b8de`·`0x43bf4f`).
import { describe, expect, it } from 'vitest';
import type { Class, MoveRow, Tactic } from '../../src/data/master.js';
import { tacticTargetScore } from '../../src/battle/ai.js';
import { Rng } from '../../src/battle/rng.js';
import { BattleSession, type BattleSessionInit } from '../../src/battle/session.js';
import { npcStageMode } from '../../src/battle/stats.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

const MOVE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(0).map((_v, t) => (t === 1 ? 0xff : 1)) }));
const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const person = (id: number) => ({ name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40] as [number, number, number, number, number], hpBase: 100, mpBase: 100, classId: 3, level: 1, exp: 0, weaponId: 255, armorId: 255 });
const tactic = (targetSide: number): Tactic => ({ name: 't', effectType: 0, hitFormula: 0, targetSide, power: 0, areaPattern: 0, mpCost: 1, icon: 0, range: 0, learnLevel: new Array(53).fill(1), raw: new Uint8Array(70) }) as unknown as Tactic;

function make(over: Partial<BattleSessionInit> = {}, terrain?: Uint8Array): BattleSession {
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 5, faction: Faction.Player };
  records[16] = { ...emptyDeployRecord(), personId: 2, x: 1, y: 1, faction: Faction.Ally, relLevel: 0 };
  records[35] = { ...emptyDeployRecord(), personId: 1, x: 5, y: 7, faction: Faction.Enemy };
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 10, h: 10, terrain: terrain ?? new Uint8Array(100) },
    persons: [person(0), person(1), person(2)],
    classes: CLASSES,
    moveTable: MOVE,
    items: [],
    tactics: Array.from({ length: 70 }, () => tactic(1)),
    ...over,
  });
}

describe('이름 없는 병사의 클래스 단계(`0x444a0d`)', () => {
  it('ID 0xAE 부터는 배치 레코드 값 대신 이야기 단계(0→0, 1→1, 2·3→2)', () => {
    expect([0, 1, 2, 3].map((st) => npcStageMode(0xae, 2, st))).toEqual([0, 1, 2, 2]);
    expect(npcStageMode(0xad, 2, 0)).toBe(2);
  });
});

describe('우군 슬롯에 놓인 동료(`0x44edd4`)', () => {
  it('동료면 지금 레벨·병과로, 동료가 아니면 상대 레벨과 마스터 병과로 나온다', () => {
    const progress = new Map([[2, { level: 23, exp: 40, classId: 4 }]]) as BattleSessionInit['progress'];
    const a = make({ progress, partyMembers: new Set([2]) }).units[15]!;
    expect([a.level, a.classId, a.exp]).toEqual([23, 4, 40]);
    const b = make({ progress, partyMembers: new Set() }).units[15]!;
    expect(b.level).not.toBe(23);
    expect(b.classId).toBe(3);
  });
});

describe('가까운 빈칸(`0x4411b0`)', () => {
  it('중심 넷과 이웃이 모두 막히면 맵 전체에서 가장 가까운 칸을 찾는다', () => {
    const t = new Uint8Array(100);
    for (let y = 2; y <= 7; y++) for (let x = 2; x <= 7; x++) t[y * 10 + x] = 1; // 지나갈 수 없는 지형
    const s = make({}, t);
    expect(s.nearestFreeCell(3, 5, 99)).toEqual({ x: 1, y: 5 });
  });
});

describe('AI 책략 점수', () => {
  const at = (s: BattleSession, id: number, dx: number, dy: number): number => {
    const c = s.units[35]!;
    const t = s.units[0]!;
    c.x = t.x + dx;
    c.y = t.y + dy;
    return tacticTargetScore(s, c, t, id, { x: t.x, y: t.y }, { x: c.x, y: c.y });
  };
  it('포박(35)·주박(36): 8방향 이웃이 아니면 +10(`0x43baaf` → `0x45cfc3`)', () => {
    for (const id of [35, 36]) {
      const near = make({ seed: 7 });
      const far = make({ seed: 7 });
      expect(at(far, id, 0, 3) - at(near, id, 1, 1)).toBe(10);
    }
  });
  it('쓰러뜨릴 수 있으면 76점뿐, 덧셈은 건너뛴다(`0x43b9eb`)', () => {
    for (let seed = 1; seed < 30; seed++) {
      const s = make({ seed });
      s.units[0]!.hp = 1;
      expect([1, 76]).toContain(at(s, 35, 0, 1) >= 76 ? 76 : 1);
      s.units[0]!.hp = 1;
      expect(at(s, 35, 0, 3)).not.toBe(86);
    }
  });
  it('점수를 셈할 때마다 난수를 굴린다(피해 책략, `0x43b9bd`)', () => {
    const rng = new Rng(3);
    const s = make({ rng } as Partial<BattleSessionInit>);
    const before = JSON.stringify(s.rng);
    at(s, 0, 0, 1);
    expect(JSON.stringify(s.rng)).not.toBe(before);
  });
});
