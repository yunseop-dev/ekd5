// 빈 칸 지형 창(`0x45774d`) 내용·배치(순수). 평상시에 빈 칸을 왼쪽 단추로 누르면 뜨고(`0x4504f2`), 다음 클릭까지 멈춰 있다(`0x457c92`).
// 근거:
//  - 영상 S_01 154s: 커서 칸 오른쪽에 유닛 팝업과 같은 반투명 바탕 창(약 144×92) — 왼쪽 위 지형 그림 칸(48×48), 오른쪽 위 「평지」,
//    아래 줄 책략 속성 아이콘 4개(불·물·땅·바람). 못 쓰는 속성은 회색 [확인: 영상].
//  - 지형 창 `0x45774d` [확인: 디스어셈블]: 아이콘 = MARK.E5 16×16 0x1a2c0 + i·0x100(i = 0 불·1 물·2 땅·3 바람),
//    자리 (창 x + 0x10 + i·0x20, 창 y + 0x44). 먼저 넷 모두 `0x482320` 로 바꾼(회색) 그림을 찍고, 칸 지형이
//    0x42314e(불)·0x4231af(물)·0x423230(땅)·0x4231da(바람) 검사를 통과하면 원래 그림을 덮어 찍는다.
//    검사 함수의 지형 목록은 battle/tactics.ts terrainAllowsTarget 과 같다(효과 종류 0 불·1 물·2 땅·3 바람).
//  - 지형 그림: MAPATR.DLL(48×48 × 28)은 툴바 「지형 정보」 대화상자 이미지 목록(`0x46e6e2`)에서만 쓴다. 팝업 그림은 영상에서
//    커서 칸의 맵 그림과 같아 보여 맵 그림 칸을 잘라 쓴다 [추정: 0x457c1a 그리기 미추적].
import { TacticEffect, terrainAllowsTarget } from '../../battle/tactics.js';
import { TERRAIN_NAMES } from '../../data/battleMap.js';

/** 3×2 칸(`0x45791b` → `0x455bf7`). */
export const TERRAIN_POPUP_W = 144;
export const TERRAIN_POPUP_H = 96;
/** 지형 그림 칸(창 안 좌표). */
export const TERRAIN_PIC = { x: 8, y: 8, size: 48 } as const;

export type TacticElement = 'fire' | 'water' | 'earth' | 'wind';

export const TERRAIN_ICONS: readonly { element: TacticElement; effect: number; markOff: number }[] = [
  { element: 'fire', effect: TacticEffect.Fire, markOff: 0x1a2c0 },
  { element: 'water', effect: TacticEffect.Water, markOff: 0x1a3c0 },
  { element: 'earth', effect: TacticEffect.Earth, markOff: 0x1a4c0 },
  { element: 'wind', effect: TacticEffect.Wind, markOff: 0x1a5c0 },
];

/** 「이동 불가」 지형(표 `0x457c79`). */
const BLOCKED: ReadonlySet<number> = new Set([5, 6, 11, 12, 14, 15, 17, 25, 26, 27, 28, 29]);

export interface TerrainPopupContent {
  terrainId: number;
  name: string;
  /** 둘째 줄: 회복 지형(18~22, `0x437322`) 「회복있음」, 아무도 못 가는 지형(`0x457c1a`) 「이동 불가」. */
  note: string;
  icons: { element: TacticElement; markOff: number; allowed: boolean; x: number; y: number }[];
}

export function terrainPopupContent(terrainId: number): TerrainPopupContent {
  return {
    terrainId,
    name: TERRAIN_NAMES[terrainId] ?? '',
    note: terrainId >= 18 && terrainId <= 22 ? '회복있음' : BLOCKED.has(terrainId) ? '이동 불가' : '',
    icons: TERRAIN_ICONS.map((ic, i) => ({ element: ic.element, markOff: ic.markOff, allowed: terrainAllowsTarget(ic.effect, terrainId), x: 0x10 + i * 0x20, y: 0x44 })),
  };
}

/**
 * 창 자리(`0x45788e`~`0x457901`, 화면 px): 칸 단위로, 뷰의 6째 칸부터는 왼쪽(−3칸), 앞쪽은 오른쪽(+1칸). 세로도 6째 줄부터 한 칸 위로
 * (가로·세로 모두 뷰 너비의 절반 13/2 = 6 과 견준다). cell = 누른 칸의 화면 왼쪽 위.
 */
export function terrainPopupPosition(cell: { x: number; y: number }, view: { x: number; y: number }, cellPx = 48): { x: number; y: number } {
  const cx = Math.floor((cell.x - view.x) / cellPx);
  const cy = Math.floor((cell.y - view.y) / cellPx);
  return { x: cell.x + (cx >= 6 ? -3 : 1) * cellPx, y: cell.y - (cy >= 6 ? cellPx : 0) };
}

/** `0x482320` 회색 그림 근사: 밝기만 남기고 흐리게(밝기 × 0.6 + 70) [추정: 변환 함수 미해독]. */
export function greyIconRgba(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgba);
  for (let i = 0; i < out.length; i += 4) {
    if (out[i + 3] === 0) continue;
    const l = out[i]! * 0.3 + out[i + 1]! * 0.59 + out[i + 2]! * 0.11;
    const v = Math.round(Math.min(255, l * 0.6 + 70));
    out[i] = v;
    out[i + 1] = v;
    out[i + 2] = v;
  }
  return out;
}
