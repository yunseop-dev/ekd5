// 전투 유닛 등장·퇴장 연출(map 노트 11절). 모델(BattleSession 상태)은 여기서 바꾸고, 그림은 SceneRenderer.battleUnitFx,
// 효과음은 playSe, 화면은 battleScrollTo 로 원작 순서·대기(1틱 = 50 ms)를 따라 부른다.
//
// 퇴장 — 공용 루틴 `0x4438a5(a, b)`(맵 위 유닛만):
//   a ≠ 0(전투 중 0x31 = 이야기상 퇴장, `0x45c7b0(장수, 1, 0)`): 칸이 화면 밖이면 옮김(`0x456ef0`) → SE06 + 앞모습 4틱 →
//     SE17 + UNIT_SPC 0 을 아래부터 지워 가며 12틱(`0x443b0b(1)`).
//   a = 0: 아군(진영 0)이고 장수 < 26 이고 유닛 +0x20(BattleUnit.retreatLine, 0x1b 가 끈다)이 켜져 있으면 먼저 퇴각 대사 IMSG[650 + 장수](`0x443ad0`, 전투 대사).
//     b ≠ 0(0x53 마지막 인자 1): 칸을 화면 가운데로(`0x45701f`) → 지친 모습 깜빡임 → SE22 + 하얗게 → 사라짐(`0x443b0b(2)`).
//     b = 0(HP 0 일괄 퇴장 0x54·행동 뒤 `0x44ec5a`, 0x53 마지막 인자 0, 제한 턴): 화면 밖이면 옮김 → SE16 → 깜빡 2번(`0x443b0b(0)`).
//   그 뒤 칸에서 지우고 상태 3, 상태이상 0.
// 등장 — 0x4c `0x417359`: 모드 0(장수) `0x4590ce`, 모드 1(출진 슬롯 < 15) 은 핸들러 안에서 직접.
//   인형 조건 `0x4593a1`(장수 0xa2~0xa9 「…99」 또는 병과 0x31 나무인형·0x32 흙인형)이면 화면 맞춤 → 놓기 → SE42 → 땅에서 솟음 12틱.
//   그 밖은 놓기 → 화면 맞춤 → SE15 → 다시 그림. 둘 다 끝에 4틱(`0x4036a0(4)`). S_01 복병의 "착! 착! 착!" 이 이 SE15 + 4틱이다.
//   0x55 재등장 `0x45b181` 도 같은 조건으로 SE42 솟음 / SE15 를 고르지만 끝의 4틱 대기는 없다.
import { selectUnits } from './battleOps.js';
import { retreatLineImsgIndex } from '../battle/critLine.js';
import type { BattleSession } from '../battle/session.js';
import { turnLimitRetreatSlots } from '../battle/victory.js';
import { type BattleUnit, Faction, UnitStatus } from '../battle/types.js';
import type { Arg } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { battleTalk } from './battleTalk.js';
import { imsgLine } from './imsgStore.js';
import type { GameState } from './state.js';

const NONE = 0xffff;
const TICK = 50;

function val(a: Arg | undefined): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return NONE;
}

/** 인형 등장 조건 `0x4593a1`: 장수 0xa2~0xa9 이거나 병과(장수 런타임 +0x2b) 0x31·0x32. */
export function isRiseAppear(u: Pick<BattleUnit, 'personId' | 'classId'>): boolean {
  return (u.personId >= 0xa2 && u.personId <= 0xa9) || u.classId === 0x31 || u.classId === 0x32;
}

/** 퇴장 방식. story = `0x4438a5` a ≠ 0(0x31), center = b ≠ 0(0x53 마지막 인자 1). */
export interface WithdrawHow {
  story: boolean;
  center: boolean;
}

/**
 * 맵 위 유닛 하나를 연출과 함께 퇴장시킨다(`0x4438a5`). 맵 위(상태 2)가 아니면 아무 일도 하지 않는다
 * (`0x4438b6` cmp 2 → `0x443aca`). S_44 에서 상륙 전에 장소를 물리치면 아직 숨은 나무인형 5~8 에 0x31 이 온다 —
 * 원작은 숨김(상태 1)으로 남는다. 퇴각(3)으로 적으면 재등장(0x55, 상태 3 만)의 대상이 된다.
 * dead = 모델 상태(사망 4 / 퇴각 3). 원작 퇴장 루틴은 방식과 상관없이 늘 상태 3(퇴각)을 적으므로(`0x4439d1` push 3 →
 * `0x4452c0` Unit_SetState — 상태 4 를 적는 호출처는 없다) 원작 경로의 호출부는 모두 false 를 넘긴다.
 */
export async function withdrawWithFx(state: GameState, r: SceneRenderer, s: BattleSession, u: BattleUnit, how: WithdrawHow, dead: boolean): Promise<boolean> {
  if (u.status !== UnitStatus.OnMap) return false;
  if (how.story) {
    await r.battleUnitFx?.({ kind: 'reveal', x: u.x, y: u.y });
    r.playSe(6, 1);
    await r.battleUnitFx?.({ kind: 'withdrawTurn', slot: u.slot });
    r.playSe(17, 1);
    await r.battleUnitFx?.({ kind: 'withdrawSink', slot: u.slot });
  } else {
    // 퇴각 대사(`0x443ad0`): 유닛 +0x20 ≠ 0(`0x4452a0`) 이고 진영 0(`0x4420b5`) 일 때만. +0x20 은 배치 때 켜지고
    // (`0x4447b3`) UNIT_STORY_EXIT(0x1b, `0x416055`)가 끈다 — BattleUnit.retreatLine(없으면 켜짐).
    const idx = u.faction === Faction.Player && u.retreatLine !== false ? retreatLineImsgIndex(u.personId) : null;
    const line = idx === null ? null : imsgLine(state, idx);
    if (line) await battleTalk(state, r, u.personId, state.personName(u.personId), line);
    if (how.center) {
      await r.battleScrollTo(u.x, u.y);
      await r.battleUnitFx?.({ kind: 'withdrawFadeBlink', slot: u.slot });
      r.playSe(22, 1);
      await r.battleUnitFx?.({ kind: 'withdrawFadeAway', slot: u.slot });
    } else {
      await r.battleUnitFx?.({ kind: 'reveal', x: u.x, y: u.y });
      r.playSe(16, 1);
      await r.battleUnitFx?.({ kind: 'withdrawBlink', slot: u.slot });
    }
    state.countRetreat(u.personId);
  }
  return s.withdraw(u.slot, dead);
}

/** HP 0 유닛 일괄 퇴장(op 0x54 / 행동 뒤 `0x44ec5a`): 슬롯 0~114 순서로 맵 위·HP 0 유닛마다 `0x4438a5(0, 0)`. 퇴장 수. */
export async function withdrawZeroHpWithFx(state: GameState, r: SceneRenderer): Promise<number> {
  const s = state.battle;
  if (!s) return 0;
  let n = 0;
  for (const u of s.units) {
    if (u.status !== UnitStatus.OnMap || u.hp > 0) continue;
    if (await withdrawWithFx(state, r, s, u, { story: false, center: false }, false)) n++;
  }
  return n;
}

/** 제한 턴 초과 퇴각(`0x450f63`~`0x450fe1`): 대상(battle/victory.ts turnLimitRetreatSlots)마다 `0x4438a5(0, 0)`. */
export async function withdrawTurnLimitWithFx(state: GameState, r: SceneRenderer): Promise<void> {
  const s = state.battle;
  if (!s) return;
  for (const slot of turnLimitRetreatSlots(s.units)) await withdrawWithFx(state, r, s, s.units[slot]!, { story: false, center: false }, false);
}

/**
 * 숨김(상태 1) 유닛 하나를 연출과 함께 맵에 올린다(0x4c 모드 0 `0x4590ce` / 모드 1). 등장했으면 true.
 * byPerson = 모드 0(인형 조건을 본다). 모드 1 은 핸들러가 인형 조건 없이 SE15 등장만 한다.
 */
export async function appearWithFx(r: SceneRenderer, s: BattleSession, u: BattleUnit, byPerson: boolean): Promise<boolean> {
  if (u.status !== UnitStatus.Waiting) return false;
  // 화면 맞춤 칸 = 배치 레코드의 x·y(`0x45701f(레코드 x, y)`, 빈 칸으로 밀려난 뒤의 자리가 아니다).
  const { x: rx, y: ry } = s.appearSource(u.slot, byPerson);
  if (byPerson && isRiseAppear(u)) {
    await r.battleScrollTo(rx, ry);
    s.appear(u.slot, true);
    r.playSe(42, 1);
    await r.battleUnitFx?.({ kind: 'appearRise', slot: u.slot });
  } else if (byPerson) {
    s.appear(u.slot, true);
    await r.battleScrollTo(rx, ry);
    r.playSe(15, 1);
  } else {
    s.appear(u.slot);
    r.playSe(15, 1);
    await r.battleScrollTo(rx, ry);
  }
  await r.wait(4 * TICK);
  return true;
}

/**
 * 0x55 재등장의 연출 부분(`0x45b181`). 모델(reenterRetreatedUnit)은 호출자가 이미 바꿨다. 인형이면 SE42 솟음(1틱씩),
 * 아니면 SE15 → 화면 맞춤. 끝 대기 없음.
 */
export async function reappearFx(r: SceneRenderer, u: BattleUnit): Promise<void> {
  if (isRiseAppear(u)) {
    await r.battleScrollTo(u.x, u.y);
    r.playSe(42, 1);
    await r.battleUnitFx?.({ kind: 'appearRise', slot: u.slot });
  } else {
    r.playSe(15, 1);
    await r.battleScrollTo(u.x, u.y);
  }
}

/**
 * 전투 세션이 있을 때의 0x4c UNIT_APPEAR · 0x53 UNIT_WITHDRAW · 0x54 WITHDRAW_ZERO_HP_UNITS(연출 포함). 처리했으면 true.
 * 세션이 없으면(戦前処理 배치 단계) false 를 돌려 battleOps.execBattleOp(배치 레코드 쪽)에 맡긴다.
 */
export async function execUnitPresenceOp(op: number, args: Arg[], state: GameState, r: SceneRenderer): Promise<boolean> {
  if (op !== 0x4c && op !== 0x53 && op !== 0x54) return false;
  const s = state.battle;
  if (!s) return false;
  const a = (i: number) => val(args[i]);
  switch (op) {
    case 0x4c: {
      // (모드 tag64, 장수, 슬롯 i32). 모드 0xFFFF → 0. 모드 0 = 장수(`0x4590ce`), 1 = 출진 슬롯 < 15 이고 상태 1 일 때만.
      const mode = a(0) === NONE ? 0 : a(0);
      if (mode === 0) {
        const u = s.units.find((v) => v.personId === a(1) && v.status === UnitStatus.Waiting);
        if (u) await appearWithFx(r, s, u, true);
      } else if (mode === 1) {
        const slot = a(2);
        const u = slot < 15 ? s.units[slot] : undefined;
        if (u) await appearWithFx(r, s, u, false);
      }
      return true;
    }
    case 0x53: {
      // (선택모드, 장수, x1, y1, x2, y2, 진영, 방식 tag38) → `0x45c7b0(장수, 0, 방식)`(사각형은 `0x45c808` 이 같은 인자로).
      const center = a(7) === 1;
      for (const u of selectUnits(s, a(0), a(1), [a(2), a(3), a(4), a(5)], a(6))) {
        // 방식(태그 38)은 연출만 고른다(1 = 하얗게 사라짐, 0 = 깜빡) — 상태는 늘 퇴각(3, `0x4439d1`). 예전엔 1 을 사망(4)으로 적었다.
        await withdrawWithFx(state, r, s, u, { story: false, center }, false);
      }
      return true;
    }
    case 0x54:
      await withdrawZeroHpWithFx(state, r);
      return true;
  }
  return false;
}
