// 책략 해석(시전 가능·명중·피해·회복·증감·상태이상·날씨·재행동). 근거: formula-notes 0.5, §2 근거.
// 조립 힌트: tactics[id] = DATA.E5 블록5(Tactic, master.ts)를 그대로 쓴다. effectType(0.5 "효과 종류" 표)은
// 분류·연출용이고, 실제 수식 보정은 id(책략 인덱스 0~67) 기준 표(coef·hitMultiplier 등)로 적용한다.
import type { Class, Item, MoveRow, Tactic } from '../data/master.js';
import { effectAreaCells } from './attackRange.js';
import { type CombatStats, computeCombatStats } from './combatStats.js';
import { addExp, tacticArmorExp, tacticExp, tacticWeaponExp } from './exp.js';
import { familyOf, isMageFamily } from './family.js';
import { type Equipment, equipEffectValue } from './items.js';
import type { Rng } from './rng.js';
import type { BattleSession } from './session.js';
import { hitLadder } from './combat.js';
import { objectParticle, subjectParticle } from '../vm/josa.js';
import { AI_PLAYER, Ailment, type BattleUnit, Faction, NO_PERSON, UnitStatus, isAllySide } from './types.js';
import { type TargetPick, noPickCandidateMessage, pickTargetCell } from './targetPick.js';

const sat = (a: number, b: number): number => (a < b ? 0 : a - b);

/** 효과 종류(0.5 표, tactics[id].effectType). */
export const TacticEffect = {
  Fire: 0,
  Water: 1,
  Earth: 2,
  Wind: 3,
  AttackDamage: 4, // 현혹류
  DrainHp: 5,
  DrainMp: 6,
  StatDown: 7,
  DefenseDown: 8,
  AgilityDown: 9,
  MoraleDown: 10,
  StatUp: 11,
  DefenseUp: 12,
  AgilityUp: 13,
  MoraleUp: 14,
  Confuse: 15,
  Poison: 16,
  Immobile: 17,
  Silence: 18,
  HealHp: 19,
  HealMp: 20,
  CureStatus: 21,
  Reaction: 22,
  WeatherChange: 23,
  EightFormations: 24,
  FourBeasts: 25,
  AllStatUp: 26, // 패기
  MoveUp: 27,
} as const;

export interface CastContext {
  classes: readonly Class[];
  items: readonly Item[];
  moveTable: readonly MoveRow[];
  tactics: readonly Tactic[];
}

/** session + tactics 표 → CastContext(resolveTactic 류 호출부 편의). */
export function ctxOf(session: BattleSession, tactics: readonly Tactic[]): CastContext {
  return { classes: session.getClasses(), items: session.getItems(), moveTable: session.getMoveTable(), tactics };
}

function statsOf(unit: BattleUnit, ctx: CastContext): CombatStats {
  return computeCombatStats(unit, ctx.classes, ctx.items);
}

// ---- 시전 가능(Tactic_CanCast 0x422439) ----

/** 지형 허용(대상 칸 기준, 0.5): 불(0~4)/물(5~9)/바람(10~14)/땅(15~19). 그 밖 효과 종류는 지형 제한 없음. */
export function terrainAllowsTarget(effectType: number, terrain: number): boolean {
  if (effectType === TacticEffect.Fire) return [0, 1, 2, 8, 16, 18, 19, 20, 21, 22, 23, 24].includes(terrain);
  if (effectType === TacticEffect.Water) return [7, 8, 9, 10, 13].includes(terrain);
  if (effectType === TacticEffect.Wind) return [0, 1, 3, 4, 7, 8, 9, 10, 13].includes(terrain);
  if (effectType === TacticEffect.Earth) return [3, 4].includes(terrain);
  return true;
}

/** 회귀(57): 대상의 행동 완료·이동 완료(+0x0D & 6)를 지워 다시 행동하게 한다(`0x424e7f` → `0x406a10(6)`). */
export const RECALL_TACTIC_ID = 57;

/** 회귀를 자기 자신에게 고르면 뜨는 문구(`0x422ed4`, 문자열 `0x495ba4`). 지형 문구처럼 MP·행동을 쓰지 않고 책략 창으로 돌아간다. */
export const MSG_RECALL_SELF = '아군 부대에는 사용할 수 없습니다.';

/** 지형이 안 맞을 때 원작이 띄우는 문구(`0x422aba` 메시지 인자 ≠ 0 일 때 `0x431c4c(2, 0x495b24~0x495b84)`, 네 계열 모두 같은 글). */
export const MSG_TACTIC_TERRAIN = '여기서는 사용할 수 없습니다.';

/**
 * 플레이어가 고른 대상 칸의 지형 검사(`0x422aba`). 효과 함수(예 `0x4257d6`)는 고른 대상(this+0x0C)만 검사하고, 안 맞으면
 * this+0x4ac(실행됨)를 0 으로 둔 채 돌아간다 → MP 소비 `0x4255a5` 는 +0x4ac == 0 이면 건너뛰고, `0x43fda9` 는 결과 0 이면
 * 행동 완료 없이 책략 고르기 루프(`0x43fd67` → 책략 창 `0x46849f`)로 돌아간다. 시전을 막아야 하면 문구, 아니면 null.
 */
export function tacticTargetTerrainReject(effectType: number, terrain: number | null): string | null {
  if (effectType > TacticEffect.Wind || terrain === null) return null;
  return terrainAllowsTarget(effectType, terrain) ? null : MSG_TACTIC_TERRAIN;
}

// ---- 플레이어 대상 고르기(`0x45731d`, 처리기가 모드 2 = 적 / 3 = 아군으로 부른다) ----
// 피해 `0x4257d6`·팔진도 `0x426574`·청룡 `0x427536`·하강(`0x4259f3`/`0x425be1` 인자 0)은 모드 2, 상승(인자 1)·회복
// `0x425e25`·회귀 `0x425ff8` 은 모드 3 — 책략 표 0x0C(targetFaction 0 적 / 1 아군)와 같다. 이 함수를 부르지 않는 처리기
// (14·58~63·66·67)는 tacticFiltersByFaction 이 false 인 것과 같다.
// 후보 표시 `0x438726` → `0x439ba4` 는 사정 범위 칸을 지형·점유와 상관없이 모두 표시 격자(0x4b92b0+0x12c0)에 넣고,
// 같은 칸의 유닛 가운데 HP(+0x10) > 0 이고 편(`0x406a90`)이 모드에 맞는 것만 후보 목록에 넣는다.

// 문구·클릭 판정은 공격(모드 1)·도구(모드 4)와 같은 루틴이라 battle/targetPick.ts 에 모았다.
export {
  MSG_PICK_NO_ALLY_IN_RANGE as MSG_TACTIC_NO_ALLY_IN_RANGE,
  MSG_PICK_NO_ENEMY_IN_RANGE as MSG_TACTIC_NO_ENEMY_IN_RANGE,
  MSG_PICK_TARGET_IS_ENEMY as MSG_TACTIC_TARGET_IS_ENEMY,
  MSG_PICK_TARGET_IS_ALLY as MSG_TACTIC_TARGET_IS_ALLY,
  MSG_PICK_OUT_OF_RANGE as MSG_TACTIC_OUT_OF_RANGE,
} from './targetPick.js';

/** 대상 고르기 모드가 아군(모드 3)인가. */
export function tacticPicksAllies(tactic: Tactic): boolean {
  return tactic.targetFaction === 1;
}

/**
 * 후보가 하나도 없으면(`0x438726` 결과 0xff) 범위를 그린 채(`0x45743a`) 문구를 띄우고 0xff 를 돌려준다(`0x457461`~`0x457487`, targetPick.ts)
 * → 처리기는 시전하지 않고 책략 창으로 돌아간다. 후보가 있으면 null.
 */
export function tacticNoCandidateMessage(tactic: Tactic, caster: BattleUnit, unitsInRange: readonly BattleUnit[]): string | null {
  return noPickCandidateMessage(tacticPicksAllies(tactic), caster, unitsInRange);
}

export type TacticPick = TargetPick;

/** 책략 대상 고르기 클릭 한 번의 결과(battle/targetPick.ts pickTargetCell, 모드 2/3). */
export function tacticPickCell(tactic: Tactic, caster: BattleUnit, target: BattleUnit | null, inRange: boolean): TacticPick {
  return pickTargetCell(tacticPicksAllies(tactic), caster, target, inRange);
}

const SUBJECT = { 64: '악천후 때', 65: '맑은 날씨', 66: '흐린 날씨' } as const;

/**
 * 시전 가능 검사(`0x422439(책략, 유닛, 표시)`): 못 쓰면 띠 문구, 쓸 수 있으면 null. 목록 창에서 고른 뒤 `Tactic_Execute 0x427cbf` 맨 앞에서
 * 부르고(표시 = 사람이 조작할 때만), 걸리면 MP·행동을 쓰지 않은 채 목록 창으로 돌아간다. MP 는 여기서 보지 않는다 — 목록 창이 막는다.
 * - 0~4 불: 악천후(날씨 종류 ≥ 2)면 불가. 62 명상: HP ≥ 3.
 * - 64~67 사신: 장비 효과 0x32(보옥)의 값이 책략 번호와 같아야 하고, 그 다음 날씨(청룡 악천후·주작 맑음·현무 흐림, 백호는 없음).
 */
export function tacticCastReject(id: number, caster: BattleUnit, ctx: CastContext, weatherKind: number): string | null {
  if (id <= 4) return weatherKind >= 2 ? '악천후 때는 사용할 수 없습니다.' : null;
  if (id === 62) return caster.hp < 3 ? 'HP가 모자랍니다.' : null;
  if (id < 64 || id > 67) return null;
  if (equipEffectValue(0x32, statsOf(caster, ctx).equipment) !== id) {
    const orb = ctx.items.find((it) => it?.type === 0x32 && it.power === id)?.name ?? '';
    const name = ctx.tactics[id]?.name ?? '';
    return `${name}${objectParticle(name)} 발동하려면 ${orb}${subjectParticle(orb)} 필요합니다.`;
  }
  const weatherOk = id === 64 ? weatherKind >= 2 : id === 65 ? weatherKind === 0 : id === 66 ? weatherKind === 1 : true;
  return weatherOk ? null : `${SUBJECT[id as keyof typeof SUBJECT]} 이외는 사용할 수 없습니다.`;
}

export interface CanCastResult {
  ok: boolean;
  reason?: string;
}

/** AI·자동 플레이용 한 번에 보는 검사: 자기 병과로 배운 책략이고(`0x43a5d4` 목록), tacticCastReject 에 안 걸리고, MP 가 있다. */
export function canCast(
  id: number,
  caster: BattleUnit,
  tactic: Tactic,
  ctx: CastContext,
  weatherKind: number,
): CanCastResult {
  // 습득 = 병과 습득 레벨이 0 이 아니고 현재 레벨 이하(formula-notes 0.6 레벨업 습득 메시지 "습득 레벨 == 새 Lv",
  // 0.11 AI 책략 목록 "병과 습득 레벨 ≤ Lv"). 예전에는 레벨을 보지 않아 Lv1 책사가 업화 등 상위 책략을 썼다.
  const learn = tactic.learnLevel[caster.classId] ?? 0;
  if (learn === 0 || learn > caster.level) return { ok: false, reason: '습득하지 않은 책략' };
  const reject = tacticCastReject(id, caster, ctx, weatherKind);
  if (reject !== null) return { ok: false, reason: reject };
  const cost = mpCost(tactic, statsOf(caster, ctx).equipment);
  if (caster.mp < cost) return { ok: false, reason: 'MP 부족' };
  return { ok: true };
}

/** 소비 MP(`0x4255a5`, 목록 창 `0x46841a`): cost = mpVal / (0x31 MP절약 있으면 val, 아니면 1). */
export function mpCost(tactic: Tactic, casterEquip: Equipment): number {
  const save = equipEffectValue(0x31, casterEquip);
  return Math.floor(tactic.mpCost / (save && save > 0 ? save : 1));
}

// ---- 책략 명중(Calc_TacticHitChance 0x43d84f) ----

const HIT_MULT_9_10 = new Set([1, 2, 6, 7, 11, 13, 14, 16, 22, 23, 25, 33, 50, 52]);
const HIT_MULT_4_5 = new Set([3, 8, 18, 24, 26, 27, 29, 31, 34, 35, 37, 54, 56]);
const HIT_MULT_3_5 = new Set([4, 20, 28, 30, 36]);
const HIT_MULT_1_2 = new Set([32]);
const HIT_FIXED_100 = new Set([38, 39, 40, 41, 42, 43, 44, 45, 48, 53, 55, 57, 67]);

/**
 * 대상 검사(`0x422aba`) 가운데 「써도 소용없는 대상」 갈래(지형은 terrainAllowsTarget). 회귀를 자기에게 쓰는 것은 누구든 안 되고, 나머지는
 * 시전자가 사람 조작이 아닐 때(+0x0E ≠ 7)만 본다. 참이면 명중률이 혼란 100% 보다 먼저 0 이 된다(`0x43d91e`~`0x43d92d`) —
 * AI 는 고를 때뿐 아니라 범위 안의 다른 대상에게 적용할 때도 이미 걸린 상태이상·이미 바뀐 능력 단계에는 듣지 않는다.
 * 하강은 단계가 정확히 2 일 때, 상승은 4 이상일 때 막힌다(`0x422cdc`·`0x422ea2`). 48 강행은 검사가 없다.
 */
export function tacticWasted(id: number, caster: BattleUnit, target: BattleUnit, ai = caster.aiMode !== AI_PLAYER): boolean {
  if (id === RECALL_TACTIC_ID && target.slot === caster.slot) return true;
  if (!ai) return false;
  if (id === 20) return caster.hp >= caster.maxHp;
  if (id === MP_DAMAGE_TACTIC_ID) return caster.mp >= caster.maxMp;
  const ail = statusAilmentFor(id);
  if (ail !== null) return (target.ailments & ail) !== 0; // 31~37
  if (id >= 39 && id <= 43) return target.hp >= target.maxHp;
  if (id === 44 || id === 45) return target.mp >= target.maxMp;
  if (id === 46 || id === 47) return (target.ailments & 0x1e) === 0;
  if (id === RECALL_TACTIC_ID) return !(target.actionDone || target.moveDone) || target.faction === Faction.Player;
  const isMage = isMageFamily(familyOf(target.classId));
  const down = debuffStatIndex(id, isMage);
  if (down !== null) return target.buffs[down] === 2;
  const up = id === 61 ? (isMage ? 2 : 0) : id === 48 ? null : buffStatIndex(id, isMage);
  return up !== null && (target.buffs[up] ?? 3) >= 4;
}

/**
 * Calc_TacticHitChance(0x43d84f): 소용없는 대상(tacticWasted)이면 0, 혼란 대상이면(해일·현혹 제외) 100. a=SPI+MOR, 사다리는 물리와 공식 공유.
 * id별 배수/고정값 표를 그 뒤에 적용한다. swapToAlly = 원래 적 대상인 책략을 아군에게 쓰는 경우(각성류 판정용,
 * 어느 조건을 "swap"이라 부르는지는 노트에 구체적 설명이 없어 추정했다 — 아래 46/47 주석 참고).
 */
export function tacticHitChance(
  id: number,
  caster: BattleUnit,
  target: BattleUnit,
  casterStats: CombatStats,
  targetStats: CombatStats,
  swapToAlly: boolean,
  enemyLeader: number | null = null,
): number {
  if (tacticWasted(id, caster, target)) return 0;
  const confused = (target.ailments & Ailment.Confusion) !== 0;
  if (confused && id !== 9 && id !== 21) return 100;
  const a = casterStats.spi + casterStats.mor;
  const t = targetStats.spi + targetStats.mor;
  let p = hitLadder(a, t);
  const hitBonus = equipEffectValue(0x34, casterStats.equipment);
  if (hitBonus !== null) p = Math.min(p + hitBonus, 100);
  const reduce1 = equipEffectValue(0x36, targetStats.equipment);
  if (reduce1 !== null) p = sat(p, reduce1);
  const reduce2 = equipEffectValue(0x37, targetStats.equipment);
  if (reduce2 !== null) p = sat(p, reduce2);

  if (id === 9 || id === 21) {
    // 유닛 0번(조조 자리, `0x43dbaf` `0x440520`)과 적 총대장(`0x43dbc0` `[0x49d708+0x3d06]`)은 쓸려 가지 않는다.
    const isTargetKeyLeader = target.slot === 0 || (enemyLeader !== null && target.personId === enemyLeader);
    if (isTargetKeyLeader) p = 0;
    else p = id === 9 ? Math.floor(p / 3) : Math.floor(p / 2);
  } else if (HIT_FIXED_100.has(id)) {
    p = 100;
  } else if (id === 46) {
    // 추정: "swap" = 원래 대상(적)이 아니라 아군에게 쓰는 경우. 상태이상이 없으면 낭비 판정으로 0.
    p = swapToAlly && (target.ailments & 0x1e) === 0 ? 0 : 100;
  } else if (id === 47) {
    p = swapToAlly && (target.ailments & 0x1e) === 0 ? 0 : Math.floor((p * 9) / 10);
  } else if (HIT_MULT_9_10.has(id)) p = Math.floor((p * 9) / 10);
  else if (HIT_MULT_4_5.has(id)) p = Math.floor((p * 4) / 5);
  else if (HIT_MULT_3_5.has(id)) p = Math.floor((p * 3) / 5);
  else if (HIT_MULT_1_2.has(id)) p = Math.floor(p / 2);

  if (id === 20 && familyOf(caster.classId) === 12) p = Math.floor((p * 3) / 2); // 유혹 + 무희

  return Math.max(0, Math.min(100, p));
}

// ---- 책략 피해(Calc_TacticDamage 0x43e0ba) ----

const DAMAGE_COEF: Readonly<Record<number, number>> = {
  0: 7, 1: 9, 2: 5, 3: 7, 4: 9, 5: 7, 6: 9, 7: 5, 8: 7,
  10: 5, 11: 7, 12: 4, 13: 5, 14: 2, 15: 7, 16: 9, 17: 7, 18: 9, 19: 12,
  20: 7, 22: 5, 33: 7, 34: 4, 35: 5, 36: 2, 38: 12, 64: 7, 65: 10,
};

/** HP 피해 책략(흡수 제외 전부) 목록(Tactic_IsHpDamage 0x44bd2c). */
export const HP_DAMAGE_TACTIC_IDS = new Set<number>([
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 33, 34, 35, 36, 38, 64, 65,
]);
/** MP 피해 책략(0x44bdb6): 첩보뿐. */
export const MP_DAMAGE_TACTIC_ID = 22;

export interface TacticDamageResult {
  hit: boolean;
  value: number; // HP 또는(id==22) MP 피해량
}

/**
 * Calc_TacticDamage(0x43e0ba): random=true 면 명중 RNG①을 먼저 굴린다. 9(해일)/21(현혹)은 명중하면
 * 대상 HP 그대로(즉사). 그 밖은 coef 표 기반 공식 + 병과 보정 + 장비 보정 + 분산(RNG②).
 */
export function tacticDamage(
  id: number,
  caster: BattleUnit,
  target: BattleUnit,
  casterStats: CombatStats,
  targetStats: CombatStats,
  rng: Rng,
  random: boolean,
  swapToAlly: boolean,
  enemyLeader: number | null = null,
): TacticDamageResult {
  if (random) {
    const chance = tacticHitChance(id, caster, target, casterStats, targetStats, swapToAlly, enemyLeader);
    if (!rng.percent(chance)) return { hit: false, value: 0 };
  }
  if (id === 9 || id === 21) return { hit: true, value: target.hp }; // 해일·현혹: 명중하면 즉사(HP 전부)

  let d = caster.level + 25;
  const sc = casterStats.spi;
  const st = targetStats.spi;
  d = sc >= st ? d + Math.floor((sc - st) / 3) : sat(d, Math.floor((st - sc) / 3));
  const coef = DAMAGE_COEF[id] ?? 0;
  d = Math.floor((d * coef) / 10);

  const tClass = target.classId;
  if (tClass === 39 || tClass === 42 || tClass === 43) d = Math.floor((d * 11) / 10);
  else if (tClass === 49 || tClass === 50) d = Math.floor((d * 13) / 10);

  if (id === 20 && familyOf(caster.classId) === 12) d *= 2; // 유혹 + 무희

  const fireBonus = equipEffectValue(0x2f, casterStats.equipment);
  if (fireBonus !== null && id <= 4) d += Math.floor((d * fireBonus) / 100); // 불 계열(0~4)
  // 추정/버그 그대로 재현(§7 미해결 1): 0x30(바람계 책략 보조)은 코드상 "효과 종류 2(땅)"을 검사한다.
  const earthBonus = equipEffectValue(0x30, casterStats.equipment);
  if (earthBonus !== null && id >= 15 && id <= 19) d += Math.floor((d * earthBonus) / 100);

  const reduce = equipEffectValue(0x3b, targetStats.equipment);
  if (reduce !== null) d -= Math.floor((d * reduce) / 100);

  if (random) {
    const r = rng.below(7);
    d = r > 2 ? d + (r - 2) : sat(d, r);
  }
  d = Math.max(d, 1); // 분산 뒤에 0 이면 1(`0x43e416`)
  return { hit: true, value: Math.min(d, id === 22 ? target.mp : target.hp) };
}

// ---- 회복(Calc_TacticHeal 0x43e658) ----

/**
 * 39 소보급·41 구원대: h = SPI(C)/10 + 40. 40 대보급·42 구원군·43 수송·67 백호: h = SPI(C)/2 + 70.
 * 이 네 식은 noRandom 이 아니면 "MOR(R) > Rand_Below(200)" 일 때 +(Rand_Below(6)+5) 보너스가 붙는다(R = 받는 유닛).
 * 38 팔진도·66 현무는 전부 회복(상한만 적용), 44 조언·45 헌책은 MP 회복이라 여기서 0을 돌려준다(tacticMpRestore).
 */
export function tacticHeal(
  id: number,
  casterStats: CombatStats,
  target: BattleUnit,
  targetStats: CombatStats,
  rng: Rng,
  random: boolean,
): number {
  if (id === 38 || id === 66) return Math.min(target.maxHp - target.hp, target.maxHp);
  if (id === 44 || id === 45) return 0;
  let h: number;
  if (id === 39 || id === 41) h = Math.floor(casterStats.spi / 10) + 40;
  else if (id === 40 || id === 42 || id === 43 || id === 67) h = Math.floor(casterStats.spi / 2) + 70;
  else return 0;
  if (random && targetStats.mor > rng.below(200)) h += rng.below(6) + 5;
  return Math.min(h, target.maxHp - target.hp);
}

/** 조언(44)·헌책(45): MP 회복 = 책략 MP 값(0x0F), 상한 maxMP-MP. */
export function tacticMpRestore(tactic: Tactic, target: BattleUnit): number {
  return Math.min(tactic.mpCost, target.maxMp - target.mp);
}

// ---- 능력 증감(Tactic_ApplyBuff 0x42334a/0x441aef) ----

/** 단계 전이: >3 → up6/down3, ==3 → up6/down0, <3 → up3/down0. */
export function buffTierTransition(current: number, up: boolean): number {
  if (current > 3) return up ? 6 : 3;
  if (current === 3) return up ? 6 : 0;
  return up ? 3 : 0;
}

/** 하강 id → 대상 stat 인덱스(0 공격·1 방어·2 정신·3 순발·4 사기). isMage 는 대상 병과 기준. */
export function debuffStatIndex(id: number, targetIsMage: boolean): number | null {
  if (id === 23 || id === 24) return 3; // 둔병·둔대 → 순발
  if (id === 25 || id === 26) return 4; // 허탈·염전 → 사기
  if (id === 27 || id === 28) return targetIsMage ? 2 : 0; // 압박·위압
  if (id === 29 || id === 30) return 1; // 욕설·도발 → 방어
  return null;
}

/** 상승 id → 대상 stat 인덱스(이동은 5번 슬롯, buffs 배열 기준). 61·63 은 allStatUpIndices() 로 따로 처리한다. isMage 는 하강과 같이 받는 유닛의 병과다(`0x42334a` 의 유닛 인자 하나로 `0x44214e`). */
export function buffStatIndex(id: number, targetIsMage: boolean): number | null {
  if (id === 48) return 5; // 강행 → 이동
  if (id === 49 || id === 50) return 3; // 연병 → 순발
  if (id === 51 || id === 52) return 4; // 고양 → 사기
  if (id === 53 || id === 54) return targetIsMage ? 2 : 0; // 분기
  if (id === 55 || id === 56) return 1; // 견고 → 방어
  return null;
}

/**
 * 61 기합·63 패기(`0x426358`): 자기에게 쓰고 명중 난수 없이 늘 걸린다. 결과 적용(`0x4254ac`)에서 종류 0xA0(기합)은 `0x42334a(0x35)`
 * = 공격(책략가 병과 `0x44214e` 면 정신), 0xAF(패기)는 순발(0x31) → 사기(0x33) → 공격/정신(0x35) → 방어(0x37) 순서로 올린다.
 */
export function allStatUpIndices(id: number, isMage: boolean): readonly number[] | null {
  if (id === 61) return [isMage ? 2 : 0];
  if (id === 63) return [3, 4, isMage ? 2 : 0, 1];
  return null;
}

// ---- 명상(62, `0x426404`) ----

/** 명상: HP > 50 이면 HP 50 → MP 25, 아니면 HP−1 → 그 절반. MP 는 최대치까지로 자르고, 오르는 MP 가 0 이면 HP 도 깎지 않는다. */
export function meditation(u: Pick<BattleUnit, 'hp' | 'mp' | 'maxMp'>): { hpCost: number; mpGain: number } {
  const hpCost = u.hp > 50 ? 50 : Math.max(u.hp - 1, 0);
  const mpGain = Math.min(hpCost >> 1, u.maxMp - u.mp);
  return mpGain > 0 ? { hpCost, mpGain } : { hpCost: 0, mpGain: 0 };
}

// ---- 팔진도(38, `0x426574`)·현무(66, `0x426ea8`): 대상마다 효과를 하나 뽑는다 ----

/** 효과 종류 바이트(+0x255+i). 결과 적용 `0x4254ac` 가 이 값으로 갈라진다. */
export type FormationKind = 0x40 | 0x71 | 0x72 | 0x74 | 0x70 | 0x6f | 0xaf | 0x80;
/** 팔진도: Rand_Below(8) → 표 `0x4268b2`. 피해 / 혼란 / 부동 / 금책 / 독연(33) 피해 + 독 / 전 능력 하강 / 전 능력 상승 / HP 회복. */
const EIGHT_FORMATIONS: readonly FormationKind[] = [0x40, 0x71, 0x72, 0x74, 0x70, 0x6f, 0xaf, 0x80];
/** 현무: Rand_Below(7) → 혼란 / 부동 / 금책 / 독 / 전 능력 하강 / 전 능력 상승 / HP 회복. */
const HYEONMU: readonly FormationKind[] = [0x71, 0x72, 0x74, 0x70, 0x6f, 0xaf, 0x80];

export function formationKind(id: 38 | 66, rng: Rng): FormationKind {
  const table = id === 38 ? EIGHT_FORMATIONS : HYEONMU;
  return table[rng.below(table.length)]!;
}

/** 전 능력 증감(0x6F 하강 / 0xAF 상승)이 바꾸는 단계: 순발·사기·공격(책략가 병과면 정신)·방어. 현무·팔진도·패기 공통. */
export function allStatIndices(isMage: boolean): readonly number[] {
  return [3, 4, isMage ? 2 : 0, 1];
}

// ---- 상태이상(Tactic_ApplyStatus 0x4234bd) ----

export function statusAilmentFor(id: number): number | null {
  if (id === 31 || id === 32) return Ailment.Confusion; // 허보·유언
  if (id === 33 || id === 34) return Ailment.Poison; // 독연·독무
  if (id === 35 || id === 36) return Ailment.Immobile; // 포박·주박
  if (id === 37) return Ailment.Silence; // 봉책
  return null;
}

/** 46/47(각성·대각성)·67(백호): 상태이상 전부 해제. */
export function clearsAllAilments(id: number): boolean {
  return id === 46 || id === 47 || id === 67;
}

// ---- 날씨(Weather_* 0x44c102/0x44c36a/0x44c345) ----

/** climate[상태+0x11][idx] → 종류(0 맑음, 1 흐림, 2~4 악천후). */
const CLIMATE_TABLE: readonly (readonly number[])[] = [
  [0, 0, 0, 1, 2, 3],
  [0, 0, 0, 0, 1, 2],
  [0, 1, 2, 2, 3, 3],
  [0, 0, 1, 1, 4, 4],
  [0, 1, 4, 4, 4, 4],
];

export function weatherKindOf(climate: number, weatherIndex: number): number {
  return CLIMATE_TABLE[climate]?.[weatherIndex] ?? 0;
}

/** 58 호우: 종류 2~4(악천후) 중 가장 큰 인덱스. 59 맑음: 종류 0의 첫 인덱스. 60 흐림: 종류 1의 첫 인덱스. */
export function tacticWeatherChange(id: number, climate: number): number | null {
  const row = CLIMATE_TABLE[climate];
  if (!row) return null;
  if (id === 58) {
    for (let i = row.length - 1; i >= 0; i--) if (row[i]! >= 2) return i;
    return null;
  }
  if (id === 59) return row.findIndex((v) => v === 0) >= 0 ? row.findIndex((v) => v === 0) : null;
  if (id === 60) return row.findIndex((v) => v === 1) >= 0 ? row.findIndex((v) => v === 1) : null;
  return null;
}

// ---- 경험치(Exp_Tactic* 0x423593/0x423923/0x423a3b) ----

export function applyTacticExp(
  caster: BattleUnit,
  target: BattleUnit,
  kind: 'hpDamageKill' | 'hpDamageNonKill' | 'other' | 'weather',
  isEnemyLeader: boolean,
  casterStats: CombatStats,
): number {
  const exp = tacticExpFor(caster, target, kind, isEnemyLeader, casterStats);
  if (exp > 0) addExp(caster, exp);
  return exp;
}

/** 책략 경험치를 받는 시전자(this+0x4a8): 플레이어 부대(진영 0, `0x4420b5`)이거나 AI 모드 7(사람이 조작). */
function gainsTacticExp(caster: BattleUnit): boolean {
  return (caster.faction === 0 || caster.aiMode === 7) && caster.personId !== NO_PERSON;
}

/** applyTacticExp 의 계산만(적용하지 않음) — 받을 수 없는 시전자면 0. */
export function tacticExpFor(
  caster: BattleUnit,
  target: BattleUnit,
  kind: 'hpDamageKill' | 'hpDamageNonKill' | 'other' | 'weather',
  isEnemyLeader: boolean,
  casterStats: CombatStats,
): number {
  if (!gainsTacticExp(caster)) return 0;
  const exp = tacticExp(caster.level, target.level, kind, isEnemyLeader);
  return Math.floor((exp * Math.max(equipEffectValue(0x1f, casterStats.equipment) ?? 10, 10)) / 10);
}

/**
 * 책략 무기 경험치(0x423923): 무기 보정 능력치가 정신(선·보검, type 10~13)일 때만 (3, La > Lt 면 2, 날씨는 3) × 시전자 경험치 배율
 * (`0x40765d`)/10. 명중했는지는 보지 않는다. 여러 대상이면 호출부가 최댓값 하나만 쓴다.
 */
export function tacticWeaponExpFor(caster: BattleUnit, target: BattleUnit, casterStats: CombatStats): number {
  const w = casterStats.equipment.weapon;
  if (!gainsTacticExp(caster) || !w || w.item.type < 10 || w.item.type > 13) return 0;
  return Math.floor((tacticWeaponExp(caster.level, target.level) * casterStats.expMult) / 10);
}

/**
 * 책략 방어구 경험치(0x423a3b): 플레이어 부대가 적 대상 책략(0x0C = 0)을 맞아 값(+0x84+4i)이 0 이 아닐 때만 (4, Lt > La 면 3) ×
 * 대상 경험치 배율/10. 값은 HP·MP 피해, 그리고 팔진도(38)가 뽑은 회복(음수)도 센다. 능력 하강·상태이상만인 책략은 값이 0 이다.
 * 현무(66)는 결과 적용 `0x424b40` 을 거치지 않아 쓰이지 않는다.
 */
export function tacticArmorExpFor(id: number, tactic: Tactic, caster: BattleUnit, target: BattleUnit, targetStats: CombatStats, value: number): number {
  if (target.faction !== 0 || tactic.targetFaction !== 0 || id === 66 || value === 0) return 0;
  return Math.floor((tacticArmorExp(caster.level, target.level) * targetStats.expMult) / 10);
}

// ---- 대상 진영(책략 0x0C, 런타임 +0x0B) ----

/**
 * 이 책략이 target 에 효과를 낼 수 있는 진영인가. 원작은 효과 범위 유닛을 모을 때(`0x437ea6`, 모드 인자)
 * 0 = 시전자와 다른 편, 1 = 같은 편, 2 = 아무나만 넣는다. 편 = 슬롯 < 35(`0x406a90`, isAllySide).
 * 처리기마다 넘기는 모드: 피해 `0x4257d6`·하강 `0x4259f3(0)`/`0x425be1(0)`·`0x426574`·`0x427536` = 0,
 * 상승 `0x4259f3(1)`/`0x425be1(1)`·회복 `0x425e25`·`0x425ff8` = 1 — 책략 표 0x0C(0 적, 1 아군, 2 자기/날씨)와 같다.
 * AI 대상 검사 `0x43b28f` 도 같은 규칙(0x0C 가 0 이면 다른 편, 1 이면 같은 편, 2 면 통과)을 쓴다.
 * 효과 범위 수집(`0x4279e1`)을 거치지 않는 처리기(14 모래폭풍 `0x4268d2`, 58~60 날씨, 61~63 자기 강화,
 * 66 현무 `0x426ea8`, 67 백호 `0x426bab`)는 이 규칙 밖이다 — tacticFiltersByFaction 이 false.
 */
export function tacticFactionAllows(tactic: Tactic, caster: BattleUnit, target: BattleUnit): boolean {
  const sameSide = isAllySide(caster.slot) === isAllySide(target.slot);
  if (tactic.targetFaction === 0) return !sameSide;
  if (tactic.targetFaction === 1) return sameSide;
  return true;
}

/** 효과 범위 유닛을 진영으로 거르는 책략인가(Tactic_Execute `0x427cbf` 의 id 분기 중 `0x4279e1` 을 부르는 처리기). */
export function tacticFiltersByFaction(id: number): boolean {
  return !(id === 14 || (id >= 58 && id <= 63) || id === 66 || id === 67);
}

/**
 * 대상을 고르지 않고 책략 목록에서 바로 시전되는 책략의 대상 유닛. `0x43fda9` → `0x427cbf` 의 이 처리기들은 대상 고르기
 * `0x45731d` 를 부르지 않는다. 책략 표의 사정 범위 11(닿는 칸 없음)은 이 9개뿐이다.
 * - 58~60 날씨(`0x4261c7`)·61 기합·63 패기(`0x426358`)·62 명상(`0x426404`): 시전자 자신.
 * - 14 모래폭풍(`0x4268d2`): 맵 위의 다른 편 가운데 지형(`0x423012`)이 맞는 유닛. 하나도 없으면 시전자(효과 없음, MP·행동은 씀).
 * - 66 현무(`0x426ea8`): 맵 위의 모든 유닛(양편). 67 백호(`0x426bab`): 맵 위의 같은 편.
 */
export function immediateTacticTargets(session: BattleSession, caster: BattleUnit, id: number): BattleUnit[] {
  const onMap = session.units.filter((u) => u.status === UnitStatus.OnMap && u.personId !== NO_PERSON);
  const sameSide = (u: BattleUnit): boolean => isAllySide(u.slot) === isAllySide(caster.slot);
  if (id === 66) return onMap;
  if (id === 67) return onMap.filter(sameSide);
  if (id !== 14) return [caster];
  const type = session.getTactics()[id]?.effectType ?? TacticEffect.Wind;
  const hit = onMap.filter((u) => {
    const terr = session.terrainAt(u.x, u.y);
    return !sameSide(u) && (terr === null || terrainAllowsTarget(type, terr));
  });
  return hit.length > 0 ? hit : [caster];
}

/** 시전 한 번이 영향을 줄 칸: 바로 시전하는 책략은 immediateTacticTargets, 청룡(64)은 시전자 둘레(`0x427588`), 그 밖은 고른 칸(center) 둘레의 효과 범위. */
export function tacticTargetCells(session: BattleSession, casterSlot: number, id: number, center: { x: number; y: number }): { x: number; y: number }[] {
  const g = session.grid;
  const tactic = session.getTactics()[id];
  if (!tacticFiltersByFaction(id)) return immediateTacticTargets(session, session.units[casterSlot]!, id).map((u) => ({ x: u.x, y: u.y }));
  if (id === 64) center = session.units[casterSlot]!;
  return g && tactic ? effectAreaCells(tactic.areaPattern, center.x, center.y, g.w, g.h, session.units[casterSlot]!) : [{ x: center.x, y: center.y }];
}

// ---- 대상 칸(사정 범위·효과 범위) ----

/** 사정 범위(HITAREA, rangePattern) 안에서 시전자가 닿는 칸. attackRange.ts attackCells 재사용. */
export { attackCells as tacticRangeCells } from './attackRange.js';
/** 효과 범위(EFFAREA, areaPattern) 안, 선택한 중심 칸 기준 실제 영향 칸. */
export { effectAreaCells as tacticAreaCells };
