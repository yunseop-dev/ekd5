// 경험치·레벨업·아이템 경험치·클래스 업. 근거: formula-notes 0.6.
// 난수 없음(결정적). combat.ts/tactics.ts 가 공격·책략 결과에서 이 모듈의 식으로 경험치를 구해 addExp() 로 적용한다.
import type { Class } from '../data/master.js';
import { hasClassStages } from './family.js';
import { aptitudeRank } from './stats.js';
import type { BattleUnit } from './types.js';

/** 경험치 레벨업 대상(장수 0~25)만 — Person_AddExp 의 id>=0x1A 가드. */
export const EXP_ELIGIBLE_MAX_ID = 25;
export const MAX_LEVEL = 50;

const sat = (a: number, b: number): number => (a < b ? 0 : a - b);

/**
 * Exp_PhysAttack(0x403afb): 공격자가 플레이어 부대일 때만 호출한다(호출부 gate, 여기선 식만).
 * kill: La<Lt ? min(8Δ+32,200) : max(sat(32-4Δ),10), 총대장이면 ×2.
 * non-kill(명중 포함 빗나감도): La<Lt ? min(2Δ+8,100) : max(sat(8-Δ),1).
 */
export function physAttackExp(attackerLevel: number, targetLevel: number, kill: boolean, isEnemyLeader: boolean): number {
  const d = Math.abs(attackerLevel - targetLevel);
  let e: number;
  if (kill) {
    e = attackerLevel < targetLevel ? Math.min(8 * d + 32, 200) : Math.max(sat(32, 4 * d), 10);
    if (isEnemyLeader) e *= 2;
  } else {
    e = attackerLevel < targetLevel ? Math.min(2 * d + 8, 100) : Math.max(sat(8, d), 1);
  }
  return e;
}

/** Exp_PhysWeapon(0x403cdd): 무기 보정 능력치가 공격(종류≤9, 선·보검 제외)일 때만 호출(호출부 gate). 명중3(La>Lt면2), 빗나감1. */
export function physWeaponExp(attackerLevel: number, targetLevel: number, hit: boolean): number {
  if (!hit) return 1;
  return attackerLevel > targetLevel ? 2 : 3;
}

/** Exp_PhysArmor(0x403de5): 맞은 쪽이 플레이어 부대일 때만 호출(호출부 gate). 맞으면4(La<Lt면3), 빗나가면1. */
export function physArmorExp(attackerLevel: number, defenderLevel: number, hit: boolean): number {
  if (!hit) return 1;
  return attackerLevel < defenderLevel ? 3 : 4;
}

/**
 * Exp_Tactic(0x423593): 책략 표 +0x0B(= DATA.E5 0x0C, Tactic.targetFaction, 접근자 `0x428140`)로 셋으로 나뉜다.
 * - 진영 0(적 대상) + HP 피해 책략(첩보 22 제외, `0x44bd2c`) + 피해 ≥ 대상 HP: 물리 kill 식(총대장 ×2, `0x423689~0x42373c`).
 * - 진영 0 의 그 밖(빗나감·살아남음·상태이상·능력 하강·첩보)과 진영 1(회복·능력 상승·각성·회귀 등):
 *   La<Lt ? min(4Δ+10,100) : max(sat(10−⌊Δ/2⌋),5)(`0x42373e~0x4237b3`, `0x4237b8~0x42382d`, `0x423876~0x4238eb`).
 * - 진영 2(호우·맑음·흐림): 20(`0x4238f0`). 날씨 처리기(`0x4262c8`)는 날씨가 바뀌든 안 바뀌든 `0x426323` 에서 이 값을 받는다.
 * 'other' 를 예전에는 20 으로 줬다(회복·능력 증감이 같은 레벨에서 10 대신 20) — 'weather' 만 20 이다.
 */
export function tacticExp(
  attackerLevel: number,
  targetLevel: number,
  kind: 'hpDamageKill' | 'hpDamageNonKill' | 'other' | 'weather',
  isEnemyLeader: boolean,
): number {
  const d = Math.abs(attackerLevel - targetLevel);
  if (kind === 'hpDamageKill') return physAttackExp(attackerLevel, targetLevel, true, isEnemyLeader);
  if (kind === 'weather') return 20;
  return attackerLevel < targetLevel ? Math.min(4 * d + 10, 100) : Math.max(sat(10, Math.floor(d / 2)), 5);
}

/** Exp_TacticWeapon(0x423923): 무기 보정 능력치가 정신(선·보검)일 때만(호출부 gate). 3(La>Lt면2). */
export function tacticWeaponExp(attackerLevel: number, targetLevel: number): number {
  return attackerLevel > targetLevel ? 2 : 3;
}

/** Exp_TacticArmor(0x423a3b): 공격 책략이 맞았을 때만(호출부 gate). 4(Lt>La면3). */
export function tacticArmorExp(attackerLevel: number, defenderLevel: number): number {
  return defenderLevel > attackerLevel ? 3 : 4;
}

/**
 * Person_LevelUp 의 능력치 6종(0~6) 레벨당 성장(stats.ts growthPerLevel 과 같은 식, BattleUnit 기준으로 다시 둠).
 * 레벨업 자체의 수치 반영에는 쓰지 않는다(아래 levelUp() 주석 참고) — 책략 습득 메시지 등 "그 레벨의 성장폭"을
 * 보여주고 싶은 호출부를 위해 공개해 둔다.
 */
export function growthPerLevelFor(cls: Class, aptitudes: readonly number[], k: number): number {
  const g = cls.growth[k]!;
  return k <= 4 ? (g + aptitudeRank(aptitudes[k]!)) >> 1 : g;
}

/**
 * Person_LevelUp(0x407758): n = min(n, 50-Lv), Lv += n, 레벨마다 g_k(현재 병과)를 더한다. 능력치 자체는 저장해
 * 두지 않고 stats.ts unitGrowth() 가 growthAnchor + (레벨 − 기준 레벨) × g_k(현재 병과)로 그때그때 다시 계산하므로
 * (BattleUnit 설계, types.ts 참고) 여기서는 레벨만 올리면 된다. growthAnchor 가 없는 NPC(우군으로 나온 장수 ≤25)는
 * Person_CalcGrowth 식으로 다시 계산된다 — 1단계 병과면 원작과 같고, 2·3단계 병과의 구간 경계에서는 차이가 날 수
 * 있다 [단순화]. growthPerLevelFor 는 호출부가 "책략 습득 메시지" 등에 쓸 수 있게 남겨 둔다.
 */
export function levelUp(unit: BattleUnit, n: number): number {
  const applied = Math.max(0, Math.min(n, MAX_LEVEL - unit.level));
  unit.level += applied;
  return applied;
}

/**
 * Person_AddExp(0x408d42): id>=26 또는 이미 Lv50 이면 아무것도 안 함.
 * exp += gained; while exp>=100: exp-=100, LevelUp(1). Lv50 도달 시 exp=0xFF 로 멈춘다.
 * 돌려주는 값은 실제로 오른 레벨 수(책략 습득 검사 등에 쓸 수 있게).
 */
export function addExp(unit: BattleUnit, gained: number): number {
  if (unit.personId > EXP_ELIGIBLE_MAX_ID || unit.level >= MAX_LEVEL) return 0;
  let exp = unit.exp + gained;
  let totalLevels = 0;
  while (exp >= 100) {
    exp -= 100;
    const applied = levelUp(unit, 1);
    totalLevels += applied;
    if (unit.level >= MAX_LEVEL) {
      exp = 0xff;
      break;
    }
    if (applied === 0) break; // 방어적: 레벨이 이미 상한이면 무한루프 방지
  }
  unit.exp = exp;
  return totalLevels;
}

/** Class_CanEquip 류의 "인수" 조건(0.6 클래스업): 병과 ≤38, 단계=병과%3≠2, Lv≥(단계+1)×15. */
export function canClassUp(classId: number, level: number): boolean {
  if (!hasClassStages(classId)) return false;
  const stage = classId % 3;
  if (stage === 2) return false;
  return level >= (stage + 1) * 15;
}

/** 다음 단계 병과 ID(같은 사슬의 +1). canClassUp() 으로 먼저 확인한다. */
export function classUp(classId: number): number {
  return classId + 1;
}

/** 레벨업 습득 검사가 훑는 책략 수(`0x4078fa`: 0..0x43). */
export const LEARNABLE_TACTICS = 0x44;

/**
 * 레벨업 때 「책략「%s」%s 배웠다!」(`0x495178`)를 띄울 책략(`0x4078eb`~`0x407986`): 책략 0..0x43 중 지금 병과(장수 +0x2b)의
 * 습득 레벨 == 새 레벨인 것. 한 번에 여러 레벨이 오르면 Person_AddExp(`0x408d42`)가 LevelUp(1) 을 레벨마다 부르므로 레벨마다 검사한다.
 */
export function tacticsLearnedAt(classId: number, newLevel: number, learnLevels: readonly (readonly number[])[]): number[] {
  const out: number[] = [];
  learnLevels.forEach((lv, tacticId) => {
    if (tacticId < LEARNABLE_TACTICS && lv[classId] === newLevel && newLevel > 0) out.push(tacticId);
  });
  return out;
}
