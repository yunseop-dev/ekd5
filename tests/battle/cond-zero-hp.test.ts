// HP 0 이지만 아직 퇴장하지 않은 유닛(반격으로 쓰러진 직후)을 전투 조건이 어떻게 보는가.
// 원작: 0x25(`0x45d36a`)·0x26(`0x45d49e`)·0x2e(`0x45cfc3`)는 HP > 0 을 보고, 0x41(`0x44e93d`)·0x36·승패는 보지 않는다.
import { describe, expect, it } from 'vitest';
import type { Arg, Instruction } from '../../src/data/eex.js';
import type { SceneRenderer } from '../../src/scene/renderer.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction, UnitStatus } from '../../src/battle/types.js';
import { evalCond } from '../../src/vm/cond.js';
import { GameState } from '../../src/vm/state.js';

const ALLY = 1;
const NPC = 3;
const ENEMY = 200;
const ENEMY2 = 201;
const [ANY, ANY_ALLY, ANY_ENEMY] = [0x400, 0x401, 0x402];

/** 아군(3,2) · 우군(5,2) · 적(3,5) · 적2(4,5). */
function make(): { state: GameState; battle: BattleSession } {
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: ALLY, x: 3, y: 2, faction: Faction.Player };
  records[15] = { ...emptyDeployRecord(), personId: NPC, x: 5, y: 2, faction: Faction.Ally };
  records[35] = { ...emptyDeployRecord(), personId: ENEMY, x: 3, y: 5, faction: Faction.Enemy };
  records[36] = { ...emptyDeployRecord(), personId: ENEMY2, x: 4, y: 5, faction: Faction.Enemy };
  const battle = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: ENEMY, allyLeader: ALLY, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 10, h: 10, terrain: new Uint8Array(100) },
    persons: [],
    classes: [],
    moveTable: [],
    items: [],
  });
  const state = new GameState();
  state.battle = battle;
  return { state, battle };
}

const zeroHp = (b: BattleSession, person: number): void => {
  b.unitOfPerson(person)!.hp = 0;
};
const cond = (state: GameState, op: number, args: Arg[]): Promise<boolean> =>
  evalCond([0, op, args] as Instruction, state, {} as SceneRenderer);
const unitAt = (s: GameState, ref: number, x: number, y: number) => cond(s, 0x25, [[2, ref], [4, x], [4, y]]);
const inArea = (s: GameState, ref: number, r: [number, number, number, number]) => cond(s, 0x26, [[2, ref], ...r.map((v): Arg => [4, v])]);
/** 사각형 안 유닛 수 == n. */
const count = (s: GameState, faction: number, n: number, r: [number, number, number, number]) =>
  cond(s, 0x41, [[3, faction], [4, n], [36, 2], [63, 1], ...r.map((v): Arg => [4, v])]);

describe('HP 0 유닛과 전투 조건', () => {
  it.each([
    ['장수 지정', ALLY, ALLY, 3, 2],
    ['누구나', ANY, ALLY, 3, 2],
    ['아군 아무나(출진)', ANY_ALLY, ALLY, 3, 2],
    ['아군 아무나(우군)', ANY_ALLY, NPC, 5, 2],
    ['적군 아무나', ANY_ENEMY, ENEMY, 3, 5],
  ])('0x25·0x26 %s: HP 1 이면 참, HP 0 이면 거짓', async (_name, ref, person, x, y) => {
    const { state, battle } = make();
    battle.unitOfPerson(person)!.hp = 1;
    expect(await unitAt(state, ref, x, y)).toBe(true);
    expect(await inArea(state, ref, [x, y, x, y])).toBe(true);
    zeroHp(battle, person);
    expect(battle.unitOfPerson(person)!.status).toBe(UnitStatus.OnMap);
    expect(await unitAt(state, ref, x, y)).toBe(false);
    expect(await inArea(state, ref, [x, y, x, y])).toBe(false);
  });

  it('0x26: HP 0 유닛 말고 산 유닛이 구역에 더 있으면 참', async () => {
    const { state, battle } = make();
    zeroHp(battle, ENEMY);
    expect(await inArea(state, ANY_ENEMY, [3, 5, 4, 5])).toBe(true);
    zeroHp(battle, ENEMY2);
    expect(await inArea(state, ANY_ENEMY, [3, 5, 4, 5])).toBe(false);
  });

  it('0x41 유닛 수는 HP 를 보지 않는다: 퇴장 전에는 「0명」이 거짓, 퇴장하면 참', async () => {
    const { state, battle } = make();
    zeroHp(battle, ALLY);
    expect(await count(state, 0, 0, [3, 2, 3, 2])).toBe(false);
    expect(await count(state, 0, 1, [3, 2, 3, 2])).toBe(true);
    battle.withdrawZeroHp();
    expect(await count(state, 0, 0, [3, 2, 3, 2])).toBe(true);
  });

  it('0x2e 인접은 어느 쪽이든 HP 0 이면 거짓', async () => {
    const adjacent = (s: GameState, b: number) => cond(s, 0x2e, [[2, ENEMY], [2, b], [38, 1]]);
    for (const dead of [ENEMY, ENEMY2]) {
      const { state, battle } = make();
      expect(await adjacent(state, ENEMY2)).toBe(true);
      expect(await adjacent(state, ANY_ENEMY)).toBe(true);
      zeroHp(battle, dead);
      expect(await adjacent(state, ENEMY2)).toBe(false);
      expect(await adjacent(state, ANY_ENEMY)).toBe(false);
    }
  });

  it('0x36 은 HP 0 을 값 0 으로 비교하고, 승패는 퇴장한 뒤에야 참', async () => {
    const { state, battle } = make();
    zeroHp(battle, ENEMY);
    zeroHp(battle, ALLY);
    expect(await cond(state, 0x36, [[2, ENEMY], [35, 7], [4, 0], [36, 2]])).toBe(true);
    expect(await cond(state, 0x42, [])).toBe(false);
    expect(await cond(state, 0x43, [])).toBe(false);
    battle.withdrawZeroHp();
    expect(await cond(state, 0x42, [])).toBe(true);
    expect(await cond(state, 0x43, [])).toBe(true);
  });
});
