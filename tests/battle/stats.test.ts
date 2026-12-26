import { describe, expect, it } from 'vitest';
import type { Class, Item, Person } from '../../src/data/master.js';
import { familyOf, FAMILY_NAMES } from '../../src/battle/family.js';
import {
  aptitudeRank,
  baseLevel,
  battleLevelOffset,
  classForStageMode,
  cumulativeGrowth,
  effectiveMovePower,
  growthPerLevel,
  addLevelGrowth,
  initUnit,
  joinGrowth,
  npcGrowth,
  rebaseGrowth,
  statsAtLevel,
  unitGrowth,
  trimmedMean,
  unitLevel,
} from '../../src/battle/stats.js';
import { emptyDeployRecord, Faction, UnitStatus } from '../../src/battle/types.js';

function cls(growth: number[], move = 4): Class {
  return { move, attackRange: 0, growth, equip: [] };
}

// 병과 0~2 = 군주 사슬(성장 3/3/3/3/3, HP 5, MP 1 → 단계마다 HP 성장이 다르게 해서 구간 확인)
const classes: Class[] = [cls([3, 3, 3, 3, 3, 5, 1]), cls([3, 3, 3, 3, 3, 6, 2]), cls([3, 3, 3, 3, 3, 7, 3])];
for (let i = 3; i < 53; i++) classes.push(cls([2, 2, 2, 2, 2, 4, 1]));

// 조조: 자질 41/49/46/40/42 → A S S A A
const caocao: Person = {
  name: '조조',
  faceBase: 0,
  gfxByte: 0,
  criticalLineType: 0,
  aptitudes: [41, 49, 46, 40, 42],
  hpBase: 100,
  mpBase: 20,
  classId: 0,
  level: 1,
  exp: 0,
  weaponId: 0,
  armorId: 0,
};

describe('family', () => {
  it('공식 경계값', () => {
    expect(familyOf(0)).toBe(0);
    expect(familyOf(9)).toBe(3); // 기병계1
    expect(familyOf(38)).toBe(12);
    expect(familyOf(39)).toBe(13); // 서량기병
    expect(familyOf(52)).toBe(26); // 민중
    expect(familyOf(53)).toBe(27);
    expect(FAMILY_NAMES).toHaveLength(27);
  });
});

describe('레벨 계산', () => {
  it('절사 평균: 위아래 n/4 명씩 빼고 버림 평균', () => {
    expect(trimmedMean([])).toBe(0);
    expect(trimmedMean([7])).toBe(7);
    expect(trimmedMean([1, 2, 3])).toBe(2);
    expect(trimmedMean([100, 10, 11, 1])).toBe(10); // 100·1 제외 → (11+10)/2 = 10
    expect(trimmedMean([20, 9, 8, 8, 7, 1, 1, 1])).toBe(6); // q=2 → 8,8,7,1 → 24/4
  });

  it('전투 오프셋과 L0', () => {
    expect(battleLevelOffset(52)).toBe(-2);
    expect(battleLevelOffset(3)).toBe(3);
    expect(baseLevel([5, 5, 5], 52)).toBe(3);
    expect(baseLevel([1, 1], 55)).toBe(1); // 최소 1
  });

  it('유닛 레벨 v', () => {
    expect(unitLevel(10, 0)).toBe(10);
    expect(unitLevel(10, 4)).toBe(14);
    expect(unitLevel(48, 6)).toBe(50); // 상한
    expect(unitLevel(10, 55)).toBe(5);
    expect(unitLevel(10, 65)).toBe(1); // 하한
  });
});

describe('성장 공식(ekd5-analysis.md 3.4)', () => {
  it('자질 등급', () => {
    expect([24, 25, 34, 35, 44, 45].map(aptitudeRank)).toEqual([1, 2, 2, 3, 3, 4]);
  });

  it('노트 예시: 하후돈(기병계1, 4 3 2 2 2 / 5 / 1) 레벨당 4 3 2 3 2 / 5 / 1', () => {
    const c = cls([4, 3, 2, 2, 2, 5, 1]);
    const apt = [49, 41, 32, 45, 33];
    expect([0, 1, 2, 3, 4, 5, 6].map((k) => growthPerLevel(c, apt, k))).toEqual([4, 3, 2, 3, 2, 5, 1]);
  });

  it('1단계 병과: (L−1) × g', () => {
    const s = statsAtLevel(caocao, classes, 0, 10);
    expect(s.maxHp).toBe(100 + 9 * 5);
    expect(s.maxMp).toBe(20 + 9 * 1);
    expect(s.stats5[0]).toBe(41 + 9 * 3); // (3 + A(3)) >> 1 = 3
    expect(statsAtLevel(caocao, classes, 0, 1).maxHp).toBe(100);
  });

  it('2·3단계 병과: Person_CalcGrowth(0x408dbd) 그대로 — 15레벨 구간은 늘 "병과 − 1" 성장', () => {
    // 병과 2(3단계), Lv40: n=39 → L≥30 이라 15×g(1), n=24 → 15×g(장수 병과−1 = 1), n=9 → 9×g(2).
    // 1단계 병과(5) 성장은 쓰지 않는다(원작 0x408ec0 이 지역 변수 대신 장수 +0x2b − 1 을 읽음).
    expect(cumulativeGrowth(classes, 2, caocao.aptitudes, 40, 5)).toBe(15 * 6 + 15 * 6 + 9 * 7);
    // 병과 1(2단계), Lv40: 15×g(0) + 24×g(1)
    expect(cumulativeGrowth(classes, 1, caocao.aptitudes, 40, 5)).toBe(15 * 5 + 24 * 6);
    // 병과 1(2단계), Lv15: 15×g(0) + 0
    expect(cumulativeGrowth(classes, 1, caocao.aptitudes, 15, 5)).toBe(15 * 5);
    // 2단계 병과라도 Lv < 15 면 전부 2단계 성장
    expect(cumulativeGrowth(classes, 1, caocao.aptitudes, 10, 5)).toBe(9 * 6);
    // 3단계 병과 Lv10 도 전부 3단계 성장, Lv20 이면 15×g(1) + 4×g(2)
    expect(cumulativeGrowth(classes, 2, caocao.aptitudes, 10, 5)).toBe(9 * 7);
    expect(cumulativeGrowth(classes, 2, caocao.aptitudes, 20, 5)).toBe(15 * 6 + 4 * 7);
  });

  it('합류 성장(JOIN_PARTY 0x40c70f → LevelUp(L) 레벨 0 부터): L × g(마스터 병과) — NPC 식보다 1레벨분 많다', () => {
    expect(joinGrowth(classes, 0, caocao.aptitudes, 3)).toEqual([9, 9, 9, 9, 9, 15, 3]);
    expect(npcGrowth(classes, 0, caocao.aptitudes, 3)).toEqual([6, 6, 6, 6, 6, 10, 2]);
    // 합류 레벨이 15 이상이라 병과가 2단계로 오르더라도 합류분 성장은 마스터 병과(단계 올림은 LevelUp 뒤)
    expect(joinGrowth(classes, 0, caocao.aptitudes, 20)[5]).toBe(20 * 5);
    expect(addLevelGrowth([9, 9, 9, 9, 9, 15, 3], classes[1], caocao.aptitudes, 2)).toEqual([15, 15, 15, 15, 15, 27, 7]);
  });

  it('유닛 성장: 기준점 + (레벨 − 기준 레벨) × g(현재 병과), 병과가 바뀌면 rebaseGrowth 로 고정', () => {
    const rec = { ...emptyDeployRecord(), personId: 0 };
    const u = initUnit({ slot: 0, rec, person: caocao, classes, level: 3 }); // 아군 슬롯 = 동료
    expect(u.growthAnchor).toEqual({ level: 3, growth: [9, 9, 9, 9, 9, 15, 3] });
    expect(u.maxHp).toBe(100 + 15);
    u.level = 5;
    expect(unitGrowth(u, classes, 5)).toBe(15 + 2 * 5);
    rebaseGrowth(u, classes);
    u.classId = 1;
    u.level = 7;
    expect(unitGrowth(u, classes, 5)).toBe(25 + 2 * 6);
    // 적 슬롯(NPC)은 기준점 없이 Person_CalcGrowth
    const e = initUnit({ slot: 40, rec, person: caocao, classes, level: 3 });
    expect(e.growthAnchor).toBeUndefined();
    expect(e.maxHp).toBe(100 + 10);
    // 영속 기록(PersonProgress.growth)이 있으면 그 값이 기준점
    const g = initUnit({ slot: 0, rec, person: caocao, classes, level: 3, growthOverride: [1, 2, 3, 4, 5, 6, 7] });
    expect(g.maxHp).toBe(106);
  });

  it('HP 500·MP 250 상한', () => {
    const big: Person = { ...caocao, hpBase: 480, mpBase: 240 };
    const s = statsAtLevel(big, classes, 2, 50);
    expect(s.maxHp).toBe(500);
    expect(s.maxMp).toBe(250);
  });

  it('장비 HP·MP 보정을 더한 뒤 500·250 으로 자른다(0x4075bb/0x4075ea → 0x481fc0)', () => {
    const big: Person = { ...caocao, hpBase: 480, mpBase: 240 };
    const acc = (type: number, power: number): Item => ({
      name: '', type, specialEffectCode: 255, price: 0, icon: 0, power, specialEffectValue: 0, powerGrowth: 0, uniqueFlag: 0, raw: new Uint8Array(25),
    });
    const items = [acc(0x1d, 30), acc(0x1e, 20)];
    const rec = { ...emptyDeployRecord(), personId: 0 };
    const equip = { weaponId: null, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: 0 };
    const u = initUnit({ slot: 40, rec, person: big, classes, level: 1, items, equipOverride: equip });
    expect(u.maxHp).toBe(500); // 480 + 30 → 500
    const m = initUnit({ slot: 40, rec, person: big, classes, level: 1, items, equipOverride: { ...equip, accessoryId: 1 } });
    expect(m.maxMp).toBe(250); // 240 + 20 → 250
  });

  it('클래스 단계 모드', () => {
    expect(classForStageMode(0, 40, 0)).toBe(0);
    expect(classForStageMode(0, 40, 1)).toBe(1);
    expect(classForStageMode(0, 40, 2)).toBe(2);
    expect(classForStageMode(0, 20, 2)).toBe(1);
    expect(classForStageMode(1, 5, 2)).toBe(1); // 마스터 단계 아래로는 안 내림
    expect(classForStageMode(45, 40, 2)).toBe(45); // 단계 없는 병과
  });

  it('이동력 보정', () => {
    expect(effectiveMovePower(5, 0, 3, false)).toBe(5);
    expect(effectiveMovePower(5, 1, 4, false)).toBe(8);
    expect(effectiveMovePower(5, 0, 2, false)).toBe(4);
    expect(effectiveMovePower(5, 0, 3, true)).toBe(0);
  });
});

describe('initUnit', () => {
  it('적 슬롯: 레벨에 맞는 HP/MP, 스크립트 방향·AI 변환', () => {
    const rec = { ...emptyDeployRecord(), personId: 0, faction: Faction.Enemy, scriptDir: 2, aiMode: 0, classStageMode: 0 };
    const u = initUnit({ slot: 40, rec, person: caocao, classes, level: 10 });
    expect(u.hp).toBe(145);
    expect(u.maxHp).toBe(145);
    expect(u.dir).toBe(2); // 스크립트 2 = 아래(항등)
    expect(u.aiMode).toBe(3); // 스크립트 0 → 내부 3
    expect(u.status).toBe(UnitStatus.OnMap);
    expect(u.buffs).toEqual([3, 3, 3, 3, 3, 3]);
  });

  it('아군 출진 슬롯은 진영 0·플레이어 조작, 숨김이면 대기', () => {
    const rec = { ...emptyDeployRecord(), personId: 0, hidden: true };
    const u = initUnit({ slot: 0, rec, person: caocao, classes, level: 1 });
    expect(u.faction).toBe(Faction.Player);
    expect(u.aiMode).toBe(7);
    expect(u.status).toBe(UnitStatus.Waiting);
  });
});
