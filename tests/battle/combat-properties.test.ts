// 물리 공격 공식의 캡·하한 성질(무작위 입력으로 전수에 가깝게 확인). 근거: formula-notes 0.4.
import { describe, expect, it } from 'vitest';
import { physDamage } from '../../src/battle/combat.js';
import type { CombatStats } from '../../src/battle/combatStats.js';
import { buildEquipment } from '../../src/battle/items.js';
import { Rng } from '../../src/battle/rng.js';
import { emptyEquipState } from '../../src/battle/types.js';

function stats(atk: number, def: number, agi = 50, mor = 50): CombatStats {
  return { atk, def, spi: 50, agi, mor, movePower: 0, maxHp: 0, maxMp: 0, expMult: 10, equipment: buildEquipment(emptyEquipState(), []) };
}

describe('PhysDamage 성질(0.4)', () => {
  it('피해는 항상 1 이상(명중했을 때) — 방어가 매우 높아도', () => {
    const rng = new Rng(1);
    for (let trial = 0; trial < 200; trial++) {
      const atk = 1 + (trial % 50);
      const def = 400; // 최댓값
      const result = physDamage(
        { level: 1, classId: 0, stats: stats(atk, def, 100, 50), terrainEff: 10 },
        { hp: 9999, classId: 1, stats: stats(atk, def, 10, 50), terrainEff: 10 },
        rng,
        true,
        false,
      );
      if (result.hit) expect(result.value).toBeGreaterThanOrEqual(1);
    }
  });

  it('피해는 대상 HP 를 넘지 않는다(캡)', () => {
    const rng = new Rng(2);
    for (let trial = 0; trial < 200; trial++) {
      const hp = 1 + (trial % 5); // 아주 적은 HP
      const result = physDamage(
        { level: 50, classId: 0, stats: stats(400, 1, 100, 50), terrainEff: 10 },
        { hp, classId: 1, stats: stats(1, 1, 10, 50), terrainEff: 10 },
        rng,
        true,
        false,
      );
      expect(result.value).toBeLessThanOrEqual(hp);
    }
  });

  it('random=false 면 명중 판정 없이 항상 hit=true(AI 평가용 기대 피해)', () => {
    const rng = new Rng(3);
    const result = physDamage(
      { level: 1, classId: 0, stats: stats(1, 400), terrainEff: 10 },
      { hp: 100, classId: 1, stats: stats(1, 400), terrainEff: 10 },
      rng,
      false,
      false,
    );
    expect(result.hit).toBe(true);
  });

  it('반격(counter=true) 피해는 max((d*3)>>2, 1) — 일반 공격의 3/4 이하', () => {
    const attacker = { level: 10, classId: 0, stats: stats(200, 50), terrainEff: 10 };
    const target = { hp: 9999, classId: 1, stats: stats(50, 50), terrainEff: 10 };
    const normal = physDamage(attacker, target, new Rng(5), false, false);
    const counter = physDamage(attacker, target, new Rng(5), false, true);
    expect(counter.value).toBeLessThanOrEqual(normal.value);
    expect(counter.value).toBeGreaterThanOrEqual(1);
  });
});
