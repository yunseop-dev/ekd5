// 승패 판정·제한 턴·유닛 수 세기(순수 함수). 근거: ekd5-battle-notes-map.md 0.6/0.7.
// 조립 힌트: 전투 루프가 트리거 검사 시점마다 isVictory/isDefeat 를 불러 GameState.battleOutcome 을 채우고,
// 턴 시작마다 isTurnLimitExceeded → turnLimitRetreatSlots + 패배 처리를 한다. COND_UNIT_COUNT 는 countUnits 로.
import { type BattleUnit, Faction, NO_PERSON, UnitStatus, isAllySide } from './types.js';

type UnitLike = Pick<BattleUnit, 'slot' | 'personId' | 'faction' | 'status'>;

const gone = (s: number): boolean => s === UnitStatus.Retreated || s === UnitStatus.Dead;

/**
 * COND_VICTORY(0x44e6af): 적 총대장(슬롯 35~114)이 퇴각/사망이면 참.
 * 아니면 맵 위(상태 2) 적·제3세력 유닛이 0이면 참. 숨김 유닛은 세지 않는다(스크립트가 플래그로 막음).
 */
export function isVictory(units: readonly UnitLike[], enemyLeader: number | null): boolean {
  if (enemyLeader !== null && enemyLeader !== NO_PERSON) {
    const leaderDown = units.some((u) => !isAllySide(u.slot) && u.personId === enemyLeader && gone(u.status));
    if (leaderDown) return true;
  }
  return !units.some(
    (u) => u.status === UnitStatus.OnMap && (u.faction === Faction.Enemy || u.faction === Faction.Third),
  );
}

/**
 * COND_DEFEAT(0x44e7a4): 아군 총대장(슬롯 0~34)이 퇴각/사망이면 참.
 * 아니면 아군 전멸: 슬롯 0이 조조(장수 0)면 슬롯 0~15에서 상태 1·2 유닛이 0명, 아니면 맵 위 진영 0 유닛이 0명.
 */
export function isDefeat(units: readonly UnitLike[], allyLeader: number | null): boolean {
  if (allyLeader !== null && allyLeader !== NO_PERSON) {
    const leaderDown = units.some((u) => isAllySide(u.slot) && u.personId === allyLeader && gone(u.status));
    if (leaderDown) return true;
  }
  const slot0 = units.find((u) => u.slot === 0);
  if (slot0 && slot0.personId === 0) {
    // 노트 그대로 슬롯 0~15(출진 15칸 + 우군 첫 칸)를 센다. 경계 15 포함은 원작 코드 값(0x44e7a4) 그대로.
    return !units.some(
      (u) =>
        u.slot <= 15 &&
        u.personId !== NO_PERSON &&
        (u.status === UnitStatus.Waiting || u.status === UnitStatus.OnMap),
    );
  }
  return !units.some((u) => u.status === UnitStatus.OnMap && u.faction === Faction.Player);
}

/** 제한 턴 초과(Battle_TurnLoop 0x450f0b): turn 은 0부터(화면 표시는 +1). */
export function isTurnLimitExceeded(turn: number, limit: number): boolean {
  return turn >= limit;
}

/**
 * 제한 턴 초과 때 퇴각하는 유닛의 슬롯(그다음 결과 = 패배). 아군측 슬롯 0~34 를 돌지만 장수 번호가 0(조조)인 유닛만
 * 퇴각시키고(`0x450f91` `0x41c700` = 장수 번호, `0x450f96` 0 이 아니면 건너뜀), 조조가 없으면 맵 위의 슬롯 0 을 퇴각시킨다(`0x450fbe`).
 * 공용 퇴장 `0x4438a5` 는 맵 위 유닛만 다룬다.
 */
export function turnLimitRetreatSlots(units: readonly UnitLike[]): number[] {
  const cao = units.filter((u) => isAllySide(u.slot) && u.personId === 0 && u.status !== UnitStatus.Empty);
  return (cao.length > 0 ? cao : units.filter((u) => u.slot === 0)).filter((u) => u.status === UnitStatus.OnMap).map((u) => u.slot);
}

export interface Rect {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * COND_UNIT_COUNT(0x44e93d)용: 맵 위(상태 2) 유닛 수. 진영 필터 0~3 = 그 진영, 4 = 아군+우군, 5 = 적+제3세력, 6 = 전부.
 * rect 를 주면 그 사각형 안(양 끝 포함)만 센다.
 */
export function countUnits(
  units: readonly (UnitLike & { x: number; y: number })[],
  factionFilter: number,
  rect?: Rect,
): number {
  const match = (f: number): boolean =>
    factionFilter <= 3
      ? f === factionFilter
      : factionFilter === 4
        ? f === Faction.Player || f === Faction.Ally
        : factionFilter === 5
          ? f === Faction.Enemy || f === Faction.Third
          : true;
  return units.filter((u) => {
    if (u.status !== UnitStatus.OnMap || !match(u.faction)) return false;
    if (!rect) return true;
    const [xa, xb] = rect.x1 <= rect.x2 ? [rect.x1, rect.x2] : [rect.x2, rect.x1];
    const [ya, yb] = rect.y1 <= rect.y2 ? [rect.y1, rect.y2] : [rect.y2, rect.y1];
    return u.x >= xa && u.x <= xb && u.y >= ya && u.y <= yb;
  }).length;
}
