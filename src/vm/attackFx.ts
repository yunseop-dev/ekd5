// 물리 공격 연출의 VM 쪽(대사·화면 맞춤·효과음 번호). 타격 하나 = PlayAnim `0x405aa4`:
//   1) 대상이 공격자를 보는 반응 그림을 만들어 둔다(`0x4040e5(0)`, 화면에는 안 보인다).
//   2) 공격자를 화면 가운데로, 대상도 보이게(`0x457103`, `0x405b76`).
//   3) 필살(+0x604)이고 Rand_Percent(25)(combat.ts 가 이미 굴려 StrikeResult.critLinePick 에 남김)면 필살 대사
//      IMSG[`0x40c4b2`](battle/critLine.ts)를 공격자의 전투 대사(`0x45b63d`: 칸을 화면 가운데로 → 대사창)로.
//   4) 27단계 공격 그림(`0x404849`) — scene/strikePlan.ts 의 틱 표를 renderer 가 그린다.
import { critLineImsgIndex } from '../battle/critLine.js';
import type { StrikeResult } from '../battle/combat.js';
import { familyOf } from '../battle/family.js';
import type { BattleSession } from '../battle/session.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { battleTalk } from './battleTalk.js';
import { imsgLine } from './imsgStore.js';
import type { GameState } from './state.js';

/**
 * 휘두름 소리(2단계 `0x404c43`~`0x404c87`): 계열 0·1·7·9·10·14·15·18(`0x442242` 표 `0x4422a8`) SE34, 궁병·궁기병(`0x442203`) SE37,
 * 그 밖 SE32.
 */
export function swingSe(classId: number): number {
  const fam = familyOf(classId);
  if (fam === 2 || fam === 4) return 37;
  return [0, 1, 7, 9, 10, 14, 15, 18].includes(fam) ? 34 : 32;
}

/** 필살 준비 효과음(`0x404db4`·`0x404f29` push 0x21). */
export const SE_CRIT_WINDUP = 33;

/** 대상 반응 효과음(첫 대상 13단계 `0x4051bf`~`0x40530e`, 함께 맞은 대상 17단계 `0x4046c8`~`0x404747`): 피해(HP 또는 MP)가 있으면 0x23 + 필살, 없으면 0x1e + 필살. */
export function strikeReactionSe(strike: Pick<StrikeResult, 'damage' | 'mpDamage' | 'critical'>): number {
  const crit = strike.critical ? 1 : 0;
  return strike.damage > 0 || strike.mpDamage > 0 ? 0x23 + crit : 0x1e + crit;
}

/**
 * 반응 단계에서 대상 칸에 그릴 숫자(`0x404684`~`0x40475f` → `0x451ad1`). HP 피해(+0x84)가 있으면 그 값을 HP 색(팔레트 0x12)으로,
 * 아니고 MP 피해(+0x254)가 있으면 MP 색(0x45)으로, 둘 다 0(빗나감·막음·필살 방어)이면 null — 효과음만 나고 글자는 없다.
 * 형식은 `"%u"`(`0x498ac8`) 하나뿐이라 필살이어도 숫자만 그린다(「필살!」 말머리·「빗나감」 등은 원작에 없다).
 */
export function strikeNumber(strike: Pick<StrikeResult, 'damage' | 'mpDamage'>): { value: number; mp: boolean } | null {
  if (strike.damage > 0) return { value: strike.damage, mp: false };
  if (strike.mpDamage > 0) return { value: strike.mpDamage, mp: true };
  return null;
}

/** 필살 대사 본문(IMSG). 대사가 없거나 IMSG 를 못 읽었으면 null. */
export function critLineText(state: GameState, personId: number, strike: Pick<StrikeResult, 'critical' | 'critLinePick'>): string | null {
  if (!strike.critical || strike.critLinePick === null) return null;
  const type = state.persons[personId]?.criticalLineType ?? 0;
  return imsgLine(state, critLineImsgIndex(personId, type, Math.max(0, strike.critLinePick)));
}

/** 타격 하나의 27단계 앞 VM 단계: 공격자를 화면 가운데로(대상도 보이게) → 필살 대사(있으면). */
export async function presentStrikeLead(state: GameState, r: SceneRenderer, s: BattleSession, attackerSlot: number, strike: StrikeResult): Promise<void> {
  const attacker = s.units[attackerSlot];
  if (!attacker) return;
  const target = s.units[strike.targetSlot];
  await r.battleScrollTo(attacker.x, attacker.y, ...(target ? [{ x: target.x, y: target.y }] : []));
  const line = critLineText(state, attacker.personId, strike);
  if (line) await battleTalk(state, r, attacker.personId, state.personName(attacker.personId), line);
}
