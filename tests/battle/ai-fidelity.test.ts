// AI 본체(`0x43ce0c`)를 원작 순서대로 옮긴 부분의 회귀 테스트.
// - 다친 유닛: 요새 칸 +50(`0x43c37a`), 자기 편 총대장 쪽으로 물러나기(`0x43cf0f`~`0x43d09b`)
// - 목표 유닛이 가려는 칸은 점수 0(전역 `0x4BD3B0`, `0x43d0f8`)
// - 모드 4(공격 안 하는 추적)는 경로가 없으면 `0x43c8b9` 로 가서 칸 평가만 한다(대기 아님)
// - 「칠 수 있는 적」은 공격 격자(`0x43c37a` 앞부분)로 찾는다 — 공격 범위가 없는 병과는 적을 찾지 못한다
// - 공격 점수·실제로 치는 유닛·범위 책략 점수: 원작 함수를 에뮬레이터로 돌려 값이 같은 것을 확인한 규칙들
// - 자기 회복 책략은 제자리(또는 지금 칸이 사정 안인 칸)에서만 후보가 된다(`0x438726` 칸 점유 수집)
import { describe, expect, it } from 'vitest';
import { NodeGameFiles } from '../../src/data/fs.js';
import { parseMaster, type Class, type Item, type MoveRow } from '../../src/data/master.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { attackCells } from '../../src/battle/attackRange.js';
import { AiMode, attackScoreAgainst, planAiAction, tacticTargetScore } from '../../src/battle/ai.js';
import { Rng } from '../../src/battle/rng.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction, type DeployRecord } from '../../src/battle/types.js';

const WALL = 14;
const CASTLE = 20;
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => {
  const moveCost = new Array(30).fill(1);
  moveCost[WALL] = 255;
  return { terrainEffect: new Array(30).fill(10), moveCost };
});
const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const NO_ATTACK_CLASS: Class = { ...CLASS, attackRange: 11 };
const CLASSES: Class[] = new Array(53).fill(null).map((_, i) => (i === 7 ? NO_ATTACK_CLASS : CLASS));
const ITEMS: Item[] = [];
const RNG = new Rng(1);

function person(id: number, classId = 3) {
  return { name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40] as [number, number, number, number, number], hpBase: 100, mpBase: 10, classId, level: 1, exp: 0, weaponId: 0, armorId: 0 };
}

interface Placed {
  slot: number;
  personId: number;
  x: number;
  y: number;
  faction: Faction;
}

/** 16×16 평지 맵. terrainFn 으로 지형을 고친다. */
interface Extra {
  classes?: Class[];
  tactics?: ReturnType<typeof parseMaster>['tactics'];
  level?: number;
  mpBase?: number;
  moveTable?: MoveRow[];
  enemyLeader?: number;
}

function makeSession(placed: Placed[], terrainFn?: (t: Uint8Array, w: number) => void, classOf: (p: number) => number = () => 3, extra: Extra = {}): BattleSession {
  const w = 16;
  const h = 16;
  const terrain = new Uint8Array(w * h).fill(0);
  terrainFn?.(terrain, w);
  const records: DeployRecord[] = Array.from({ length: 115 }, () => emptyDeployRecord());
  for (const p of placed) records[p.slot] = { ...emptyDeployRecord(), personId: p.personId, x: p.x, y: p.y, faction: p.faction, aiMode: 1 };
  const maxId = Math.max(...placed.map((p) => p.personId));
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: extra.enemyLeader ?? null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w, h, terrain },
    persons: Array.from({ length: maxId + 1 }, (_, i) => ({ ...person(i, classOf(i)), level: extra.level ?? 1, mpBase: extra.mpBase ?? 10 })),
    classes: extra.classes ?? CLASSES,
    tactics: extra.tactics,
    moveTable: extra.moveTable ?? MOVE_TABLE,
    items: ITEMS,
  });
}

describe('다친 유닛(`0x43c37a` + `0x43cf0f`)', () => {
  const base = (): Placed[] => [
    { slot: 0, personId: 0, x: 14, y: 2, faction: Faction.Player },
    { slot: 35, personId: 1, x: 1, y: 2, faction: Faction.Enemy },
    { slot: 36, personId: 2, x: 7, y: 2, faction: Faction.Enemy },
  ];

  it('HP 가 40% 이하이면 공격하러 가지 않고 적 총대장(슬롯 35) 쪽으로 물러난다', () => {
    const s = makeSession(base());
    const u = s.unitOfPerson(2)!;
    // 멀쩡하면 아군 쪽(오른쪽)으로 다가간다.
    expect(planAiAction(s, u.slot, RNG).moveTo!.x).toBeGreaterThan(7);
    u.hp = Math.floor((u.maxHp * 2) / 5);
    const plan = planAiAction(s, u.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo!.x).toBeLessThan(7);
  });

  it('요새류 지형(18~22) 칸에는 +50 이 얹혀, 이동 범위 안에 있으면 그리로 간다', () => {
    const s = makeSession(base(), (t, w) => {
      t[5 * w + 8] = CASTLE;
    });
    const u = s.unitOfPerson(2)!;
    u.hp = 1;
    expect(planAiAction(s, u.slot, RNG).moveTo).toEqual({ x: 8, y: 5 });
  });

  it('제자리형(내부 모드 2)은 다쳐도 물러나지 않는다', () => {
    const s = makeSession(base());
    const u = s.unitOfPerson(2)!;
    u.aiMode = AiMode.StationaryAttackOnly;
    u.hp = 1;
    expect(planAiAction(s, u.slot, RNG).moveTo).toBeNull();
  });

  it('적 총대장 자신(슬롯 35)은 물러나지 않고 원래 모드대로 움직인다', () => {
    const s = makeSession([
      { slot: 0, personId: 0, x: 12, y: 2, faction: Faction.Player },
      { slot: 35, personId: 1, x: 7, y: 2, faction: Faction.Enemy },
    ]);
    const u = s.unitOfPerson(1)!;
    u.hp = 1;
    expect(planAiAction(s, u.slot, RNG).moveTo!.x).toBeGreaterThan(7);
  });
});

describe('목표 유닛이 가려는 칸은 점수 0(`0x4BD3B0`)', () => {
  it('따라가는 유닛은 대장의 목표 좌표 칸을 고르지 않는다', () => {
    const placed: Placed[] = [
      { slot: 0, personId: 0, x: 15, y: 15, faction: Faction.Player },
      { slot: 35, personId: 1, x: 4, y: 6, faction: Faction.Enemy },
      { slot: 36, personId: 2, x: 4, y: 2, faction: Faction.Enemy },
    ];
    // 대조: 대장의 목표 좌표가 없으면(모드 1) 따라가는 유닛은 대장 바로 위 칸(4,5)에 선다.
    const s0 = makeSession(placed);
    const f0 = s0.unitOfPerson(2)!;
    f0.aiMode = AiMode.ChaseTarget;
    f0.aiTargetPerson = 1;
    expect(planAiAction(s0, f0.slot, RNG).moveTo).toEqual({ x: 4, y: 5 });

    const s = makeSession(placed);
    const leader = s.unitOfPerson(1)!;
    leader.aiMode = AiMode.ChaseTargetNoAttack;
    leader.aiTargetPerson = 0xffff;
    leader.aiTargetX = 4;
    leader.aiTargetY = 5;
    const f = s.unitOfPerson(2)!;
    f.aiMode = AiMode.ChaseTarget;
    f.aiTargetPerson = 1;
    const plan = planAiAction(s, f.slot, RNG);
    // (4,5) 는 0 점이 되고, 이동 범위 안의 다른 대장 이웃 칸이 없어 제자리에 남는다.
    expect(plan.moveTo).toBeNull();
  });
});

describe('모드 4(공격 안 하는 추적)에서 목적지 경로가 없을 때', () => {
  it('제자리 대기가 아니라 가장 가까운 적 쪽 경로를 타고, 공격은 하지 않는다', () => {
    const s = makeSession(
      [
        { slot: 0, personId: 0, x: 12, y: 2, faction: Faction.Player },
        { slot: 35, personId: 1, x: 4, y: 2, faction: Faction.Enemy },
      ],
      (t, w) => {
        for (const [x, y] of [[2, 9], [1, 10], [3, 10], [2, 11]] as const) t[y * w + x] = WALL;
      },
    );
    const u = s.unitOfPerson(1)!;
    u.aiMode = AiMode.ChaseTargetNoAttack;
    u.aiTargetPerson = 0xffff;
    u.aiTargetX = 2;
    u.aiTargetY = 10;
    const plan = planAiAction(s, u.slot, RNG);
    expect(plan.action).toBe('wait');
    expect(plan.moveTo!.x).toBeGreaterThan(4);
  });
});

describe('칠 수 있는 적은 공격 격자로 찾는다(`0x43c37a` → `0x43a4a8` flags 8)', () => {
  it('공격 범위가 없는 병과(attackRange 11)는 적극 공격 모드여도 다가가지 않는다', () => {
    const s = makeSession(
      [
        { slot: 0, personId: 0, x: 12, y: 2, faction: Faction.Player },
        { slot: 35, personId: 1, x: 4, y: 2, faction: Faction.Enemy },
      ],
      undefined,
      (p) => (p === 1 ? 7 : 3),
    );
    expect(planAiAction(s, s.unitOfPerson(1)!.slot, RNG).moveTo).toBeNull();
  });

  it('이동력 안에 칠 적이 있으면(모드 3) 다가가 공격하고, 없으면 제자리', () => {
    const near = makeSession([
      { slot: 0, personId: 0, x: 8, y: 2, faction: Faction.Player },
      { slot: 35, personId: 1, x: 4, y: 2, faction: Faction.Enemy },
    ]);
    const a = near.unitOfPerson(1)!;
    a.aiMode = AiMode.AttackIfReachable;
    const p = planAiAction(near, a.slot, RNG);
    expect(p.action).toBe('attack');
    expect(p.moveTo).toEqual({ x: 7, y: 2 });

    const far = makeSession([
      { slot: 0, personId: 0, x: 12, y: 2, faction: Faction.Player },
      { slot: 35, personId: 1, x: 4, y: 2, faction: Faction.Enemy },
    ]);
    const b = far.unitOfPerson(1)!;
    b.aiMode = AiMode.AttackIfReachable;
    expect(planAiAction(far, b.slot, RNG).moveTo).toBeNull();
  });
});

describe.skipIf(!hasDataDir)('자기 회복 책략은 지금 칸이 사정 안인 칸에서만(`0x438726` 칸 점유 수집)', () => {
  // 소보급(39): 사정 13 = 거리 1~4 마름모, 병과 27 이 Lv1 에 배운다. 이동력 6 인 다친 적 총대장(슬롯 35, 물러나기 없음).
  async function plan(fortressX: number | null) {
    const m = parseMaster(await new NodeGameFiles(DATA_DIR).read('DATA.E5'));
    const c6: Class = { ...CLASS, move: 6 };
    const s = makeSession(
      [
        { slot: 0, personId: 0, x: 14, y: 2, faction: Faction.Player },
        { slot: 35, personId: 1, x: 4, y: 2, faction: Faction.Enemy },
      ],
      (t, w) => {
        if (fortressX !== null) t[2 * w + fortressX] = CASTLE;
      },
      (p) => (p === 1 ? 27 : 3),
      { classes: new Array(53).fill(c6), tactics: m.tactics, level: 5, mpBase: 30 },
    );
    const u = s.unitOfPerson(1)!;
    u.hp = 1;
    return planAiAction(s, u.slot, RNG);
  }

  it('요새가 6칸 밖(지금 칸이 사정 밖)이면 요새로 옮기기만 하고 자기 회복은 하지 않는다', async () => {
    expect(await plan(10)).toMatchObject({ moveTo: { x: 10, y: 2 }, action: 'wait' });
  });

  it('요새가 4칸 안(지금 칸이 사정 안)이면 요새로 옮겨 자기 회복, 효과 중심은 옮긴 칸', async () => {
    expect(await plan(8)).toMatchObject({ moveTo: { x: 8, y: 2 }, action: 'tactic', targetSlot: 35, tacticId: 39, tacticCenter: { x: 8, y: 2 } });
  });
});

describe('공격 점수(`0x43abc0`)', () => {
  const pair: Placed[] = [
    { slot: 0, personId: 0, x: 5, y: 5, faction: Faction.Player },
    { slot: 36, personId: 1, x: 6, y: 5, faction: Faction.Enemy },
  ];
  const score = (s: BattleSession, from?: { x: number; y: number }): number => {
    const u = s.unitOfPerson(1)!;
    return attackScoreAgainst(s, AiMode.Aggressive, u, s.unitOfPerson(0)!, s.setup.enemyLeader, from ?? { x: u.x, y: u.y });
  };

  it('다친 대상은 HP×100/최대 의 몫이 40 이하인지로 본다(40.5% 는 다친 것, 41% 는 아님)', () => {
    const at = (hp: number): number => {
      const s = makeSession(pair);
      Object.assign(s.units[0]!, { hp, maxHp: 2000 });
      return score(s);
    };
    expect(at(819)).toBe(at(800));
    expect(at(820)).toBeLessThan(at(819));
  });

  it('예상 피해의 공격자 지형 효과는 옮겨 갈 칸이 아니라 지금 서 있는 칸 것이다(`0x43dd5b` → `0x4419ae`)', () => {
    const FORT = 5;
    const table = MOVE_TABLE.map((r) => ({ ...r, terrainEffect: r.terrainEffect.map((_, t) => (t === FORT ? 30 : 10)) }));
    const at = (fortX: number, from: { x: number; y: number }): number => {
      const s = makeSession([pair[0]!, { ...pair[1]!, x: 9 }], (t, w) => { t[5 * w + fortX] = FORT; }, undefined, { moveTable: table });
      Object.assign(s.unitOfPerson(0)!, { maxHp: 600, hp: 600 });
      return score(s, from);
    };
    const step = { x: 6, y: 5 };
    expect(at(6, step)).toBe(at(12, step));
    expect(at(9, step)).toBeGreaterThan(at(12, step));
  });
});

describe('AI 공격 실행(`0x43cbeb`)', () => {
  it('우군도 적 총대장에 +8 을 준다(`0x43ad67`) — 같은 조건이면 총대장을 고른다', () => {
    const pick = (enemyLeader: number): number | null => {
      const s = makeSession(
        [
          { slot: 0, personId: 0, x: 15, y: 15, faction: Faction.Player },
          { slot: 16, personId: 1, x: 5, y: 5, faction: Faction.Ally },
          { slot: 35, personId: 4, x: 14, y: 2, faction: Faction.Enemy }, // 슬롯 35 는 늘 +8 이라 멀리 둔다
          { slot: 40, personId: 2, x: 5, y: 4, faction: Faction.Enemy },
          { slot: 41, personId: 3, x: 5, y: 6, faction: Faction.Enemy },
        ],
        undefined,
        undefined,
        { enemyLeader },
      );
      const u = s.unitOfPerson(1)!;
      u.aiMode = AiMode.StationaryAttackOnly;
      const target = planAiAction(s, u.slot, RNG).targetSlot;
      return target === null ? null : s.units[target]!.personId;
    };
    expect(pick(2)).toBe(2);
    expect(pick(3)).toBe(3);
  });

  it('점수가 0 이어도(책략을 못 쓰는 책략가) 옆의 적을 때리고, 여럿이면 공격 범위 순서의 마지막 유닛', () => {
    const s = makeSession(
      [
        { slot: 0, personId: 0, x: 5, y: 4, faction: Faction.Player },
        { slot: 1, personId: 1, x: 5, y: 6, faction: Faction.Player },
        { slot: 36, personId: 2, x: 5, y: 5, faction: Faction.Enemy },
      ],
      undefined,
      (p) => (p === 2 ? 24 : 3),
    );
    const u = s.unitOfPerson(2)!;
    u.aiMode = AiMode.StationaryAttackOnly;
    for (const t of [0, 1]) expect(attackScoreAgainst(s, u.aiMode, u, s.units[t]!, null, { x: 5, y: 5 })).toBe(0);
    const both = planAiAction(s, u.slot, RNG);
    const order = attackCells(1, 5, 5, 16, 16).map((c) => s.unitAt(c.x, c.y)?.slot).filter((x) => x !== undefined);
    expect(both).toEqual({ moveTo: null, action: 'attack', targetSlot: order.at(-1) });
    const other = both.targetSlot === 0 ? 1 : 0;
    s.units[both.targetSlot!]!.hp = 0;
    expect(planAiAction(s, u.slot, RNG)).toMatchObject({ action: 'attack', targetSlot: other });
    s.units[other]!.hp = 0;
    expect(planAiAction(s, u.slot, RNG).action).toBe('wait');
  });

  it('공격 안 하는 추적(내부 모드 4)은 옆에 적이 있어도 치지 않는다', () => {
    const s = makeSession([
      { slot: 0, personId: 0, x: 5, y: 4, faction: Faction.Player },
      { slot: 36, personId: 1, x: 5, y: 5, faction: Faction.Enemy },
    ]);
    const u = s.unitOfPerson(1)!;
    Object.assign(u, { aiMode: AiMode.ChaseTargetNoAttack, aiTargetPerson: 0xffff, aiTargetX: 5, aiTargetY: 5 });
    expect(planAiAction(s, u.slot, RNG).action).toBe('wait');
  });
});

describe.skipIf(!hasDataDir)('회복 책략 점수(`0x43b8de`, 필요한지는 `0x43c2e4`)', () => {
  async function field(hp: Record<number, number>, soldier = false) {
    const m = parseMaster(await new NodeGameFiles(DATA_DIR).read('DATA.E5'));
    const id = soldier ? 0xae : 1;
    const s = makeSession(
      [
        { slot: 0, personId: 0, x: 14, y: 14, faction: Faction.Player },
        { slot: 1, personId: 4, x: 14, y: 13, faction: Faction.Player },
        { slot: 36, personId: id, x: 5, y: 5, faction: Faction.Enemy },
        { slot: 37, personId: id + 1, x: 5, y: 6, faction: Faction.Enemy },
        { slot: 38, personId: id + 2, x: 5, y: 7, faction: Faction.Enemy },
      ],
      undefined,
      (p) => (p === id ? 29 : 3),
      { tactics: m.tactics, level: 40, mpBase: 100 },
    );
    for (const k of [0, 1, 2]) Object.assign(s.unitOfPerson(id + k)!, { maxHp: 1000, hp: hp[k] ?? 1000 });
    return { s, id };
  }
  /** k = 시전자(0)·다친 부대(1·2). */
  const score = ({ s, id }: Awaited<ReturnType<typeof field>>, tactic: number, k: number): number => {
    const u = s.unitOfPerson(id + k)!;
    return tacticTargetScore(s, s.unitOfPerson(id)!, u, tactic, { x: u.x, y: u.y });
  };

  it('이름 있는 장수는 HP 2/5 이하, 병사는 1/5 이하일 때만 점수가 있다', async () => {
    expect(score(await field({ 1: 400 }), 39, 1)).toBeGreaterThanOrEqual(50);
    expect(score(await field({ 1: 401 }), 39, 1)).toBe(0);
    expect(score(await field({ 1: 200 }, true), 39, 1)).toBeGreaterThanOrEqual(50);
    expect(score(await field({ 1: 201 }, true), 39, 1)).toBe(0);
  });

  it('범위 회복(41)은 범위 안 다친 부대마다 더하고, 시전자는 옮겨 갈 칸이 아니라 지금 칸에 있는 것으로 센다', async () => {
    const alone = score(await field({ 1: 300 }), 41, 1);
    expect(score(await field({ 1: 300, 2: 500 }), 41, 1)).toBeGreaterThan(alone);
    expect(score(await field({ 1: 300, 0: 500 }), 41, 1)).toBeGreaterThan(alone);
    expect(score(await field({ 1: 300, 0: 600 }), 41, 1)).toBe(alone);
  });

  it('혼란(32) 명중이 35 미만이면 범위 보너스도 없이 0(`0x43bbe4`)', async () => {
    const f = await field({});
    const [u, mate, caster] = [f.s.unitOfPerson(0)!, f.s.unitOfPerson(4)!, f.s.unitOfPerson(f.id)!];
    const at = (level: number): number => {
      Object.assign(u, { x: 5, y: 9, maxHp: 1000, hp: 1000 });
      Object.assign(mate, { x: 5, y: 10, maxHp: 1000, hp: 1000 }); // 범위 안의 다른 부대 = 보너스 +3
      u.level = level;
      return tacticTargetScore(f.s, caster, u, 32, { x: u.x, y: u.y });
    };
    u.aptitudes = [100, 100, 100, 100, 100];
    expect(at(1)).toBe(33);
    u.aptitudes = [255, 255, 255, 255, 255];
    expect(at(99)).toBe(0);
  });
});
