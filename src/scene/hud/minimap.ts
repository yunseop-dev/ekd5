// 「전장 지도」(축소 전장도) 창의 순수 계산. 그림은 minimapView.ts.
// 근거: SMLMAP.E5[k] = (w·6)×(h·6) 8bpp, 배경(48 px/칸)의 1/8 [확인: map 노트 0.1, `0x44ca5d` 가 (크기−1)·6/48 계산].
// 영상(252s~): 첫 「아군 차례」 배너 뒤 맵 오른쪽 위에 제목 「전장 지도」·닫기 단추가 있는 작은 자식 창으로 뜬다. 안에 축소 지형 +
// 유닛 점(파랑 = 적군, 빨강 = 아군, 주황 = 우군) + 흰 사각형(지금 보이는 맵 영역) [확인: 영상 267s·711s·769s].
import { BATTLE_VIEW_H, BATTLE_VIEW_W, CELL_PX, clampScroll } from '../battleView.js';
import { Faction, NO_PERSON, UnitStatus, type BattleUnit } from '../../battle/types.js';

/** 축소 비율(배경 px → 축소 px). */
export const MINIMAP_SCALE = 8;
/** 칸 하나의 축소 크기(48/8). */
export const MINIMAP_CELL = CELL_PX / MINIMAP_SCALE;
export const MINIMAP_TITLE_H = 16;

/** 전투 중 저장에 담는 「전장 지도」 창 상태(열림·창 왼쪽 위 자리). */
export interface MinimapSavedState {
  open: boolean;
  pos: { x: number; y: number } | null;
}

export const MINIMAP_COLORS = {
  player: 0xe01800,
  ally: 0xff8a00,
  enemy: 0x0010e0,
} as const;

export function minimapSize(gridW: number, gridH: number): { w: number; h: number } {
  return { w: gridW * MINIMAP_CELL, h: gridH * MINIMAP_CELL };
}

/** 지금 보이는 맵 영역(축소 좌표). */
export function minimapViewport(scroll: { x: number; y: number }): { x: number; y: number; w: number; h: number } {
  return { x: Math.round(scroll.x / MINIMAP_SCALE), y: Math.round(scroll.y / MINIMAP_SCALE), w: BATTLE_VIEW_W / MINIMAP_SCALE, h: BATTLE_VIEW_H / MINIMAP_SCALE };
}

export interface MinimapDot {
  x: number;
  y: number;
  size: number;
  color: number;
}

export function dotColor(faction: BattleUnit['faction']): number {
  return faction === Faction.Player ? MINIMAP_COLORS.player : faction === Faction.Ally ? MINIMAP_COLORS.ally : MINIMAP_COLORS.enemy;
}

/** 맵 위 유닛마다 칸 크기 점 하나. */
export function minimapDots(units: readonly Pick<BattleUnit, 'x' | 'y' | 'faction' | 'status' | 'personId'>[]): MinimapDot[] {
  const out: MinimapDot[] = [];
  for (const u of units) {
    if (u.status !== UnitStatus.OnMap || u.personId === NO_PERSON) continue;
    out.push({ x: u.x * MINIMAP_CELL, y: u.y * MINIMAP_CELL, size: MINIMAP_CELL, color: dotColor(u.faction) });
  }
  return out;
}

/** 축소 지도 안 (mx, my) 를 누르면 그 자리가 맵 뷰 가운데 오도록 스크롤(맵 밖으로는 안 나감). */
export function scrollForMinimapClick(mx: number, my: number, gridW: number, gridH: number): { x: number; y: number } {
  return clampScroll(mx * MINIMAP_SCALE - BATTLE_VIEW_W / 2, my * MINIMAP_SCALE - BATTLE_VIEW_H / 2, gridW, gridH);
}

/** 처음 뜨는 자리: 맵 뷰 오른쪽 위(영상 252s 「맵 오른쪽 위」), 창 테두리 3 px 포함. */
export function minimapDefaultPos(gridW: number, gridH: number, viewX: number, viewY: number): { x: number; y: number } {
  const { w } = minimapSize(gridW, gridH);
  return { x: viewX + BATTLE_VIEW_W - (w + 6) - 4, y: viewY + 4 };
}
