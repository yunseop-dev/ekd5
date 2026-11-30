// 출진 「장수 선택」 대화상자(236)의 후보 목록·선택 규칙. 순수 함수(화면은 scene/town/sortieScreen.ts).
// 근거: `0x41aac4` Sortie_SelectUnitsDialog, `0x45ee6d`(칸 그리기), `0x45f3a2`/`0x45f3cc`(칸 위치) — ekd5-scene-notes.md 9.10.
import type { GameState } from '../vm/state.js';

export interface SortieRoster {
  /** 격자에 놓이는 순서: 강제 출진(조조 포함) 먼저, 그다음 동료(장수 번호 순). 제외 명단은 아예 없다. */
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

/** "출진장수  - %2d/%2d"(0x498ce8) [확인]. */
export function sortieCountText(selected: number, max: number): string {
  return `출진장수  - ${String(selected).padStart(2, ' ')}/${String(max).padStart(2, ' ')}`;
}

/** 칸 글자색(`0x45f040`~`0x45f0ab`): 선택+강제 0x28, 선택 0x1f, 미선택 0x3a(팔레트 번호) [확인: 번호, 실제 색은 추정]. */
export function sortieTextColor(roster: SortieRoster, selected: readonly number[], personId: number): 'forced' | 'selected' | 'normal' {
  if (!selected.includes(personId)) return 'normal';
  return roster.candidates.indexOf(personId) < roster.forcedCount ? 'forced' : 'selected';
}
