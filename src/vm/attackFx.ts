// 물리 공격 연출의 원작 순서(map 노트 11절). 타격 하나 = PlayAnim `0x405aa4`:
//   1) 대상이 잠시 공격자를 보며 반응 그림을 준비(`0x4040e5(0)`): 맞으면 SPC 3 을 공격자 반대쪽으로 4px(필살 8px) 밀어 둔다.
//   2) 필살(+0x604)이고 Rand_Percent(25)(combat.ts 가 이미 굴려 StrikeResult.critLinePick 에 남김)면 필살 대사
//      IMSG[`0x40c4b2`](battle/critLine.ts)를 공격자의 전투 대사(`0x45b63d`: 칸을 화면 가운데로 → 대사창)로.
//   3) 27단계 공격 그림(`0x404849`, 단계마다 1틱): 2단계 ATK 첫 장 + 휘두름 소리(`0x442242` 계열 SE34, 궁병·궁기병 SE37, 그 밖 SE32),
//      8단계 준비 — 필살이면 **SE33 + 준비 그림 1틱 → 6번 밝히기(마지막 8틱)**(`0x404d4a`~`0x404e62`, 아니면 그냥 8틱),
//      12~15단계 휘두름 4장, 17단계 대상 반응 + 숫자 + 소리(맞음 SE35·필살 SE36 = 0x23 + 필살, 피해 0 이면 SE30/31 = 0x1e + 필살).
// 이 파일은 VM 쪽(대사·효과음·화면 맞춤) 순서만 정하고, 휘두름·반응 그림은 renderer 가 그린다.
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

/** 대상 반응 효과음(`0x4046c8`·`0x404726`·`0x404747`): 피해(HP 또는 MP)가 있으면 0x23 + 필살, 없으면 0x1e + 필살. */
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

/** 맞은 대상이 밀리는 거리(`0x4043a2`: 필살 8px, 아니면 4px). */
export function knockbackPx(critical: boolean): number {
  return critical ? 8 : 4;
}

/** 필살 대사 본문(IMSG). 대사가 없거나 IMSG 를 못 읽었으면 null. */
export function critLineText(state: GameState, personId: number, strike: Pick<StrikeResult, 'critical' | 'critLinePick'>): string | null {
  if (!strike.critical || strike.critLinePick === null) return null;
  const type = state.persons[personId]?.criticalLineType ?? 0;
  return imsgLine(state, critLineImsgIndex(personId, type, Math.max(0, strike.critLinePick)));
}

/**
 * 타격 하나의 휘두름 앞 VM 단계: 필살 대사(있으면) → 공격자 칸을 화면 가운데로(대상도 보이게) → 2단계 무기 드는 그림 + 휘두름 소리(strikeRaise) →
 * 8단계 필살이면 SE33 + 준비 그림 하얗게(critWindup), 아니면 그 그림으로 8틱(strikeHold).
 * 휘두름 자체(UNIT_ANIM 6 근사)와 반응은 호출자(renderer)가 이어서 그린다.
 */
export async function presentStrikeWindup(state: GameState, r: SceneRenderer, s: BattleSession, attackerSlot: number, strike: StrikeResult): Promise<void> {
  const attacker = s.units[attackerSlot];
  if (!attacker) return;
  const line = critLineText(state, attacker.personId, strike);
  if (line) await battleTalk(state, r, attacker.personId, state.personName(attacker.personId), line);
  const target = s.units[strike.targetSlot];
  await r.battleScrollTo(attacker.x, attacker.y, ...(target ? [{ x: target.x, y: target.y }] : []));
  await r.battleUnitFx?.({ kind: 'strikeRaise', slot: attackerSlot, se: swingSe(attacker.classId) });
  if (strike.critical) {
    r.playSe(SE_CRIT_WINDUP, 1);
    await r.battleUnitFx?.({ kind: 'critWindup', slot: attackerSlot });
  } else await r.battleUnitFx?.({ kind: 'strikeHold', slot: attackerSlot });
}
