// 물리 공격 해석(formula-notes 0.4, 0.12 S_00 계산 예). 공식 자체는 합성 데이터로, 숫자 하나하나가
// 노트의 S_00 worked example(정정판: 조조 Lv3 동료 vs 황건적 Lv1)과 정확히 맞는지 검증한다.
// 정정(원작 영상 D34·D35): 조조는 R_00 JOIN_PARTY 로 Lv3 합류 — 성장 3 × g(합류 0x40c70f 가 레벨 0 에서
// LevelUp(3)) → 공격 41+9+의천검16 = 66, 방어 49+9+가죽갑옷10 = 68, 정신 55, 순발 49, 사기 51, HP 117, MP 33.
// 예전 예(조조 Lv1·단검, ATK 51 / 명중 93% / 피해 32)는 레벨·장비·합류 성장 모두 추정이 틀렸다.
import { describe, expect, it } from 'vitest';
import type { Class, Item } from '../../src/data/master.js';
import { hitLadder, moraleLikeLadder, physDamage, physHitChance, resolveAttack } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { BattleSession } from '../../src/battle/session.js';
import { ScriptedRng } from '../../src/battle/rng.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { attackDisplayStart } from '../../src/vm/resultFx.js';

// ---- 노트 0.12 의 조조/황건적1 자질·장비(실측 DATA.E5 값)를 그대로 쓴 합성 마스터 데이터 ----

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
// 의천검(R_00 PERSON_EQUIP (조조, 25)): 고유 검, 공격+16, 특수 0x35(맞는 쪽 명중 −15) — 실측 DATA.E5 값.
ITEMS[23] = item({ name: '의천검', type: 1, power: 16, powerGrowth: 9, uniqueFlag: 1, specialEffectCode: 0x35, specialEffectValue: 15 });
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
  // R_00 이 끝난 상태: JOIN_PARTY (조조, 0, 2) → 기준 1 + 2 = Lv3, 합류 성장 3 × g(군웅 3/3/3/3/3 + 등급 → 3, HP 5, MP 1),
  // 의천검 Lv1(고유, 자동 레벨 min(3/4+1, 9) = 1)·가죽갑옷 Lv1.
  const progress = new Map([[0, { level: 3, exp: 0, classId: 0, growth: [9, 9, 9, 9, 9, 15, 3] }]]);
  const playerEquip = new Map([[0, { weaponId: 23, weaponLevel: 1, weaponExp: 0, armorId: 38, armorLevel: 1, armorExp: 0, accessoryId: null }]]);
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
    // S_00 레벨 오프셋 태그 52(−2): L0 = max(절사평균[3] − 2, 1) = 1 → 황건적1(v=0) Lv1.
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid,
    persons,
    classes: CLASSES,
    moveTable,
    items: ITEMS,
    progress,
    playerEquip,
  });
}

describe('노트 0.12 S_00 계산 예 — 능력치', () => {
  it('조조 Lv3 ATK/DEF/SPI/AGI/MOR = 66/68/55/49/51, HP 117, MP 33 (원작 영상 R_01 값과 같음)', () => {
    const s = session00();
    const cao = s.unitOfPerson(0)!;
    expect(cao.level).toBe(3);
    expect([cao.maxHp, cao.maxMp]).toEqual([117, 33]);
    const stats = computeCombatStats(cao, s.getClasses(), s.getItems());
    expect(stats.atk).toBe(66);
    expect(stats.def).toBe(68);
    expect(stats.spi).toBe(55);
    expect(stats.agi).toBe(49);
    expect(stats.mor).toBe(51);
  });

  it('황건적 Lv1 ATK/DEF/AGI/MOR = 40/38/30/20 (마스터 장비 없음 → 자동 장비 단검 Lv1 + 무명옷 Lv1)', () => {
    const s = session00();
    const hb = s.unitOfPerson(1)!;
    expect(hb.level).toBe(1);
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
  it('조조 → 황건적 명중 96% (49 ≥ 30 → (19·10)/30 + 90)', () => {
    expect(hitLadder(49, 30)).toBe(96);
  });
  it('기본 피해 42(= Lv3 + 25 + (66−38)>>1), 분산 후 r=0..6 → 42,41,40,43,44,45,46', () => {
    const s = session00();
    const cao = s.unitOfPerson(0)!;
    const hb = s.unitOfPerson(1)!;
    const caoStats = computeCombatStats(cao, s.getClasses(), s.getItems());
    const hbStats = computeCombatStats(hb, s.getClasses(), s.getItems());
    const expected = [42, 41, 40, 43, 44, 45, 46];
    for (let r = 0; r < 7; r++) {
      // RNG ①(명중, below(100) 값 아무거나 96% 미만) ②(분산, below(7)=r)
      const rng = new ScriptedRng([0, r]);
      const result = physDamage(
        { level: 3, classId: 0, stats: caoStats, terrainEff: 10 },
        { hp: hb.hp, classId: 40, stats: hbStats, terrainEff: 10 },
        rng,
        true,
        false,
      );
      expect(result.hit).toBe(true);
      expect(result.value).toBe(expected[r]);
    }
  });
  it('필살 확률 64%(51 ≥ 2·20 → (11·80)/20 + 20), 피해 63(42*3/2 버림)', () => {
    expect(moraleLikeLadder(51, 20)).toBe(64);
    expect(Math.floor((42 * 3) / 2)).toBe(63);
  });
  it('연속 공격 확률 13%(49 ≥ 30 → (19·18)/30 + 2)', () => {
    expect(moraleLikeLadder(49, 30)).toBe(13);
  });
  it('황건적 반격 명중 52%(사다리 67 − 의천검 0x35 15), 피해 9(= (26 − (68−40)>>1) × 3 >> 2, 분산 7~13)', () => {
    expect(hitLadder(30, 49)).toBe(67); // 30 ≥ 49/2=24 → (6·30)/24 + 60
    expect(physHitChance(30, 49, false, false, false, null, 15, null)).toBe(52); // 0x35(맞는 쪽 장비) −15
    const s = session00();
    const cao = s.unitOfPerson(0)!;
    const hb = s.unitOfPerson(1)!;
    const caoStats = computeCombatStats(cao, s.getClasses(), s.getItems());
    const hbStats = computeCombatStats(hb, s.getClasses(), s.getItems());
    const expected = [9, 8, 7, 10, 11, 12, 13];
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
  it('명중(below100=0)·분산(below7=0)·필살없음(below100=99)·연속없음(below100=99)·반격명중(below100=0)·분산(below7=0) → 42 데미지, 반격 9 데미지', () => {
    const s = session00();
    // RNG 호출 순서: ①명중 ②분산 ③필살(below100) ⑥연속공격(below100) → 반격: ①명중 ②분산 ③필살(below100)
    const rng = new ScriptedRng([0, 0, 99, 99, 0, 0, 99]);
    const result = resolveAttack(s, 0, 35, rng);
    expect(result.strikes).toHaveLength(1);
    expect(result.strikes[0]!.hit).toBe(true);
    expect(result.strikes[0]!.critical).toBe(false);
    expect(result.strikes[0]!.damage).toBe(42);
    expect(result.doubleAttack).toBe(false);
    expect(result.targetKilled).toBe(false);
    expect(result.counter).not.toBeNull();
    expect(result.counter!.strikes[0]!.damage).toBe(9);
    // 경험치: 맞혔지만 처치하지 못함, La 3 > Lt 1 → max(8 − 2, 1) = 6.
    expect(result.attackerExp).toBe(6);
    // 무기 경험치: 명중, La > Lt → 2.
    expect(result.weaponExp).toBe(2);
  });

  it('빗나가도 공격 경험치는 처치 못 함 식 그대로 6 — Exp_PhysAttack(0x403afb)은 명중을 보지 않고 피해(0) ≥ HP 로만 처치를 가린다', () => {
    const s = session00();
    // ①명중 실패(below100=99) → 분산 없음 ③필살없음 ⑥연속없음 → 반격: 명중·분산·필살없음
    const rng = new ScriptedRng([99, 99, 99, 0, 0, 99]);
    const result = resolveAttack(s, 0, 35, rng);
    expect(result.strikes[0]!.hit).toBe(false);
    expect(result.attackerExp).toBe(6);
    expect(result.weaponExp).toBe(1); // 무기 경험치만 빗나감 1(0x403cdd)
  });

  it('타격마다 대상 HP 앞뒤 값을 남기고, 화면 출발값은 반격 피해 전 HP(원작은 공격 타격 → 결과 창 → HP 쓰기 → 그 뒤 반격, `0x406851`)', () => {
    const s = session00();
    const cao = s.units[0]!;
    const hb = s.units[35]!;
    const caoBefore = cao.hp;
    const hbBefore = hb.hp;
    const result = resolveAttack(s, 0, 35, new ScriptedRng([0, 0, 99, 99, 0, 0, 99]));
    expect(result.strikes[0]).toMatchObject({ targetHpBefore: hbBefore, targetHpAfter: hbBefore - 42 });
    expect(result.counter!.strikes[0]).toMatchObject({ targetHpBefore: caoBefore, targetHpAfter: caoBefore - 9 });
    // 모델은 반격까지 이미 반영됐다 — 연출은 이 출발값으로 되돌렸다가 타격 순서대로 깎는다.
    expect(cao.hp).toBe(caoBefore - 9);
    const start = attackDisplayStart(result);
    expect(start.get(35)).toEqual({ hp: hbBefore, mp: hb.mp });
    expect(start.get(0)).toMatchObject({ hp: caoBefore, mp: cao.mp, level: result.attackerGrowth!.before.level }); // 경험치를 받기 전 레벨
  });

  it('처치 시 경험치 24(La 3 > Lt 1 → max(32 − 4·2, 10))', () => {
    const s = session00();
    const hb = s.unitOfPerson(1)!;
    hb.hp = 1; // 한 방에 죽도록
    const rng = new ScriptedRng([0, 0, 99, 99]); // 명중·분산·필살없음·연속없음(죽어서 반격 없음)
    const result = resolveAttack(s, 0, 35, rng);
    expect(result.targetKilled).toBe(true);
    expect(result.attackerExp).toBe(24);
    expect(result.counter).toBeNull(); // 대상이 죽으면 반격 없음
  });
});
