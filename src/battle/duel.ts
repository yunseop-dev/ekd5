// 일기토(一騎討ち, op 0x68·0x60~0x66·0x5f)의 모델 쪽: 좌우 배정, 승자 경험치. 화면 연출은 src/scene/duelPlan.ts·duelView.ts.
// 근거: EKD5.EXE 일기토 객체 `0x4be3f8`(핸들러 `0x41993b`~`0x419ccc`, 본체 `0x44a514`~`0x44bc07`),
// ekd5-battle-notes-map.md 「8. 일기토 op」.
//
// 원작에서 일기토 op 자체는 HP·상태를 바꾸지 않는다. 결과(퇴장·사망·플래그)는 일기토 블록 뒤의 스크립트(UNIT_WITHDRAW 등)가 낸다.
// 모델에 남는 효과는 하나뿐이다: 오른쪽(1번) 편이 이기고(0x62 인자 1) 그 유닛이 아군(진영 0)이면 끝(0x5f)에서 경험치를 얻는다.
import { type GrowthSnapshot, growthSnapshot } from './combat.js';
import type { BattleSession } from './session.js';
import { addExp, physAttackExp } from './exp.js';
import { type BattleUnit, Faction, isAllySide } from './types.js';

/** 0 = 왼쪽 위(적 쪽), 1 = 오른쪽 아래(아군 쪽). 스크립트 태그 38 값이 0 이 아니면 1(`cmp [ebp+8],0; setne`). */
export type DuelSide = 0 | 1;

/** 일기토 한쪽 장수(화면이 그릴 때 필요한 값만). */
export interface DuelFighterInfo {
  side: DuelSide;
  personId: number;
  slot: number;
  classId: number;
  faction: number;
  level: number;
}

/** 일기토 경험치 결과(0x5f 끝에서 적용). */
export interface DuelExpResult {
  slot: number;
  personId: number;
  exp: number;
  levelUps: number;
  /** 경험치를 쓰기 전·뒤(결과 창과 레벨업 표시가 옛 값에서 시작한다). */
  growth: { before: GrowthSnapshot; after: GrowthSnapshot };
}

/**
 * VM → 화면 명령. 한 op 가 하나를 보낸다(0x60 은 등장·자세·대사를 한 명령으로).
 * - start(0x68): 틀·얼굴·이름·"VS" → 배경(LOGO.E5[5]) 화면. BGM 을 바꾼다(원작 내부 10 = 스크립트 값 8).
 * - talk(0x60): 그 편 장수가 하얗게 빛나며 나타남(16틱) → 5틱 → act ≠ 0 이면 그 자세 → 말풍선(자동 넘김).
 * - say(0x63): 말풍선. auto 면 페이지마다 메시지 속도만큼 기다리고, 아니면 기다리지 않는다. text 가 '' 이면 말풍선을 지운다.
 * - banner(0x61): 20틱 → "승 부" → 20틱 → 지움 → 10틱.
 * - act(0x64): 한쪽 장수 자세·이동 16가지(duelPlan.ts planAct).
 * - clash(0x65 = family 2 / 0x66 = family 3): 두 장수가 함께 움직이는 공방(duelPlan.ts planClash).
 * - result(0x62): 20틱 → 진 쪽 장수·얼굴을 회색으로 → 20틱.
 * - end(0x5f): 30틱(클릭으로 넘김) → 일기토 화면을 걷고 BGM 을 되돌림 → 경험치(있으면).
 */
export type DuelCommand =
  | { kind: 'start'; sides: [DuelFighterInfo, DuelFighterInfo] }
  | { kind: 'talk'; side: DuelSide; text: string; act: number }
  | { kind: 'say'; side: DuelSide; text: string; auto: boolean }
  | { kind: 'banner' }
  | { kind: 'act'; side: DuelSide; act: number }
  | { kind: 'clash'; side: DuelSide; family: 2 | 3; k: number; s: number }
  | { kind: 'result'; winner: DuelSide }
  | { kind: 'end'; exp: DuelExpResult | null; foeSlot?: number };

/** 진행 중인 일기토(원작 객체 `0x4be3f8`: +0 활성, 편마다 0x2c 바이트, +0x84 경험치). */
export interface DuelState {
  sides: [DuelFighterInfo, DuelFighterInfo];
  /** 0x62 로 정해진 승자(없으면 null). */
  winner: DuelSide | null;
  /** 오른쪽 편이 이겼을 때 얻을 경험치(+0x84). 0x68 이 0 으로 비운다. */
  exp: number;
}

/** 장수 ID 상한(`0x41993b`: 두 인자 모두 < 0x200 이고 서로 달라야 시작). */
const PERSON_LIMIT = 0x200;

/**
 * 좌우 배정(`0x44bb1f`): A 가 조조군 소속(인물 +0x2a == 0, `0x41c710`)이면 오른쪽 = A, 아니면 B 가 소속이면 오른쪽 = B,
 * 둘 다 아니면 A 의 유닛 슬롯이 아군측(< 35, `0x406a90`)이면 오른쪽 = A, 아니면 오른쪽 = B. 나머지가 왼쪽.
 * 반환 [왼쪽(0) 장수, 오른쪽(1) 장수]. 인자가 잘못됐으면 null(핸들러가 아무것도 하지 않는다).
 */
export function assignDuelSides(
  a: number,
  b: number,
  inParty: (personId: number) => boolean,
  slotOf: (personId: number) => number | null,
): [number, number] | null {
  if (a >= PERSON_LIMIT || b >= PERSON_LIMIT || a === b) return null;
  if (inParty(a)) return [b, a];
  if (inParty(b)) return [a, b];
  const slotA = slotOf(a);
  if (slotA !== null && isAllySide(slotA)) return [b, a];
  return [a, b];
}

function infoOf(u: BattleUnit, side: DuelSide): DuelFighterInfo {
  return { side, personId: u.personId, slot: u.slot, classId: u.classId, faction: u.faction, level: u.level };
}

/**
 * 0x68 DUEL_START(A, B): 좌우를 정하고 두 장수의 유닛을 찾는다(`0x44b778`: 인물 → 슬롯 `0x479ccc`, 어느 쪽이든 0xFF 면
 * 일기토가 꺼진 채로 남는다 = null). 경험치는 0 으로 비운다.
 */
export function startDuel(session: BattleSession, a: number, b: number, party: ReadonlySet<number>): DuelState | null {
  const sides = assignDuelSides(
    a,
    b,
    (p) => party.has(p),
    (p) => session.unitOfPerson(p)?.slot ?? null,
  );
  if (!sides) return null;
  const u0 = session.unitOfPerson(sides[0]);
  const u1 = session.unitOfPerson(sides[1]);
  if (!u0 || !u1) return null;
  return { sides: [infoOf(u0, 0), infoOf(u1, 1)], winner: null, exp: 0 };
}

/**
 * 0x62 DUEL_RESULT(승자) 의 모델 부분(`0x44b25a`): 승자가 오른쪽(1)이고 오른쪽 유닛이 아군(진영 0, `0x4420b5`)이면
 * 경험치 = 물리 공격으로 쓰러뜨렸을 때와 같은 식(오른쪽 레벨 < 왼쪽 레벨이면 min(8Δ+32, 200), 아니면 max(sat(32−4Δ), 10)),
 * 왼쪽 장수가 적 총대장(`[0x49d708+0x3d06]`)이면 두 배. 왼쪽이 이기면 경험치는 그대로(0).
 */
export function settleDuel(session: BattleSession, duel: DuelState, winner: DuelSide): void {
  duel.winner = winner;
  if (winner !== 1) return;
  const right = session.units[duel.sides[1].slot];
  const left = session.units[duel.sides[0].slot];
  if (!right || !left || right.faction !== Faction.Player) return;
  const leader = session.setup.enemyLeader;
  duel.exp = physAttackExp(right.level, left.level, true, leader !== null && left.personId === leader);
}

/**
 * 0x5f DUEL_END 의 모델 부분(`0x44ba60`): 오른쪽 유닛이 아군이고 경험치가 있으면 그 장수가 얻는다(`0x452964` 경험치 표시 →
 * `0x408d42` 경험치 쓰기 — 레벨업 처리 포함). 경험치가 0 이면 표시도 없다(`0x452964` 가 바로 돌아간다).
 */
export function finishDuel(session: BattleSession, duel: DuelState): DuelExpResult | null {
  const right = session.units[duel.sides[1].slot];
  if (!right || right.faction !== Faction.Player || duel.exp <= 0) return null;
  const before = growthSnapshot(right);
  const levelUps = addExp(right, duel.exp);
  if (levelUps > 0) session.refreshMaxHpMp(right, false);
  return { slot: right.slot, personId: right.personId, exp: duel.exp, levelUps, growth: { before, after: growthSnapshot(right) } };
}
