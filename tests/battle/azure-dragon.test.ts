// 청룡(64)·팔진도(38)·현무(66)의 적용을 원작 함수(에뮬레이터)와 맞대어 고친 것. 근거는 각 it 의 EXE 주소.
import { describe, expect, it } from 'vitest';
import { resolveTacticCast } from '../../src/battle/battleActions.js';
import { Rng } from '../../src/battle/rng.js';
import { tacticTargetCells } from '../../src/battle/tactics.js';
import { hasDataDir } from '../helpers.js';
import { setup } from './resultSetup.js';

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

describe.skipIf(!hasDataDir)('청룡(64, `0x427536`)', () => {
  const scene = () => {
    const b = setup();
    Object.assign(b.foe2, { x: 5, y: 4 });
    b.sou.mp = b.sou.maxMp = 100;
    return b;
  };
  it('고른 칸이 아니라 시전자 둘레의 적을 다섯 번 뽑아 친다. 같은 부대가 거듭 맞을 수 있다', () => {
    const { session, sou, foe, foe2 } = scene();
    const cells = tacticTargetCells(session, sou.slot, 64, { x: foe.x, y: foe.y });
    expect(cells).toEqual(tacticTargetCells(session, sou.slot, 64, { x: 0, y: 0 }));
    const order = cells.flatMap((c) => session.unitAt(c.x, c.y) ?? []).filter((u) => u === foe || u === foe2);
    // [뽑기, 분산] × 5
    const res = resolveTacticCast(session, sou.slot, 64, cells, new SeqRng([0, 1, 1, 1, 0, 1, 0, 1, 1, 1]));
    expect(res.targets.map((t) => t.slot)).toEqual([0, 1, 0, 0, 1].map((i) => order[i]!.slot));
    expect(res.targets.every((t) => t.hpDamage > 0)).toBe(true);
    expect(foe.hp + foe2.hp).toBe(400 - res.targets.reduce((a, t) => a + t.hpDamage, 0));
  });

  it('쓰러진 부대가 다시 뽑히면 횟수에 넣지 않고 목록에서 빼며, 모두 쓰러지면 거기서 끝난다', () => {
    const { session, sou, foe, foe2 } = scene();
    foe.hp = foe2.hp = 1;
    const res = resolveTacticCast(session, sou.slot, 64, tacticTargetCells(session, sou.slot, 64, foe), new SeqRng());
    expect(res.targets).toHaveLength(2);
    expect([foe.hp, foe2.hp]).toEqual([0, 0]);
  });
});

describe.skipIf(!hasDataDir)('전 능력 상승(0xAF)', () => {
  it('이동 단계는 현무(66)만 올리고 팔진도(38)는 올리지 않는다(`0x424cbd`~`0x424d2a`)', () => {
    const cast = (id: number, kind: number): number[] => {
      const { session, sou, foe } = setup();
      const r = resolveTacticCast(session, sou.slot, id, [{ x: foe.x, y: foe.y }], new SeqRng([kind]));
      expect(r.targets[0]!.kind).toBe(0xaf);
      return foe.buffs;
    };
    expect(cast(38, 6)[5]).toBe(3);
    expect(cast(66, 5)[5]).toBe(6);
  });
});
