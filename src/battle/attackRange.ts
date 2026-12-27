// 공격 범위 패턴 0~15(런타임 switch 0x4387d9, 그림 HITAREA.E5). 근거: ekd5-battle-notes-map.md 0.5 표.
// 패턴 번호 = 장비 효과 0x2a(간접 공격) 값이 있으면 그 값, 없으면 병과 attackRange(0x441a1f).
// 조립 힌트: 화면 단계는 attackCells(pattern, x, y, w, h) 로 빨간 칸을 칠한다(phase 1 은 표시만, 피해 계산 없음).

import { type Equipment, equipEffectValue } from './items.js';

export type Offset = readonly [number, number];
/** 패턴 10: 맵 전체(그림이 전부 빨강). */
export const ATTACK_ALL = 'all';

/** 상·우·하·좌(`0x439d9a`). */
const ADJ_4: readonly Offset[] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** 오른위·오른아래·왼아래·왼위(`0x439e1a`, 표 `0x498758`). */
const DIAG_4: readonly Offset[] = [[1, -1], [1, 1], [-1, 1], [-1, -1]];
/** 직선 r 칸: 왼·오른·위·아래. */
const axis = (r: number): Offset[] => [[-r, 0], [r, 0], [0, -r], [0, r]];
/** 폭 3칸짜리 변 넷이 r 칸 떨어진 것: (−1..1, ∓r) 다음 (±r, −1..1). */
const sides = (r: number): Offset[] => [
  ...[-1, 0, 1].flatMap((i): Offset[] => [[i, -r], [i, r]]),
  ...[-1, 0, 1].flatMap((i): Offset[] => [[r, i], [-r, i]]),
];
/** 거리 r 고리: 위에서 아래로, 왼쪽 먼저. */
const ringRows = (r: number): Offset[] => {
  const out: Offset[] = [];
  for (let dy = -r; dy <= r; dy++) {
    const dx = r - Math.abs(dy);
    out.push(...(dx === 0 ? [[0, dy] as Offset] : ([[-dx, dy], [dx, dy]] as Offset[])));
  }
  return out;
};
const NEAR_2: readonly Offset[] = [...DIAG_4, ...sides(2)];
const FAR_4: readonly Offset[] = [...sides(3), [-2, -2], [2, 2], [2, -2], [-2, 2], ...axis(4)];

/**
 * 패턴별 상대좌표(자기 칸 기준). **늘어놓은 순서가 원작 `0x438726` 이 후보 유닛을 담는 순서**다(EXE 의 그 함수를 패턴 0~15 로
 * 직접 돌려 `0x439ba4` 호출 순서를 뽑았다). 순서는 AI 가 점수가 같은 대상 중 먼저 나온 쪽을 고를 때(`0x43ab99`·`0x43b680`)와
 * 인도 공격이 마지막 후보를 고를 때(combat.ts followUpTarget) 결과를 바꾼다.
 */
const PATTERNS: readonly (readonly Offset[] | typeof ATTACK_ALL)[] = [
  ADJ_4, // 0 상하좌우 1칸(4): 군주·기병·무도가·책사
  [...ADJ_4, ...DIAG_4], // 1 주변 8칸(8): 보병·적병·서량기병·해적
  [...DIAG_4, ...axis(2)], // 2 거리 2 고리(8): 궁병1
  [...NEAR_2, ...axis(3)], // 3 거리 2~3(20): 궁병 상위
  [...NEAR_2, ...FAR_4], // 4 거리 2~4(36)
  [...ADJ_4, ...axis(2)], // 5 직선 4방향 1~2칸(8)
  [...ADJ_4, ...DIAG_4, ...axis(2)], // 6 거리 1~2 마름모(12)
  ringRows(4), // 7 거리 4 고리만(16): 포차1
  [...ringRows(4), ...ringRows(5)], // 8 거리 4~5 고리(36)
  axis(2), // 9 직선 2칸 4방향, 인접 제외(4): 궁기병1
  ATTACK_ALL, // 10 전체(`0x439e89`, 행 우선)
  [], // 11 없음(공격 불가): 물자대·식량대·황제·민중
  [...ADJ_4, ...NEAR_2, ...axis(3)], // 12 거리 1~3 마름모(24)
  [...ADJ_4, ...NEAR_2, ...FAR_4], // 13 거리 1~4 마름모(40)
  // 14·15 는 그림(HITAREA)이 비어 있지만 코드에는 모양이 있다. DATA.E5 의 병과·책략·장비 중 이 번호를 쓰는 것은 없다.
  [[-3, -1], [3, -1], [-1, -3], [-1, 3], [-3, 0], [3, 0], [0, -3], [0, 3], [-3, 1], [3, 1], [1, -3], [1, 3]], // 14
  [
    [-2, -3], [-2, 3], [-3, -2], [3, -2], [-1, -3], [-1, 3], [-3, -1], [3, -1], [0, -3], [0, 3],
    [-3, 0], [3, 0], [1, -3], [1, 3], [-3, 1], [3, 1], [2, -3], [2, 3], [-3, 2], [3, 2],
  ], // 15
];

/** 패턴 번호 → 상대좌표 목록(또는 맵 전체 ATTACK_ALL). 범위 밖 번호는 빈 목록. */
export function attackOffsets(pattern: number): readonly Offset[] | typeof ATTACK_ALL {
  return PATTERNS[pattern] ?? [];
}

/** 유닛이 (x, y)에 있을 때 공격할 수 있는 맵 안 칸 목록(원작 후보 순서). 패턴 10이면 자기 칸을 뺀 전체. */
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
