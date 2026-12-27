// 전투 중 도구 사용 공용 연출 `0x41ecb2`(this = 도구 사용 객체: +0 아이템, +2 사용자 슬롯, +3 대상 슬롯, 인자 = MEFF 번호 또는 0xFF).
// 처리기마다 효과를 적용하기 전에 먼저 부른다(회복 `0x41f30c`·MP `0x41f425`·상태 회복 `0x41f546`·능력 열매 `0x41f7e1`·
// 경험치 `0x41f9c0`·인수 `0x41fb3c`). 순서(1틱 = 50 ms):
//   1) UNIT_SPC.E5[사용자 병과 세트] 를 읽어 SPC 4(만세, +0x2400)를 따로 두고, ITEM.E5[아이템](32×32)을 읽어 둔다.
//   2) 사용자 칸에 앞모습 정지(유닛 캐시 +0x3600 = UNIT_MOV 6) → 아이콘을 칸 (+8, +16)에 → 5틱.
//   3) SE 0x29.
//   4) 사용자 칸에 SPC 4(만세) → 아이콘을 칸 (+8, +0)(16px 위로 듦) → 10틱.
//   5) 사용자 칸에 SPC 4 만 다시(아이콘 지움, 대기 없음).
//   6) 대상: i = 0..15 마다 대상 평소 모습 다시 그리기(`0x441e2a`) → 대상 칸 (+8, +0) 32×32 를 아이콘과 배경의 i/16 혼합
//      (`0x43230a(32, 32, 아이콘, 배경, 출력, i, …)`: i = 0 이면 아이콘 그대로, 16 이면 배경)으로 그림 → 1틱.
//      아이콘이 대상 위에서 점점 배경으로 스며들어 사라진다(마지막 i = 15 는 1/16 만 남음).
//   7) 인자 ≠ 0xFF 면 MEFF.E5[인자] 를 대상 칸에 재생(상태 회복 = 0x2C).
// 사용자 만세 모습은 다음 다시 그리기까지 남는다 — 결과 창(`0x452964` 끝의 `0x455e12`)이나 레벨업·인수 연출이 지운다.
// 떠오르는 「+HP」 글자는 원작에 없다(회복 수치는 결과 창 `0x452964` 의 HP/MP 막대).
import type { SceneRenderer } from '../scene/renderer.js';
import type { BattleSession } from '../battle/session.js';
import { UnitStatus } from '../battle/types.js';

const TICK = 50;
/** 아이템 사용 효과음(`0x41ef09` push 0x29). */
export const SE_ITEM_USE = 0x29;
/** 상태 회복 도구의 MEFF(`0x41f541` push 0x2c). */
export const MEFF_ITEM_CURE = 0x2c;
/** 2) 단계 대기(`0x41eef8` push 5). */
export const ITEM_USE_FRONT_TICKS = 5;
/** 4) 단계 대기(`0x41efab` push 0xa) + 6) 단계 16틱. */
export const ITEM_USE_RAISE_TICKS = 10 + 16;

type Fx = Pick<SceneRenderer, 'playSe' | 'wait' | 'battleUnitFx' | 'battleEffect'>;

/**
 * 공용 도구 연출(`0x41ecb2`). meff = 인자(없으면 null = 0xFF). 사용자 만세 모습은 남겨 두므로 호출자가 끝에 itemUseEnd 를 부른다.
 */
export async function presentItemUse(r: Fx, s: BattleSession, userSlot: number, targetSlot: number, itemId: number, meff: number | null): Promise<void> {
  if (r.battleUnitFx) await r.battleUnitFx({ kind: 'itemUseFront', userSlot, itemId });
  else await r.wait(ITEM_USE_FRONT_TICKS * TICK);
  r.playSe(SE_ITEM_USE, 1);
  if (r.battleUnitFx) await r.battleUnitFx({ kind: 'itemUseRaise', userSlot, targetSlot, itemId });
  else await r.wait(ITEM_USE_RAISE_TICKS * TICK);
  const t = s.units[targetSlot];
  if (meff !== null && t && t.status === UnitStatus.OnMap) await r.battleEffect(meff, t.x, t.y);
}

/** 능력 열매의 MEFF: 공격·정신 0x22, 방어 0x23, 순발 0x24, 사기 0x25(색인 = 능력 0 공격·1 방어·2 정신·3 순발·4 사기). */
const MEFF_ITEM_APTITUDE = [0x22, 0x23, 0x22, 0x24, 0x25] as const;

/** 도구 처리기별 `0x41ecb2` 인자: 상태 회복(소모품 clearAilments)만 MEFF 0x2C, 능력 열매는 0x22~0x25(`0x41f6db` 등), 그 밖(회복·MP·경험치·인수)은 0xFF. */
export function itemUseMeff(eff: { clearAilments?: number; statAptitudeIndex?: number }): number | null {
  if (eff.statAptitudeIndex !== undefined) return MEFF_ITEM_APTITUDE[eff.statAptitudeIndex]!;
  return eff.clearAilments ? MEFF_ITEM_CURE : null;
}
