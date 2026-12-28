// 공격 전 「손해 N 명중 P%」 미리보기 숫자(D23). combat.ts 의 같은 공식을 RNG 없이 부른다:
// - 손해 = Calc_PhysDamage(A, T, random=0, counter=0)(`0x43dd5b`) — 분산 RNG·명중 판정 없이 기대 피해, HP 를 넘지 않음.
// - 명중 = Calc_PhysHitChance(A, T)(`0x43d61d`), 혼란 대상이면 100.
// 원작 팝업 `0x44261e` 이 같은 함수를 random=0·counter=0 으로 부른다(`0x4427f2`~`0x442838`) [확인]. 범위 공격이어도 커서를 올린 대상 하나의
// 값만 보인다(함께 맞을 유닛의 피해 표시는 없다). 영상 277s 「손해 27 명중 90%」(조조 Lv3 →
// 황건적 Lv1)와 비교는 tests/scene/battleUiPreview.test.ts 에서 한다.
import { physDamage, physHitChance } from '../../battle/combat.js';
import { computeCombatStats, terrainEffect } from '../../battle/combatStats.js';
import { familyOf, isRangedFamily } from '../../battle/family.js';
import { equipEffectValue, hasEquipEffect, healAmount } from '../../battle/items.js';
import { itemUseEffective } from '../../battle/battleActions.js';
import type { Rng } from '../../battle/rng.js';
import type { BattleSession } from '../../battle/session.js';
import {
  HP_DAMAGE_TACTIC_IDS, MP_DAMAGE_TACTIC_ID, RECALL_TACTIC_ID, TacticEffect, tacticDamage, tacticHeal, tacticHitChance, tacticMpRestore, tacticPicksAllies,
  terrainAllowsTarget,
} from '../../battle/tactics.js';
import { Ailment, type BattleUnit, isAllySide } from '../../battle/types.js';
import { ITEM_EFFICACY_NAMES } from '../../town/shop.js';
import { tacticEffectName } from './menus.js';

export interface AttackPreview {
  damage: number;
  hitRate: number;
  /** 미리보기 뒤 대상 HP(막대의 빨간 부분 = hp − hpAfter). 회복이면 지금보다 크다(늘어날 부분은 하늘색, `0x452eb5` 다섯째 인자 3·4). */
  hpAfter: number;
  /** 미리보기 뒤 대상 MP(첩보·MP 회복). 없으면 그대로. */
  mpAfter?: number;
  /** 아래 줄. 없으면 물리 공격 줄 「손해 N 명중 P%」. */
  foot?: PreviewFoot;
}

/** 미리보기 창 아래 줄(`0x442fea`): 왼쪽 이름·값, 오른쪽 이름·값. null 이면 찍지 않는다. */
export interface PreviewFoot {
  left: string;
  leftColor: number;
  value: string | null;
  right: string | null;
  rate: string | null;
}

/** 글자 색 — 전투 팔레트(PMPALET·SPALET 모두 같은 값) 0x24 손해·적 책략 이름, 0x35 아군 책략·도구 이름, 0x43 명중·효과. */
export const PREVIEW_COLORS = { harm: 0xf09020, help: 0x00d0f0, rate: 0xf0f050 } as const;

function terrainEffOf(session: BattleSession, u: BattleUnit): number {
  const t = session.terrainAt(u.x, u.y);
  if (t === null) return 10;
  return terrainEffect(u.classId, t, session.getMoveTable());
}

/** 간접 공격 병과(0x38 간접 방어에 막힌다) — combat.ts 와 같은 분류. */
function isRanged(classId: number): boolean {
  return isRangedFamily(familyOf(classId));
}

export function attackPreview(session: BattleSession, attackerSlot: number, targetSlot: number): AttackPreview | null {
  const a = session.units[attackerSlot];
  const t = session.units[targetSlot];
  if (!a || !t) return null;
  const classes = session.getClasses();
  const items = session.getItems();
  const as = computeCombatStats(a, classes, items);
  const ts = computeCombatStats(t, classes, items);
  const confused = (t.ailments & Ailment.Confusion) !== 0;
  const hitRate = physHitChance(
    as.agi,
    ts.agi,
    isRanged(a.classId),
    hasEquipEffect(0x38, ts.equipment),
    confused,
    equipEffectValue(0x27, as.equipment),
    equipEffectValue(0x35, ts.equipment),
    equipEffectValue(0x37, ts.equipment),
  );
  const noRng = { percent: () => true, below: () => 0 } as unknown as Parameters<typeof physDamage>[2];
  const d = physDamage(
    { level: a.level, classId: a.classId, stats: as, terrainEff: terrainEffOf(session, a) },
    { hp: t.hp, classId: t.classId, stats: ts, terrainEff: terrainEffOf(session, t), confused },
    noRng,
    false,
    false,
  );
  return { damage: d.value, hitRate, hpAfter: Math.max(0, t.hp - d.value) };
}

const NO_RNG = { percent: () => true, below: () => 0 } as unknown as Rng;

/** 이름 뒤에 값을 붙이는 회복 갈래(HP회복·MP회복)·이름만 쓰는 갈래(능력·상태 회복·재행동·이동). 그 밖은 비운다(표 `0x4435b2`). */
const ALLY_NAMED: ReadonlySet<number> = new Set([
  TacticEffect.StatUp, TacticEffect.DefenseUp, TacticEffect.AgilityUp, TacticEffect.MoraleUp,
  TacticEffect.HealHp, TacticEffect.HealMp, TacticEffect.CureStatus, TacticEffect.Reaction, TacticEffect.MoveUp,
]);

/**
 * 책략 대상 미리보기(`0x44261e` 갈래 2 = 적 책략 `0x442876`, 3 = 아군 책략 `0x442951`). 커서를 올린 유닛 하나의 값만 난수 없이 구한다.
 * - 적: 피해 책략이면 「손해 N」과 HP 막대, 첩보는 「손해 N」과 MP 막대, 그 밖(상태이상·하강)은 효과 이름만. 오른쪽 「명중 P%」.
 * - 아군: 회복은 「HP회복 N」, 조언·헌책은 「MP회복 N」, 그 밖은 효과 이름만. 오른쪽 「효과 P%」.
 * 지형이 안 맞거나 회귀를 자기 자신에게 겨누면 피해·확률 모두 0(`0x422aba` 거짓).
 */
export function tacticPreview(session: BattleSession, casterSlot: number, targetSlot: number, tacticId: number): AttackPreview | null {
  const c = session.units[casterSlot];
  const t = session.units[targetSlot];
  const tactic = session.getTactics()[tacticId];
  if (!c || !t || !tactic) return null;
  const cs = computeCombatStats(c, session.getClasses(), session.getItems());
  const ts = computeCombatStats(t, session.getClasses(), session.getItems());
  const swap = isAllySide(c.slot) === isAllySide(t.slot);
  const terr = session.terrainAt(t.x, t.y);
  const valid = !(terr !== null && tactic.effectType <= TacticEffect.Wind && !terrainAllowsTarget(tactic.effectType, terr)) && !(tacticId === RECALL_TACTIC_ID && c === t);
  const hitRate = valid ? tacticHitChance(tacticId, c, t, cs, ts, swap) : 0;
  const name = tacticEffectName(tactic.effectType);
  const base = { damage: 0, hitRate, hpAfter: t.hp, mpAfter: t.mp };
  if (!tacticPicksAllies(tactic)) {
    const foot = (left: string, value: string | null): PreviewFoot => ({ left, leftColor: PREVIEW_COLORS.harm, value, right: '명중', rate: `${hitRate}%` });
    if (!HP_DAMAGE_TACTIC_IDS.has(tacticId) && tacticId !== MP_DAMAGE_TACTIC_ID) return { ...base, foot: foot(name, null) };
    const damage = valid ? tacticDamage(tacticId, c, t, cs, ts, NO_RNG, false, swap).value : 0;
    const after = tacticId === MP_DAMAGE_TACTIC_ID ? { mpAfter: Math.max(0, t.mp - damage) } : { hpAfter: Math.max(0, t.hp - damage) };
    return { ...base, ...after, damage, foot: foot('손해', String(damage)) };
  }
  const heal = tactic.effectType === TacticEffect.HealHp ? tacticHeal(tacticId, cs, t, ts, NO_RNG, false) : 0;
  const mpHeal = tactic.effectType === TacticEffect.HealMp ? tacticMpRestore(tactic, t) : 0;
  const value = tactic.effectType === TacticEffect.HealHp ? String(heal) : tactic.effectType === TacticEffect.HealMp ? String(mpHeal) : null;
  return {
    ...base,
    hpAfter: t.hp + heal,
    mpAfter: t.mp + mpHeal,
    foot: { left: ALLY_NAMED.has(tactic.effectType) ? name : '', leftColor: PREVIEW_COLORS.help, value, right: '효과', rate: `${hitRate}%` },
  };
}

/**
 * 도구 대상 미리보기(갈래 4 `0x442a07`): 「HP회복 N」·「MP회복 N」(막대 포함), 상태 회복·클래스 상승은 「유효/무효」(Item_CanUse `0x41ea39`),
 * 능력 열매는 값, 레벨 상승은 값/100. 오른쪽 칸은 없다.
 */
export function itemPreview(session: BattleSession, targetSlot: number, itemId: number): AttackPreview | null {
  const t = session.units[targetSlot];
  const item = session.getItems()[itemId];
  if (!t || !item) return null;
  const heal = item.type === 0x3f ? healAmount(item.power, t.hp, t.maxHp) : 0;
  const mpHeal = item.type === 0x40 ? healAmount(item.power, t.mp, t.maxMp) : 0;
  const value =
    item.type === 0x3f ? String(heal)
    : item.type === 0x40 ? String(mpHeal)
    : item.type >= 0x46 && item.type <= 0x4a ? String(item.power)
    : item.type === 0x4b ? String(Math.floor(item.power / 100))
    : itemUseEffective(item, t) ? '유효' : '무효';
  return {
    damage: 0,
    hitRate: 0,
    hpAfter: t.hp + heal,
    mpAfter: t.mp + mpHeal,
    foot: { left: ITEM_EFFICACY_NAMES[item.type - 0x12] ?? '', leftColor: PREVIEW_COLORS.help, value, right: null, rate: null },
  };
}
