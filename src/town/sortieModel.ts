// 출진 「장수 선택」 대화상자(236)의 후보 목록·선택 규칙. 순수 함수(화면은 scene/town/sortieScreen.ts).
// 근거: `0x41aac4` Sortie_SelectUnitsDialog, `0x45ee6d`(칸 그리기), `0x45f3a2`/`0x45f3cc`(칸 위치) — ekd5-scene-notes.md 9.10.
import type { GameState } from '../vm/state.js';
import { personClassId } from './inventory.js';
import { personSheet } from './personSheet.js';

export interface SortieRoster {
  /**
   * 대화상자에 넘기는 후보 순서: 강제 출진(조조 포함) 먼저, 그다음 동료(장수 번호 순). 제외 명단은 아예 없다.
   * 격자에 실제로 놓이는 순서는 이것을 정렬한 initialSortieOrder 다(B11).
   */
  candidates: number[];
  /** candidates 앞쪽 몇 명이 강제인가(`+0x110`). 강제는 선택 해제할 수 없고 글자색이 다르다. */
  forcedCount: number;
  /** 최대 출진 수(tag4, 0이면 1). 강제 수보다 작으면 강제 수로 올린다(`0x41abe8`). */
  max: number;
  /** 최대 = 강제 수면 대화상자를 띄우지 않고 강제 명단으로 바로 출진한다(`0x41ac07`) [확인]. */
  skipDialog: boolean;
}

/**
 * `0x41aac4` [확인]:
 * 1. 제외(tag57) 5칸에 0(= 조조)이 없으면 조조를 강제 맨 앞에 둔다(빈칸은 0xFFFF).
 * 2. 강제(tag56) 5칸 중 0·0xFFFF 가 아니고 지금 동료인 장수를 이어 붙인다.
 * 3. 최대 < 강제 수면 최대 = 강제 수. 최대 == 강제 수면 대화상자 없이 끝.
 * 4. 장수 0~511 중 동료이고 아직 목록에 없고 제외 명단에 없는 장수를 번호 순으로 붙인다.
 */
export function buildSortieRoster(state: GameState): SortieRoster {
  const excluded = state.sortieExcluded.filter((v) => v !== 0xffff);
  const forced: number[] = [];
  if (!excluded.includes(0)) forced.push(0);
  for (const id of state.sortieForced) {
    if (id === 0 || id === 0xffff) continue;
    if (state.partyMembers.has(id) && !forced.includes(id)) forced.push(id);
  }
  let max = state.sortieMaxCount === 0 ? 1 : state.sortieMaxCount;
  if (max < forced.length) max = forced.length;
  const candidates = [...forced];
  const party = [...state.partyMembers].filter((id) => id < 512).sort((a, b) => a - b);
  for (const id of party) {
    if (candidates.includes(id) || excluded.includes(id)) continue;
    candidates.push(id);
  }
  return { candidates, forcedCount: forced.length, max, skipDialog: max === forced.length };
}

/** 처음 선택 상태: 강제 인원만 [추정 — 대화상자 초기화 `0x4606b3` 의 선택 플래그(+0x8c) 초기값을 끝까지 보지 않았다]. */
export function initialSortieSelection(roster: SortieRoster): number[] {
  return roster.candidates.slice(0, roster.forcedCount);
}

/** 칸 하나를 눌렀을 때의 새 선택(강제는 고정, 최대 수를 넘지 못함). */
export function toggleSortie(roster: SortieRoster, selected: readonly number[], personId: number): number[] {
  const idx = roster.candidates.indexOf(personId);
  if (idx < 0 || idx < roster.forcedCount) return [...selected];
  if (selected.includes(personId)) return selected.filter((id) => id !== personId);
  if (selected.length >= roster.max) return [...selected];
  return [...selected, personId];
}

/** 위 격자(400×296) 칸 위치: 7열, 칸 56×72, 여백 8(`0x45f3a2`/`0x45f3cc`) [확인]. */
export function sortieCellPos(index: number): { x: number; y: number } {
  return { x: (index % 7) * 56 + 8, y: Math.floor(index / 7) * 72 + 8 };
}

/** 아래 패널(400×128) 선택 칸 위치: 8열, 칸 50×64, 여백 1(`0x45f3f4`/`0x45f415`) [확인]. */
export function sortieSlotPos(index: number): { x: number; y: number } {
  return { x: (index % 8) * 50 + 1, y: Math.floor(index / 8) * 64 + 1 };
}

/**
 * 마우스 판정 영역(누르기·오른쪽 단추·올림이 모두 같다). 격자는 (8,8)부터 56×72 칸이 빈틈없이 7×4(`0x45e57a`),
 * 아래 패널은 그림 자리(+1)와 달리 (0,0)부터 50×64 칸이 8×2(`0x45e614`)다.
 */
export const SORTIE_CELL_HIT = { x: 0, y: 0, w: 56, h: 72 } as const;
/** sortieSlotPos 기준. */
export const SORTIE_SLOT_HIT = { x: -1, y: -1, w: 50, h: 64 } as const;

/** 격자 안 좌표가 든 칸 번호, 칸 밖이면 -1(`0x45e57a`). */
export function sortieCellAt(x: number, y: number): number {
  const col = Math.floor((x - 8) / SORTIE_CELL_HIT.w);
  const row = Math.floor((y - 8) / SORTIE_CELL_HIT.h);
  return col >= 0 && col < 7 && row >= 0 && row < 4 ? row * 7 + col : -1;
}

/** 아래 패널 안 좌표가 든 칸 번호, 칸 밖이면 -1(`0x45e614`). */
export function sortieSlotAt(x: number, y: number): number {
  const col = Math.floor(x / SORTIE_SLOT_HIT.w);
  const row = Math.floor(y / SORTIE_SLOT_HIT.h);
  return col >= 0 && col < 8 && row >= 0 && row < 2 ? row * 8 + col : -1;
}

/** 정렬 단추 두 개의 판정 사각형(격자 안 좌표, 표 0x48f7f0 · `0x45ff3c`) [확인]. */
export const SORTIE_SORT_RECTS = [
  { x: 300, y: 244, w: 88, h: 16 },
  { x: 300, y: 266, w: 88, h: 16 },
] as const;
/** 뒤에 깔리는 띠는 판정 사각형보다 오른쪽 2·아래 4 에 놓이고, 글자는 판정 사각형 자리에 있다(`0x460158`, 영상 2431s 의 띠도 (302,248)·(302,270)) [확인]. */
export const SORTIE_SORT_BAND = { dx: 2, dy: 4, w: 88, h: 16 } as const;
/** 두 정렬 단추를 다시 그릴 때 먼저 되돌리는 바탕(격자 안, `0x460432`: 격자 무늬에 띠를 입힌 90×42 조각). */
export const SORTIE_SORT_BACK = { x: 300, y: 244, w: 90, h: 42 } as const;

/** "출진장수  - %2d/%2d"(0x498ce8) [확인]. */
export function sortieCountText(selected: number, max: number): string {
  return `출진장수  - ${String(selected).padStart(2, ' ')}/${String(max).padStart(2, ' ')}`;
}

/**
 * 실제로 쓰는 최대 출진 수(대화상자 객체 +0x10c): 최대와 후보 수 중 작은 값. `0x45e3f6`~`0x45e410` 에서 후보 수(+0x4)보다
 * 크면 후보 수로 줄인다 [확인]. 「출진장수 - n/m」의 m(`0x45fab1`)·아래 칸 수(`0x460eaa`)·최소 인원 계산이 모두 이 값을 쓴다.
 */
export function sortieSlotCount(roster: SortieRoster): number {
  return Math.min(roster.max, roster.candidates.length);
}

/**
 * 최소 출진 수 = ⌊2 × 최대(+0x10c) / 3⌋ [확인: `0x45e0ee` — `shl eax,1; div 3; cmp [+0x108],eax; sbb; inc`].
 * 최대 7 → 4(원작 영상 1671~1674 s: 2/7·3/7 에서 결정 회색, 4/7 에서 켜짐).
 */
export function sortieMinCount(roster: SortieRoster): number {
  return Math.floor((sortieSlotCount(roster) * 2) / 3);
}

/**
 * 「결정」(IDOK) 활성 조건: 고른 수 > 0 이고 고른 수 ≥ 최소 수 [확인]. `EnableWindow(GetDlgItem(hDlg,1), …)` 를
 * 초기화(`0x45e528`)·칸 클릭 뒤(`0x45fa52`~`0x45fa99`)·`0x45e085` 에서 같은 식으로 부른다.
 */
export function sortieCanDecide(roster: SortieRoster, selectedCount: number): boolean {
  return selectedCount > 0 && selectedCount >= sortieMinCount(roster);
}

/**
 * 아래 패널 i 번째 칸의 바탕 그림(`0x460e83`~`0x460f65`) [확인]: i < 강제 수 → 강제 칸(0xbd100), i < 최소 수 → ▽ 칸
 * (0xbc480, 「반드시 채울 칸」), 그 밖 → 빈 칸(0xbb800). ▽ 는 칸 위치로 정해지고, 장수 그림이 그 위에 덮인다.
 */
export function sortieSlotKind(roster: SortieRoster, index: number): 'forced' | 'required' | 'plain' {
  if (index < roster.forcedCount) return 'forced';
  if (index < sortieMinCount(roster)) return 'required';
  return 'plain';
}

/**
 * 격자 정렬 모드(전역 0x498c30 = 지금 모드, 0x498c3c = 오른쪽 단추의 모드) [확인]. 실행 파일 초기값은 0x498c30 = 1(부대속성),
 * 0x498c3c = 2(레벨). 값은 게임을 켜 둔 동안 대화상자를 닫아도 남는다(세이브에는 없다).
 * 1 부대속성(`0x45fd32`), 2 레벨(`0x45fd81`, +0x2c), 3 공격력(`0x45fdd0`), 4 정신력(`0x45fe14`), 5 방어력(`0x45fe58`).
 * 모드 0(`0x45fcee`, 레코드 +0 낱말 오름차순)은 단추로 고를 수 없어 뺐다.
 */
export interface SortieSortState {
  current: number;
  levelMode: number;
}

export function initialSortieSortState(): SortieSortState {
  return { current: 1, levelMode: 2 };
}

/** 오른쪽 단추 글자(`0x460466`~`0x460561`: "<%s%s%s>%s" + 0x48f808[모드] + "순"). 모드 2~5 = 레벨·공격력·정신력·방어력. */
export const SORTIE_SORT_LABELS: Record<number, string> = { 1: '부대속성순', 2: '< 레벨 >순', 3: '<공격력>순', 4: '<정신력>순', 5: '<방어력>순' };

/**
 * 정렬 단추를 눌렀을 때(`0x460063`~`0x460116`) [확인]: 오른쪽 단추(1)를 이미 레벨 계열(2~5)일 때 누르면 다음 모드로
 * 돌고(5 다음 2), 그 값을 오른쪽 단추 모드로 기억한다. 그다음 지금 모드 = [1, 오른쪽 단추 모드][단추].
 */
export function pressSortieSortButton(st: SortieSortState, button: 0 | 1): SortieSortState {
  let { current, levelMode } = st;
  if (button === 1 && current >= 2 && current < 6) {
    current += 1;
    if (current >= 6) current = 2;
    levelMode = current;
  }
  current = button === 0 ? 1 : levelMode;
  return { current, levelMode };
}

/** 병과 계열 순서 표(0x48f430, 27바이트) [확인]. 앞에 있을수록 먼저 온다. */
const CLASS_FAMILY_ORDER = [25, 0, 18, 13, 3, 4, 1, 2, 7, 15, 14, 6, 12, 16, 17, 5, 11, 8, 10, 9, 19, 20, 23, 24, 21, 22, 26];

/**
 * 부대속성 정렬 키(`0x407c62`) [확인]: 계열(`0x407bc0`: 병과 ≤ 0x26 → 병과/3, < 0x35 → 병과−0x1a, 그 밖 0x1b)이
 * 표에서 j 번째면 (27 − j) × 3, 병과 ≤ 0x26 이면 여기에 단계(병과 % 3)를 더한다. 큰 값이 먼저.
 */
export function sortieClassKey(classId: number): number {
  const family = classId <= 0x26 ? Math.floor(classId / 3) : classId < 0x35 ? classId - 0x1a : 0x1b;
  let j = CLASS_FAMILY_ORDER.indexOf(family);
  if (j < 0) j = 27;
  let key = (27 - j) * 3;
  if (classId <= 0x26) key += classId % 3;
  return key & 0xff;
}

/** 모드별 정렬 키(모두 큰 값이 먼저). 3~5 는 장수 정보 칸의 공격력·정신력·방어력 [추정: 장비 보정 포함 여부 `0x4074c6` 등 미확인]. */
export function sortieSortKey(state: GameState, mode: number, personId: number): number {
  switch (mode) {
    case 1:
      return sortieClassKey(personClassId(state, personId));
    case 2:
      return state.personLevel(personId);
    case 3:
      return personSheet(state, personId).atk;
    case 4:
      return personSheet(state, personId).spi;
    case 5:
      return personSheet(state, personId).def;
    default:
      return 0;
  }
}

/**
 * 격자 순서 정렬: 삽입 정렬(`0x45ddc3`, 비교 > 0 일 때만 바꿈 → 안정)로 키 내림차순. 강제 인원도 함께 정렬된다
 * (`0x45fe9c` 가 +0xa 순번 배열 전체 = 후보 수만큼 넘긴다) [확인].
 */
export function sortSortieOrder(order: readonly number[], keyOf: (personId: number) => number): number[] {
  const a = [...order];
  for (let i = 1; i < a.length; i++) {
    for (let j = i; j > 0; j--) {
      const x = a[j - 1] as number;
      const y = a[j] as number;
      if (keyOf(y) - keyOf(x) > 0) {
        a[j - 1] = y;
        a[j] = x;
      } else break;
    }
  }
  return a;
}

/**
 * 대화상자를 열 때의 격자 순서(`0x45e3a2`~`0x45e3c7`) [확인]: 후보 순서(강제 → 장수 번호 순)를 오른쪽 단추 모드로 정렬하고,
 * 지금 모드가 그와 다르면 다시 지금 모드로 정렬한다. 기본값이면 레벨 내림차순 → 부대속성 순(같은 병과 안에서는 레벨 높은 장수가 앞).
 * 원작 R_02(영상 1671 s) 조조·하후돈·조인·하후연·조홍(Lv4)·악진·이전 이 이 규칙으로 나온다 — 합류 순서가 아니다.
 */
export function initialSortieOrder(state: GameState, roster: SortieRoster, st: SortieSortState): number[] {
  let order = sortSortieOrder(roster.candidates, (id) => sortieSortKey(state, st.levelMode, id));
  if (st.current !== st.levelMode) order = sortSortieOrder(order, (id) => sortieSortKey(state, st.current, id));
  return order;
}

/** 칸 「Lv.」 글자 테두리색(글자는 흰색 0x12, `0x45f040`~`0x45f0ab`): 선택+강제 0x28, 선택 0x1f, 미선택 0x3a(팔레트 번호) [확인: 번호, 실제 색은 추정]. */
export function sortieTextColor(roster: SortieRoster, selected: readonly number[], personId: number): 'forced' | 'selected' | 'normal' {
  if (!selected.includes(personId)) return 'normal';
  return roster.candidates.indexOf(personId) < roster.forcedCount ? 'forced' : 'selected';
}
