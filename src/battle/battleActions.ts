// 전투 조립 계층(phase 2b): combat.ts/tactics.ts/ai.ts/items.ts 의 순수 함수를 실제 플레이에서 쓸 수 있게
// 묶는다. 이 파일은 (combat.resolveAttack 과 마찬가지로) session 의 상태를 직접 바꾼다 — ai.ts 의
// "상태를 바꾸지 않는다"는 설계와 달리, 여기는 "실행기" 자리다.
// 근거: ekd5-battle-notes-formula.md 0.5(책략)·0.8(아이템 소모품), 0.11(AI), map 노트 0.6(AI 페이즈 순서).
import type { Item, Tactic } from '../data/master.js';
import { familyOf, isMageFamily } from './family.js';
import { aiActionOrder, arriveAtAiTarget, dropLostAiTarget, planAiAction } from './ai.js';
import { addItemExpToUnit, applyAutoBean, attackCommand, type AttackResult, type EquipLevelUp, type GrowthSnapshot, growthSnapshot, type ItemExpChange } from './combat.js';
import { computeCombatStats } from './combatStats.js';
import { tacticExpFor, buffStatIndex, buffTierTransition, canCast as canCastTactic, clearsAllAilments, debuffStatIndex, HP_DAMAGE_TACTIC_IDS, MP_DAMAGE_TACTIC_ID, RECALL_TACTIC_ID, allStatIndices, allStatUpIndices, formationKind, meditation, mpCost, statusAilmentFor, tacticArmorExpFor, tacticDamage, tacticFactionAllows, tacticFiltersByFaction, tacticHeal, tacticHitChance, tacticMpRestore, tacticTargetCells, tacticWeaponExpFor, tacticWeatherChange, terrainAllowsTarget, weatherKindOf } from './tactics.js';
import { addExp, canClassUp, classUp, EXP_ELIGIBLE_MAX_ID, MAX_LEVEL } from './exp.js';
import { type WeatherChange, weatherChange } from './weather.js';
import { healAmount, isBattleUsableItem, resolveConsumable } from './items.js';
import { rebaseGrowth } from './stats.js';
import type { Rng } from './rng.js';
import { BattleResult, type BattleSession } from './session.js';
import { Ailment, type BattleUnit, UnitStatus, isAllySide } from './types.js';

// ---- 책략 시전 ----

/** 효과 하나(대상 유닛 하나분). 화면(battleFxView 등)이 이걸 보고 MEFF·수치를 보여준다. */
export interface TacticTargetEffect {
  slot: number;
  hit: boolean;
  hpDamage: number;
  mpDamage: number;
  heal: number;
  mpHeal: number;
  ailmentApplied: number | null;
  ailmentsCleared: boolean;
  buffChanges: { index: number; newLevel: number }[];
  killed: boolean;
  /**
   * 이 대상의 효과 종류 바이트(+0x255+i)를 따로 정하는 책략만: 팔진도(38)·현무(66)는 대상마다 뽑은 종류, 33~36 은 상태이상 명중이면
   * 종류·빗나가면 0(피해와 따로 굴린다). 그 밖의 책략은 없다(책략 하나의 종류를 그대로 쓴다).
   */
  kind?: number;
  /** 피해 뒤 자동 콩(0x3E, `0x4252f9`~`0x4253d6`)이 회복한 HP. */
  beanHeal: number;
  /** 이 대상에 적용하기 직전의 HP/MP(결과 창이 여기서부터 채운다). */
  before?: { hp: number; mp: number };
  /** 플레이어 부대가 맞아 얻은 방어구 경험치(`0x423a3b`)와 그 결과(`0x4086c6(1, …)`). */
  armorExp?: number;
  armorItemExp?: ItemExpChange | null;
  armorLevelUp?: EquipLevelUp | null;
}

/** 시전자 결과 창과 쓰기(`0x4255a5`). MP 소비·흡수·경험치는 모든 대상에 적용한 뒤 여기서 한꺼번에 일어난다. */
export interface TacticCasterResult {
  before: { hp: number; mp: number };
  /** 유혹(20)으로 얻은 HP, 첩보(22)로 얻은 MP. */
  hpGain: number;
  mpGain: number;
  growth: { before: GrowthSnapshot; after: GrowthSnapshot } | null;
  weaponExp: number;
  weaponItemExp: ItemExpChange | null;
  weaponLevelUp: EquipLevelUp | null;
}

export interface TacticCastResult {
  casterSlot: number;
  tacticId: number;
  targets: TacticTargetEffect[];
  casterExpGained: number;
  casterLevelUps: number;
  /** 58~60(호우·맑음·흐림) 성공 시 새 날씨 단계. */
  weatherChangedTo: number | null;
  /** weatherChangedTo 가 있을 때 그 변화(그림 종류가 바뀌었는지 — 연출 `0x44c102`). */
  weather?: WeatherChange;
  mpPaid: number;
  caster?: TacticCasterResult;
}

/** id→분류(0.5 "회복량"·"책략 피해"·능력 증감·상태이상 표를 그대로 옮긴 것, resolveTacticCast 전용). */
const HEAL_HP_IDS = new Set([39, 40, 41, 42, 43, 67]);
const HEAL_MP_IDS = new Set([44, 45]);
const STATUS_ONLY_IDS = new Set([31, 32, 37]); // 혼란(허보·유언)·금책(봉책): 피해 없음
/** 독연·독무(독) / 포박·주박(부동): 피해 + 생존 시 상태이상. 값 = 효과 종류 바이트(this+0x254). */
const STATUS_WITH_DAMAGE_KINDS: Readonly<Record<number, number>> = { 33: 0x70, 34: 0x70, 35: 0x72, 36: 0x72 };
const CLEAR_AILMENT_IDS = new Set([46, 47]); // 각성·대각성(백호 67 은 회복 뒤에 따로)
const WEATHER_IDS = new Set([58, 59, 60]);

function emptyEffect(slot: number): TacticTargetEffect {
  return { slot, hit: false, hpDamage: 0, mpDamage: 0, heal: 0, mpHeal: 0, ailmentApplied: null, ailmentsCleared: false, buffChanges: [], killed: false, beanHeal: 0 };
}

/** 청룡이 내리치는 횟수(`0x4276bc` cmp 5). */
const AZURE_DRAGON_STRIKES = 5;

/**
 * 청룡(64, `0x427536`): 고른 대상은 취소할지만 정하고(`0x42756e`), 맞는 것은 **시전자 둘레** 효과 범위 안의 적이다(`0x427588` → `0x4279e1`).
 * 그 목록에서 `Rand_Below(목록 수)` 로 하나씩 뽑아 다섯 번 친다(같은 유닛이 여러 번 맞을 수 있다). 이미 HP 0 인 것이 뽑히면 횟수에
 * 넣지 않고 마지막 것으로 자리를 메워 목록에서 뺀다(`0x427711`). 목록이 비면 거기서 끝난다. 부르는 쪽이 한 번 뽑을 때마다 피해를 적용해야 한다.
 */
function* azureDragonStrikes(session: BattleSession, caster: BattleUnit, tactic: Tactic, cells: readonly { x: number; y: number }[], rng: Rng): Generator<{ x: number; y: number }> {
  const pool = cells.flatMap((c) => session.unitAt(c.x, c.y) ?? []).filter((u) => tacticFactionAllows(tactic, caster, u));
  for (let n = 0; n < AZURE_DRAGON_STRIKES && pool.length > 0; ) {
    const i = rng.below(pool.length);
    const u = pool[i]!;
    if (u.hp === 0) {
      pool[i] = pool[pool.length - 1]!;
      pool.pop();
      continue;
    }
    n++;
    yield { x: u.x, y: u.y };
  }
}

/**
 * 책략 하나를 실행한다(Tactic_Execute 0x427cbf 근사). targetCells(이미 효과 범위를 펼친 칸 목록, tactics.tacticAreaCells)마다
 * 그 칸의 유닛을 찾아 id 에 맞는 효과를 적용하고, **맨 끝에** 시전자의 MP 소비·흡수·경험치를 쓴다(`0x4255a5`) — 그래서 자기에게
 * 쓴 명상·MP 회복은 비용을 내기 전 MP 로 계산된다. canCast()/tacticCastReject() 로 가능 여부를 먼저 확인하는 것은
 * 호출부(UI/AI) 책임이다 — 여기서는 "이미 쓰기로 한" 시전만 처리한다.
 */
export function resolveTacticCast(
  session: BattleSession,
  casterSlot: number,
  tacticId: number,
  targetCells: readonly { x: number; y: number }[],
  rng: Rng,
): TacticCastResult {
  const caster = session.units[casterSlot]!;
  const tactics = session.getTactics();
  const tactic = tactics[tacticId];
  const classes = session.getClasses();
  const items = session.getItems();
  const casterStats = computeCombatStats(caster, classes, items);
  const mpPaid = tactic ? mpCost(tactic, casterStats.equipment) : 0;

  const result: TacticCastResult = { casterSlot, tacticId, targets: [], casterExpGained: 0, casterLevelUps: 0, weatherChangedTo: null, mpPaid };
  if (!tactic) return result;
  // 시전을 시작할 때(`0x427879`) 진영을 보지 않고 「1027」로 적는다(`0x4279c5`~`0x4279d6`). 도구는 이 길을 지나지 않는다.
  session.lastActor = caster.personId;
  const casterBefore = { hp: caster.hp, mp: caster.mp };
  /** 대상별로 구한 값 중 최댓값 하나씩만 준다(+0x2d0·+0x2d4). */
  let bestExp = 0;
  let bestWeaponExp = 0;
  /** 첫 대상의 값(+0x84): 유혹·첩보의 흡수량. */
  let firstValue = 0;
  const payCaster = (): TacticCastResult => {
    // `0x4255a5`: 유혹은 HP, 첩보는 (비용을 뺀 뒤의) MP 를 첫 대상 값만큼 최대치까지 얻는다 → HP/MP 쓰기 → 경험치 → 무기 경험치.
    const mpAfter = Math.max(caster.mp - mpPaid, 0);
    const hpGain = tacticId === 20 ? Math.min(firstValue, caster.maxHp - caster.hp) : 0;
    const mpGain = tacticId === MP_DAMAGE_TACTIC_ID ? Math.min(firstValue, caster.maxMp - mpAfter) : 0;
    caster.hp += hpGain;
    caster.mp = mpAfter + mpGain;
    let growth: TacticCasterResult['growth'] = null;
    if (bestExp > 0) {
      const before = growthSnapshot(caster);
      result.casterExpGained = bestExp;
      result.casterLevelUps = addExp(caster, bestExp);
      if (result.casterLevelUps > 0) session.refreshMaxHpMp(caster, false);
      growth = { before, after: growthSnapshot(caster) };
    }
    const weaponBefore = caster.equip.weaponExp;
    const weaponLevelUp = addItemExpToUnit(caster, 'weapon', items, bestWeaponExp);
    result.caster = {
      before: casterBefore,
      hpGain,
      mpGain,
      growth,
      weaponExp: bestWeaponExp,
      weaponItemExp: bestWeaponExp > 0 ? { before: weaponBefore, after: caster.equip.weaponExp } : null,
      weaponLevelUp,
    };
    return result;
  };

  if (WEATHER_IDS.has(tacticId)) {
    const next = tacticWeatherChange(tacticId, session.setup.climate);
    // 날씨 책략(`0x4262c8`)은 목표 단계가 지금과 다를 때만 Weather_Change(목표)를 부르고, 그 안에서 난수를 한 번 쓴다(weather.ts).
    if (next !== null && next !== session.setup.weatherStage) {
      result.weather = weatherChange(session.setup, session.rng, next);
      result.weatherChangedTo = next;
    }
    // 날씨 처리기는 바뀌었든 아니든(`0x4262cd`·`0x42627b` 둘 다 `0x426323` 으로 간다) Exp_Tactic(진영 2) = 20 × expMult/10 을 준다.
    bestExp = tacticExpFor(caster, caster, 'weather', false, casterStats);
    bestWeaponExp = tacticWeaponExpFor(caster, caster, casterStats);
    return payCaster();
  }

  // 책략 경험치는 대상별로 구한 값 중 최댓값 하나만 준다(formula-notes 0.6 "대상별 최댓값", `0x423593`).
  // 예전에는 대상마다 addExp 를 불러 범위 책략이 대상 수만큼 경험치를 겹쳐 받았다.
  const gainExp = (target: BattleUnit, kind: 'hpDamageKill' | 'hpDamageNonKill' | 'other'): void => {
    const isEnemyLeader = session.setup.enemyLeader !== null && target.personId === session.setup.enemyLeader;
    bestExp = Math.max(bestExp, tacticExpFor(caster, target, kind, isEnemyLeader, casterStats));
    bestWeaponExp = Math.max(bestWeaponExp, tacticWeaponExpFor(caster, target, casterStats));
  };

  for (const cell of tacticId === 64 ? azureDragonStrikes(session, caster, tactic, targetCells, rng) : targetCells) {
    const target = session.unitAt(cell.x, cell.y);
    if (!target) continue;
    // 대상 진영(책략 0x0C): 공격 책략은 시전자와 다른 편, 지원 책략은 같은 편에만 효과가 난다. 원작은 효과 범위의
    // 유닛을 모을 때(`0x4279e1` → `0x437ea6`) 진영이 안 맞는 유닛을 아예 빼므로 결과에도 넣지 않는다.
    // 예전에는 범위 안 유닛 전부에 적용해 장보·장량의 범위 하강 책략이 자기 편 황건적 능력치까지 깎았다.
    if (tacticFiltersByFaction(tacticId) && !tacticFactionAllows(tactic, caster, target)) continue;
    // 모래폭풍(`0x4268d2`)은 맞을 적이 하나도 없으면 시전자를 목록에 넣고 값 0(실패)으로 끝낸다 — 경험치는 받는다(`0x423593(0)`).
    if (tacticId === 14 && isAllySide(target.slot) === isAllySide(caster.slot)) {
      result.targets.push(emptyEffect(target.slot));
      bestExp = tacticExpFor(caster, target, 'other', false, casterStats); // 이 갈래(`0x4269c4`)는 무기 경험치를 구하지 않는다
      continue;
    }
    // 대상 칸 지형 검사(0x422aba): 불·물·바람·땅 계열(효과 종류 0~3)은 허용 지형에서만 효과가 난다(0.5).
    // 안 맞는 유닛은 `0x4279e1` 이 목록에서 뺀다 — 실패 연출도 경험치도 없다.
    const terr = session.terrainAt(cell.x, cell.y);
    if (tactic.effectType <= 3 && terr !== null && !terrainAllowsTarget(tactic.effectType, terr)) continue;
    const targetStats = computeCombatStats(target, classes, items);
    const swapToAlly = isAllySide(caster.slot) === isAllySide(target.slot);
    const eff = emptyEffect(target.slot);
    eff.before = { hp: target.hp, mp: target.mp };
    const targetIsMage = isMageFamily(familyOf(target.classId));
    const shiftStats = (indices: readonly number[], up: boolean): void => {
      for (const idx of indices) {
        const next = buffTierTransition(target.buffs[idx] ?? 3, up);
        target.buffs[idx] = next;
        eff.buffChanges.push({ index: idx, newLevel: next });
      }
    };
    const heal = (): void => {
      // 처리기는 난수 끔 인자를 0 으로 준다(`0x425ee5`·`0x4267a6`·`0x426c9f`) — 사기 굴림 보너스가 실제 시전에 붙는다.
      const h = tacticHeal(tacticId, casterStats, target, targetStats, rng, true);
      target.hp = Math.min(target.maxHp, target.hp + h);
      eff.hit = true;
      eff.heal = h;
    };
    const damage = (id: number): boolean => {
      const dmg = tacticDamage(id, caster, target, casterStats, targetStats, rng, true, swapToAlly, session.setup.enemyLeader);
      eff.hit = dmg.hit;
      if (!dmg.hit) return false;
      target.hp = Math.max(0, target.hp - dmg.value);
      eff.hpDamage = dmg.value;
      eff.killed = target.hp <= 0;
      return true;
    };

    if (tacticId === 38 || tacticId === 66) {
      const kind = formationKind(tacticId, rng);
      eff.kind = kind;
      eff.hit = true;
      if (kind === 0x40) damage(tacticId);
      else if (kind === 0x70) {
        // 팔진도의 독 갈래(`0x426710`)는 독연(33) 피해를 굴리되 종류 0x70 은 명중과 상관없이 쓴다 — 결과 적용(`0x424eaa`)은 피해가 남은
        // HP 보다 작기만 하면 독을 건다. 그래서 피해가 빗나가도(0) 독에 걸리고, 쓰러졌을 때만 걸리지 않는다.
        if (tacticId === 38) damage(33);
        eff.hit = true;
        if (target.hp > 0) {
          target.ailments |= Ailment.Poison;
          eff.ailmentApplied = Ailment.Poison;
        }
      } else if (kind === 0x71 || kind === 0x72 || kind === 0x74) {
        const ail = kind === 0x71 ? Ailment.Confusion : kind === 0x72 ? Ailment.Immobile : Ailment.Silence;
        target.ailments |= ail;
        eff.ailmentApplied = ail;
      } else if (kind === 0x6f) shiftStats(allStatIndices(targetIsMage), false);
      // 이동 단계(48 강행)는 현무만 올린다(팔진도는 `0x424cbd`~`0x424d2a` 의 넷뿐).
      else if (kind === 0xaf) shiftStats([...allStatIndices(targetIsMage), ...(tacticId === 66 ? [5] : [])], true);
      else heal();
      // `0x423593` 은 값을 부호 없는 수로 HP 와 비교하므로, 팔진도가 뽑은 회복(음수)도 「쓰러뜨림」 식으로 계산된다. 현무는 이 갈래가 아니다.
      gainExp(target, eff.killed || (tacticId === 38 && eff.heal > 0) ? 'hpDamageKill' : 'other');
    } else if (tacticId === 62) {
      const m = meditation(target);
      target.hp -= m.hpCost;
      target.mp += m.mpGain;
      eff.hit = m.mpGain > 0;
      eff.hpDamage = m.hpCost;
      eff.mpHeal = m.mpGain;
      gainExp(target, 'other');
    } else if (HEAL_HP_IDS.has(tacticId)) {
      heal();
      // 백호(`0x426bab`): 회복 뒤 명중 판정(`0x43d5c0`)이 성공하면 상태이상을 모두 푼다(`0x4234bd(67)`).
      if (tacticId === 67 && rng.percent(tacticHitChance(tacticId, caster, target, casterStats, targetStats, swapToAlly, session.setup.enemyLeader))) {
        target.ailments = 0;
        eff.ailmentsCleared = true;
      }
      gainExp(target, 'other');
    } else if (HEAL_MP_IDS.has(tacticId)) {
      const h = tacticMpRestore(tactic, target);
      target.mp = Math.min(target.maxMp, target.mp + h);
      eff.hit = true;
      eff.mpHeal = h;
      gainExp(target, 'other');
    } else if (HP_DAMAGE_TACTIC_IDS.has(tacticId) || tacticId === MP_DAMAGE_TACTIC_ID) {
      if (tacticId === MP_DAMAGE_TACTIC_ID) {
        const dmg = tacticDamage(tacticId, caster, target, casterStats, targetStats, rng, true, swapToAlly, session.setup.enemyLeader);
        eff.hit = dmg.hit;
        if (dmg.hit) {
          target.mp = Math.max(0, target.mp - dmg.value);
          eff.mpDamage = dmg.value;
        }
        gainExp(target, 'other');
      } else {
        // 33~36 은 상태이상 처리기 `0x425be1` 을 탄다: 상태이상 명중(`0x425cd5` → `0x43d5c0`)을 먼저 굴리고, 피해(`0x425d4b` → `0x43e0ba`)가
        // 같은 확률을 **다시** 굴린다. 넷 다 나올 수 있다(둘 다·상태이상만·피해만·둘 다 빗나감).
        const kind = STATUS_WITH_DAMAGE_KINDS[tacticId];
        const statusHit = kind !== undefined && rng.percent(tacticHitChance(tacticId, caster, target, casterStats, targetStats, swapToAlly, session.setup.enemyLeader));
        damage(tacticId);
        if (kind !== undefined) {
          eff.kind = statusHit ? kind : 0;
          eff.hit ||= statusHit;
          const ail = statusAilmentFor(tacticId);
          if (statusHit && target.hp > 0 && ail !== null) {
            target.ailments |= ail;
            eff.ailmentApplied = ail;
          }
        }
        gainExp(target, eff.killed ? 'hpDamageKill' : 'hpDamageNonKill');
      }
    } else if (STATUS_ONLY_IDS.has(tacticId)) {
      const chance = tacticHitChance(tacticId, caster, target, casterStats, targetStats, swapToAlly, session.setup.enemyLeader);
      eff.hit = rng.percent(chance);
      if (eff.hit) {
        const ail = statusAilmentFor(tacticId);
        if (ail !== null) {
          target.ailments |= ail;
          eff.ailmentApplied = ail;
        }
      }
      gainExp(target, 'other');
    } else if (CLEAR_AILMENT_IDS.has(tacticId) && clearsAllAilments(tacticId)) {
      const chance = tacticHitChance(tacticId, caster, target, casterStats, targetStats, swapToAlly, session.setup.enemyLeader);
      eff.hit = rng.percent(chance);
      if (eff.hit) {
        target.ailments = 0;
        eff.ailmentsCleared = true;
      }
      gainExp(target, 'other');
    } else if (allStatUpIndices(tacticId, targetIsMage)) {
      // 61 기합·63 패기(`0x426358`): 명중 난수 없이 늘 걸린다.
      eff.hit = true;
      shiftStats(allStatUpIndices(tacticId, targetIsMage)!, true);
      gainExp(target, 'other');
    } else if (tacticId === RECALL_TACTIC_ID) {
      // 회귀: 명중 100%(HIT_FIXED_100). 결과를 쓸 때 대상의 행동·이동 완료를 지운다 — 이미 행동한 유닛이 다시 움직인다.
      eff.hit = rng.percent(tacticHitChance(tacticId, caster, target, casterStats, targetStats, swapToAlly, session.setup.enemyLeader));
      if (eff.hit) {
        target.actionDone = false;
        target.moveDone = false;
      }
      gainExp(target, 'other');
    } else {
      // 능력 증감(23~30 하강, 48~56 상승). 0.5.
      const chance = tacticHitChance(tacticId, caster, target, casterStats, targetStats, swapToAlly, session.setup.enemyLeader);
      eff.hit = rng.percent(chance);
      if (eff.hit) {
        const down = debuffStatIndex(tacticId, targetIsMage);
        const idx = down ?? buffStatIndex(tacticId, targetIsMage);
        if (idx !== null) shiftStats([idx], down === null);
      }
      gainExp(target, 'other');
    }

    eff.beanHeal = applyAutoBean(session, target, targetStats.equipment, eff.hpDamage);
    const value = eff.hpDamage || eff.mpDamage || -eff.heal;
    if (result.targets.length === 0) firstValue = value;
    eff.armorExp = tacticArmorExpFor(tacticId, tactic, caster, target, targetStats, value);
    if (eff.armorExp > 0) {
      const before = target.equip.armorExp;
      eff.armorLevelUp = addItemExpToUnit(target, 'armor', items, eff.armorExp);
      eff.armorItemExp = { before, after: target.equip.armorExp };
    }
    result.targets.push(eff);
  }
  return payCaster();
}

/** 지금 casterSlot 이 tacticId 를 쓸 수 있는가(UI 가 목록을 거를 때 쓴다). */
export function canUseTactic(session: BattleSession, casterSlot: number, tacticId: number): boolean {
  const caster = session.units[casterSlot];
  const tactic = session.getTactics()[tacticId];
  if (!caster || !tactic) return false;
  const ctx = { classes: session.getClasses(), items: session.getItems(), moveTable: session.getMoveTable(), tactics: session.getTactics() };
  // 날씨 종류 = climate[기후][날씨 단계](formula-notes 0.9). 예전에는 단계 번호를 그대로 종류로 써서 맑은 날에도 불 책략이 막혔다.
  const weatherKind = weatherKindOf(session.setup.climate, session.setup.weatherStage);
  return canCastTactic(tacticId, caster, tactic, ctx, weatherKind).ok;
}

/** casterSlot 의 병과가 배웠고 MP 가 있는 책략 id 목록(순서는 책략 인덱스 순). */
export function usableTacticIds(session: BattleSession, casterSlot: number): number[] {
  const tactics = session.getTactics();
  const out: number[] = [];
  for (let id = 0; id < tactics.length; id++) if (canUseTactic(session, casterSlot, id)) out.push(id);
  return out;
}

// ---- 도구(소모품) ----

export interface ItemUseResult {
  itemId: number;
  targetSlot: number;
  healedHp: number;
  healedMp: number;
  clearedAilments: number;
  grantedExp: number;
  levelUps: number;
  /** 인수(0x4C) 사용 결과: 클래스 업한 새 병과 id(조건 미충족·대상 아님이면 null). formula-notes 0.6/9.1 "인수" 조건. */
  classUpTo: number | null;
  /**
   * 인수로 새로 쓸 수 있게 된 책략 id(`0x42000e` 고리: 책략 0~0x43 중 옛 병과(새 병과 −1) 습득 레벨 0, 새 병과 습득 레벨 ≠ 0
   * 이고 ≤ 현재 Lv 인 것 — 「책략「%s」%s 배웠다!」를 하나씩 띄운다).
   */
  learnedTactics: number[];
}

/**
 * Item_CanUse(`0x41ea39`, 표시 인자 0)가 도구를 돌려보낼 때의 띠 문구. 쓸 수 있으면 null. 대상을 고른 뒤 처리기가 맨 앞에서 부르고, 걸리면
 * 아이템·행동을 쓰지 않는다. 상태 회복약은 대상이 멀쩡해도 막지 않는다(미리보기만 「무효」 — itemUseEffective).
 */
export function itemUseReject(item: Item, target: Pick<BattleUnit, 'classId' | 'level'>): string | null {
  if (item.type === 0x4b) return target.level >= MAX_LEVEL ? '더 이상 레벨을 올릴 수 없습니다.' : null;
  if (item.type !== 0x4c) return null;
  if (target.classId > 0x26) return '클래스 업을 할 수 없는 부대입니다.';
  if (target.classId % 3 === 2) return '더 이상 클래스를 올릴 수 없습니다.';
  const need = ((target.classId % 3) + 1) * 15;
  return target.level < need ? `다음 클래스는 레벨이 ${need}이상 필요합니다.` : null;
}

/** 대상 미리보기의 「유효/무효」(`0x41ea39`, 표시 인자 1): itemUseReject 에 더해 상태 회복약은 그 상태가 있어야 유효. */
export function itemUseEffective(item: Item, target: Pick<BattleUnit, 'classId' | 'level' | 'ailments'>): boolean {
  const cures = resolveConsumable(item).clearAilments;
  if (cures) return (target.ailments & cures) !== 0;
  return itemUseReject(item, target) === null;
}

/**
 * 능력 열매(`0x41f687`~`0x41f8fd`): 자질 +n(상한 50), 지금 능력치 +n(상한 255), 그 능력 단계 한 번 상승(`0x441aef(k, 1)`).
 * n = 아이템 위력(+0x15) ÷ 2 다(`0x41f5e7` `0x420320` → `sar eax,1`) — 위력 2 인 열매가 자질 1 을 올린다.
 * 자질은 능력치에 이미 들어 있으므로(능력치 = 자질 + 누적 성장) 상한에 걸려 덜 오른 만큼만 성장에 더한다.
 */
function raiseAptitude(session: BattleSession, u: BattleUnit, k: number, power: number): void {
  if (session.getClasses()[u.classId]) rebaseGrowth(u, session.getClasses());
  const old = u.aptitudes[k]!;
  const next = Math.max(old, Math.min(50, old + power));
  const growth = u.growthAnchor?.growth;
  if (growth) growth[k] = Math.min(255 - next, growth[k]! + power - (next - old));
  u.aptitudes[k] = next;
  u.aptitudesRaised = true;
  u.buffs[k] = buffTierTransition(u.buffs[k]!, true);
}

/**
 * 주머니에서 소모품 하나를 써서 targetSlot 에 적용한다. 재고가 없거나 아이템을 못 찾으면 null.
 * 무기·방어구·보조구(태평청령서 등, itemCategory ≠ Consumable)는 도구로 쓸 수 있는 아이템이 아니다 —
 * `0x41ea39 Item_CanUse` 는 type−0x3f(소모품 기준) 가 0~13 범위를 벗어나면 그 즉시 범위 밖으로 처리해
 * 하위 사용 분기로 내려가지 않는다. 여기서도 같은 자리에서 걸러 턴을 쓰지 않고 null 을 돌려준다(아이템 보존).
 * 인수(0x4C, classUp)는 canClassUp()(exp.ts, 병과 ≤38·단계≠2·Lv≥(단계+1)×15)을 만족할 때만 다음 단계로
 * 올리고(옛 병과 HP/MP 성장 ×2 를 더한 뒤 HP/MP 를 가득 채움, `0x41fa2b`) 조건을 못 채우면 쓰지 않고(null, 아이템 보존) 돌려준다.
 * 새 classId 는 session.units[].classId 에 남아 progressSnapshot() 이 그대로 영속화한다(session.ts 0.38).
 */
export function resolveItemUse(session: BattleSession, itemId: number, targetSlot: number): ItemUseResult | null {
  const item = session.getItems()[itemId];
  if (!item) return null;
  if (!isBattleUsableItem(item)) return null;
  const target = session.units[targetSlot];
  // 인수·레벨 상승은 조건을 못 채운 대상에게는 쓰지 않는다(`0x41ea39`, 아이템을 잃지 않는다).
  if (target ? itemUseReject(item, target) !== null : resolveConsumable(item).classUp) return null;
  if (!session.useBagItem(itemId)) return null;
  const res: ItemUseResult = { itemId, targetSlot, healedHp: 0, healedMp: 0, clearedAilments: 0, grantedExp: 0, levelUps: 0, classUpTo: null, learnedTactics: [] };
  if (!target) return res;
  const eff = resolveConsumable(item);
  if (eff.healHp !== undefined || eff.healAllHp) {
    const amt = healAmount(eff.healAllHp ? 255 : eff.healHp!, target.hp, target.maxHp);
    target.hp += amt;
    res.healedHp = amt;
  }
  if (eff.healMp !== undefined || eff.healAllMp) {
    const amt = healAmount(eff.healAllMp ? 255 : eff.healMp!, target.mp, target.maxMp);
    target.mp += amt;
    res.healedMp = amt;
  }
  if (eff.clearAilments) {
    target.ailments &= ~eff.clearAilments & 0xff;
    res.clearedAilments = eff.clearAilments;
  }
  if (eff.grantExp) {
    if (target.personId <= EXP_ELIGIBLE_MAX_ID) {
      res.grantedExp = eff.grantExp;
      res.levelUps = addExp(target, eff.grantExp);
      if (res.levelUps > 0) session.refreshMaxHpMp(target, false);
    }
    // 레벨 상승 도구(`0x41f929`~`0x41fa26`)는 레벨이 올랐든 아니든 끝에 HP·MP 를 최대치로 쓴다(`0x41f9f8` → `0x44182e`·`0x44186f`).
    target.hp = target.maxHp;
    target.mp = target.maxMp;
  }
  if (eff.classUp && canClassUp(target.classId, target.level)) {
    const classes = session.getClasses();
    const next = classUp(target.classId);
    const oldCls = classes[target.classId];
    if (classes[next] && oldCls) {
      // 병과가 바뀌기 전까지의 성장을 고정한다(원작은 성장을 장수 구조체에 쌓아 두므로 이후 레벨만 새 병과 성장).
      rebaseGrowth(target, classes);
      // `0x41fa2b`(인수 처리): 옛 병과의 HP/MP 성장 바이트 ×2(바이트로 자름)를 장수 HP/MP 에 더하고
      // (`0x409990(5/6)` → shl → `0x4071b7 AddStat(5/6)`, 상한 500/250), 부대 HP/MP 를 새 최대치로 채운 뒤
      // (`0x44182e(0x4075bb)`·`0x44186f(0x4075ea)`) 병과를 +1 한다(`0x40e440`). 다른 능력치는 바뀌지 않는다.
      const anchor = target.growthAnchor!;
      anchor.growth[5] = anchor.growth[5]! + ((oldCls.growth[5]! * 2) & 0xff);
      anchor.growth[6] = anchor.growth[6]! + ((oldCls.growth[6]! * 2) & 0xff);
      target.classId = next;
      session.refreshMaxHpMp(target);
      target.hp = target.maxHp;
      target.mp = target.maxMp;
      res.classUpTo = next;
      session.getTactics().forEach((t, id) => {
        if (id >= 0x44) return;
        const lvNew = t.learnLevel[next] ?? 0;
        if ((t.learnLevel[next - 1] ?? 0) === 0 && lvNew !== 0 && lvNew <= target.level) res.learnedTactics.push(id);
      });
    }
  }
  if (eff.statAptitudeIndex !== undefined) raiseAptitude(session, target, eff.statAptitudeIndex, item.power >> 1);
  return res;
}

/** 중심 칸 기준 효과 범위를 펼쳐 책략을 시전한다(AI·자동 플레이 공용). 책략이 없으면 null. */
export function castAt(session: BattleSession, casterSlot: number, tacticId: number, center: { x: number; y: number }): TacticCastResult | null {
  if (!session.getTactics()[tacticId] || !session.grid) return null;
  return resolveTacticCast(session, casterSlot, tacticId, tacticTargetCells(session, casterSlot, tacticId, center), session.rng);
}

// ---- AI 페이즈 실행 ----

export interface AiHooks {
  /** 계획을 세운 직후·움직이기 전(화면의 AI 행동 미리보기: 정보 팝업·이동/공격 범위). */
  onBeforeAct?(slot: number): Promise<void> | void;
  /** 공격을 계산하기 직전(화면의 「손해·명중」 미리보기 — 결과가 상태를 바꾸기 전에 불러야 한다). */
  onBeforeAttack?(attackerSlot: number, targetSlot: number): Promise<void> | void;
  /** 책략을 시전하기 직전(대상 표시 — 결과가 상태를 바꾸기 전). */
  onBeforeTactic?(casterSlot: number, targetSlot: number, tacticId: number): Promise<void> | void;
  /** 유닛이 움직이기 전에 한 번(걷기 애니메이션 등). path 는 출발 칸 포함. */
  onMove?(slot: number, path: readonly { x: number; y: number }[]): Promise<void> | void;
  /** 공격 실행 결과(애니메이션·대미지 표시용). 인도 공격(0x2E)이면 한 행동에 두 번 불린다. */
  onAttack?(result: AttackResult): Promise<void> | void;
  /** 책략 실행 결과(AI 가 책략을 골랐을 때). center = 효과 범위 중심 칸(화면이 바라보기·범위 연출에 쓴다). */
  onTactic?(result: TacticCastResult, center: { x: number; y: number }): Promise<void> | void;
  /** 유닛 하나의 행동이 끝났다 — executor.ts BattlePhaseControls.unitActionDone() 과 연결해 트리거를 돌린다. */
  onUnitActed?(slot: number): Promise<void> | void;
  /**
   * 전투가 이미 끝났는가(트리거의 END_BATTLE·RETURN_TO_GAME·강제 승패 — executor.ts BattlePhaseControls.ended).
   * 참이면 남은 유닛은 행동하지 않는다. session.result(B+1) ≠ 진행은 이것이 없어도 본다.
   */
  ended?(): boolean;
}

/**
 * AI 페이즈 한 번(map 노트 0.6 "AI_Phases"): 그 편(kind) 소속이고 AI 모드(≠7)인 맵 위 유닛을 원작 행동 순번대로
 * 하나씩 planAiAction() 으로 계획하고 그대로 실행한다. 순서는 페이즈를 시작할 때 한 번 정한다(aiActionOrder = 원작
 * 행동 순번 +0xb) — 페이즈 중에 나타난 유닛은 이번 페이즈에 움직이지 않는다. 혼란 유닛은 planAiAction 이 이미 wait 를 돌려주므로
 * 여기서 따로 거르지 않는다. 매 유닛 행동 뒤 hooks.onUnitActed 로 트리거 검사를 맡긴다.
 */
export async function runAiPhase(session: BattleSession, kind: 'ally' | 'enemy', hooks: AiHooks = {}): Promise<void> {
  let order = aiActionOrder(session, kind);
  for (let i = 0; i < order.length; i++) {
    const slot = order[i]!;
    // 원작 AI_Phases(`0x4508a8`)는 유닛을 고르기 전(`0x450a18`)과 행동·퇴장 처리 뒤(`0x450bb7`)마다 B+1(결과)을 보고 0 이
    // 아니면 페이즈를 끝낸다 — 트리거가 승리(END_BATTLE)를 정한 뒤에 남은 AI 유닛이 미리보기(팝업·이동 범위)를 띄우거나
    // 움직이면 안 된다(호로관 승리 내레이션 뒤 우군 보병의 이동 범위·팝업이 남던 결함).
    if (session.result !== BattleResult.Running || hooks.ended?.()) return;
    const unit = session.units[slot]!;
    if (unit.status !== UnitStatus.OnMap || unit.aiMode === 7 || unit.actionDone || unit.moveDone) continue; // 사이에 죽었거나 이미 끝남(`0x4508a8`)
    dropLostAiTarget(session, unit);
    const plan = planAiAction(session, slot, session.rng);
    await hooks.onBeforeAct?.(slot);
    if (plan.moveTo && (plan.moveTo.x !== unit.x || plan.moveTo.y !== unit.y)) {
      const range = session.moveRangeOf(slot);
      const path = range?.pathTo(plan.moveTo.x, plan.moveTo.y) ?? [
        { x: unit.x, y: unit.y },
        plan.moveTo,
      ];
      await hooks.onMove?.(slot, path);
      session.applyMove(slot, path);
    }
    arriveAtAiTarget(unit);
    if (plan.action === 'attack' && plan.targetSlot !== null) {
      await hooks.onBeforeAttack?.(slot, plan.targetSlot);
      await attackCommand(session, slot, plan.targetSlot, session.rng, (r) => hooks.onAttack?.(r));
    } else if (plan.action === 'tactic' && plan.tacticId !== undefined && plan.tacticCenter) {
      if (plan.targetSlot !== null) await hooks.onBeforeTactic?.(slot, plan.targetSlot, plan.tacticId);
      const result = castAt(session, slot, plan.tacticId, plan.tacticCenter);
      if (result) await hooks.onTactic?.(result, plan.tacticCenter);
    }
    session.markActionDone(slot);
    await hooks.onUnitActed?.(slot);
    if (plan.action === 'tactic' && plan.tacticId === RECALL_TACTIC_ID) {
      // 회귀를 쓰면(전역 `0x4be984` = 1, `0x43d4c5`) 순번을 다시 매기고 처음부터 본다 — 이미 행동한 유닛은 위에서 건너뛴다.
      order = aiActionOrder(session, kind);
      i = -1;
    }
  }
}
