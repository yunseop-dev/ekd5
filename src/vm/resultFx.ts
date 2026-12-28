// 결과 창·경험치·장비 레벨업·자동 콩 표시 순서(공격 `0x406851`, 책략 `0x424b40`, 턴 시작 `0x450dd9`/`0x4508a8` 공용).
//
// 모델(battle/*)은 이미 끝까지 바뀐 뒤라, 부르는 쪽이 화면에 보이는 값(HP·MP·레벨·경험치)을 시작 값으로 되돌려 두고 여기서 원작
// 쓰기 순서대로 하나씩 맞춘다. 결과 창 자체(막대 채우기)는 SceneRenderer.battleResultPopup 이 그린다.
import { AUTO_BEAN_ITEM, type AttackResult, type EquipLevelUp, type GrowthSnapshot, type StrikeResult } from '../battle/combat.js';
import type { BattleSession } from '../battle/session.js';
import type { TurnStartEvent } from '../battle/turnStart.js';
import type { BattleUnit } from '../battle/types.js';
import { Faction } from '../battle/types.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { presentItemUse } from './itemUseFx.js';
import { presentEquipLevelUps, presentLevelUps } from './levelUpFx.js';

export type NameOf = (personId: number) => string;

/** 화면에 보일 HP/MP/레벨/경험치·장비 경험치. 없는 항목은 그대로 둔다. */
export type DisplayState = Partial<GrowthSnapshot> & { hp?: number; mp?: number; weaponExp?: number; armorExp?: number };

function writeDisplay(u: BattleUnit, { weaponExp, armorExp, ...rest }: DisplayState): void {
  Object.assign(u, rest);
  if (weaponExp !== undefined) u.equip.weaponExp = weaponExp;
  if (armorExp !== undefined) u.equip.armorExp = armorExp;
}

/** 경험치 쓰기 뒤 값으로 맞춘다. HP/MP 가 가득이었으면 새 최대치까지 찬다(session.refreshMaxHpMp 와 같은 규칙). */
function applyGrowth(u: BattleUnit, after: GrowthSnapshot): void {
  if (u.hp >= u.maxHp) u.hp = after.maxHp;
  if (u.mp >= u.maxMp) u.mp = after.maxMp;
  Object.assign(u, after);
}

/**
 * 연출 동안 유닛들을 시작 값으로 되돌렸다가, 끝나면(중간에 끊겨도) 모델 값으로 돌려놓는다.
 */
export async function withDisplayState(s: BattleSession, start: ReadonlyMap<number, DisplayState>, run: () => Promise<void>): Promise<void> {
  const finals: [BattleUnit, Required<DisplayState>][] = [];
  for (const [slot, v] of start) {
    const u = s.units[slot];
    if (!u) continue;
    finals.push([u, { hp: u.hp, mp: u.mp, level: u.level, exp: u.exp, maxHp: u.maxHp, maxMp: u.maxMp, weaponExp: u.equip.weaponExp, armorExp: u.equip.armorExp }]);
    writeDisplay(u, v);
    // 가득 찬 채 레벨이 오르면 모델 HP/MP 는 이미 새 최대치다 — 레벨업 전 창에 「250/244」로 보이지 않게 옛 최대치로 자른다.
    if (v.maxHp !== undefined) u.hp = Math.min(u.hp, v.maxHp);
    if (v.maxMp !== undefined) u.mp = Math.min(u.mp, v.maxMp);
  }
  try {
    await run();
  } finally {
    for (const [u, v] of finals) writeDisplay(u, v);
  }
}

/**
 * 자동 콩(0x3E): 타격·책략 피해의 결과 창과 HP 쓰기 뒤에 도구 사용 `0x4201f7(0x57, 유닛, 0, …)` 이 돈다 — 공용 도구 연출(`0x41ecb2`,
 * 사용자 = 대상) → 회복 결과 창(`0x452964(대상, 대상, −회복, …)`) → HP 쓰기.
 */
export async function presentAutoBean(r: SceneRenderer, s: BattleSession, slot: number, heal: number): Promise<void> {
  const u = s.units[slot];
  if (!u || heal <= 0) return;
  await r.battleScrollTo(u.x, u.y);
  await presentItemUse(r, s, slot, slot, AUTO_BEAN_ITEM, null);
  u.hp = Math.min(u.maxHp, u.hp + heal);
  await r.battleResultPopup?.(slot, heal, 0, { exp: 0, weaponExp: 0, armorExp: 0 }, true, slot);
  await r.battleUnitFx?.({ kind: 'itemUseEnd', userSlot: slot, targetSlot: slot });
}

/**
 * 타격 하나의 대상 하나 결과(`0x405be9`, 범위 공격이면 대상 순서대로 부른다): 결과 창(콩 회복 전 HP) → HP/MP 쓰기 → 방어구 경험치(`0x4086c6(1, …)`, 레벨이 오르면 표시) → 자동 콩.
 * hold = 결과 창을 닫기 전 8틱(false = 4틱, 효과 범위가 있는 공격 `0x405bef` → `0x452e79`).
 */
export async function presentStrikeResult(r: SceneRenderer, s: BattleSession, nameOf: NameOf, strike: StrikeResult, hold = true, attackerSlot: number | null = null): Promise<void> {
  const targetSlot = strike.targetSlot;
  const u = s.units[targetSlot];
  if (!u) return;
  u.hp = strike.targetHpAfter;
  u.mp = strike.targetMpAfter;
  await r.battleResultPopup?.(targetSlot, -strike.damage, -strike.mpDamage, { exp: 0, weaponExp: 0, armorExp: strike.armorExp }, hold, attackerSlot);
  if (strike.armorItemExp) u.equip.armorExp = strike.armorItemExp.after;
  await presentEquip(r, s, nameOf, u, 'armor', strike.armorLevelUp);
  await presentAutoBean(r, s, targetSlot, strike.beanHeal);
}

export async function presentEquip(r: SceneRenderer, s: BattleSession, nameOf: NameOf, u: BattleUnit, slot: 'weapon' | 'armor', up: EquipLevelUp | null): Promise<void> {
  if (up) await presentEquipLevelUps(r, s, u.personId, nameOf(u.personId), slot, up);
}

/**
 * 공격 경험치(`0x405fcc`): 결과 창(옛 레벨·옛 경험치에서 채움) → Person_AddExp(`0x408d42`, 레벨마다 돌기·SE·띠) → 무기 경험치
 * (`0x4086c6(0, …)`). 연속 공격이 끝난 뒤, **반격(`0x4066fa`) 앞**이다.
 */
export async function presentAttackExp(r: SceneRenderer, s: BattleSession, nameOf: NameOf, result: AttackResult): Promise<void> {
  const u = s.units[result.attackerSlot];
  if (!u || u.faction !== Faction.Player) return;
  await r.battleResultPopup?.(u.slot, 0, 0, { exp: result.attackerExp, weaponExp: result.weaponExp, armorExp: 0 }, true, result.targetSlot);
  await presentGrowth(r, s, nameOf, u, result.attackerGrowth);
  if (result.weaponItemExp) u.equip.weaponExp = result.weaponItemExp.after;
  await presentEquip(r, s, nameOf, u, 'weapon', result.weaponLevelUp);
}

export async function presentGrowth(r: SceneRenderer, s: BattleSession, nameOf: NameOf, u: BattleUnit, growth: AttackResult['attackerGrowth']): Promise<void> {
  if (!growth) return;
  applyGrowth(u, growth.after);
  await presentLevelUps(r, s, u.personId, nameOf(u.personId), u.classId, growth.before.level, growth.after.level);
}

/** 반격까지 이어지는 공격 한 번에서 화면에 보일 시작 값: 처음 맞는 타격 직전 HP/MP 와, 처음 경험치를 받기 직전 레벨·경험치. */
export function attackDisplayStart(result: AttackResult): Map<number, DisplayState> {
  const out = new Map<number, DisplayState>();
  for (let r: AttackResult | null = result; r; r = r.counter) {
    for (const st of r.strikes.flatMap((v) => [v, ...v.others])) {
      const cur = out.get(st.targetSlot);
      if (cur?.hp === undefined) out.set(st.targetSlot, { ...cur, hp: st.targetHpBefore, mp: st.targetMpBefore });
      const c = out.get(st.targetSlot);
      if (st.armorItemExp && c?.armorExp === undefined) out.set(st.targetSlot, { ...c, armorExp: st.armorItemExp.before });
    }
    const cur = out.get(r.attackerSlot);
    if (r.attackerGrowth && cur?.level === undefined) out.set(r.attackerSlot, { ...cur, ...r.attackerGrowth.before });
    const c = out.get(r.attackerSlot);
    if (r.weaponItemExp && c?.weaponExp === undefined) out.set(r.attackerSlot, { ...c, weaponExp: r.weaponItemExp.before });
  }
  return out;
}

/**
 * 턴 시작 처리의 표시(전원 상태 회복 → 전원 독 → 전원 회복·매턴 경험치). events 는 runTurnStart 가 그 순서대로 담는다.
 * - 상태 회복·단계 3 복귀(`0x45ca55`, 표시 1): 칸을 화면 가운데로 → MEFF.
 * - 독(`0x44ffb8`): 칸 가운데로(`0x45701f`) → 결과 창(−피해) → HP 쓰기.
 * - 회복(`0x43eeed`): 칸 가운데로 → 결과 창 → HP/MP 쓰기 → 경험치(레벨업 연출) → 무기 → 방어구 경험치(장비 레벨업 표시).
 */
export async function presentTurnStart(r: SceneRenderer, s: BattleSession, nameOf: NameOf, events: readonly TurnStartEvent[]): Promise<void> {
  if (events.length === 0) return;
  const start = new Map<number, DisplayState>();
  for (const e of events) {
    if (e.kind === 'recover') continue;
    const cur = start.get(e.slot);
    if (cur?.hp === undefined) start.set(e.slot, { ...cur, hp: e.before.hp, mp: e.before.mp });
    if (e.kind !== 'regen') continue;
    start.set(e.slot, {
      ...start.get(e.slot),
      ...e.growth?.before,
      ...(e.weaponItemExp && { weaponExp: e.weaponItemExp.before }),
      ...(e.armorItemExp && { armorExp: e.armorItemExp.before }),
    });
  }
  await withDisplayState(s, start, async () => {
    for (const e of events) {
      const u = s.units[e.slot];
      if (!u) continue;
      await r.battleScrollTo(u.x, u.y);
      if (e.kind === 'recover') {
        await r.battleEffect(e.meff, u.x, u.y);
      } else if (e.kind === 'poison') {
        u.hp = e.before.hp - e.damage;
        await r.battleResultPopup?.(e.slot, -e.damage, 0, { exp: 0, weaponExp: 0, armorExp: 0 });
      } else {
        u.hp = e.before.hp + e.hp;
        u.mp = e.before.mp + e.mp;
        await r.battleResultPopup?.(e.slot, e.hp, e.mp, { exp: e.exp, weaponExp: e.weaponExp, armorExp: e.armorExp });
        await presentGrowth(r, s, nameOf, u, e.growth);
        if (e.weaponItemExp) u.equip.weaponExp = e.weaponItemExp.after;
        await presentEquip(r, s, nameOf, u, 'weapon', e.weaponLevelUp);
        if (e.armorItemExp) u.equip.armorExp = e.armorItemExp.after;
        await presentEquip(r, s, nameOf, u, 'armor', e.armorLevelUp);
      }
    }
  });
}
