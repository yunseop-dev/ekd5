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
  type Growth7,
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
 * 누적 성장 Person_CalcGrowth(k)(`0x408dbd`) — 전투 시작 때 적·우군 NPC(동료가 아닌 장수)의 능력치를 정하는
 * 식(Unit_SetLevelAndClass `0x4449e5` 가 마스터를 다시 읽은 뒤 AddStat(k, 이 값)). n = L − 1 [확인]:
 * - 병과 > 38(단계 없음) 또는 1단계: n × g(병과).
 * - 3단계(병과 % 3 == 2)이고 L ≥ 30: 15 × g(병과−1)을 더하고 n = sat(n − 15). 이어서 아래 2단계 처리로 내려간다.
 * - 2·3단계이고 (남은 n)+1 ≥ 15: 15 × g(**장수 병과 − 1**)을 더하고 n = sat(n − 15).
 * - 마지막에 n × g(병과).
 * 원작 그대로의 특징: 3단계 병과도 1단계 병과 성장은 쓰지 않는다(두 번째 15레벨 구간도 `0x408ec0` 이 지역 변수가
 * 아니라 장수 +0x2b − 1 = 2단계 병과를 읽는다). 2단계 병과라도 L < 15 면 전부 2단계 성장이다.
 * 예전 재구현은 "Lv15 까지 1단계, Lv16~30 2단계, Lv31~ 3단계"로 추정했다(정정).
 */
export function cumulativeGrowth(
  classes: readonly Class[],
  classId: number,
  aptitudes: readonly number[],
  level: number,
  k: number,
): number {
  const g = (c: number): number => growthPerLevel(classes[c]!, aptitudes, k);
  let n = Math.max(1, level) - 1;
  if (classId > 38) return n * g(classId);
  const stage = classId % 3;
  let total = 0;
  if (stage === 2 && n + 1 >= 30) {
    total += 15 * g(classId - 1);
    n = Math.max(0, n - 15);
  }
  if (stage >= 1 && n + 1 >= 15) {
    total += 15 * g(classId - 1);
    n = Math.max(0, n - 15);
  }
  return total + n * g(classId);
}

/** 7종(k = 0~6) 성장량 묶음을 만든다. */
function growth7(f: (k: number) => number): Growth7 {
  return [f(0), f(1), f(2), f(3), f(4), f(5), f(6)];
}

/** NPC 식(Person_CalcGrowth) 7종 묶음. */
export function npcGrowth(classes: readonly Class[], classId: number, aptitudes: readonly number[], level: number): Growth7 {
  return growth7((k) => cumulativeGrowth(classes, classId, aptitudes, level, k));
}

/**
 * JOIN_PARTY 합류 성장(`0x40c70f`): 마스터에서 장수를 다시 읽고(`0x41dba2`) 레벨을 0 으로 둔 뒤(`0x40e460(0)`)
 * Person_LevelUp(레벨)(`0x407758`)을 부른다. LevelUp 은 그때의 병과(+0x2b = 아직 마스터 병과)로 레벨마다
 * g_k 를 더하므로 성장 = L × g_k(마스터 병과) — 같은 레벨 NPC 식((L−1) × g)보다 1레벨분 많다.
 * 병과 단계 올림(Lv ≥ 15/30)은 LevelUp **다음에**(`0x40c972` 0x40e440) 하므로 합류분 성장에는 반영되지 않는다 [확인].
 */
export function joinGrowth(classes: readonly Class[], masterClassId: number, aptitudes: readonly number[], level: number): Growth7 {
  const cls = classes[masterClassId];
  const L = Math.max(0, Math.min(level, MAX_LEVEL));
  return growth7((k) => (cls ? L * growthPerLevel(cls, aptitudes, k) : 0));
}

/** Person_LevelUp(n)(`0x407758`) 의 성장분: n × g_k(현재 병과). */
export function addLevelGrowth(growth: Growth7, cls: Class | undefined, aptitudes: readonly number[], n: number): Growth7 {
  if (!cls || n <= 0) return [...growth] as Growth7;
  return growth7((k) => growth[k]! + n * growthPerLevel(cls, aptitudes, k));
}

/**
 * 유닛의 누적 성장 k. growthAnchor 가 있으면(동료) 기준점 + (레벨 − 기준 레벨) × g_k(현재 병과),
 * 없으면(NPC) Person_CalcGrowth.
 */
export function unitGrowth(unit: Pick<BattleUnit, 'classId' | 'level' | 'aptitudes' | 'growthAnchor'>, classes: readonly Class[], k: number): number {
  const a = unit.growthAnchor;
  if (!a) return cumulativeGrowth(classes, unit.classId, unit.aptitudes, unit.level, k);
  const extra = unit.level - a.level;
  const cls = classes[unit.classId];
  return a.growth[k]! + (cls && extra > 0 ? extra * growthPerLevel(cls, unit.aptitudes, k) : 0);
}

/** 유닛의 현재 누적 성장 7종. */
export function unitGrowth7(unit: Pick<BattleUnit, 'classId' | 'level' | 'aptitudes' | 'growthAnchor'>, classes: readonly Class[]): Growth7 {
  return growth7((k) => unitGrowth(unit, classes, k));
}

/**
 * 현재 성장량을 기준점으로 고정한다. 병과를 바꾸기 직전(인수)이나 NPC 의 레벨을 스크립트로 올리기 직전(LEVEL_UP op)에
 * 부른다 — 이후 레벨은 그때의 병과 성장으로 더해진다(원작은 성장을 장수 구조체에 쌓아 두므로).
 */
export function rebaseGrowth(unit: BattleUnit, classes: readonly Class[]): void {
  unit.growthAnchor = { level: unit.level, growth: unitGrowth7(unit, classes) };
}

/**
 * 동료(합류한 장수)의 현재 누적 성장. 영속 기록(PersonProgress.growth)이 있으면 그것, 없으면(옛 세이브·테스트·
 * 디버그 직행으로 합류 기록이 없는 경우) 그 레벨에 마스터 병과로 합류했다고 보고 joinGrowth 로 근사한다 [추정: 대체값].
 */
export function partyGrowth(person: Person, classes: readonly Class[], level: number, recorded?: readonly number[]): Growth7 {
  if (recorded && recorded.length === 7) return [...recorded] as Growth7;
  return joinGrowth(classes, person.classId, person.aptitudes, level);
}

const cap255 = (v: number): number => Math.min(v, 255);

/** 레벨 L 장수의 능력치(장비 보정 전). stats5 = 공격·방어·정신·순발·사기 현재값. */
export interface LeveledStats {
  stats5: [number, number, number, number, number];
  maxHp: number;
  maxMp: number;
}

/**
 * 자질·HP/MP 기본값에 누적 성장을 더한 값(= 원작 장수 +0x15~+0x19, +0x1c, +0x20).
 * HP 상한 500, MP 상한 250(Person_AddStat 0x4071b7).
 */
export function statsFromGrowth(person: Person, growth: readonly number[]): LeveledStats {
  const a = person.aptitudes;
  return {
    // 능력치 5종은 255 에서 멈춘다(Person_AddStat `0x4071f1`~`0x407282` CapAdd(…, 0xFF)).
    stats5: [cap255(a[0] + growth[0]!), cap255(a[1] + growth[1]!), cap255(a[2] + growth[2]!), cap255(a[3] + growth[3]!), cap255(a[4] + growth[4]!)],
    maxHp: Math.min(person.hpBase + growth[5]!, HP_CAP),
    maxMp: Math.min(person.mpBase + growth[6]!, MP_CAP),
  };
}

/** 레벨 L, 병과 classId 인 NPC 장수의 능력치(Person_CalcGrowth 식). */
export function statsAtLevel(person: Person, classes: readonly Class[], classId: number, level: number): LeveledStats {
  return statsFromGrowth(person, npcGrowth(classes, classId, person.aptitudes, level));
}

/**
 * 클래스 단계 모드(태그 69)로 레벨에 맞는 병과를 고른다(Unit_SetLevelAndClass 0x4449e5 의 첫 인자) [확인 `0x444a4a`~`0x444aef`]:
 * 0 = 마스터 병과 고정, 1 = Lv15 이상이면 +1, 2 = Lv30 이상이면 +2, Lv15 이상이면 +1. 마스터 병과(≤ 38)에 그대로 더한다
 * (마스터는 모두 1단계라 다음 병과 사슬로 넘어가는 일은 없다).
 */
export function classForStageMode(masterClassId: number, level: number, mode: number): number {
  if (!hasClassStages(masterClassId) || mode === 0) return masterClassId;
  const up = level >= 30 ? 2 : level >= 15 ? 1 : 0;
  return masterClassId + (mode === 1 ? Math.min(up, 1) : up);
}

/** 이 번호부터는 이름 없는 병사(부대) — 클래스 단계 모드가 이야기 단계로 정해진다(`0x444a0d`). */
export const GENERIC_PERSON_MIN = 0xae;

/**
 * NPC 의 클래스 단계 모드(`0x444a0d`~`0x444a47`): 이름 없는 병사(ID ≥ 0xAE)는 배치 레코드 값 대신 이야기 단계(저장 상태 +6,
 * CHAPTER_SCREEN 의 장 − 1 = GameState.ageStage)로 덮는다 — 1장 0(단계를 올리지 않음), 2장 1, 3·4장 2.
 */
export function npcStageMode(personId: number, recMode: number, ageStage: number): number {
  return personId >= GENERIC_PERSON_MIN ? Math.min(ageStage, 2) : recMode;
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
  /**
   * 아군 출진 장수의 누적 성장 기록(PersonProgress.growth, 레벨 level 기준). 아군 슬롯은 이 값을 growthAnchor 로
   * 쓰고, 없으면 partyGrowth 대체값(그 레벨 합류분 L × g)을 쓴다. 적·우군 슬롯은 무시하고 NPC 식을 쓴다.
   */
  growthOverride?: readonly number[];
  /** 이야기 단계(GameState.ageStage) — 이름 없는 병사의 클래스 단계(npcStageMode). 없으면 배치 레코드 값을 그대로 쓴다. */
  ageStage?: number;
  /** 우군 슬롯에 놓인 동료(`0x44edd4`): 마스터를 다시 읽지 않고 장수의 지금 레벨·병과·성장·장비를 쓴다. */
  partyAlly?: boolean;
}

/** 배치 레코드 → 런타임 유닛(HP·MP 최대로 시작). 빈 슬롯이면 status Empty. */
export function initUnit({ slot, rec, person, classes, level, items, classIdOverride, equipOverride, growthOverride, ageStage, partyAlly = false }: InitUnitArgs): BattleUnit {
  const playerSlot = slot < SORTIE_SLOT_END;
  const own = playerSlot || partyAlly;
  // 아군 출진 장수와 우군으로 나온 동료는 지금 병과 그대로(`0x444a..` 를 거치지 않는다).
  const stageMode = ageStage === undefined ? rec.classStageMode : npcStageMode(rec.personId, rec.classStageMode, ageStage);
  const classId = own ? (classIdOverride ?? person.classId) : classForStageMode(person.classId, level, stageMode);
  // 동료(아군 출진 슬롯)는 영속 성장(합류 L × g + 이후 레벨업), NPC 는 Person_CalcGrowth((L−1) × g) [확인: 0x44ed71/0x4449e5].
  const growthAnchor = own ? { level, growth: partyGrowth(person, classes, level, growthOverride) } : undefined;
  const s = statsFromGrowth(person, growthAnchor ? growthAnchor.growth : npcGrowth(classes, classId, person.aptitudes, level));
  const empty = rec.personId === NO_PERSON;
  const equip = equipOverride
    ? { ...equipOverride }
    : items
    ? resolveEquip(person.weaponId, person.armorId, classId, level, rec.equip, rec.equipLevel, classes, items)
    : emptyEquipState();
  // maxHP = min(HP기본 + equip(5), 500), maxMP = min(MP기본 + equip(6), 250)(formula-notes 0.3, `0x4075bb`/`0x4075ea` 가
  // `0x481fc0` = min(a + b, 상한) 으로 장비 보정을 더한 뒤 자른다). 장비가 없으면(items 생략) 보정 0.
  const hpBonus = items ? equipBonus(5, buildEquipment(equip, items)) : 0;
  const mpBonus = items ? equipBonus(6, buildEquipment(equip, items)) : 0;
  const maxHp = Math.min(s.maxHp + hpBonus, HP_CAP);
  const maxMp = Math.min(s.maxMp + mpBonus, MP_CAP);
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
    aptitudes: [...person.aptitudes],
    hpBase: person.hpBase,
    mpBase: person.mpBase,
    exp: person.exp,
    equip,
    ...(growthAnchor ? { growthAnchor } : {}),
  };
}
