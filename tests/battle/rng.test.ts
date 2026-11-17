// 난수 LCG. 근거: ekd5-battle-notes-formula.md 0.1.
import { describe, expect, it } from 'vitest';
import { Rng, ScriptedRng } from '../../src/battle/rng.js';

describe('Rng', () => {
  it('rand15: seed = seed*0x41C64E6D + 0x3039(32비트 랩), (seed>>16)&0x7FFF', () => {
    const rng = new Rng(1);
    const expectedSeed = (Math.imul(1, 0x41c64e6d) + 0x3039) >>> 0;
    const v = rng.rand15();
    expect(rng.getSeed()).toBe(expectedSeed);
    expect(v).toBe((expectedSeed >>> 16) & 0x7fff);
  });

  it('같은 시드는 같은 수열을 낸다(재현성)', () => {
    const a = new Rng(12345);
    const b = new Rng(12345);
    const seqA = Array.from({ length: 20 }, () => a.below(100));
    const seqB = Array.from({ length: 20 }, () => b.below(100));
    expect(seqA).toEqual(seqB);
  });

  it('다른 시드는 (대개) 다른 수열을 낸다', () => {
    const a = new Rng(1);
    const b = new Rng(2);
    const seqA = Array.from({ length: 10 }, () => a.below(1000));
    const seqB = Array.from({ length: 10 }, () => b.below(1000));
    expect(seqA).not.toEqual(seqB);
  });

  it('below(n): n<2 면 0, 그 밖은 rand15() % n', () => {
    const rng = new Rng(777);
    expect(rng.below(0)).toBe(0);
    expect(rng.below(1)).toBe(0);
    const rng2 = new Rng(777);
    const raw = rng2.rand15();
    const rng3 = new Rng(777);
    expect(rng3.below(7)).toBe(raw % 7);
  });

  it('percent(p): below(100) < p', () => {
    const rng = new Rng(42);
    const below = new Rng(42).below(100);
    expect(rng.percent(50)).toBe(below < 50);
  });

  it('setSeed 로 리셋하면 같은 지점부터 다시 재생된다', () => {
    const rng = new Rng(9);
    rng.rand15();
    rng.rand15();
    const mid = rng.getSeed();
    const v1 = rng.below(100);
    rng.setSeed(mid);
    const v2 = rng.below(100);
    expect(v1).toBe(v2);
  });

  it('ScriptedRng: 지정한 below() 결과를 순서대로 재생한다(테스트 전용 결정적 시퀀스)', () => {
    const rng = new ScriptedRng([5, 93, 2]);
    expect(rng.below(100)).toBe(5);
    expect(rng.percent(94)).toBe(true); // 2번째 큐 값 93 사용 → below(100)=93, 93<94
    expect(rng.below(7)).toBe(2 % 7); // 3번째 큐 값 2, below(7)=2%7
  });

  it('ScriptedRng 큐 소진하면 에러', () => {
    const rng = new ScriptedRng([1]);
    rng.below(100);
    expect(() => rng.below(100)).toThrow();
  });
});
