// 책략 연출(`Tactic_Execute 0x427cbf` 안의 연출 `0x423b57` + 결과 적용 `0x424b40`). 플레이어(`0x43fd31` → `0x43fda9`)와
// AI(`0x43d4b3` → `0x43fda9`)가 같은 경로를 탄다(AI 는 대상 고르기 범위 표시만 없다). 근거: ekd5-battle-notes-map.md 10절.
//
// 모델(HP·MP·상태·능력)은 battleActions.resolveTacticCast 가 이미 바꿨다 — 여기서는 원작 순서대로 화면만 보여 준다.
// 시간이 드는 공통 연출(화면 맞춤·대기·효과음·MEFF·MCALL)은 SceneRenderer 의 기존 메서드로, 그 밖(시전자 자세·책략 이름 자막·
// 대상 반응 자세·숫자·평소 모습으로 되돌리기)은 SceneRenderer.battleTacticStep 으로 넘긴다(fakeRenderer 가 순서를 기록한다).
import type { TacticCastResult, TacticTargetEffect } from '../battle/battleActions.js';
import { facingToward } from '../battle/facing.js';
import type { BattleSession } from '../battle/session.js';
import type { SceneRenderer, TacticFxStep, TacticHit } from '../scene/renderer.js';
import { type DisplayState, type NameOf, presentAutoBean, presentEquip, presentGrowth } from './resultFx.js';

/** 1틱 = 50 ms(`0x480fa5` GetTickCount/50). */
const TICK = 50;

/** 책략 id → MEFF 번호(EXE 표 `0x48f718`, 100 이상은 MCALL 을 쓰고 MEFF 는 `0x423e56`/`0x423e2e` 표로 바꾼 값). −1 = 없음. [확인] */
export const TACTIC_MEFF: readonly number[] = [
  0, 1, 0, 1, 57, 2, 3, 2, 3, 3, 4, 5, 4, 5, 4, 6, 7, 6, 7, 8, 31, 24, 32, 20, 20, 21, 21, 18, 18, 19, 19, 25, 25, 23, 23, 26, 26, 27, -1, 9,
  10, 9, 10, 10, 11, 12, 28, 28, 30, 15, 15, 16, 16, 13, 13, 14, 14, 29, -1, -1, -1, 13, 31, 17, 22, 57, -1, 10,
];

/** 책략 id → MCALL 번호(`0x48f718` 값 − 100, 100 이상일 때만). `0x423e97` 이 연출 전에 읽어 둔다. [확인] */
export const TACTIC_MCALL: Readonly<Record<number, number>> = { 3: 0, 8: 1, 13: 2, 18: 3, 38: 4, 64: 6, 65: 5, 66: 7, 67: 8 };

/**
 * 책략 id → 결과 종류(`+0x254`, 처리기 표 `0x4280d7` → `0x42805b`). &0xc0: 0x40 나쁜 효과, 0x80 좋은 효과, 0xc0 기타(날씨). [확인]
 * 0x40 HP 피해, 0x50 MP 피해, 0x6x 능력 하강, 0x7x 상태이상, 0x80 HP 회복, 0x90 MP 회복, 0xax 능력 상승, 0xb8/0xbf 상태 회복, 0xff 특수.
 */
export function tacticKind(id: number): number {
  if (id <= 21) return 0x40;
  const k: Record<number, number> = {
    22: 0x50, 23: 0x62, 24: 0x62, 25: 0x64, 26: 0x64, 27: 0x60, 28: 0x60, 29: 0x61, 30: 0x61, 31: 0x71, 32: 0x71, 33: 0x70, 34: 0x70,
    35: 0x72, 36: 0x72, 37: 0x74, 38: 0xff, 44: 0x90, 45: 0x90, 46: 0xbf, 47: 0xbf, 48: 0xa8, 49: 0xa2, 50: 0xa2, 51: 0xa4, 52: 0xa4,
    53: 0xa0, 54: 0xa0, 55: 0xa1, 56: 0xa1, 57: 0xb8, 61: 0xa0, 62: 0x90, 63: 0xaf, 64: 0x40, 65: 0x40, 66: 0xff, 67: 0xbf,
  };
  if (id >= 39 && id <= 43) return 0x80;
  if (id >= 58 && id <= 60) return 0xc0;
  return k[id] ?? 0xff;
}

/** 결과 적용 단계(`0x4254ac`/`0x425460`)에서 능력·상태 변화를 보여 주는 MEFF(종류별). [확인] */
export const APPLY_MEFF: Readonly<Record<number, number>> = {
  0xa0: 34, 0xa1: 35, 0xa2: 36, 0xa4: 37, 0xaf: 38, 0xa8: 46, 0xbf: 44, 0xb8: 44,
  0x60: 39, 0x61: 40, 0x62: 41, 0x64: 42, 0x6f: 43, 0x71: 48, 0x70: 49, 0x72: 50, 0x74: 51,
};
/** 실패·빗나감(결과 0, 값 0)일 때 그 대상에 보이는 MEFF. [확인] */
export const MISS_MEFF = 45;

/** 대상 하나의 결과 바이트(`+0x255+i`): 성공하고 효과가 있으면 종류 값, 실패하거나 효과가 없으면 0(`0x42590a`~`0x42592f`). */
export function tacticResultByte(kind: number, t: TacticTargetEffect): number {
  // 대상마다 종류를 따로 쓰는 책략(33~36·38·66)은 값이 0 이어도 그 바이트를 그대로 둔다(`0x425cde`·`0x426655`~`0x4267e6`).
  if (t.kind !== undefined) return t.kind;
  const any = t.hpDamage > 0 || t.mpDamage > 0 || t.heal > 0 || t.mpHeal > 0 || t.ailmentApplied !== null || t.buffChanges.length > 0 || t.ailmentsCleared;
  return t.hit && any ? (t.kind ?? kind) : 0;
}

/** 대상 하나의 표시 값(`+0x84+4i`): 피해는 양수, 회복은 음수(숫자는 절댓값만 쓴다). */
export function tacticValue(t: TacticTargetEffect): number {
  // 명상(62)은 HP 를 깎고 MP 를 얻는다 — 숫자는 얻은 MP(+0x84, 종류 0x90)이고 깎인 HP(+0x88)는 결과 창에만 나온다.
  if (t.hpDamage && t.mpHeal) return -t.mpHeal;
  if (t.hpDamage) return t.hpDamage;
  if (t.mpDamage) return t.mpDamage;
  if (t.heal) return -t.heal;
  if (t.mpHeal) return -t.mpHeal;
  return 0;
}

/** 명중 콜백 `0x42459c` 의 대상 자세: 나쁜 효과 성공 → 맞음(SPC 3), 좋은 효과 성공 → 만세(SPC 4), 결과 0 → 막기, 그 밖은 그대로. */
export function tacticHitPose(kind: number, r: number): TacticHit['pose'] {
  if (r === 0) return 'guard';
  if (r !== kind) return null;
  if ((r & 0xc0) === 0x40) return 'hit';
  if ((r & 0xc0) === 0x80) return 'cheer';
  return null;
}

/**
 * 책략 한 번의 연출. 순서(`0x423b57`):
 * A. 시전자 자세(`0x423f6e`): SE08 → 첫 대상 칸을 화면 가운데로(종류 0xc0·0xff 는 안 옮김) → 시전자가 첫 대상을
 *    바라봄(현무·백호 66·67 은 아래) → ATK 첫 장 → 8틱 → SE39 + 책략 이름 자막(최소 20틱) → 시전자를 평소 모습으로.
 * B. MCALL(읽어 둔 것이 있으면): 첫 대상 칸 가운데(66·67 은 맵 화면 가운데)에서 재생 → 4틱.
 * C. MEFF: 첫 대상 칸을 화면 가운데로 → 화면에 보이는 대상마다 동시에 하나씩 재생, 표시 1 단계에서 대상 반응 자세 + 숫자 →
 *    min(5 + 5·대상 수, 20)틱 유지 → 대상을 평소 모습으로, 숫자 지움.
 * D. 결과 적용(`0x424b40`, 대상마다 차례로): 화면 밖이면 옮김 → 실패면 MEFF 45 + 8틱, 능력·상태 변화면 종류별 MEFF → 값이 있으면
 *    결과 창(−HP, −MP, 방어구 경험치) → HP/MP 쓰기 → 자동 콩 → 방어구 경험치(레벨업 표시). 공격과 달리 콩이 방어구 경험치보다 앞이다.
 *    현무·백호(66·67)는 이 함수를 거치지 않아 결과 창 없이 HP 만 바뀐다.
 * 청룡(64, `0x427536`)은 A 를 시전자를 첫 대상으로 놓고 한 번 보이고(`0x4275d4`) 시전자 칸에서 MCALL 을 한 번 재생한 뒤(`0x4276a0`),
 * 뽑힌 대상마다 C → D 를 따로 되풀이한다(`0x427856`·`0x42785e`, 최대 다섯 번).
 * 시전자 쪽(E)은 presentTacticCaster 다. 부르는 쪽은 둘을 withDisplayState(tacticDisplayStart) 로 감싼다.
 * 사정·효과 범위를 연출 중에 깜빡이는 단계는 원작에 없다(범위는 플레이어 대상 고르기 화면에서만 보인다).
 */
export async function presentTactic(session: BattleSession, result: TacticCastResult, name: string, r: SceneRenderer, nameOf: NameOf = () => ''): Promise<void> {
  const id = result.tacticId;
  const kind = tacticKind(id);
  const caster = session.units[result.casterSlot];
  const targets = result.targets.flatMap((t) => {
    const u = session.units[t.slot];
    return u ? [{ t, u }] : [];
  });
  const first = id === 64 ? (caster ?? null) : (targets[0]?.u ?? null);
  const step = async (s: TacticFxStep): Promise<void> => {
    await r.battleTacticStep?.(s);
  };
  const mcall = TACTIC_MCALL[id];
  if (mcall !== undefined) await r.battleSummonLoad(mcall);

  // A. 시전자 자세
  if (caster) {
    r.playSe(8, 1);
    if ((kind & 0xc0) !== 0xc0 && first) await r.battleScrollTo(first.x, first.y);
    if (id === 66 || id === 67) session.setDir(caster.slot, 2);
    else if (first) {
      const d = facingToward(caster.x, caster.y, first.x, first.y);
      if (d !== null) session.setDir(caster.slot, d);
    }
    await step({ kind: 'casterPose', slot: caster.slot });
    await r.wait(8 * TICK);
    r.playSe(39, 1);
    await step({ kind: 'caption', text: name, minMs: 20 * TICK });
    await step({ kind: 'restore', slots: [caster.slot] });
  }

  // B. MCALL
  if (mcall !== undefined && first) {
    if (id === 66 || id === 67) await step({ kind: 'summonViewCenter' });
    else {
      await r.battleScrollTo(first.x, first.y);
      await r.battleSummonPlay(first.x, first.y);
    }
    await r.wait(4 * TICK);
  }

  // C. MEFF
  const meff = TACTIC_MEFF[id] ?? -1;
  const showHits = async (list: typeof targets): Promise<void> => {
    const head = list[0]?.u;
    if (meff < 0 || !head) return;
    await r.battleScrollTo(head.x, head.y);
    const hits: TacticHit[] = list.map(({ t, u }) => {
      const rb = tacticResultByte(kind, t);
      const v = tacticValue(t);
      return { slot: u.slot, x: u.x, y: u.y, pose: tacticHitPose(kind, rb), value: Math.abs(v), mp: kind === 0x50 || kind === 0x90 };
    });
    await step({ kind: 'meff', id: meff, hits });
    await r.wait(Math.min(5 + 5 * list.length, 20) * TICK);
    await step({ kind: 'restore', slots: list.map(({ u }) => u.slot) });
    await step({ kind: 'clearNumbers' });
  };
  if (id !== 64) await showHits(targets);

  // D. 결과 적용. 날씨(58~60)는 목표 날씨가 지금과 같으면 실패 MEFF 만 보인다(`0x4262c8`).
  // 다르면 SE 0x86 → 30틱 → Weather_Change(`0x44c102`): 그림 종류가 바뀔 때만 날씨 창 연출이 나온다(`0x426297`~`0x4262c8`).
  if ((kind & 0xff) === 0xc0 && caster) {
    if (result.weatherChangedTo === null) await r.battleEffect(MISS_MEFF, caster.x, caster.y);
    else {
      r.playSe(0x86, 1);
      await r.wait(30 * TICK);
      if (result.weather?.kindChanged) await r.battleWeatherChanged?.(result.weather);
    }
  }
  if (id !== 64) await step({ kind: 'applyStart' });
  for (const { t, u } of applyOrder(session, result)) {
    if (id === 64) {
      await showHits([{ t, u }]);
      await step({ kind: 'applyStart' });
    }
    const rb = tacticResultByte(kind, t);
    const v = tacticValue(t);
    if (id === 66 || id === 67) {
      // 현무·백호는 공통 적용 `0x424b40` 을 거치지 않아 대상별 MEFF 가 없다. 현무만 효과가 있는 대상마다 SE124 → 화면 맞춤 → 다시 그리기를
      // 2틱 간격으로 하고(`0x4273a6`~`0x42749b`), 백호는 조용히 적용만 한다(`0x426ddf`~`0x426e91`).
      u.hp += t.heal - t.hpDamage;
      u.mp += t.mpHeal - t.mpDamage;
      if (id === 66 && rb !== 0) {
        r.playSe(124, 1);
        await r.battleScrollTo(u.x, u.y);
        await r.wait(2 * TICK);
      }
      continue;
    }
    await step({ kind: 'reveal', x: u.x, y: u.y });
    if (rb === 0 && v === 0) {
      await r.battleEffect(MISS_MEFF, u.x, u.y);
      await r.wait(8 * TICK);
      continue;
    }
    // 팔진도·현무는 대상마다 뽑힌 종류(+0x255+i)로 갈라진다.
    const applyId = APPLY_MEFF[t.kind ?? kind];
    // 상태이상(0x70~0x74)은 살아남아 실제로 걸렸을 때만(`0x4254ac`: 값 < 현재 HP).
    const shows = applyId !== undefined && rb !== 0 && (((t.kind ?? kind) & 0xf0) !== 0x70 || t.ailmentApplied !== null);
    if (shows) {
      await r.battleEffect(applyId, u.x, u.y);
      if (v === 0) await r.wait(8 * TICK);
    }
    const dHp = t.heal - t.hpDamage;
    const dMp = t.mpHeal - t.mpDamage;
    u.hp += dHp;
    u.mp += dMp;
    // 마지막 인자 = 효과 범위가 1칸(번호 0)인 책략이면 1(끝에 8틱 둔다), 범위 책략이면 0.
    const hold = (session.getTactics()[id]?.areaPattern ?? 0) === 0;
    await r.battleResultPopup?.(u.slot, dHp, dMp, { exp: 0, weaponExp: 0, armorExp: t.armorExp ?? 0 }, hold, result.casterSlot);
    await presentAutoBean(r, session, u.slot, t.beanHeal);
    if (t.armorItemExp) u.equip.armorExp = t.armorItemExp.after;
    await presentEquip(r, session, nameOf, u, 'armor', t.armorLevelUp ?? null);
  }
}

/** 결과를 적용하는 대상 순서(청룡은 뽑힌 순서 그대로 하나씩): 위 → 아래, 왼쪽 → 오른쪽 칸으로 다시 줄 세운다(`0x427aea`). 앞의 연출(A~C)은 고른 칸부터인 원래 순서다. */
function applyOrder(session: BattleSession, result: TacticCastResult) {
  const list = result.targets.flatMap((t) => {
    const u = session.units[t.slot];
    return u ? [{ t, u }] : [];
  });
  return result.tacticId === 64 ? list : list.sort((a, b) => a.u.y - b.u.y || a.u.x - b.u.x);
}

/**
 * E. 시전자(`0x4255a5`, 처리기가 끝난 뒤 한 번): 화면 맞춤 → 결과 창(+흡수 HP, 흡수 MP − 비용, 인물·무기 경험치) → HP/MP 쓰기 →
 * 인물 경험치(레벨업 표시) → 무기 경험치(레벨업 표시). 우군·적 시전자도 MP 를 쓰면 창이 뜬다(경험치는 0).
 */
export async function presentTacticCaster(session: BattleSession, result: TacticCastResult, r: SceneRenderer, nameOf: NameOf): Promise<void> {
  const u = session.units[result.casterSlot];
  const c = result.caster;
  if (!u || !c) return;
  await r.battleTacticStep?.({ kind: 'reveal', x: u.x, y: u.y });
  const dMp = c.mpGain - result.mpPaid;
  u.hp += c.hpGain;
  u.mp += dMp;
  // 상대는 마지막으로 처리한 대상이다(+0xc, `0x425740`).
  const last = applyOrder(session, result).at(-1)?.u.slot ?? null;
  await r.battleResultPopup?.(u.slot, c.hpGain, dMp, { exp: result.casterExpGained, weaponExp: c.weaponExp, armorExp: 0 }, true, last);
  await presentGrowth(r, session, nameOf, u, c.growth);
  if (c.weaponItemExp) u.equip.weaponExp = c.weaponItemExp.after;
  await presentEquip(r, session, nameOf, u, 'weapon', c.weaponLevelUp);
}

/** 책략 한 번의 연출을 시작할 때 화면에 보일 값: 대상·시전자의 적용 전 HP/MP 와 옛 레벨·경험치. */
export function tacticDisplayStart(result: TacticCastResult): Map<number, DisplayState> {
  const out = new Map<number, DisplayState>();
  for (const t of result.targets) {
    // 청룡은 같은 유닛이 여러 번 맞을 수 있다 — 화면은 첫 타격 앞의 값에서 시작한다.
    if (t.before && !out.has(t.slot)) out.set(t.slot, { ...t.before, ...(t.armorItemExp && { armorExp: t.armorItemExp.before }) });
  }
  const c = result.caster;
  if (c) out.set(result.casterSlot, { ...out.get(result.casterSlot), ...c.before, ...c.growth?.before, ...(c.weaponItemExp && { weaponExp: c.weaponItemExp.before }) });
  return out;
}
