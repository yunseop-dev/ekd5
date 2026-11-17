// 물리 공격 해석(formula-notes 0.4, 0.12 S_00 계산 예). 공식 자체는 합성 데이터로, 숫자 하나하나가
// 노트의 조조 Lv1 vs 황건적 Lv1 worked example 과 정확히 맞는지 검증한다.
import { describe, expect, it } from 'vitest';
import type { Class, Item } from '../../src/data/master.js';
import { hitLadder, moraleLikeLadder, physDamage, resolveAttack } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { BattleSession } from '../../src/battle/session.js';
import { ScriptedRng } from '../../src/battle/rng.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

// ---- 노트 0.12 의 조조/황건적1 자질·장비를 그대로 쓴 합성 마스터 데이터 ----

function cls(move: number, attackRange: number, growth: number[], equip: number[] = new Array(18).fill(0)): Class {
  return { move, attackRange, growth, equip };
}

// class.equip(18B, 9쌍 = 무기7계열+방어구2계열): 실측 DATA.E5 값 그대로(조조=검+갑옷, 황건적=검+옷만 허용).
const CAOCAO_EQUIP = [1, 1, ...new Array(12).fill(0), 1, 1, 0, 0];
const HB_EQUIP = [1, 1, ...new Array(12).fill(0), 0, 0, 1, 1];

const CLASSES: Class[] = new Array(53).fill(null).map(() => cls(4, 1, [3, 3, 3, 3, 3, 5, 1]));
CLASSES[0] = cls(6, 0, [3, 3, 3, 3, 3, 5, 1], CAOCAO_EQUIP); // 조조: 군주계1
CLASSES[40] = cls(4, 1, [2, 2, 1, 2, 1, 4, 1], HB_EQUIP); // 황건적1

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

const ITEMS: Item[] = new Array(104).fill(null).map(() => item({}));
ITEMS[0] = item({ name: '단검', type: 0, power: 10, powerGrowth: 10 }); // 공격+10
ITEMS[38] = item({ name: '가죽갑옷', type: 14, power: 10, powerGrowth: 10 }); // 방어+10
ITEMS[41] = item({ name: '무명옷', type: 16, power: 8, powerGrowth: 10 }); // 방어+8(실측 DATA.E5 값)

function session00(): BattleSession {
  // 20x20 평지(지형 0) 맵. moveTable 은 공격 공식에 영향이 없도록(전부 지형 효과 10=100%) 채운다.
  const moveTable = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));
  const grid = { w: 20, h: 20, terrain: new Uint8Array(20 * 20).fill(0) };

  const caocao = {
    name: '조조',
    faceBase: 0,
    gfxByte: 0,
    criticalLineType: 0,
    aptitudes: [41, 49, 46, 40, 42] as [number, number, number, number, number],
    hpBase: 102,
    mpBase: 30,
    classId: 0,
    level: 1,
    exp: 0,
    weaponId: 0,
    armorId: 38,
  };
  const hb = {
    name: '황건적1',
    faceBase: 171,
    gfxByte: 180,
    criticalLineType: 3,
    aptitudes: [30, 30, 20, 30, 20] as [number, number, number, number, number],
    hpBase: 90,
    mpBase: 5,
    classId: 40,
    level: 1,
    exp: 0,
    weaponId: 255, // 자동 장비(단검) 대상
    armorId: 255, // 자동 장비(무명옷) 대상
  };
  const persons = [caocao, hb];

  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 5, faction: Faction.Player };
  records[35] = { ...emptyDeployRecord(), personId: 1, x: 6, y: 5, faction: Faction.Enemy };

  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid,
    persons,
    classes: CLASSES,
    moveTable,
    items: ITEMS,
  });
}

describe('노트 0.12 S_00 계산 예 — 능력치', () => {
  it('조조 ATK/DEF/AGI/MOR = 51/59/40/42 (자동 장비 단검+무명옷 적용 전 황건적 기준은 별도 확인)', () => {
    const s = session00();
    const cao = s.unitOfPerson(0)!;
    const stats = computeCombatStats(cao, s.getClasses(), s.getItems());
    expect(stats.atk).toBe(51);
    expect(stats.def).toBe(59);
    expect(stats.agi).toBe(40);
    expect(stats.mor).toBe(42);
  });

  it('황건적 ATK/DEF/AGI/MOR = 40/38/30/20 (마스터 장비 없음 → 자동 장비 단검 Lv1 + 무명옷 Lv1)', () => {
    const s = session00();
    const hb = s.unitOfPerson(1)!;
    expect(hb.equip.weaponId).toBe(0); // 단검
    expect(hb.equip.armorId).toBe(41); // 무명옷(갑옷 계열 불가, 옷 계열만 허용)
    const stats = computeCombatStats(hb, s.getClasses(), s.getItems());
    expect(stats.atk).toBe(40);
    expect(stats.def).toBe(38);
    expect(stats.agi).toBe(30);
    expect(stats.mor).toBe(20);
  });
});

describe('노트 0.12 S_00 계산 예 — 확률·피해 공식', () => {
  it('조조 → 황건적 명중 93%', () => {
    expect(hitLadder(40, 30)).toBe(93);
  });
  it('기본 피해 32, 분산 후 r=0..6 → 32,31,30,33,34,35,36', () => {
    const s = session00();
    const cao = s.unitOfPerson(0)!;
    const hb = s.unitOfPerson(1)!;
    const caoStats = computeCombatStats(cao, s.getClasses(), s.getItems());
    const hbStats = computeCombatStats(hb, s.getClasses(), s.getItems());
    const expected = [32, 31, 30, 33, 34, 35, 36];
    for (let r = 0; r < 7; r++) {
      // RNG ①(명중, below(100) 값 아무거나 93% 미만) ②(분산, below(7)=r)
      const rng = new ScriptedRng([0, r]);
      const result = physDamage(
        { level: 1, classId: 0, stats: caoStats, terrainEff: 10 },
        { hp: hb.hp, classId: 40, stats: hbStats, terrainEff: 10 },
        rng,
        true,
        false,
      );
      expect(result.hit).toBe(true);
      expect(result.value).toBe(expected[r]);
    }
  });
  it('필살 확률 28%, 피해 48(32*3/2 버림)', () => {
    expect(moraleLikeLadder(42, 20)).toBe(28);
    expect(Math.floor((32 * 3) / 2)).toBe(48);
  });
  it('연속 공격 확률 8%', () => {
    expect(moraleLikeLadder(40, 30)).toBe(8);
  });
  it('황건적 반격 명중 75%, 피해 12(분산 10~16)', () => {
    expect(hitLadder(30, 40)).toBe(75);
    const s = session00();
    const cao = s.unitOfPerson(0)!;
    const hb = s.unitOfPerson(1)!;
    const caoStats = computeCombatStats(cao, s.getClasses(), s.getItems());
    const hbStats = computeCombatStats(hb, s.getClasses(), s.getItems());
    const expected = [12, 11, 10, 13, 14, 15, 16];
    for (let r = 0; r < 7; r++) {
      const rng = new ScriptedRng([0, r]);
      const result = physDamage(
        { level: 1, classId: 40, stats: hbStats, terrainEff: 10 },
        { hp: cao.hp, classId: 0, stats: caoStats, terrainEff: 10 },
        rng,
        true,
        true, // counter
      );
      expect(result.value).toBe(expected[r]);
    }
  });
});

describe('resolveAttack — 전체 시퀀스(명중/분산/필살/연속공격/반격 RNG 순서 그대로)', () => {
  it('명중(below100=0)·분산(below7=0)·필살없음(below100=99)·연속없음(below100=99)·반격명중(below100=0)·분산(below7=0) → 32 데미지, 반격 12 데미지', () => {
    const s = session00();
    // RNG 호출 순서: ①명중 ②분산 ③필살(below100) ⑥연속공격(below100) → 반격: ①명중 ②분산 ③필살(below100)
    const rng = new ScriptedRng([0, 0, 99, 99, 0, 0, 99]);
    const result = resolveAttack(s, 0, 35, rng);
    expect(result.strikes).toHaveLength(1);
    expect(result.strikes[0]!.hit).toBe(true);
    expect(result.strikes[0]!.critical).toBe(false);
    expect(result.strikes[0]!.damage).toBe(32);
    expect(result.doubleAttack).toBe(false);
    expect(result.targetKilled).toBe(false);
    expect(result.counter).not.toBeNull();
    expect(result.counter!.strikes[0]!.damage).toBe(12);
    // 경험치: 맞혔지만 처치하지 못함 → 8.
    expect(result.attackerExp).toBe(8);
    // 무기 경험치: 같은 레벨 명중 → 3.
    expect(result.weaponExp).toBe(3);
  });

  it('처치 시 경험치 32(같은 레벨)', () => {
    const s = session00();
    const hb = s.unitOfPerson(1)!;
    hb.hp = 1; // 한 방에 죽도록
    const rng = new ScriptedRng([0, 0, 99, 99]); // 명중·분산·필살없음·연속없음(죽어서 반격 없음)
    const result = resolveAttack(s, 0, 35, rng);
    expect(result.targetKilled).toBe(true);
    expect(result.attackerExp).toBe(32);
    expect(result.counter).toBeNull(); // 대상이 죽으면 반격 없음
  });
});
