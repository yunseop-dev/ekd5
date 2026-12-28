// 공격 전 창의 「명중 N%」와 실제 판정이 같은 확률인가(play-bugs44). 계기: 예상 94% 공격이 10번쯤 중 3번 빗나갔다는 플레이 기록.
// 원작은 창(`0x442830`)과 판정(`0x43d5e3` → Rand_Percent `0x482090`)이 같은 함수 `0x43d61d` 를 부른다.
import { describe, expect, it } from 'vitest';
import { resolveAttack } from '../../src/battle/combat.js';
import { Rng } from '../../src/battle/rng.js';
import { attackPreview } from '../../src/scene/battleUi/preview.js';
import { session00 } from './hudFixture.js';

/** 순발 상승·하락 단계를 바꿔 가며 예상 명중과 실제 명중 비율을 센다(첫 타만). */
function sample(attacker: number, target: number, n: number, attackerBuff: number, targetBuff: number): { rate: number; hit: number } {
  const s = session00();
  const a = s.units[attacker]!;
  const t = s.units[target]!;
  const snap = structuredClone({ a: { ...a }, t: { ...t } });
  const reset = (): void => {
    Object.assign(a, structuredClone(snap.a));
    Object.assign(t, structuredClone(snap.t));
    a.buffs[3] = attackerBuff;
    t.buffs[3] = targetBuff;
  };
  reset();
  const rate = attackPreview(s, attacker, target)!.hitRate;
  const rng = new Rng(20260729);
  let hit = 0;
  for (let i = 0; i < n; i++) {
    reset();
    if (resolveAttack(s, attacker, target, rng).strikes[0]!.hit) hit++;
  }
  return { rate, hit: (hit * 100) / n };
}

describe('예상 명중 = 실제 명중', () => {
  it('공격 1만 번의 명중 비율이 창에 적힌 확률과 1.5%p 안에서 같다', () => {
    const rates = new Set<number>();
    for (const [a, t] of [[0, 35], [35, 0]] as const)
      for (const [ab, tb] of [[3, 3], [6, 3], [3, 6], [0, 3]] as const) {
        const r = sample(a, t, 10000, ab, tb);
        rates.add(r.rate);
        expect(Math.abs(r.hit - r.rate), `${a}→${t} 예상 ${r.rate} 실제 ${r.hit}`).toBeLessThan(1.5);
      }
    expect(rates.size).toBeGreaterThan(2); // 서로 다른 확률에서 확인했다
  });
});
