// 플레이어 대상 고르기 공용 루틴(`0x45731d`, 루프 `0x4574f2`~`0x457682`). 근거: EKD5.EXE 디스어셈블.
// 호출부와 모드(셋째 인자):
//   1 = 공격(`0x43fbea` → `0x43fc1e`, 사정 = AttackRange `0x441a1f`)
//   2 = 적 책략 / 3 = 아군 책략(피해 `0x4257d6`·회복 `0x425e25` 등, 사정 = 책략 HITAREA)
//   4 = 도구(`0x41f22f` 등 6곳 `0x41f259`~`0x41fa86`, 사정 = 문맥 +0x18 = 1 `0x4201e3` → 주변 8칸)
// `0x457382`~`0x45739e`: 모드 3·4 이면 [ebp-4] = 1(아군 고르기), 1·2 면 0(적 고르기). 문구·후보 조건은 이 값 하나로만 갈린다.
// 아군 고르기면 후보 표시 `0x438726` 이 플래그 비트 0 으로 `0x439ba4` 를 불러 자기 칸도 표시 격자·후보에 넣는다.
import { type BattleUnit, isAllySide } from './types.js';

export const MSG_PICK_NO_ALLY_IN_RANGE = '범위내에 아군 부대가 없습니다.'; // 0x498b54
export const MSG_PICK_NO_ENEMY_IN_RANGE = '범위내에 적군 부대가 없습니다.'; // 0x498b74
export const MSG_PICK_TARGET_IS_ENEMY = '적군 부대입니다.'; // 0x498b94
export const MSG_PICK_TARGET_IS_ALLY = '아군 부대는 공격할 수 없습니다.'; // 0x498ba8
export const MSG_PICK_OUT_OF_RANGE = '범위내가 아닙니다.'; // 0x498bc8

/** `0x45731d` 의 모드 인자. */
export const PickMode = { Attack: 1, EnemyTactic: 2, AllyTactic: 3, Item: 4 } as const;
export type PickMode = (typeof PickMode)[keyof typeof PickMode];

/** 모드 3·4 는 아군을 고른다(`0x45738b`~`0x45739e`). */
export function pickModeTargetsAllies(mode: PickMode): boolean {
  return mode === PickMode.AllyTactic || mode === PickMode.Item;
}

/**
 * 후보가 하나도 없으면(`0x438726` 결과 0xff, `0x457416`) 0xff 를 돌려주는데, 그 검사(`0x45745f`)는 범위 표시(`0x45743a` → `0x4559bc`)와
 * 다시 그리기(`0x457442` → `0x455af3`) **뒤**에 있다. 즉 원작은 범위를 그린 채 문구(`0x457461`~`0x457487`)를 띄우고, 끝에서 범위를
 * 지운다(`0x457698` `0x4559bc(…, 0xff, 0)`). 그리는 순서는 pixiRenderer.ts showTargetPickMessage 가 맡는다.
 * 후보 = 사정 범위 안 유닛 가운데 HP > 0 이고 편(`0x406a90`)이 모드에 맞는 것. 후보가 있으면 null.
 */
export function noPickCandidateMessage(allies: boolean, picker: BattleUnit, unitsInRange: readonly BattleUnit[]): string | null {
  const any = unitsInRange.some((u) => u.hp > 0 && (isAllySide(u.slot) === isAllySide(picker.slot)) === allies);
  if (any) return null;
  return allies ? MSG_PICK_NO_ALLY_IN_RANGE : MSG_PICK_NO_ENEMY_IN_RANGE;
}

/**
 * 고르기 표시 격자 = 사정 패턴 칸 + (아군 고르기면) 자기 칸. `0x45731d` 는 `0x4573eb`~`0x457411` 에서
 * Range_EnumPattern(`0x438726`)의 셋째 인자(플래그)를 [ebp-4](아군 고르기) 로 넘기고, `0x43878c`~`0x4387b8` 은
 * 플래그 비트 0 이면 패턴과 상관없이 먼저 자기 칸(`0x439ba4`, 좌표 = 유닛 +0/+1)을 넣는다. 그래서 회복 책략(모드 3)·
 * 도구(모드 4)는 자기 자신에게도 쓸 수 있다. patternCells 는 attackCells() 결과(자기 칸 없음)를 받는다.
 */
export function pickCellsWithSelf(
  allies: boolean,
  picker: { x: number; y: number },
  patternCells: readonly { x: number; y: number }[],
): { x: number; y: number }[] {
  if (!allies) return patternCells.slice();
  const rest = patternCells.filter((c) => c.x !== picker.x || c.y !== picker.y);
  return [{ x: picker.x, y: picker.y }, ...rest];
}

export type TargetPick = { kind: 'ok' } | { kind: 'ignore' } | { kind: 'reject'; message: string };

/**
 * 고르기 루프에서 클릭 한 번의 결과:
 * - 표시 격자 밖 → SE02 + 「범위내가 아닙니다.」, 계속 고른다(`0x457665`).
 * - 표시 칸이지만 유닛이 없음 → 아무 일 없이 계속 고른다(`0x457599` → `0x457663`).
 * - 유닛의 편이 모드와 다름 → SE02 + 「적군 부대입니다.」(아군 고르기) / 「아군 부대는 공격할 수 없습니다.」(적 고르기), 계속 고른다.
 * - 그 밖 → 그 유닛으로 확정.
 * 오른쪽 클릭은 0xff(취소)로 끝난다 — 어디로 돌아가는지는 호출부 몫(공격 → 행동 메뉴, 책략 → 책략 창, 도구 → 도구 창).
 */
export function pickTargetCell(allies: boolean, picker: BattleUnit, target: BattleUnit | null, inRange: boolean): TargetPick {
  if (!inRange) return { kind: 'reject', message: MSG_PICK_OUT_OF_RANGE };
  if (!target) return { kind: 'ignore' };
  const sameSide = isAllySide(picker.slot) === isAllySide(target.slot);
  if (allies) return sameSide ? { kind: 'ok' } : { kind: 'reject', message: MSG_PICK_TARGET_IS_ENEMY };
  return sameSide ? { kind: 'reject', message: MSG_PICK_TARGET_IS_ALLY } : { kind: 'ok' };
}
