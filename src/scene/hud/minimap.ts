// 「전장 지도」(축소 전장도) 창의 순수 계산. 그림은 minimapView.ts.
// 근거: SMLMAP.E5[k] = (w·6)×(h·6) 8bpp, 배경(48 px/칸)의 1/8 [확인: map 노트 0.1, `0x44ca5d` 가 (크기−1)·6/48 계산].
// 영상(252s~): 첫 「아군 차례」 배너 뒤 맵 오른쪽 위에 제목 「전장 지도」·닫기 단추가 있는 작은 자식 창으로 뜬다. 안에 축소 지형 +
// 놓인 성문·얼음벽은 비치지 않는다: 바탕 버퍼(`0x4b9bf0`)는 전투 시작 때 SMLMAP.E5 로 한 번 채울 뿐이고(`0x44cc3a`), 성문 그리기
// (`0x458120`·`0x4587a1`)는 큰 맵 버퍼(`0x4b8c20`)만 고친다.
// 유닛 점(파랑 = 적군, 빨강 = 아군, 주황 = 우군) + 흰 사각형(지금 보이는 맵 영역) [확인: 영상 267s·711s·769s].
import { BATTLE_VIEW_H, BATTLE_VIEW_W, CELL_PX } from '../battleView.js';
import { Faction, NO_PERSON, UnitStatus, type BattleUnit } from '../../battle/types.js';

/** 축소 비율(배경 px → 축소 px). */
export const MINIMAP_SCALE = 8;
/** 칸 하나의 축소 크기(48/8). */
export const MINIMAP_CELL = CELL_PX / MINIMAP_SCALE;
export const MINIMAP_TITLE_H = 16;

export const MINIMAP_COLORS = {
  player: 0xe01800,
  ally: 0xff8a00,
  enemy: 0x0010e0,
} as const;

export function minimapSize(gridW: number, gridH: number): { w: number; h: number } {
  return { w: gridW * MINIMAP_CELL, h: gridH * MINIMAP_CELL };
}

/**
 * 지금 보이는 맵 영역(축소 좌표). 원작 `0x44c7ab`~`0x44c851`: 왼쪽 위 = 스크롤 × 6 / 48(idiv, 버림), 오른쪽·아래(포함) = 왼쪽 위 +
 * 뷰 너비·높이 × 6 / 48 − 1 — 곧 w·h 는 뷰 640×400 의 1/8 인 80×50(오른쪽 끝 = x + w − 1).
 */
export function minimapViewport(scroll: { x: number; y: number }): { x: number; y: number; w: number; h: number } {
  return { x: Math.floor(scroll.x / MINIMAP_SCALE), y: Math.floor(scroll.y / MINIMAP_SCALE), w: BATTLE_VIEW_W / MINIMAP_SCALE, h: BATTLE_VIEW_H / MINIMAP_SCALE };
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

/** 유닛 점 크기: 칸 왼쪽 위에서 (칸 + 1) × 6 − 2 까지(끝 포함, `0x44c67b`~`0x44c700`) — 5 px, 칸 사이 1 px 이 빈다. */
export const MINIMAP_DOT = MINIMAP_CELL - 1;

/** 맵 위 유닛마다 점 하나. */
export function minimapDots(units: readonly Pick<BattleUnit, 'x' | 'y' | 'faction' | 'status' | 'personId'>[]): MinimapDot[] {
  const out: MinimapDot[] = [];
  for (const u of units) {
    if (u.status !== UnitStatus.OnMap || u.personId === NO_PERSON) continue;
    out.push({ x: u.x * MINIMAP_CELL, y: u.y * MINIMAP_CELL, size: MINIMAP_DOT, color: dotColor(u.faction) });
  }
  return out;
}

/** 맵 뷰가 클라이언트 위쪽에서 떨어진 거리(툴바 + 띠, 뷰 +0x40 = 0x38 — `0x44f324` 의 초기화 인자). */
const VIEW_TOP_IN_CLIENT = 0x38;

/**
 * 처음 뜨는 자리(전투 시작 `0x4510e1` → `0x44c9cf`): ClientToScreen(본 창, (뷰 너비 +0x14, 0)) 을 왼쪽 위로 하고, 창 오른쪽 끝이
 * 작업 영역(SPI_GETWORKAREA) 오른쪽을 넘으면 그만큼 왼쪽으로 당긴 뒤 MoveWindow 한다 — 곧 클라이언트(툴바 포함) 맨 위, 화면
 * 오른쪽 끝에 붙는다. 이 판은 캔버스(640) 가 화면이므로 캔버스 오른쪽 끝·클라이언트 맨 위. 창 테두리 3 px 포함.
 */
export function minimapDefaultPos(gridW: number, gridH: number, viewX: number, viewY: number): { x: number; y: number } {
  const { w } = minimapSize(gridW, gridH);
  return { x: viewX + BATTLE_VIEW_W - (w + 6), y: Math.max(0, viewY - VIEW_TOP_IN_CLIENT) };
}
