// 유닛 방향 계산(Pixi·EEX 의존 없음). 근거: EKD5.EXE `0x43737a`(두 유닛 사이 방향), `0x459408`(op 0x4f 핸들러 본체).
import type { Direction } from './types.js';

/**
 * A 가 B 를 바라보는 방향(`0x43737a`, 4방향 모드). 세로 거리가 가로 거리보다 **클 때만** 위/아래, 같거나 작으면
 * 왼쪽/오른쪽(가로 우선). 같은 칸이면 null(원작은 현재 방향을 그대로 돌려준다).
 */
export function facingToward(ax: number, ay: number, bx: number, by: number): Direction | null {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return null;
  if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? 0 : 2;
  return dx > 0 ? 1 : 3;
}

/** 반대 방향(`0x459408` 의 "등 돌리기" 표: 위↔아래, 오른쪽↔왼쪽). */
export function oppositeDir(d: Direction): Direction {
  return ((d + 2) & 3) as Direction;
}
