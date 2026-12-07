// 공격 전 「손해·명중」 미리보기(vid-hud D23)·AI 행동 전 미리보기 훅 순서. 합성 S_00 데이터(조조 Lv1 vs 황건적 Lv1).
// 기대값은 combat.ts 공식에 실제 능력치(computeCombatStats — vid-stats 의 합류 성장 L×g 반영)를 넣어 구한다.
import { describe, expect, it } from 'vitest';
import { physHitChance } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { runAiPhase } from '../../src/battle/battleActions.js';
import { Ailment } from '../../src/battle/types.js';
import { attackPreview } from '../../src/scene/battleUi/preview.js';
import { session00 } from './hudFixture.js';

describe('attackPreview (D23)', () => {
  it('조조 → 황건적: 손해 = 분산 없는 기본 피해, 명중 = hitLadder', () => {
    const s = session00();
    const p = attackPreview(s, 0, 35)!;
    const a = computeCombatStats(s.units[0]!, s.getClasses(), s.getItems());
    const t = computeCombatStats(s.units[35]!, s.getClasses(), s.getItems());
    expect(p.hitRate).toBe(physHitChance(a.agi, t.agi, false, false, false, null, null, null));
    expect(p.damage).toBeGreaterThan(0);
    expect(p.hpAfter).toBe(s.units[35]!.hp - p.damage);
  });

  it('미리보기는 상태를 바꾸지 않는다(HP·RNG 그대로)', () => {
    const s = session00();
    const hp = s.units[35]!.hp;
    attackPreview(s, 0, 35);
    expect(s.units[35]!.hp).toBe(hp);
  });

  it('혼란 대상은 명중 100%', () => {
    const s = session00();
    s.units[35]!.ailments |= Ailment.Confusion;
    expect(attackPreview(s, 0, 35)!.hitRate).toBe(100);
  });

  it('명중은 combat.ts physHitChance 와 같은 값', () => {
    const s = session00();
    const a = computeCombatStats(s.units[35]!, s.getClasses(), s.getItems());
    const t = computeCombatStats(s.units[0]!, s.getClasses(), s.getItems());
    expect(attackPreview(s, 35, 0)!.hitRate).toBe(physHitChance(a.agi, t.agi, false, false, false, null, null, null));
  });

  it('손해는 대상 HP 를 넘지 않는다', () => {
    const s = session00();
    s.units[35]!.hp = 5;
    expect(attackPreview(s, 0, 35)!.damage).toBe(5);
    expect(attackPreview(s, 0, 35)!.hpAfter).toBe(0);
  });
});

describe('runAiPhase 미리보기 훅 순서 (D23)', () => {
  it('유닛마다 onBeforeAct 가 먼저, 공격이면 onBeforeAttack 이 결과 계산 전에 불린다', async () => {
    const s = session00();
    const log: string[] = [];
    let hpAtBeforeAttack = -1;
    await runAiPhase(s, 'enemy', {
      onBeforeAct: (slot) => {
        log.push(`act:${slot}`);
      },
      onMove: (slot) => {
        log.push(`move:${slot}`);
      },
      onBeforeAttack: (a, t) => {
        log.push(`preview:${a}>${t}`);
        hpAtBeforeAttack = s.units[t]!.hp;
      },
      onAttack: (r) => {
        log.push(`attack:${r.attackerSlot}>${r.targetSlot}`);
      },
    });
    expect(log[0]).toBe('act:35');
    const pi = log.indexOf('preview:35>0');
    const ai = log.indexOf('attack:35>0');
    expect(ai).toBeGreaterThanOrEqual(0);
    expect(pi).toBeGreaterThanOrEqual(0);
    expect(pi).toBeLessThan(ai);
    // 미리보기 시점에는 아직 피해가 적용되지 않았다.
    expect(hpAtBeforeAttack).toBe(s.units[0]!.maxHp);
  });
});
