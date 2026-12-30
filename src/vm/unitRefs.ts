// 스크립트 유닛 지정 특수값의 "기억"(EKD5.EXE 객체 `0x4c0568`). +0 은 세션 열쇠 WeakMap, +4 는 BattleSession.lastActor 에 둔다.
// - 0x400~0x402(누구든/아군 아무나/적군 아무나) → `0x45800b`: 객체 +0 의 장수가 맵 위이고 HP > 0 이면 그 장수.
//   +0 은 마지막으로 고르거나 행동한 유닛이다. 쓰는 곳은 `0x4751c0` 을 부르는 셋(아군 차례에 고른 유닛 처리 뒤 `0x4504a9` — 취소·
//   살펴보기도, 편 무관 / 이동할 칸을 정한 뒤 `0x43ff77` / AI 행동 `0x43ce6d`)과 전투 시작 `0x457fbf`(0xFFFF)뿐이고, 조건 검사는 쓰지 않는다.
// - 0x403 → `0x4580d0`: 객체 +4 의 장수(같은 검사). +4 = 마지막 아군·우군 물리 공격자(반격 포함) 또는 마지막 책략 시전자 —
//   BattleSession.lastActor. 원작은 전투 중 저장에 이 객체를 넣지 않지만 여기서는 함께 저장한다.
// ITEM_GET(0x3d) 받는 사람 `0x45b8fb` 이 이 값을 쓴다(S_00 장보 퇴장 뒤 (2, 1027), 보물 칸 트리거의 (2, 1025)).
import { UNIT_REF_ANY, UNIT_REF_ANY_ENEMY, type BattleSession } from '../battle/session.js';
import { UnitStatus } from '../battle/types.js';

export const UNIT_REF_LAST_ACTOR = 0x403;

interface Refs {
  handled: number | null;
}

const refs = new WeakMap<BattleSession, Refs>();

function of(s: BattleSession): Refs {
  let r = refs.get(s);
  if (!r) {
    r = { handled: null };
    refs.set(s, r);
  }
  return r;
}

export interface UnitRefsSnapshot {
  /** +0. 이름은 옛 세이브의 것을 그대로 쓴다. */
  matched: number | null;
  actor: number | null;
}

/** 전투 중 저장(vm/battleSnapshot.ts)용. */
export function snapshotUnitRefs(s: BattleSession): UnitRefsSnapshot {
  return { matched: of(s).handled, actor: s.lastActor };
}
export function restoreUnitRefs(s: BattleSession, snapshot: UnitRefsSnapshot): void {
  refs.set(s, { handled: snapshot.matched });
  s.lastActor = snapshot.actor;
}

/** 유닛을 고르거나(취소해도) 행동시켰다. 뒤따르는 트리거 검사보다 먼저 부른다. */
export function rememberHandledUnit(s: BattleSession, personId: number): void {
  of(s).handled = personId;
}

/** 장수 지정(특수값 포함)을 실제 장수로. 못 찾으면 null. 일반 장수 번호는 그대로 돌려준다. */
export function resolveUnitRef(s: BattleSession, ref: number): number | null {
  let person: number | null = ref;
  if (ref >= UNIT_REF_ANY && ref <= UNIT_REF_ANY_ENEMY) person = of(s).handled;
  else if (ref === UNIT_REF_LAST_ACTOR) person = s.lastActor;
  else return ref;
  if (person === null) return null;
  const u = s.units.find((v) => v.personId === person && v.status === UnitStatus.OnMap);
  return u && u.hp > 0 ? person : null;
}
