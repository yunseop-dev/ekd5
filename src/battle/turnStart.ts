// 턴 시작 처리(유닛별 상태 회복 → 증감 단계 감쇠 → 독 → 지형·장비 회복). 근거: formula-notes 0.7 [확인],
// map 노트 0.6 Battle_OneTurn: 아군 페이즈 시작 때 슬롯 0~34(아군+우군), 적군 페이즈 시작 때 슬롯 35~114.
// 함수: 0x43e8e6(상태 회복) → 0x43ea85(증감 감쇠) → 0x44ffb8(독) → 0x43eeed(지형 회복·매턴 장비 효과).
// 예전 구현은 이 처리가 통째로 없어 성·마을 회복이 없고, 혼란·독·부동이 영영 풀리지 않았으며, 능력 증감이 전투
// 끝까지 남았다(균형 조사 2026-11).
import { computeCombatStats } from './combatStats.js';
import { addExp } from './exp.js';
import { familyOf } from './family.js';
import { addItemExp, equipEffectValue, hasEquipEffect } from './items.js';
import type { BattleSession } from './session.js';
import { Ailment, type BattleUnit, NO_PERSON, UnitStatus, isAllySide } from './types.js';

const sat = (a: number, b: number): number => (a < b ? 0 : a - b);

/** 지형 회복 비율(%)(0x43eeed): 18 성 25, 19 관문·20 요새·22 병영 20, 21 마을 15, 그 밖 0. */
export function terrainHealPercent(terrain: number | null): number {
  if (terrain === 18) return 25;
  if (terrain === 19 || terrain === 20 || terrain === 22) return 20;
  if (terrain === 21) return 15;
  return 0;
}

/** 인접 8칸에 같은 편(아군측/적측 그룹) 무희(계열 12)가 있는가(0x43e8e6). */
function dancerAdjacent(session: BattleSession, u: BattleUnit): boolean {
  const side = isAllySide(u.slot);
  return session.units.some(
    (o) =>
      o !== u &&
      o.status === UnitStatus.OnMap &&
      isAllySide(o.slot) === side &&
      familyOf(o.classId) === 12 &&
      Math.max(Math.abs(o.x - u.x), Math.abs(o.y - u.y)) === 1,
  );
}

/** 상태 회복(0x43e8e6). p = 0x14(매턴 상태 회복) ? 100 : 운 자질. 부동·금책·독은 각 Rand_Percent(p), 혼란은 p==100 이면 해제, 아니면 Rand_Percent(max(sat(p−15), 10)). */
function recoverAilments(session: BattleSession, u: BattleUnit, regenStatus: boolean): void {
  if (u.ailments === 0) return;
  if (dancerAdjacent(session, u)) {
    u.ailments = 0;
    return;
  }
  const p = regenStatus ? 100 : (u.aptitudes[4] ?? 0);
  for (const bit of [Ailment.Immobile, Ailment.Silence, Ailment.Poison]) {
    if ((u.ailments & bit) !== 0 && session.rng.percent(p)) u.ailments &= ~bit;
  }
  if ((u.ailments & Ailment.Confusion) !== 0) {
    if (p === 100 || session.rng.percent(Math.max(sat(p, 15), 10))) u.ailments &= ~Ailment.Confusion;
  }
}

/** 증감 단계 감쇠(0x43ea85, 6종 각각): ≥5 → −1, ≤1 → +1, 4 → Rand_Percent(운>50 ? 10 : 60−운) 이면 3, 2 → Rand_Percent(운 또는 100) 이면 3. */
function decayBuffs(session: BattleSession, u: BattleUnit, regenStatus: boolean): void {
  const luck = u.aptitudes[4] ?? 0;
  for (let k = 0; k < 6; k++) {
    const lvl = u.buffs[k]!;
    if (lvl >= 5) u.buffs[k] = lvl - 1;
    else if (lvl <= 1) u.buffs[k] = lvl + 1;
    else if (lvl === 4) {
      if (session.rng.percent(luck > 50 ? 10 : 60 - luck)) u.buffs[k] = 3;
    } else if (lvl === 2) {
      if (session.rng.percent(regenStatus ? 100 : luck)) u.buffs[k] = 3;
    }
  }
}

/** 독(0x44ffb8): max(maxHP/10, 1) 피해, 단 HP ≤ 피해면 HP−1(독으로는 죽지 않음). */
function poisonTick(u: BattleUnit): void {
  if ((u.ailments & Ailment.Poison) === 0) return;
  const d = Math.max(Math.floor(u.maxHp / 10), 1);
  u.hp = u.hp <= d ? Math.max(u.hp - 1, 1) : u.hp - d;
}

/**
 * 턴 시작 지형·장비 처리(`0x43eeed`) 한 유닛의 표시거리. 원작은 HP/MP 회복량(상한까지 자름)·매턴 경험치·무기·방어구 경험치
 * (`val × expMult / 10`) 중 하나라도 0 보다 크면 칸을 화면 가운데로(`0x45701f`) 옮기고 결과 창 `0x452964` 를 띄운 뒤 값을 쓰고,
 * 경험치는 Person_AddExp(표시 1, `0x43f19b`)라 레벨이 오르면 레벨업 연출이 나온다.
 */
export interface TurnStartEvent {
  slot: number;
  hp: number;
  mp: number;
  exp: number;
  weaponExp: number;
  armorExp: number;
  /** 경험치를 받기 전 레벨과 오른 레벨 수. */
  fromLevel: number;
  levelUps: number;
}

/**
 * 한 진영의 턴 시작 처리. side 'ally' = 슬롯 0~34(아군 페이즈 시작), 'enemy' = 35~114(적군 페이즈 시작).
 * 맵 위(OnMap) 유닛만. 난수는 session.rng 를 쓴다(소비 순서는 유닛 슬롯 순 [추정]).
 * 돌려주는 값 = 결과 창을 띄울 유닛(슬롯 순서) — 모델은 이미 바뀌었다. 표시는 renderer.battleTurnStartResults.
 */
export function runTurnStart(session: BattleSession, side: 'ally' | 'enemy'): TurnStartEvent[] {
  const classes = session.getClasses();
  const items = session.getItems();
  const events: TurnStartEvent[] = [];
  for (const u of session.units) {
    if (u.status !== UnitStatus.OnMap || u.personId === NO_PERSON) continue;
    if (isAllySide(u.slot) !== (side === 'ally')) continue;
    if (!classes[u.classId]) continue; // 마스터 없는 합성 세션(테스트)
    const stats = computeCombatStats(u, classes, items);
    const eq = stats.equipment;
    const regenStatus = hasEquipEffect(0x14, eq);
    recoverAilments(session, u, regenStatus);
    decayBuffs(session, u, regenStatus);
    poisonTick(u);
    // 지형 회복 + 매턴 HP/MP 회복 장비(0x12: maxHP/val, 0x13: +val).
    let heal = Math.floor((terrainHealPercent(session.terrainAt(u.x, u.y)) * u.maxHp) / 100);
    const hpRegen = equipEffectValue(0x12, eq);
    if (hpRegen !== null && hpRegen > 0) heal += Math.floor(u.maxHp / hpRegen);
    const ev: TurnStartEvent = { slot: u.slot, hp: 0, mp: 0, exp: 0, weaponExp: 0, armorExp: 0, fromLevel: u.level, levelUps: 0 };
    if (heal > 0 && u.hp > 0) {
      const before = u.hp;
      u.hp = Math.min(u.maxHp, u.hp + heal);
      ev.hp = u.hp - before;
    }
    const mpRegen = equipEffectValue(0x13, eq);
    if (mpRegen !== null && mpRegen > 0) {
      const before = u.mp;
      u.mp = Math.min(u.maxMp, u.mp + mpRegen);
      ev.mp = u.mp - before;
    }
    // 플레이어 부대: 매턴 경험치·무기·방어구 경험치(0x15/0x16/0x17, val × expMult/10).
    if (u.faction === 0) {
      const mult = stats.expMult;
      const expVal = equipEffectValue(0x15, eq);
      if (expVal !== null && expVal > 0) {
        ev.exp = Math.floor((expVal * mult) / 10);
        ev.levelUps = addExp(u, ev.exp);
        if (ev.levelUps > 0) session.refreshMaxHpMp(u);
      }
      const wv = equipEffectValue(0x16, eq);
      if (wv !== null && wv > 0 && u.equip.weaponId !== null && items[u.equip.weaponId]) {
        ev.weaponExp = Math.floor((wv * mult) / 10);
        const r = addItemExp(items[u.equip.weaponId]!, u.equip.weaponLevel, u.equip.weaponExp, ev.weaponExp);
        u.equip.weaponLevel = r.level;
        u.equip.weaponExp = r.exp;
      }
      const av = equipEffectValue(0x17, eq);
      if (av !== null && av > 0 && u.equip.armorId !== null && items[u.equip.armorId]) {
        ev.armorExp = Math.floor((av * mult) / 10);
        const r = addItemExp(items[u.equip.armorId]!, u.equip.armorLevel, u.equip.armorExp, ev.armorExp);
        u.equip.armorLevel = r.level;
        u.equip.armorExp = r.exp;
      }
    }
    if (ev.hp > 0 || ev.mp > 0 || ev.exp > 0 || ev.weaponExp > 0 || ev.armorExp > 0 || ev.levelUps > 0) events.push(ev);
  }
  return events;
}
