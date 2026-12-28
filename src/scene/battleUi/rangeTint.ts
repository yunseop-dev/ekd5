// 전투 맵 범위 칸 그림(D-B6). 원작은 반투명 칠이 아니라 48×48 **체크 무늬**(한 칸 건너 한 점)로 팔레트 색 하나를 찍는다.
// 근거 [확인: EKD5.EXE 디스어셈블]:
//  - 칸 그리기 `0x454390~0x4543ed`: 범위 모드(뷰 +0x64 또는 +0x68)이고 이동 범위 버퍼(0x4b92b0 +0x12c0) 칸 값이 0xff 가 아니면
//    `0x453d9d(x, y, 색)` — 색 = 뷰 +0x64 ≠ 0 이면 0x3c, 아니면 0x5a.
//  - `0x453d9d`: 48×48 버퍼에 (x%2 == y%2) 인 점만 색, 나머지 0(투명)으로 채워 찍는다.
//  - 범위 모드가 아닐 때 공격 범위 버퍼(0x4b9c20) 칸은 `0x453d9d(…, 0x28)` 빨간 체크(0x45448b),
//    범위 모드일 때는 같은 칸에 MARK.E5 0xcc0(48×48 빨간 체크 테두리, 색 0x28·0x2b)을 찍는다(0x45440f).
//  - 전투 팔레트(PMPALET[0] + SPALET[k])에서 0x3c = #0000c0(파랑), 0x5a = #00a000(초록), 0x28 = #f00000 — 전투마다 같다.
//    파랑 체크가 흙색 지형과 섞여 영상에서 「보라·남색」으로 보이고(S_01 164s), AI 차례 범위는 초록(S_00 757s).
import { effectAreaCells } from '../../battle/attackRange.js';
import type { RGB } from '../../data/gfx.js';

/** 팔레트 번호. */
export const RANGE_COLOR = {
  /** 아군 차례에 보는 이동 범위(뷰 +0x64 켜짐). */
  playerMove: 0x3c,
  /** AI 차례 이동 범위. */
  aiMove: 0x5a,
  /** 공격·책략·도구 대상 범위. */
  attack: 0x28,
} as const;

/** MARK.E5 안 48×48 빨간 체크 테두리(공격 닿는 칸 표시, 범위 모드). */
export const MARK_ATTACK_FRAME_OFF = 0xcc0;

/** MARK.E5 안 48×48 초록 체크 테두리(대상 고르기 중 커서 칸 둘레의 효과 범위, `0x454594`). */
export const MARK_AREA_FRAME_OFF = 0x15c0;

/**
 * 대상을 고르는 동안(공격·적 책략·아군 책략, `0x457491`~`0x4574ef` 가 뷰 +0x61 에 효과 범위 번호를 쓴다) 커서 칸 말고 함께 표시되는 칸
 * (`0x453ead`): 1 = 십자, 2 = 3×3, 3 = 반경 2 마름모. 그 밖(0·4·5·6)은 커서 칸만 — 직선형·반경 3 은 원작도 보여 주지 않는다.
 */
export function cursorAreaCells(pattern: number, x: number, y: number, w: number, h: number): { x: number; y: number }[] {
  if (pattern < 1 || pattern > 3) return [];
  return effectAreaCells(pattern, x, y, w, h).filter((c) => c.x !== x || c.y !== y);
}

export type RangeKind = 'move' | 'aiMove' | 'attack' | 'tactic';

export function rangeColorIndex(kind: RangeKind): number {
  if (kind === 'move') return RANGE_COLOR.playerMove;
  if (kind === 'aiMove') return RANGE_COLOR.aiMove;
  return RANGE_COLOR.attack;
}

/** `0x453d9d` 체크 무늬: (x%2 == y%2) 인 점만 color, 나머지 투명. */
export function checkerRgba(color: RGB, size = 48): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      if (x % 2 !== y % 2) continue;
      const o = (y * size + x) * 4;
      out[o] = color[0];
      out[o + 1] = color[1];
      out[o + 2] = color[2];
      out[o + 3] = 255;
    }
  return out;
}
