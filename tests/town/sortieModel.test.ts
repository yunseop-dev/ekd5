// 출진 창 최소 인원·▽ 칸·결정 활성(`0x45e0ee`·`0x460efb`)과 격자 정렬(`0x45e3a2`·`0x45fe9c`·`0x45ddc3`).
// 원작 영상(compare-s01 part-b B10·B11, part-a D-T2)과 맞춘다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import {
  buildSortieRoster,
  initialSortieOrder,
  initialSortieSortState,
  pressSortieSortButton,
  sortSortieOrder,
  sortieCanDecide,
  sortieClassKey,
  sortieMinCount,
  sortieSlotCount,
  sortieSlotKind,
  type SortieRoster,
} from '../../src/town/sortieModel.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const roster = (max: number, n: number, forced: number): SortieRoster => ({
  candidates: Array.from({ length: n }, (_, i) => i),
  forcedCount: forced,
  max,
  skipDialog: false,
});

describe('최소 출진 수 = ⌊2 × min(최대, 후보 수) / 3⌋ (`0x45e0ee`)', () => {
  it('최대 7·후보 7(R_02): 최소 4 — 2/7·3/7 결정 비활성, 4/7 활성', () => {
    const r = roster(7, 7, 2);
    expect(sortieMinCount(r)).toBe(4);
    expect(sortieCanDecide(r, 2)).toBe(false);
    expect(sortieCanDecide(r, 3)).toBe(false);
    expect(sortieCanDecide(r, 4)).toBe(true);
    expect(sortieCanDecide(r, 7)).toBe(true);
  });

  it('최대는 후보 수로 줄인 값(+0x10c)을 쓴다, 0명이면 늘 비활성', () => {
    const r = roster(7, 3, 1);
    expect(sortieSlotCount(r)).toBe(3);
    expect(sortieMinCount(r)).toBe(2);
    expect(sortieCanDecide(r, 0)).toBe(false);
    expect(sortieMinCount(roster(1, 1, 0))).toBe(0);
    expect(sortieCanDecide(roster(1, 1, 0), 0)).toBe(false); // 고른 수 > 0 조건
    expect(sortieMinCount(roster(13, 20, 5))).toBe(8);
  });

  it('▽ 칸은 위치로 정해진다: 강제 칸 → ▽(최소 수 전) → 빈 칸', () => {
    const r = roster(7, 7, 2);
    expect([0, 1, 2, 3, 4, 5, 6].map((i) => sortieSlotKind(r, i))).toEqual(['forced', 'forced', 'required', 'required', 'plain', 'plain', 'plain']);
  });
});

describe('정렬 단추·삽입 정렬(`0x460063`·`0x45ddc3`)', () => {
  it('오른쪽 단추는 이미 레벨 계열일 때만 2→3→4→5→2 로 돈다, 왼쪽은 늘 부대속성(1)', () => {
    let st = initialSortieSortState();
    expect(st).toEqual({ current: 1, levelMode: 2 });
    st = pressSortieSortButton(st, 1);
    expect(st).toEqual({ current: 2, levelMode: 2 });
    st = pressSortieSortButton(st, 1);
    expect(st).toEqual({ current: 3, levelMode: 3 });
    st = pressSortieSortButton(st, 0);
    expect(st).toEqual({ current: 1, levelMode: 3 });
    st = pressSortieSortButton(st, 1);
    expect(st).toEqual({ current: 3, levelMode: 3 });
    st = pressSortieSortButton(pressSortieSortButton(pressSortieSortButton(st, 1), 1), 1);
    expect(st).toEqual({ current: 2, levelMode: 2 });
  });

  it('정렬은 안정(같은 키는 원래 순서)·내림차순', () => {
    const key: Record<number, number> = { 10: 1, 11: 3, 12: 1, 13: 3 };
    expect(sortSortieOrder([10, 11, 12, 13], (id) => key[id] ?? 0)).toEqual([11, 13, 10, 12]);
  });

  it('부대속성 키: 0x48f430 계열 순서(군웅 > 기병 > 궁기병 > 경보병), 같은 계열은 상위 병과가 먼저', () => {
    expect(sortieClassKey(0)).toBeGreaterThan(sortieClassKey(9)); // 군웅 > 경기병
    expect(sortieClassKey(9)).toBeGreaterThan(sortieClassKey(12)); // 경기병 > 궁기병
    expect(sortieClassKey(12)).toBeGreaterThan(sortieClassKey(3)); // 궁기병 > 경보병
    expect(sortieClassKey(4)).toBeGreaterThan(sortieClassKey(3)); // 중보병 > 경보병
  });
});

describe.skipIf(!hasDataDir)('격자 첫 순서(실제 DATA.E5)', () => {
  const state = (): GameState => {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    const m = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const s = new GameState();
    s.loadPersons(m.persons);
    s.loadItems(m.items);
    s.loadShops(m.shops);
    s.loadBattleData(m.classes, m.moveTable, null);
    s.sortieMaxCount = 7;
    s.sortieForced = [1, 0, 0, 0, 0];
    s.sortieExcluded = [0xffff, 0xffff, 0xffff, 0xffff, 0xffff];
    for (const id of [1, 5, 6, 10, 11, 12]) s.partyMembers.add(id); // 하후돈·조인·하후연·악진·이전·조홍
    return s;
  };
  const names = (s: GameState, ids: number[]): string[] => ids.map((id) => s.personName(id));

  it('R_01(전원 Lv3, 영상 40 s): 조조·하후돈·조인·하후연·악진·이전·조홍', () => {
    const s = state();
    for (const id of [0, 1, 5, 6, 10, 11, 12]) s.personProgress.set(id, { level: 3, exp: 0 });
    const r = buildSortieRoster(s);
    expect(names(s, initialSortieOrder(s, r, initialSortieSortState()))).toEqual(['조조', '하후돈', '조인', '하후연', '악진', '이전', '조홍']);
  });

  it('R_02(하후연·조홍 Lv4, 영상 1671 s): 경보병 안에서 레벨 높은 조홍이 앞 — 조조·하후돈·조인·하후연·조홍·악진·이전', () => {
    const s = state();
    for (const id of [0, 1, 5, 10, 11]) s.personProgress.set(id, { level: 3, exp: 0 });
    for (const id of [6, 12]) s.personProgress.set(id, { level: 4, exp: 0 });
    const r = buildSortieRoster(s);
    expect(names(s, initialSortieOrder(s, r, initialSortieSortState()))).toEqual(['조조', '하후돈', '조인', '하후연', '조홍', '악진', '이전']);
  });

  it('R_03 원작(동탁 추격전 영상 505·514 s: 조조4·하후돈4·조인3·하후연5·이전4·조홍4·악진3): 악진이 Lv3 이라 경보병 맨 뒤', () => {
    const s = state();
    for (const id of [0, 1, 11, 12]) s.personProgress.set(id, { level: 4, exp: 0 });
    for (const id of [5, 10]) s.personProgress.set(id, { level: 3, exp: 0 });
    s.personProgress.set(6, { level: 5, exp: 0 });
    const r = buildSortieRoster(s);
    expect(names(s, initialSortieOrder(s, r, initialSortieSortState()))).toEqual(['조조', '하후돈', '조인', '하후연', '이전', '조홍', '악진']);
  });

  it('R_03 재구현 플레이(악진도 Lv4): 경보병 셋이 같은 레벨이면 장수 번호 순(악진 10·이전 11·조홍 12) — R_01 과 같은 규칙', () => {
    const s = state();
    // playthrough-s02/r03/11_sortie.png: 조조3·하후돈4·조인3·하후연4·악진4·이전4·조홍4
    for (const id of [1, 6, 10, 11, 12]) s.personProgress.set(id, { level: 4, exp: 0 });
    for (const id of [0, 5]) s.personProgress.set(id, { level: 3, exp: 0 });
    const r = buildSortieRoster(s);
    expect(names(s, initialSortieOrder(s, r, initialSortieSortState()))).toEqual(['조조', '하후돈', '조인', '하후연', '악진', '이전', '조홍']);
  });
});
