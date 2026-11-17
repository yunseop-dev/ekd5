// 레벨·HP/MP 계산(난수 없음, 결정적). 근거: formula-notes 0.3/0.6/0.10, ekd5-analysis.md 3.4, map 노트 0.3.
// 조립 힌트: 스크립트 통합 단계가 출진 장수 레벨로 baseLevel() → 각 슬롯 unitLevel() → initUnit() 순으로 부른다.
import type { Class, Item, Person } from '../data/master.js';
import { hasClassStages } from './family.js';
import { buildEquipment, equipBonus, resolveEquip } from './items.js';
import {
  AI_PLAYER,
  type BattleUnit,
  type DeployRecord,
  type EquipState,
  Faction,
  NO_PERSON,
  SORTIE_SLOT_END,
  UnitStatus,
  emptyEquipState,
  scriptAiToInternal,
  scriptDirToRuntime,
} from './types.js';

export const MAX_LEVEL = 50;
export const HP_CAP = 500;
export const MP_CAP = 250;

/** 절사 평균(0x41adb4): 내림차순 정렬, q = floor(n/4), levels[q..n-1-q] 평균(버림). 빈 목록은 0. */
export function trimmedMean(levels: readonly number[]): number {
  const n = levels.length;
  if (n === 0) return 0;
  const s = [...levels].sort((a, b) => b - a);
  const q = Math.floor(n / 4);
  const mid = s.slice(q, n - q);
  return Math.floor(mid.reduce((a, b) => a + b, 0) / mid.length);
}

/** BATTLE_SETUP 태그 62 원본값 c → 레벨 오프셋. c ≤ 50 → +c, c > 50 → −(c−50). */
export function battleLevelOffset(c: number): number {
  return c <= 50 ? c : -(c - 50);
}

/** L0 = max(1, 절사 평균(출진 장수 레벨) + 오프셋). */
export function baseLevel(sortieLevels: readonly number[], offsetTag: number): number {
  return Math.max(1, trimmedMean(sortieLevels) + battleLevelOffset(offsetTag));
}

/** 유닛 레벨(op 0x46/0x47 태그 62 = v): v ≤ 50 → min(L0+v, 50), v > 50 → max(L0−(v−50), 1). */
export function unitLevel(L0: number, v: number): number {
  return v <= 50 ? Math.min(L0 + v, MAX_LEVEL) : Math.max(L0 - (v - 50), 1);
}

/** 자질 등급(0x40769c): ≥45 → 4(S), ≥35 → 3(A), ≥25 → 2(B), 그 외 1(C). */
export function aptitudeRank(aptitude: number): number {
  if (aptitude >= 45) return 4;
  if (aptitude >= 35) return 3;
  if (aptitude >= 25) return 2;
  return 1;
}

/** 레벨당 성장 g_k. k = 0~4: (병과 성장 + 자질 등급) >> 1, k = 5(HP)·6(MP): 병과 성장 그대로. */
export function growthPerLevel(cls: Class, aptitudes: readonly number[], k: number): number {
  const g = cls.growth[k]!;
  return k <= 4 ? (g + aptitudeRank(aptitudes[k]!)) >> 1 : g;
}

/**
 * 누적 성장 Person_CalcGrowth(k)(0x408dbd). 1단계 병과면 (L−1)×g_k.
 * 2·3단계 병과는 Lv15·Lv30 구간을 해당 단계 병과의 성장값으로 따로 더한다.
 * 추정: 구간 경계는 "Lv15 까지는 1단계 병과, Lv16~30 은 2단계, Lv31~ 은 3단계"로 잡았다
 * (클래스 업 조건이 Lv ≥ (단계+1)×15 이므로 Lv15 도달분까지는 이전 단계 병과로 성장했다고 본다).
 * 0x408dbd 의 분기를 끝까지 읽지 못해 경계 ±1 은 미확인.
 */
export function cumulativeGrowth(
  classes: readonly Class[],
  classId: number,
  aptitudes: readonly number[],
  level: number,
  k: number,
): number {
  const L = Math.max(1, level);
  if (!hasClassStages(classId) || classId % 3 === 0) {
    return (L - 1) * growthPerLevel(classes[classId]!, aptitudes, k);
  }
  const stage = classId % 3;
  const base = classId - stage;
  let total = 0;
  let from = 1; // 이 구간 시작 레벨(이 레벨에서 다음 레벨로 오르는 것부터 센다)
  for (let s = 0; s <= stage; s++) {
    const to = s === stage ? L : Math.min(L, (s + 1) * 15);
    if (to > from) total += (to - from) * growthPerLevel(classes[base + s]!, aptitudes, k);
    from = Math.max(from, to);
  }
  return total;
}

/** 레벨 L 장수의 능력치(장비 보정 전). stats5 = 공격·방어·정신·순발·사기 현재값. */
export interface LeveledStats {
  stats5: [number, number, number, number, number];
  maxHp: number;
  maxMp: number;
}

/**
 * 레벨 L, 병과 classId 인 장수의 능력치. Lv1 값(자질·hpBase·mpBase)에 누적 성장을 더한다.
 * HP 상한 500, MP 상한 250(Person_AddStat 0x4071b7).
 */
export function statsAtLevel(person: Person, classes: readonly Class[], classId: number, level: number): LeveledStats {
  const a = person.aptitudes;
  const g = (k: number): number => cumulativeGrowth(classes, classId, a, level, k);
  return {
    // 추정: 능력치 5종의 상한(바이트 저장이면 255)은 노트에 없다. 상한 없이 둔다(phase 2 공격 공식에서 400 으로 자름).
    stats5: [a[0] + g(0), a[1] + g(1), a[2] + g(2), a[3] + g(3), a[4] + g(4)],
    maxHp: Math.min(person.hpBase + g(5), HP_CAP),
    maxMp: Math.min(person.mpBase + g(6), MP_CAP),
  };
}

/**
 * 클래스 단계 모드(태그 69)로 레벨에 맞는 병과를 고른다(Unit_SetLevelAndClass 0x4449e5 의 첫 인자).
 * 추정(map 노트 0.3 [추정]): 0 = 마스터 병과 고정, 1 = Lv15 이상이면 2단계까지, 2 = Lv15 → 2단계, Lv30 → 3단계.
 * 마스터 병과보다 낮은 단계로 내리지는 않는다.
 */
export function classForStageMode(masterClassId: number, level: number, mode: number): number {
  if (!hasClassStages(masterClassId) || mode === 0) return masterClassId;
  const stage = masterClassId % 3;
  const maxStage = mode === 1 ? 1 : 2;
  const byLevel = Math.min(level >= 30 ? 2 : level >= 15 ? 1 : 0, maxStage);
  return masterClassId - stage + Math.max(stage, byLevel);
}

/** 이동력(0x40761b + 0x4418b0): min(병과 이동력 + 장비 보조, 255), 부동이면 0, 이동 단계 ≥4 → +2, ≤2 → −1. */
export function effectiveMovePower(classMove: number, equipBonus: number, moveBuff: number, immobile: boolean): number {
  if (immobile) return 0;
  let m = Math.min(classMove + equipBonus, 255);
  if (moveBuff >= 4) m = Math.min(m + 2, 255);
  else if (moveBuff <= 2) m = Math.max(m - 1, 0);
  return m;
}

/**
 * initUnit 입력. level 은 아군 출진 슬롯이면 장수 현재 레벨, 그 외는 unitLevel(L0, rec.relLevel).
 * items 를 주면 자동 장비(resolveEquip, items.ts)까지 적용한다 — 생략하면 장비 없음(equip 모두 null)으로
 * 둔다(기존 호출부·테스트 호환). phase 2a 추가.
 */
export interface InitUnitArgs {
  slot: number;
  rec: DeployRecord;
  person: Person;
  classes: readonly Class[];
  level: number;
  items?: readonly Item[];
  /** 아군 출진 장수의 현재 병과(영속화된 클래스 업). 없으면 마스터 병과. */
  classIdOverride?: number;
  /** 아군 출진 장수의 현재 장비(GameState.personEquip). 있으면 resolveEquip 대신 그대로 쓴다. */
  equipOverride?: EquipState;
}

/** 배치 레코드 → 런타임 유닛(HP·MP 최대로 시작). 빈 슬롯이면 status Empty. */
export function initUnit({ slot, rec, person, classes, level, items, classIdOverride, equipOverride }: InitUnitArgs): BattleUnit {
  const playerSlot = slot < SORTIE_SLOT_END;
  // 추정: 아군 출진 장수는 클래스 단계 모드를 적용하지 않고 마스터(=현재) 병과를 쓴다(클래스 업 상태 저장소가 아직 없음).
  const classId = playerSlot ? (classIdOverride ?? person.classId) : classForStageMode(person.classId, level, rec.classStageMode);
  const s = statsAtLevel(person, classes, classId, level);
  const empty = rec.personId === NO_PERSON;
  const equip = equipOverride
    ? { ...equipOverride }
    : items
    ? resolveEquip(person.weaponId, person.armorId, classId, level, rec.equip, rec.equipLevel, classes, items)
    : emptyEquipState();
  // maxHP = HP기본 + equip(5), maxMP = MP기본 + equip(6)(formula-notes 0.3). 장비가 없으면(items 생략) 보정 0.
  const hpBonus = items ? equipBonus(5, buildEquipment(equip, items)) : 0;
  const mpBonus = items ? equipBonus(6, buildEquipment(equip, items)) : 0;
  const maxHp = s.maxHp + hpBonus;
  const maxMp = s.maxMp + mpBonus;
  return {
    slot,
    personId: rec.personId,
    classId,
    level,
    faction: playerSlot ? Faction.Player : rec.faction,
    x: rec.x,
    y: rec.y,
    dir: scriptDirToRuntime(rec.scriptDir),
    status: empty ? UnitStatus.Empty : rec.hidden ? UnitStatus.Waiting : UnitStatus.OnMap,
    hp: maxHp,
    maxHp,
    mp: maxMp,
    maxMp,
    actionDone: false,
    moveDone: false,
    buffs: [3, 3, 3, 3, 3, 3],
    ailments: 0,
    aiMode: playerSlot ? AI_PLAYER : scriptAiToInternal(rec.aiMode),
    aiTargetPerson: rec.aiTargetPerson,
    aiTargetX: rec.aiTargetX,
    aiTargetY: rec.aiTargetY,
    chargeMove: false,
    roughMove: false,
    aptitudes: [...person.aptitudes],
    hpBase: person.hpBase,
    mpBase: person.mpBase,
    exp: person.exp,
    equip,
  };
}
