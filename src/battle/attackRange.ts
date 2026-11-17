// 공격 범위 패턴 0~15(런타임 switch 0x4387d9, 그림 HITAREA.E5). 근거: ekd5-battle-notes-map.md 0.5 표.
// 패턴 번호 = 장비 효과 0x2a(간접 공격) 값이 있으면 그 값, 없으면 병과 attackRange(0x441a1f).
// 조립 힌트: 화면 단계는 attackCells(pattern, x, y, w, h) 로 빨간 칸을 칠한다(phase 1 은 표시만, 피해 계산 없음).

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
