// 전투 화면(PixiRenderer 전투 부분)이 쓰는 순수 계산: 화면 좌표·스크롤·스프라이트 프레임·배너 문구·팔레트.
// Pixi 의존 없음(테스트 가능). 근거: ekd5-battle-notes-map.md 0.1(화면)·0.6/3.1(배너·턴 표시)·0.8/4(스프라이트).
import { type BattleUnit, type Direction, UnitStatus } from '../battle/types.js';
import type { RGB } from '../data/gfx.js';
import { type FacingFrame, movDoneFrame, movPair, movWalkFrame } from '../battle/facing.js';

/** 맵 뷰 왼쪽 위 (0, 56). `0x44f660` 의 640×400 blit 는 창을 줄이기 전 전투 타이틀 돌 문양이다. */
export const BATTLE_VIEW_X = 0;
export const BATTLE_VIEW_Y = 56;
/**
 * 맵 창 624×384(13×8칸). 전투를 시작할 때 뷰를 (0, 0x38, 0x270, 0x180) 으로 정하고(`0x44f311`~`0x44f324` → `0x453a95`) 본 창을 그
 * 크기로 줄인다(`0x47ddbf` → `0x47dce7`: 폭 0x270, 높이 툴바 + 0x180). 마을(640×440)보다 16px 좁다 [확인: 양평관·검각·정군산 영상 실측].
 */
export const BATTLE_VIEW_W = 624;
export const BATTLE_VIEW_H = 384;
/** 전투 중 본 창 클라이언트(툴바·띠 56 포함) — 큰 글자(턴 배너·작전 종료·승리조건)는 맵이 아니라 이 사각형 기준이다(GetClientRect). */
export const BATTLE_CLIENT_W = BATTLE_VIEW_X + BATTLE_VIEW_W;
export const BATTLE_CLIENT_H = BATTLE_VIEW_Y + BATTLE_VIEW_H;
/** 칸 한 변(px). HM 타일·UNIT_MOV 프레임 모두 48×48. */
export const CELL_PX = 48;

/** UNIT_MOV 프레임 번호 0~10 + 좌우 반전(battle/facing.ts 표). */
export type SpriteFrame = FacingFrame;

/** 런타임 방향 → 프레임 쌍(battle/facing.ts movPair, `0x4406d2`). */
export const dirPair = movPair;

/**
 * 맵 위 유닛의 현재 프레임(`0x4406e4`):
 * - 기진(HP < 최대 HP/5) → 9
 * - 행동 끝/이동 끝 → 6 + 쌍(정지 자세). 오른쪽이면 8 도 반전(`0x441e95` 가 캐시의 4·5 와 8 을 함께 뒤집는다).
 * - 그 밖 → 쌍·2 + (전투 틱 & 1) 대기 애니메이션
 */
export function unitStillFrame(u: Pick<BattleUnit, 'dir' | 'hp' | 'maxHp' | 'actionDone' | 'moveDone'>, tick: number): SpriteFrame {
  if (u.maxHp > 0 && u.hp * 5 < u.maxHp) return { frame: 9, flip: false };
  if (u.actionDone || u.moveDone) return movDoneFrame(u.dir);
  return movWalkFrame(u.dir, tick);
}

/** 걷기 애니메이션 프레임: 쌍·2 + 그 칸의 앞 절반 0·뒤 절반 1(`0x444687`~`0x44469f`). */
export function unitWalkFrame(dir: Direction, step: number): SpriteFrame {
  return movWalkFrame(dir, step);
}

/** 한 칸 이동 방향(이웃 칸 기준). 같은 칸이면 null. */
export function stepDirection(fx: number, fy: number, tx: number, ty: number): Direction | null {
  if (tx > fx) return 1;
  if (tx < fx) return 3;
  if (ty > fy) return 2;
  if (ty < fy) return 0;
  return null;
}

/** 뷰에 통째로 들어가는 칸 수(`0x45701f`: 뷰 너비·높이 / 48 = 13 × 8). 뷰가 624×384 라 나머지가 없다. */
export const VIEW_CELLS_W = Math.floor(BATTLE_VIEW_W / CELL_PX);
export const VIEW_CELLS_H = Math.floor(BATTLE_VIEW_H / CELL_PX);

/**
 * 스크롤 값(px)을 맵 안으로 묶는다. 맵이 뷰보다 작으면 0. 상한은 원작 화면 맞춤(`0x45701f`)과 같이 왼쪽 위 칸 ≤ (W − 13, H − 8)
 * — 끝까지 밀면 오른쪽·아래에 16 px 빈 여백이 보인다.
 */
export function clampScroll(x: number, y: number, gridW: number, gridH: number): { x: number; y: number } {
  const maxX = Math.max(0, (gridW - VIEW_CELLS_W) * CELL_PX);
  const maxY = Math.max(0, (gridH - VIEW_CELLS_H) * CELL_PX);
  return { x: Math.round(Math.min(Math.max(0, x), maxX)), y: Math.round(Math.min(Math.max(0, y), maxY)) };
}

/**
 * 칸 (cx, cy)를 화면 가운데로(`0x45701f`): 왼쪽 위 칸 = (cx − 6, cy − 4)(0 아래로는 안 내려감, `0x482020`), 그 칸 + 13 / + 8 이
 * 맵을 넘으면 W − 13 / H − 8. 스크롤은 칸 단위(× 48)다.
 */
export function scrollToCenter(cx: number, cy: number, gridW: number, gridH: number): { x: number; y: number } {
  const left = Math.max(0, Math.min(Math.max(0, cx - (VIEW_CELLS_W >> 1)), gridW - VIEW_CELLS_W));
  const top = Math.max(0, Math.min(Math.max(0, cy - (VIEW_CELLS_H >> 1)), gridH - VIEW_CELLS_H));
  return { x: left * CELL_PX, y: top * CELL_PX };
}

/**
 * 아군 차례 시작 때 화면을 맞출 칸(`0x44e3e2(…, 1)`): 슬롯 0~14 → 15~34 → 35~114 순으로 맵 위(상태 2) 첫 유닛의 칸.
 * 하나도 없으면 (0, 0)(지역 변수 초기값). 호출부 `0x450130` 이 이 칸을 `0x45701f` 로 화면 가운데에 둔다.
 */
export function phaseStartFocusCell(units: readonly Pick<BattleUnit, 'slot' | 'x' | 'y' | 'status'>[]): { x: number; y: number } {
  for (const [lo, hi] of [
    [0, 15],
    [15, 35],
    [35, 115],
  ] as const) {
    const u = units.find((v) => v.slot >= lo && v.slot < hi && v.status === UnitStatus.OnMap);
    if (u) return { x: u.x, y: u.y };
  }
  return { x: 0, y: 0 };
}

type Point = { x: number; y: number };

/** 화면을 옮길 때의 한 걸음(`0x456ccf`): 축마다 min(4, 남은 칸/4 + 1)칸. 멀수록 크게, 가까워지면 한 칸씩 간다. 스크롤 값은 px(칸 × 48). */
export function scrollStepToward(from: Point, to: Point): Point {
  const axis = (a: number, b: number): number => {
    const left = Math.round((b - a) / CELL_PX);
    if (left === 0) return b; // 칸에 맞지 않는 옛 저장의 스크롤 값
    return a + Math.sign(left) * Math.min(4, (Math.abs(left) >> 2) + 1, Math.abs(left)) * CELL_PX;
  };
  return { x: axis(from.x, to.x), y: axis(from.y, to.y) };
}

/** 칸이 보이도록 가장 적게 옮긴 스크롤(`0x456ef0`·`0x457103` 의 뒷부분). 이미 보이면 그대로. */
export function scrollToInclude(cell: Point, scroll: Point): Point {
  const axis = (c: number, s: number, n: number): number => {
    const top = Math.floor(s / CELL_PX);
    return (c < top ? c : c >= top + n ? c - n + 1 : top) * CELL_PX;
  };
  return { x: axis(cell.x, scroll.x, VIEW_CELLS_W), y: axis(cell.y, scroll.y, VIEW_CELLS_H) };
}

/** 걷는 유닛을 따라가는 스크롤(`0x444170`): 옮겨 갈 칸이 화면 가장자리 칸에 닿고 그쪽에 맵이 더 있으면 한 칸 민다. cell = 떠나는 칸. */
export function walkFollowScroll(dir: Direction, cell: Point, scroll: Point, gridW: number, gridH: number): Point {
  const left = Math.floor(scroll.x / CELL_PX);
  const top = Math.floor(scroll.y / CELL_PX);
  const right = left + VIEW_CELLS_W;
  const bottom = top + VIEW_CELLS_H;
  if (dir === 0 && cell.y - 1 <= top && top > 0) return { x: scroll.x, y: (top - 1) * CELL_PX };
  if (dir === 2 && cell.y + 1 >= bottom && bottom < gridH) return { x: scroll.x, y: (top + 1) * CELL_PX };
  if (dir === 1 && cell.x + 1 >= right && right < gridW) return { x: (left + 1) * CELL_PX, y: scroll.y };
  if (dir === 3 && cell.x - 1 <= left && left > 0) return { x: (left - 1) * CELL_PX, y: scroll.y };
  return scroll;
}

/** 칸이 뷰 안에 (margin 칸 여유를 두고) 보이는가. */
export function cellVisible(cx: number, cy: number, scroll: { x: number; y: number }, margin = 0): boolean {
  const px = cx * CELL_PX - scroll.x;
  const py = cy * CELL_PX - scroll.y;
  const m = margin * CELL_PX;
  return px >= m && py >= m && px + CELL_PX <= BATTLE_VIEW_W - m && py + CELL_PX <= BATTLE_VIEW_H - m;
}

/** 가장자리 스크롤 한 걸음의 간격(`0x456b32` 2틱). */
export const EDGE_SCROLL_STEP_MS = 100;
/** 왼쪽 단추를 누르고 있으면 한 걸음에 옮기는 칸 수(`0x4569f9`). */
export const EDGE_SCROLL_FAST_CELLS = 8;

/**
 * 가장자리 스크롤 방향(`0x4566e9`): 커서가 맵 뷰 네 변의 안쪽 한 칸(48 px)에 있고 그쪽으로 더 옮길 자리가 있으면 −1/1.
 * 한 걸음은 한 칸(edgeScrollStep)이고, 방향이 있는 동안에는 왼쪽 단추가 칸을 고르지 않는다(뷰의 `[0x4be9ac]`, `0x45041c`·`0x456262`).
 */
export function edgeScrollDir(p: { x: number; y: number }, scroll: { x: number; y: number }, gridW: number, gridH: number): { dx: number; dy: number } {
  const x = p.x - BATTLE_VIEW_X;
  const y = p.y - BATTLE_VIEW_Y;
  if (x < 0 || y < 0 || x >= BATTLE_VIEW_W || y >= BATTLE_VIEW_H) return { dx: 0, dy: 0 };
  const dx = x >= BATTLE_VIEW_W - CELL_PX && scroll.x < gridW * CELL_PX - BATTLE_VIEW_W ? 1 : x < CELL_PX && scroll.x > 0 ? -1 : 0;
  const dy = y >= BATTLE_VIEW_H - CELL_PX && scroll.y < gridH * CELL_PX - BATTLE_VIEW_H ? 1 : y < CELL_PX && scroll.y > 0 ? -1 : 0;
  return { dx, dy };
}

/** 한 걸음 옮긴 스크롤(칸 단위). fast = 왼쪽 단추를 누르고 있다. */
export function edgeScrollStep(dir: { dx: number; dy: number }, scroll: { x: number; y: number }, gridW: number, gridH: number, fast: boolean): { x: number; y: number } {
  const n = fast ? EDGE_SCROLL_FAST_CELLS : 1;
  const at = (v: number, d: number): number => (Math.floor(v / CELL_PX) + d * n) * CELL_PX;
  return clampScroll(at(scroll.x, dir.dx), at(scroll.y, dir.dy), gridW, gridH);
}

/** 가장자리 스크롤 방향 → 화살표 커서(RT_GROUP_CURSOR 번호, 표 `0x428337`~ + 방향 번호 `0x45694d`~`0x4569bd`). */
export function edgeCursorGroup(dir: { dx: number; dy: number }): number | null {
  const t: Record<string, number> = { '1,0': 121, '1,-1': 120, '0,-1': 122, '-1,-1': 117, '-1,0': 118, '-1,1': 116, '0,1': 115, '1,1': 119 };
  return t[`${dir.dx},${dir.dy}`] ?? null;
}

/** 화면(스테이지) 좌표 → 맵 칸. 맵 뷰 밖이거나 맵 밖이면 null. */
export function stageToCell(
  sx: number,
  sy: number,
  scroll: { x: number; y: number },
  gridW: number,
  gridH: number,
): { x: number; y: number } | null {
  if (sx < BATTLE_VIEW_X || sx >= BATTLE_VIEW_X + BATTLE_VIEW_W || sy < BATTLE_VIEW_Y || sy >= BATTLE_VIEW_Y + BATTLE_VIEW_H) return null;
  const x = Math.floor((sx - BATTLE_VIEW_X + scroll.x) / CELL_PX);
  const y = Math.floor((sy - BATTLE_VIEW_Y + scroll.y) / CELL_PX);
  if (x < 0 || y < 0 || x >= gridW || y >= gridH) return null;
  return { x, y };
}

/** 맵 칸 → 화면(스테이지) 좌표(칸 왼쪽 위). */
export function cellToStage(cx: number, cy: number, scroll: { x: number; y: number }): { x: number; y: number } {
  return { x: BATTLE_VIEW_X + cx * CELL_PX - scroll.x, y: BATTLE_VIEW_Y + cy * CELL_PX - scroll.y };
}

/** 턴 표시 "턴 수%3d/%2d"(`0x47850d`, 턴은 0부터라 +1). */
export function turnCounterText(turn: number, limit: number): string {
  return `턴 수 ${turn + 1}/${limit}`;
}

/**
 * 페이즈 배너(`0x44cc86`): 아군 = "아군 차례" + "제%2u턴"(마지막 턴이면 "마지막 차례"), 적군 = "적군 차례".
 * 우군 페이즈는 배너가 없다(null). 마지막 턴 = 화면 턴(turn+1) ≥ 제한(map 노트 3.2: 제한 20이면 20턴째가 마지막 차례).
 */
export function phaseBanner(kind: 'player' | 'ally' | 'enemy', turn: number, limit: number): { title: string; sub: string } | null {
  if (kind === 'ally') return null;
  if (kind === 'enemy') return { title: '적군 차례', sub: '' };
  return { title: '아군 차례', sub: turn + 1 >= limit ? '마지막 차례' : `제${turn + 1}턴` };
}

/**
 * 전투 팔레트: PMPALET[0](기본 256색) 위에 SPALET[k]를 덮어쓴다(246색 파일이면 0~245번만).
 * 추정: 원작은 "나머지 10색은 이전 팔레트 유지"(map 노트 0.1 [추정]) — 이전 팔레트로 PMPALET[0]을 쓴다(렌더 참고 스크립트와 같음).
 * 두 엔트리 모두 3바이트 B,R,G 순서(gfx.ts palette()와 같은 재배열).
 */
export function battlePalette(baseEntry: Uint8Array, spaletEntry: Uint8Array): RGB[] {
  const bytes = new Uint8Array(768);
  bytes.set(baseEntry.subarray(0, Math.min(768, baseEntry.length)));
  bytes.set(spaletEntry.subarray(0, Math.min(768, spaletEntry.length)));
  const out: RGB[] = [];
  for (let i = 0; i < 256; i++) out.push([bytes[i * 3 + 1]!, bytes[i * 3 + 2]!, bytes[i * 3]!]);
  return out;
}

/** 스크립트 이동(PERSON_MOVE)용 단순 경로: 가로 먼저, 그다음 세로(양 끝 포함). 추정: 원작 전투 스크립트 이동의 경로 규칙은 미확인. */
export function lPath(fx: number, fy: number, tx: number, ty: number): { x: number; y: number }[] {
  const out = [{ x: fx, y: fy }];
  let x = fx;
  let y = fy;
  while (x !== tx) {
    x += Math.sign(tx - x);
    out.push({ x, y });
  }
  while (y !== ty) {
    y += Math.sign(ty - y);
    out.push({ x, y });
  }
  return out;
}
