// 「장수 정보」 대화상자(166) 탭 쪽의 순수 계산 — 장수열전(205) 기본 능력, 부대특성(284) 등급·병과 설명·공격 범위 그림,
// 처음 고를 탭. 그리기는 generalInfo.ts.
import type { Class } from '../../data/master.js';

/**
 * 탭 기억: 원작은 고른 탭 번호를 전역 `0x499280`(처음 -1 → 0 = 「능력」)에 두고 창을 다시 열 때 그 탭을 연다
 * (`0x47b181` 초기화 → `0x47b2e0` 탭 고르기, 이 값을 쓰는 곳은 `0x47b353` 하나 — 게임을 끌 때까지 유지) [확인].
 * 영상 1787s 에 「장수열전」으로 열린 것은 방송자가 앞서 그 탭을 골랐기 때문이다.
 * 번호는 generalInfo.ts GENERAL_TABS 기준(0 장수열전·1 부대특성·2 능력·3 장비·4 책략).
 */
export const DEFAULT_GENERAL_TAB = 2;
let lastTab = DEFAULT_GENERAL_TAB;
export function lastGeneralInfoTab(): number {
  return lastTab;
}
export function rememberGeneralInfoTab(tab: number): void {
  if (tab >= 0 && tab <= 4) lastTab = tab;
}
/** 테스트용: 게임을 새로 켠 상태로 되돌린다. */
export function resetGeneralInfoTab(): void {
  lastTab = DEFAULT_GENERAL_TAB;
}

/** 화면 자질 = 저장값 << 1 (`Person_GetAptitude(k, 1)` `0x40743a`, 205 쪽 채우기 `0x47a60a` 가 모두 둘째 인자 1) [확인]. */
export const shownAptitude = (raw: number): number => (raw & 0xff) << 1;

/**
 * 205 「기본 능력」 다섯 칸(라벨·값·DLU 좌표). 값 칸 ID 와 자질 번호(`0x47a5e3`):
 * 1018 ← k0(무력), 1377 ← k2(지력), 1009 ← k1(통솔), 1378 ← k3(민첩), 1379 ← k4(운) [확인].
 * 라벨은 리소스가 「통솔력」「민첩성」이지만 칸 폭(21·20 DLU)에서 셋째 글자가 줄바꿈으로 잘려 원작 화면엔
 * 「통솔」「민첩」만 보인다(영상 1787s) — 보이는 글자를 그대로 쓴다.
 */
export function aptitudeRows(apt: readonly number[]): { label: string; value: number; x: number; y: number }[] {
  const v = (k: number): number => shownAptitude(apt[k] ?? 0);
  return [
    { label: '무력', value: v(0), x: 7, y: 14 },
    { label: '지력', value: v(2), x: 7, y: 25 },
    { label: '통솔', value: v(1), x: 7, y: 36 },
    { label: '민첩', value: v(3), x: 53, y: 14 },
    { label: '운', value: v(4), x: 53, y: 25 },
  ];
}

/** 등급 글자 표 `0x49617c`[1..4] = C·B·A·S (0 은 다른 표 글자라 쓰지 않는다) [확인]. */
export const GRADE_LETTERS = ['', 'C', 'B', 'A', 'S'] as const;
export function gradeLetter(rank: number): string {
  return GRADE_LETTERS[rank] ?? '';
}

/**
 * 284 부대특성 왼쪽 등급 표. 병과 레코드(27B, `0x4b6718`) +2+k 의 성장 등급(1~4) → 글자(`0x409990`·`0x479ecc`~).
 * 칸 ID: 1140 ← k0 공격, 1377 ← k2 정신, 1009 ← k1 방어, 1378 ← k3 순발, 1379 ← k4 사기, 이동력 1380 ← 병과 +0(`0x40c1e0`,
 * 장비 보정 없는 병과 이동력) [확인]. 「순발력」 라벨은 22 DLU 칸에서 「순발」만 보인다(영상 1791s).
 */
export function classGradeRows(cls: Pick<Class, 'growth' | 'move'> | undefined): { label: string; value: string }[] {
  const g = (k: number): string => gradeLetter(cls?.growth[k] ?? 0);
  return [
    { label: '공격력', value: g(0) },
    { label: '정신력', value: g(2) },
    { label: '방어력', value: g(1) },
    { label: '순발', value: g(3) },
    { label: '사기', value: g(4) },
    { label: '이동력', value: cls ? String(cls.move) : '' },
  ];
}

/** IMSG.E5 350~ 「Unit Message Start」: 병과 설명 = 350 + classId, classId < 53 일 때만(`0x40c3b6`, 0xd8 바이트 레코드) [확인]. */
export const CLASS_DESCRIPTION_BASE = 350;
export function classDescription(imsg: readonly string[], classId: number): string | null {
  if (classId < 0 || classId >= 0x35) return null;
  return imsg[CLASS_DESCRIPTION_BASE + classId] ?? null;
}

/** 공격 범위 그림 색 = HIT_INDEX 번호의 화면 색(`0x47a3ee` 가 게임 화면 DIB 에 번호 그대로 붙인다). */
export const HIT_COLORS = { line: 0x000000, cell: 0x404040, edge: 0xf06000, fill: 0xf00000, self: 0x0000f0, areaEdge: 0x80f080, areaFill: 0x00d000, areaSelf: 0xb00000 } as const;
export type HitColor = keyof typeof HIT_COLORS;

/**
 * 공격 범위 그림 64×64 (원작은 HITAREA.E5 그림을 그대로 붙인다, `0x47a385`). 그림 1번(병과 사정 1)을 풀어 보면
 * 피치 9px 의 7×7 칸: 선(31)·칸(29), 범위 칸은 9×9 를 빨강(40)으로 채우고 범위 밖과 닿은 위·왼쪽 선만 주황(38),
 * 범위 칸끼리 사이 선은 빨강으로 이어 한 덩어리로 보인다. 가운데(자기 칸) 속은 파랑(58).
 * 같은 규칙으로 attackCells 결과(7×7 좌표)를 그림으로 만든다 [확인: HITAREA 1번 픽셀 대조, 다른 번호는 규칙 적용].
 */
export function hitAreaPixels(cells: readonly { x: number; y: number }[], size = 7): HitColor[] {
  const W = size * 9 + 1;
  const px: HitColor[] = new Array(W * W).fill('cell');
  const mid = Math.floor(size / 2);
  const inRange = new Set(cells.filter((c) => c.x !== mid || c.y !== mid).map((c) => c.y * size + c.x));
  const has = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < size && y < size && inRange.has(y * size + x);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) if (x % 9 === 0 || y % 9 === 0) px[y * W + x] = 'line';
  for (let cy = 0; cy < size; cy++)
    for (let cx = 0; cx < size; cx++) {
      if (!has(cx, cy)) continue;
      const x0 = cx * 9;
      const y0 = cy * 9;
      for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) px[(y0 + y) * W + x0 + x] = 'fill';
      const top: HitColor = has(cx, cy - 1) ? 'fill' : 'edge';
      const left: HitColor = has(cx - 1, cy) ? 'fill' : 'edge';
      for (let x = 1; x < 9; x++) px[y0 * W + x0 + x] = top;
      for (let y = 1; y < 9; y++) px[(y0 + y) * W + x0] = left;
      px[y0 * W + x0] = has(cx, cy - 1) && has(cx - 1, cy) && has(cx - 1, cy - 1) ? 'fill' : 'edge';
    }
  // 자기 칸: 속만 파랑, 자기 위·왼쪽 선은 바탕 선 그대로. 아래·오른쪽 이웃이 범위면 그 칸의 짙은 선이 위에서 그려진다.
  for (let y = 1; y < 9; y++) for (let x = 1; x < 9; x++) px[(mid * 9 + y) * W + mid * 9 + x] = 'self';
  return px;
}

/** HITAREA.E5(앞 다섯, 16장)·EFFAREA.E5(31·29 와 뒤 셋, 10장) 그림의 팔레트 번호 → 색 이름 [확인: 전수 대조]. 뒤 셋의 색은 전투 팔레트 값. */
export const HIT_INDEX: Readonly<Record<number, HitColor>> = { 31: 'line', 29: 'cell', 38: 'edge', 40: 'fill', 58: 'self', 83: 'areaEdge', 87: 'areaFill', 43: 'areaSelf' };
/**
 * HITAREA 그림(64×64 팔레트 번호)을 색 이름으로. 원본 그림이 있으면 이것을 쓴다 — hitAreaPixels 규칙은 7×7 그림 중
 * 0·1·2·5·6·9·11·12번과 픽셀까지 같고, 3·10·14·15번은 조금, 4·7·8·13번(11×11 피치 6)은 다르다 [확인].
 */
export function hitAreaFromImage(indices: ArrayLike<number>): HitColor[] {
  return Array.from({ length: 64 * 64 }, (_, i) => HIT_INDEX[indices[i] ?? -1] ?? 'cell');
}

/** hitAreaPixels 를 가로 줄 단위 사각형으로 묶는다(그리기용). */
export function hitAreaRuns(px: readonly HitColor[], width: number): { x: number; y: number; w: number; color: HitColor }[] {
  const out: { x: number; y: number; w: number; color: HitColor }[] = [];
  for (let y = 0; y < px.length / width; y++) {
    let x = 0;
    while (x < width) {
      const c = px[y * width + x]!;
      let e = x + 1;
      while (e < width && px[y * width + e] === c) e++;
      out.push({ x, y, w: e - x, color: c });
      x = e;
    }
  }
  return out;
}
