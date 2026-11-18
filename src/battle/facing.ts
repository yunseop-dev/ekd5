// 유닛 방향과 방향별 그림(Pixi·EEX 의존 없음). 전투의 모든 방향 계산·프레임 고르기는 여기 표 하나를 쓴다.
//
// 방향 값은 원작 어디서나 하나다: 0 위, 1 오른쪽, 2 아래, 3 왼쪽(유닛 +0xf).
//  - 배치 op 0x46/0x47/0x4b·재등장 0x55 의 태그 43: `0x44bca7`(0→0x20, 1→0x08, 2→0x40, 3→0x10) 로 플래그에 넣고
//    `0x4448a1` 이 `0x44bc68`(0x20→0, 0x08→1, 0x40→2, 0x10→3) 로 되돌려 +0xf 에 쓴다 → **변환 없음(항등)**.
//  - 0x4f UNIT_FACE 의 방향, 전투 중 0x32 PERSON_MOVE 의 마지막 방향: `0x4069f0` 로 그대로 +0xf.
//  - 두 유닛 사이 방향 `0x43737a`, 한 칸 이동 `0x444170` 도 같은 값.
//
// 그림(EKD5.EXE 와 UNIT_*.E5 를 PNG 로 풀어 눈으로 확인 — ekd5-out/battle-re/facing/):
//  - 옆모습 그림은 세 파일 모두 **왼쪽**을 본다. 오른쪽(1)을 볼 때만 좌우 반전(`0x421403` = 줄마다 뒤집기).
//  - UNIT_MOV(48×48 × 11): 0·1 아래 걷기, 2·3 위 걷기, 4·5 옆 걷기, 6 아래·7 위·8 옆 정지, 9·10 기진.
//    방향 → 쌍 표 `0x4406d2`: 위 → 1(2·3), 오른쪽 → 2, 아래 → 0(0·1), 왼쪽 → 2. 맵 위 유닛 캐시는 방향이 1 이 될 때
//    `0x441e95` 가 프레임 4·5(+0x2400, 0x1200B)와 **8(+0x4800, 0x900B)** 을 함께 뒤집는다.
//  - UNIT_SPC(48×48 × 5): 0 아래·1 위·2 옆(막기), 3 맞음, 4 만세. 0x50 연출 2 표 `0x45b141`.
//  - UNIT_ATK(64×64 × 12): 0~3 아래, 4~7 위, 8~11 옆. 0x50 연출 5·6·7 표 `0x45b151`/`0x45b161`/`0x45b171`,
//    공격 연출 `0x403eef` 표 `0x4040d5` 모두 같은 배치(오른쪽 = 8~11 을 4장 각각 반전).
import type { Direction } from './types.js';

export const DIR_UP = 0;
export const DIR_RIGHT = 1;
export const DIR_DOWN = 2;
export const DIR_LEFT = 3;

/** 그림 한 장: 프레임 번호 + 좌우 반전. */
export interface FacingFrame {
  frame: number;
  flip: boolean;
}

/** 옆모습을 반전하는가: 원작 옆모습은 왼쪽을 보므로 오른쪽(1)일 때만. */
export function sideFlip(dir: Direction): boolean {
  return dir === DIR_RIGHT;
}

/** UNIT_MOV 프레임 쌍(`0x440685` 표 `0x4406d2`): 위 1, 오른쪽 2, 아래 0, 왼쪽 2. */
export function movPair(dir: Direction): 0 | 1 | 2 {
  return dir === DIR_UP ? 1 : dir === DIR_DOWN ? 0 : 2;
}

/** UNIT_MOV 걷기/대기 프레임: 쌍·2 + alt&1. 옆(쌍 2)만 오른쪽에서 반전. */
export function movWalkFrame(dir: Direction, alt: number): FacingFrame {
  const pair = movPair(dir);
  return { frame: pair * 2 + (alt & 1), flip: pair === 2 && sideFlip(dir) };
}

/** UNIT_MOV 행동/이동 끝 정지 자세: 6 + 쌍. 옆 정지(8)도 오른쪽에서 반전(`0x441e95` 가 +0x4800 을 뒤집는다). */
export function movDoneFrame(dir: Direction): FacingFrame {
  const pair = movPair(dir);
  return { frame: 6 + pair, flip: pair === 2 && sideFlip(dir) };
}

/** UNIT_SPC 방향 그림(막기, 0x50 연출 2 표 `0x45b141`): 위 1, 오른쪽 2 반전, 아래 0, 왼쪽 2. */
export function spcFacingFrame(dir: Direction): FacingFrame {
  if (dir === DIR_UP) return { frame: 1, flip: false };
  if (dir === DIR_DOWN) return { frame: 0, flip: false };
  return { frame: 2, flip: sideFlip(dir) };
}

/** UNIT_ATK 방향 묶음 i 번째(0~3) 장: 아래 0~3, 위 4~7, 옆 8~11(오른쪽은 반전). */
export function atkFrame(dir: Direction, i: number): FacingFrame {
  const base = dir === DIR_UP ? 4 : dir === DIR_DOWN ? 0 : 8;
  return { frame: base + (i & 3), flip: base === 8 && sideFlip(dir) };
}

/**
 * A 가 B 를 바라보는 방향(`0x43737a`, 4방향 모드). 세로 거리가 가로 거리보다 **클 때만** 위/아래, 같거나 작으면
 * 왼쪽/오른쪽(가로 우선). 같은 칸이면 null(원작은 현재 방향을 그대로 돌려준다).
 */
export function facingToward(ax: number, ay: number, bx: number, by: number): Direction | null {
  const dx = bx - ax;
  const dy = by - ay;
  if (dx === 0 && dy === 0) return null;
  if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? DIR_UP : DIR_DOWN;
  return dx > 0 ? DIR_RIGHT : DIR_LEFT;
}

/** 반대 방향(`0x459408` 의 "등 돌리기" 표 `0x45975f`: 위↔아래, 오른쪽↔왼쪽). */
export function oppositeDir(d: Direction): Direction {
  return ((d + 2) & 3) as Direction;
}
