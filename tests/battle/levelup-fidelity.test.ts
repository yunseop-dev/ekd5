// 경험치 레벨업·레벨 상승 도구·독의 HP 처리를 원작 함수(에뮬레이터)와 맞대어 고친 것. 근거는 각 it 의 EXE 주소.
import { describe, expect, it } from 'vitest';
import { resolveItemUse, resolveTacticCast } from '../../src/battle/battleActions.js';
import { resolveAttack } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { Rng } from '../../src/battle/rng.js';
import { runTurnStart } from '../../src/battle/turnStart.js';
import { Ailment } from '../../src/battle/types.js';
import { hasDataDir } from '../helpers.js';
import { itemOfEffect, setup } from './resultSetup.js';

/** 정해 둔 난수. percent 는 늘 성공, below 는 순서대로 꺼내 쓰고 다 쓰면 0. */
class SeqRng extends Rng {
  private readonly seq: number[];
  constructor(seq: number[] = []) {
    super(1);
    this.seq = seq;
  }
  override percent(p: number): boolean {
    return p > 0;
  }
  override below(): number {
    return this.seq.shift() ?? 0;
  }
}

describe.skipIf(!hasDataDir)('레벨업과 HP·MP', () => {
  const ready = () => {
    const b = setup();
    b.session.refreshMaxHpMp(b.sou);
    Object.assign(b.sou, { exp: 99, hp: b.sou.maxHp, mp: b.sou.maxMp });
    return b;
  };
  it('경험치로 레벨이 오르면 최대치만 오르고 지금 HP·MP 는 그대로다(`0x408d42` → `0x407758`) — 공격', () => {
    const { session, sou, foe } = ready();
    const { hp, maxHp, level } = sou;
    foe.hp = 1;
    resolveAttack(session, sou.slot, foe.slot, new SeqRng());
    expect(sou.level).toBeGreaterThan(level);
    expect(sou.maxHp).toBeGreaterThan(maxHp);
    expect(sou.hp).toBe(hp);
  });

  it('책략도 같다', () => {
    const { session, sou, foe } = ready();
    const { hp, maxHp, mp } = sou;
    const r = resolveTacticCast(session, sou.slot, 0, [{ x: foe.x, y: foe.y }], new SeqRng());
    expect(r.casterLevelUps).toBe(1);
    expect(sou.maxHp).toBeGreaterThan(maxHp);
    expect([sou.hp, sou.mp]).toEqual([hp, Math.max(0, mp - r.mpPaid)]);
  });

  it('레벨업은 반격보다 먼저다(`0x406851`: 경험치 `0x405fcc` → 반격 `0x4066fa`) — 오른 방어로 반격을 받는다', () => {
    const counter = (exp: number) => {
      const b = ready();
      b.sou.exp = exp;
      b.foe.hp = b.foe.maxHp = 500;
      const r = resolveAttack(b.session, b.sou.slot, b.foe.slot, new SeqRng());
      expect(r.counter).not.toBeNull();
      const def = computeCombatStats(b.sou, b.session.getClasses(), b.session.getItems()).def;
      return { def, dmg: r.counter!.strikes[0]!.damage };
    };
    const stay = counter(0);
    const up = counter(99);
    expect(up.def).toBeGreaterThan(stay.def);
    expect(up.dmg).toBeLessThan(stay.dmg);
  });

  it('레벨 상승 도구(`0x41f929`)는 레벨업과 상관없이 끝에 HP·MP 를 가득 채운다(`0x41f9f8`)', () => {
    const { session, foe } = setup();
    const id = itemOfEffect(session, 0x4b);
    session.itemBag.set(id, 1);
    Object.assign(foe, { hp: 5, maxMp: 40, mp: 1 });
    expect(resolveItemUse(session, id, foe.slot)!.levelUps).toBe(0); // 병사는 경험치를 얻지 않는다
    expect([foe.hp, foe.mp]).toEqual([foe.maxHp, foe.maxMp]);
  });

  it('독은 HP 가 피해 이하면 HP 1 을 남긴다(`0x44ffb8`)', () => {
    const { session, foe } = setup();
    Object.assign(foe, { ailments: Ailment.Poison, hp: 15 });
    foe.aptitudes[4] = 0;
    runTurnStart(session, 'enemy');
    expect(foe.hp).toBe(1);
  });
});
