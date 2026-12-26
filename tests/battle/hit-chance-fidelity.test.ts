// 물리 명중·필살 판정 원작 대조(play-bugs12). 계기: S_16 백마 전투에서 원소에게 한 근접 공격이 자주 빗나간다는 보고.
// 식 자체(Calc_PhysHitChance 0x43d61d, Calc_CritChance 0x4060c9)는 원작과 같았고, 빗나감이 잦은 까닭은
// 원소의 보조구 풍신방패(종류 0x37 전 방어 보조, 위력 15 → 상대 명중 −15)와 높은 순발(85)이다.
// 원작과 달랐던 곳은 세 가지 경계 조건이다:
//  ① 간접 계열(궁·궁기·포차) → 0x38(간접 방어) 대상: 대상이 혼란이어도 0%(0x43d6c7 이 0x43d6e8 혼란 검사보다 먼저).
//  ② 순발 기본값 상한 300(0x407559 push 0x12c) — 예전에는 400.
//  ③ 사기 버프 뒤 상한 400(0x4417e0 cmp 0x190) — 예전에는 300.
import { describe, expect, it } from 'vitest';
import type { Class, Item } from '../../src/data/master.js';
import { critChance, physDamage, physHitChance } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { buildEquipment } from '../../src/battle/items.js';
import { ScriptedRng } from '../../src/battle/rng.js';
import type { BattleUnit } from '../../src/battle/types.js';

function item(partial: Partial<Item>): Item {
  return {
    name: partial.name ?? '',
    type: partial.type ?? 0,
    specialEffectCode: partial.specialEffectCode ?? 255,
    price: partial.price ?? 0,
    icon: partial.icon ?? 0,
    power: partial.power ?? 0,
    specialEffectValue: partial.specialEffectValue ?? 0,
    powerGrowth: partial.powerGrowth ?? 0,
    uniqueFlag: partial.uniqueFlag ?? 0,
    raw: new Uint8Array(25),
  };
}

describe('Calc_PhysHitChance(0x43d61d) — S_16 원소 대상 실측 능력치', () => {
  // 세이브 no34(S_16 5턴) 에서 computeCombatStats 로 구한 값: 원소 순발 85, 보조구 풍신방패(0x37, 15).
  // 하후돈 순발 87 + 보조구 0x27(+10), 허저 순발 60 + 0x27(+10), 장료 순발 61(0x27 없음).
  it('하후돈 85% = 사다리 90((87−85)·10/85 + 90) + 10 − 15', () => {
    expect(physHitChance(87, 85, false, false, false, 10, null, 15)).toBe(85);
  });
  it('허저 67% = 사다리 72((60−42)·30/42 + 60) + 10 − 15', () => {
    expect(physHitChance(60, 85, false, false, false, 10, null, 15)).toBe(67);
  });
  it('장료 58% = 사다리 73((61−42)·30/42 + 60) − 15', () => {
    expect(physHitChance(61, 85, false, false, false, null, null, 15)).toBe(58);
  });
  it('0x27 가산은 100 에서 자른 뒤 감산한다(0x481fc0 → 0x481fe0): 사다리 100 + 10 − 15 = 85', () => {
    expect(physHitChance(170, 85, false, false, false, 10, null, 15)).toBe(85);
  });
});

describe('Calc_PhysHitChance 판정 순서 — 간접 방어(0x38)가 혼란보다 먼저', () => {
  it('간접 계열 공격자 → 0x38 대상: 혼란이어도 0%', () => {
    expect(physHitChance(50, 50, true, true, true, null, null, null)).toBe(0);
  });
  it('직접 계열 공격자 → 0x38 대상 혼란: 100%(0x38 은 간접 공격만 막는다)', () => {
    expect(physHitChance(10, 200, false, true, true, null, null, 15)).toBe(100);
  });
  it('physDamage: 궁병(병과 6, 계열 2)이 거울갑옷(0x38) 입은 혼란 대상을 치면 빗나간다', () => {
    const mirror = buildEquipment({ weaponId: null, weaponLevel: 1, weaponExp: 0, armorId: 0, armorLevel: 1, armorExp: 0, accessoryId: null }, [
      item({ name: '거울갑옷', type: 15, specialEffectCode: 0x38, specialEffectValue: 1, uniqueFlag: 1 }),
    ]);
    const none = buildEquipment({ weaponId: null, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: null }, []);
    const stats = (equipment: typeof none) => ({ atk: 100, def: 50, spi: 50, agi: 50, mor: 50, movePower: 4, maxHp: 100, maxMp: 10, expMult: 10, equipment });
    const rng = new ScriptedRng([0]); // Rand_Below(100)=0: 확률이 1 이상이면 명중.
    const r = physDamage(
      { level: 10, classId: 6, stats: stats(none), terrainEff: 10 },
      { hp: 100, classId: 3, stats: stats(mirror), terrainEff: 10, confused: true },
      rng,
      true,
      false,
    );
    expect(r.hit).toBe(false);
    expect(rng.consumed).toBe(1); // 명중 Rand_Percent 는 그대로 한 번 소비.
  });
});

describe('Calc_CritChance(0x4060c9) — S_16 원소(사기 84) 대상', () => {
  it('하후돈 사기 61 → 1%, 허저 101 → 5%((101−84)·18/84 + 2), 장료 80 → 1%', () => {
    expect(critChance({ mor: 61, alwaysCrit: false }, { mor: 84 })).toBe(1);
    expect(critChance({ mor: 101, alwaysCrit: false }, { mor: 84 })).toBe(5);
    expect(critChance({ mor: 80, alwaysCrit: false }, { mor: 84 })).toBe(1);
  });
});

describe('Calc_CritChance(0x4060c9) — 적벽(S_28) 서황이 책사 계열을 칠 때 100%(원작 사다리 그대로)', () => {
  // 세이브 no62(적벽 5턴) 값: 서황 Lv21 사기 132(자질 48 + 성장 84). 적 Lv19 — 여몽 사기 41(자질 23 + C등급 (2+1)>>1 = 1 × 18),
  // 주유 37(19 + 18), 노숙 70(34 + B등급 2 × 18). 사다리 첫 칸 「공격 쪽 사기 ≥ 맞는 쪽 사기 × 3 → 100」(`0x406110`~`0x40611b`)에 걸린다.
  it('서황 132 → 여몽 41·주유 37 = 100%, 노숙 70 = 17%((132−70)·18/70 + 2)', () => {
    expect(critChance({ mor: 132, alwaysCrit: false }, { mor: 41 })).toBe(100);
    expect(critChance({ mor: 132, alwaysCrit: false }, { mor: 37 })).toBe(100);
    expect(critChance({ mor: 132, alwaysCrit: false }, { mor: 70 })).toBe(17);
    expect(critChance({ mor: 122, alwaysCrit: false }, { mor: 41 })).toBe(98); // 3배 바로 아래: (122−82)·80/41 + 20
  });
});

describe('능력치 상한(0x407559/0x40758a 기본 300, 0x441792/0x4417e0 버프 뒤 400)', () => {
  const classes: Class[] = [{ move: 4, attackRange: 1, growth: [0, 0, 0, 0, 0, 0, 0], equip: new Array(18).fill(0) }];
  function unit(aptitudes: [number, number, number, number, number], buffAgi: number, buffMor: number): BattleUnit {
    return {
      slot: 0, personId: 0, classId: 0, level: 1, faction: 0, x: 0, y: 0, dir: 0, status: 2,
      hp: 100, maxHp: 100, mp: 0, maxMp: 0, actionDone: false, moveDone: false,
      buffs: [3, 3, 3, buffAgi, buffMor, 3], ailments: 0, aiMode: 7, aiTargetPerson: 0xffff, aiTargetX: 0, aiTargetY: 0,
      chargeMove: false, roughMove: false, aptitudes, hpBase: 100, mpBase: 0, exp: 0,
      equip: { weaponId: null, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: null },
      growthAnchor: { level: 1, growth: [0, 0, 0, 0, 0, 0, 0] },
    } as unknown as BattleUnit;
  }
  it('순발 기본값은 300 에서 자른다(공격은 400)', () => {
    const s = computeCombatStats(unit([350, 10, 10, 350, 10], 3, 3), classes, []);
    expect(s.atk).toBe(350);
    expect(s.agi).toBe(300);
  });
  it('순발 버프(4) 뒤 = min(300·12/10, 400) = 360', () => {
    expect(computeCombatStats(unit([10, 10, 10, 350, 10], 4, 3), classes, []).agi).toBe(360);
  });
  it('사기 버프(4) 뒤 상한은 400: 기본 300 → 360', () => {
    expect(computeCombatStats(unit([10, 10, 10, 10, 300], 3, 4), classes, []).mor).toBe(360);
  });
});
