// 책략 명중률의 대상 검사를 원작 함수(에뮬레이터)와 맞대어 고친 것. 근거는 각 it 의 EXE 주소.
import { describe, expect, it } from 'vitest';
import { castAt } from '../../src/battle/battleActions.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import type { BattleSession } from '../../src/battle/session.js';
import { tacticHitChance, tacticWasted } from '../../src/battle/tactics.js';
import { Ailment, type BattleUnit } from '../../src/battle/types.js';
import { hasDataDir } from '../helpers.js';
import { setup } from './resultSetup.js';

const chance = (s: BattleSession, id: number, c: BattleUnit, t: BattleUnit): number => {
  const st = (u: BattleUnit) => computeCombatStats(u, s.getClasses(), s.getItems());
  return tacticHitChance(id, c, t, st(c), st(t), false, s.setup.enemyLeader);
};
describe.skipIf(!hasDataDir)('소용없는 대상(`0x422aba`)은 명중률 0', () => {
  it('AI 시전자: 이미 걸린 상태이상, 단계 2 하강, 단계 4 이상 상승, 가득 찬 회복은 0 이고 혼란 100% 보다 앞선다', () => {
    const { session, sou, foe, foe2 } = setup();
    expect(chance(session, 32, foe, sou)).toBeGreaterThan(0);
    sou.ailments = Ailment.Confusion;
    expect(chance(session, 32, foe, sou)).toBe(0);
    expect(chance(session, 36, foe, sou)).toBe(100); // 부동은 아직이고 혼란 중이라 100
    sou.buffs[1] = 2;
    expect(chance(session, 30, foe, sou)).toBe(0);
    sou.buffs[1] = 1; // 정확히 2 일 때만 막는다(`0x422cdc`)
    expect(chance(session, 30, foe, sou)).toBe(100);
    foe2.buffs[1] = 4;
    expect(chance(session, 56, foe, foe2)).toBe(0);
    foe2.buffs[5] = 6;
    expect(chance(session, 48, foe, foe2)).toBe(100); // 강행은 검사가 없다
    expect(chance(session, 42, foe, foe2)).toBe(0);
    foe2.hp--;
    expect(chance(session, 42, foe, foe2)).toBe(100);
  });

  it('사람이 조작하는 시전자(+0x0E = 7)는 막지 않는다. 회귀를 자기에게 쓰는 것만 누구든 안 된다', () => {
    const { session, sou, foe } = setup();
    foe.ailments = Ailment.Confusion;
    expect(chance(session, 32, sou, foe)).toBe(100);
    expect(tacticWasted(57, sou, sou)).toBe(true);
  });

  it('AI 의 범위 하강 책략은 범위 안에서 이미 내려간 부대의 단계를 더 내리지 않는다', () => {
    const { session, sou, mate, foe } = setup();
    Object.assign(mate, { x: 5, y: 4 });
    sou.ailments = mate.ailments = Ailment.Confusion;
    mate.buffs[1] = 2;
    castAt(session, foe.slot, 30, sou);
    expect([sou.buffs[1], mate.buffs[1]]).toEqual([0, 2]);
  });
});

describe.skipIf(!hasDataDir)('해일·현혹(`0x43dbaf`~`0x43dc1b`)', () => {
  it('유닛 0번과 적 총대장에게는 듣지 않는다', () => {
    const { session, sou, foe, foe2 } = setup();
    session.setup.enemyLeader = foe.personId;
    for (const id of [9, 21]) {
      expect(chance(session, id, sou, foe)).toBe(0);
      expect(chance(session, id, sou, foe2)).toBeGreaterThan(0);
      expect(chance(session, id, foe, sou)).toBe(0);
    }
  });
});
