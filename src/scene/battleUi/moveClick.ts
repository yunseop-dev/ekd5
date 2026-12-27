// 이동할 칸 고르기 중 클릭 처리(D-B9, 순수).
// 근거 [확인: EKD5.EXE `0x43f886~0x43f90c`]: 클릭한 칸이 멈출 수 없는 칸이면 효과음(`0x4768a0(2,1)`) 뒤
//  - 칸에 유닛이 있고(`0x437a24` ≠ 0xff) 이동 비용 격자(0x4b92b0 +0x12c0) 칸 값이 0xff 가 아니면(도달은 함)
//    「다른 부대가 있으므로 이동할 수 없습니다.」(0x4987b8),
//  - 그 밖은 「이동 범위가 아닙니다.」(0x4987e4)
//  를 `0x431c4c(2, 문구)` 로 보이고 선택 루프(`0x43f781`)로 돌아간다 — 범위·선택은 그대로다. 취소는 오른쪽 클릭.
// 영상 S_01 386s: 범위 밖 빈 칸 클릭 → 범위 유지 + 양피지 띠 「이동 범위가 아닙니다.」(클릭 칸 바로 아래).
import type { MoveRangeResult } from '../../battle/move.js';
import { Ailment, type BattleUnit, isAllySide } from '../../battle/types.js';

export const MSG_OUT_OF_RANGE = '이동 범위가 아닙니다.';
export const MSG_OCCUPIED = '다른 부대가 있으므로 이동할 수 없습니다.';

/**
 * 누른 유닛을 조작할 수 없으면 그 이유(`0x43f648` 앞부분 `0x43f677`~`0x43f6ee` 의 판정 순서 그대로), 조작할 수 있으면 null.
 * 적 → 사람이 조작하지 않는 유닛 → 혼란(비트 8) → 행동 끝. 부동·금책은 막지 않는다(부동은 이동력만 0, 금책은 책략 단추에서 막힌다).
 */
export function unitRefuseMessage(u: Pick<BattleUnit, 'slot' | 'aiMode' | 'ailments' | 'actionDone'>): string | null {
  if (!isAllySide(u.slot)) return '적군 부대입니다.';
  if (u.aiMode !== 7) return '우군 부대입니다.';
  if (u.ailments & Ailment.Confusion) return '혼란 상태입니다.';
  if (u.actionDone) return '행동이 이미 끝났습니다.';
  return null;
}

const UNREACHED = 0xffff;

export type MoveClickOutcome = { kind: 'stay' } | { kind: 'move' } | { kind: 'reject'; message: string };

export function moveClickOutcome(
  range: Pick<MoveRangeResult, 'dist' | 'canStop'> | null,
  gridW: number,
  origin: { x: number; y: number },
  cell: { x: number; y: number },
  hasUnit: boolean,
): MoveClickOutcome {
  if (cell.x === origin.x && cell.y === origin.y) return { kind: 'stay' };
  if (range?.canStop(cell.x, cell.y)) return { kind: 'move' };
  const reached = !!range && (range.dist[cell.y * gridW + cell.x] ?? UNREACHED) !== UNREACHED;
  return { kind: 'reject', message: hasUnit && reached ? MSG_OCCUPIED : MSG_OUT_OF_RANGE };
}

/** 칠할 칸 = 이동 비용 격자에서 도달한 칸 전부(같은 편 유닛이 서 있어 멈출 수 없는 칸 포함 — 원작은 0x12c0 ≠ 0xff 칸을 칠한다). */
export function reachedCells(range: Pick<MoveRangeResult, 'dist'>, gridW: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < range.dist.length; i++) if (range.dist[i] !== UNREACHED) out.push({ x: i % gridW, y: Math.floor(i / gridW) });
  return out;
}

/** 거절 띠 자리(화면 좌표): 띠 가운데 x = 칸 가운데, 위 끝 = 칸 위 + 40(영상 386s: 칸 아래 끝 바로 위로 조금 겹침) [근사: 1장면]. */
export function rejectStripAnchor(cellStage: { x: number; y: number }, cellPx = 48): { x: number; y: number } {
  return { x: cellStage.x + cellPx / 2, y: cellStage.y + 40 };
}
