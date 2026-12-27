// 공격 범위 패턴 0~15(런타임 switch 0x4387d9, 그림 HITAREA.E5). 근거: ekd5-battle-notes-map.md 0.5 표.
// 패턴 번호 = 장비 효과 0x2a(간접 공격) 값이 있으면 그 값, 없으면 병과 attackRange(0x441a1f).
// 조립 힌트: 화면 단계는 attackCells(pattern, x, y, w, h) 로 빨간 칸을 칠한다(phase 1 은 표시만, 피해 계산 없음).

import { type Equipment, equipEffectValue } from './items.js';

export type Offset = readonly [number, number];
/** 패턴 10: 맵 전체(그림이 전부 빨강). */
export const ATTACK_ALL = 'all';

const manhattan = (dx: number, dy: number): number => Math.abs(dx) + Math.abs(dy);

/** -r..r 사각형에서 조건을 만족하는 오프셋(자기 칸 제외), 행 우선. */
function cellsWhere(r: number, pred: (dx: number, dy: number) => boolean): Offset[] {
  const out: Offset[] = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if ((dx !== 0 || dy !== 0) && pred(dx, dy)) out.push([dx, dy]);
    }
  }
  return out;
}

const ring = (lo: number, hi: number): Offset[] =>
  cellsWhere(hi, (dx, dy) => manhattan(dx, dy) >= lo && manhattan(dx, dy) <= hi);
const straight = (lo: number, hi: number): Offset[] =>
  cellsWhere(hi, (dx, dy) => (dx === 0 || dy === 0) && manhattan(dx, dy) >= lo && manhattan(dx, dy) <= hi);

/** 패턴별 상대좌표(자기 칸 기준). 칸 수는 노트 표와 같다. */
const PATTERNS: readonly (readonly Offset[] | typeof ATTACK_ALL)[] = [
  ring(1, 1), // 0 상하좌우 1칸(4): 군주·기병·무도가·책사
  cellsWhere(1, () => true), // 1 주변 8칸(8): 보병·적병·서량기병·해적
  ring(2, 2), // 2 맨해튼 거리 2 고리(8): 궁병1
  ring(2, 3), // 3 거리 2~3(20): 궁병 상위
  ring(2, 4), // 4 거리 2~4(36)
  straight(1, 2), // 5 직선 4방향 1~2칸(8)
  ring(1, 2), // 6 거리 1~2 마름모(12)
  // 7 거리 4 고리만(16): 포차1. 기존 노트 ekd5-analysis.md 3.7 의 "인접 칸을 뺀 거리 3 마름모"와 다르다.
  // map 노트 0.5 는 HITAREA 7번 그림(11×11, 피치 6px)에서 거리 4 고리만 빨강이라 이쪽을 결론으로 삼았다(런타임 case 7 미대조).
  ring(4, 4),
  ring(4, 5), // 8 거리 4~5 고리(36)
  straight(2, 2), // 9 직선 2칸 4방향, 인접 제외(4): 궁기병1
  ATTACK_ALL, // 10 전체 — 추정: 그림이 전부 빨강이라 맵 전체로 본다
  [], // 11 없음(공격 불가): 물자대·식량대·황제·민중
  ring(1, 3), // 12 거리 1~3 마름모(24)
  ring(1, 4), // 13 거리 1~4 마름모(40)
  [], // 14 빈 그림
  [], // 15 빈 그림
];

/** 패턴 번호 → 상대좌표 목록(또는 맵 전체 ATTACK_ALL). 범위 밖 번호는 빈 목록. */
export function attackOffsets(pattern: number): readonly Offset[] | typeof ATTACK_ALL {
  return PATTERNS[pattern] ?? [];
}

/** 유닛이 (x, y)에 있을 때 공격할 수 있는 맵 안 칸 목록. 패턴 10이면 자기 칸을 뺀 전체. */
export function attackCells(pattern: number, x: number, y: number, w: number, h: number): { x: number; y: number }[] {
  const offs = attackOffsets(pattern);
  const out: { x: number; y: number }[] = [];
  if (offs === ATTACK_ALL) {
    for (let cy = 0; cy < h; cy++) for (let cx = 0; cx < w; cx++) if (cx !== x || cy !== y) out.push({ x: cx, y: cy });
    return out;
  }
  for (const [dx, dy] of offs) {
    const cx = x + dx;
    const cy = y + dy;
    if (cx >= 0 && cy >= 0 && cx < w && cy < h) out.push({ x: cx, y: cy });
  }
  return out;
}

// ---- 효과 범위(EFFAREA.E5, 0~9). 책략 +0x0D 와 공격의 효과 범위(`0x407c08`)가 같은 `0x437ea6` 을 쓴다.
// 근거: ekd5-battle-notes-formula.md 0.5, ekd5-battle-notes-map.md 0.1 그림 표본("0 1칸, 1 십자, 2 3×3, 3 반경2 마름모,
// 6 반경3 마름모"), 4·5 = `0x438244`·`0x43832a`. 7~9 는 대조하지 못해 1칸(대상 칸만)으로 둔다 [추정].

/** 둘레 8칸(표 `0x498778`): 위·오른쪽·아래·왼쪽, 그다음 오른위·오른아래·왼아래·왼위. */
const AROUND_8: readonly Offset[] = [[0, -1], [1, 0], [0, 1], [-1, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]];

/**
 * 효과 범위 패턴 0~9 → 중심(선택한 칸) 기준 상대좌표(중심 포함). 늘어놓은 순서가 원작 `0x437ea6` 이 대상을 담는 순서 = 대상별 난수를
 * 굴리는 순서다. 0 과 7 이상은 둘레를 넣지 않는다(`0x437ee6`·`0x437ed6`).
 */
const EFFECT_AREA_PATTERNS: readonly (readonly Offset[])[] = [
  [[0, 0]], // 0: 1칸(대상 칸만)
  [[0, 0], [0, -1], [1, 0], [0, 1], [-1, 0]], // 1: 십자(중심 + 상하좌우 1칸)
  [[0, 0], ...AROUND_8], // 2: 3×3
  [[0, 0], ...AROUND_8, [2, 0], [-2, 0], [0, 2], [0, -2]], // 3: 반경 2 마름모(`0x4380c9`~`0x43823f`)
  [[0, 0]], // 4: 대상 칸 + 그 뒤 1칸(THRUST_DEPTH)
  [[0, 0]], // 5: 대상 칸 + 그 뒤 5칸(THRUST_DEPTH)
  [
    [0, 0], ...AROUND_8,
    ...[-1, 0, 1].flatMap((i): Offset[] => [[i, -2], [i, 2]]),
    ...[-1, 0, 1].flatMap((i): Offset[] => [[-2, i], [2, i]]),
    [3, 0], [-3, 0], [0, 3], [0, -3],
  ], // 6: 반경 3 마름모(`0x43843c`~`0x4386a5`)
  [[0, 0]], // 7
  [[0, 0]], // 8
  [[0, 0]], // 9
];

/** 직선형 4·5 가 대상 뒤로 뻗는 칸 수(`0x438244` 1번, `0x4383da`~`0x43842f` 5번). */
const THRUST_DEPTH: Readonly<Record<number, number>> = { 4: 1, 5: 5 };

/**
 * 직선형(4·5)이 뻗는 방향 = 쏘는 유닛(+6/+7) → 대상 칸의 부호(가로·세로 따로라 대각선도 된다, `0x43835e`~`0x4383d3`).
 */
export function areaDirection(origin: { x: number; y: number }, center: { x: number; y: number }): Offset {
  return [Math.sign(center.x - origin.x), Math.sign(center.y - origin.y)];
}

/** 패턴 번호 → 상대좌표 목록(중심 포함). 직선형은 dir(areaDirection)로 뻗는다. 범위 밖 번호는 중심 1칸. */
export function effectAreaOffsets(pattern: number, dir: Offset = [0, 0]): readonly Offset[] {
  const depth = THRUST_DEPTH[pattern] ?? 0;
  if (depth > 0 && (dir[0] !== 0 || dir[1] !== 0)) return Array.from({ length: depth + 1 }, (_, i): Offset => [dir[0] * i, dir[1] * i]);
  return EFFECT_AREA_PATTERNS[pattern] ?? [[0, 0]];
}

/**
 * 공격의 효과 범위 번호(`0x407c08`): 포차 2·3단계(병과 16·17) = 1(십자), 병과 43 = 4(대상 뒤 1칸), 그 밖은 장비 효과 0x2B 의 값,
 * 없으면 0(대상 칸만).
 */
export function attackEffectArea(classId: number, equipment: Equipment): number {
  if (classId === 16 || classId === 17) return 1;
  if (classId === 43) return 4;
  return equipEffectValue(0x2b, equipment) ?? 0;
}

/** 중심(cx, cy) 기준 효과 범위의 맵 안 칸 목록(맵 크기 w×h, 범위 밖 제외, 중복 제거). origin = 쏘는 유닛 칸(직선형의 방향). */
export function effectAreaCells(pattern: number, cx: number, cy: number, w: number, h: number, origin: { x: number; y: number } = { x: cx, y: cy }): { x: number; y: number }[] {
  const seen = new Set<number>();
  const out: { x: number; y: number }[] = [];
  for (const [dx, dy] of effectAreaOffsets(pattern, areaDirection(origin, { x: cx, y: cy }))) {
    const x = cx + dx;
    const y = cy + dy;
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const key = y * w + x;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ x, y });
  }
  return out;
}
