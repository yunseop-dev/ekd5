// SORTIE_DLG(0x06) tag56(강제)/tag57(제외) — 실제 R_31.EEX@0x3051 명령으로 검증한다
// (dump_instr.ts로 확인, 2026-11-17): tag46=1(표시) tag4=13(최대) tag56×5=[12,13,23,15,0] tag57×5=[2,10,11,0xFFFF,0xFFFF].
// scan_sortie.ts로 R_00~57 전체를 훑어 forced/excluded가 모두 채워진 파일 중 하나로 골랐다.
import { describe, expect, it } from 'vitest';
import type { Instruction, Trigger } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from './fakeRenderer.js';

const REAL_R31_SORTIE_DLG: Instruction = [
  12369,
  0x06,
  [
    [46, 1],
    [4, 13],
    [56, 12],
    [56, 13],
    [56, 23],
    [56, 15],
    [56, 0],
    [57, 2],
    [57, 10],
    [57, 11],
    [57, 0xffff],
    [57, 0xffff],
  ],
];

async function runTownPanelOp(state: GameState): Promise<void> {
  const trig: Trigger = { at: 0, label: null, conds: [], body: [REAL_R31_SORTIE_DLG, [12370, 3, []]] };
  await runSection([trig], { state, renderer: new FakeRenderer() });
}

describe('SORTIE_DLG(0x06) 강제/제외 — 실제 R_31.EEX 명령', () => {
  it('tag4/tag56/tag57을 그대로 저장하고, buildSortieList가 강제를 포함·제외를 뺀다', async () => {
    const state = new GameState();
    for (const id of [12, 13, 23, 15, 2, 10, 11, 99]) state.partyMembers.add(id);
    await runTownPanelOp(state);
    expect(state.sortieMaxCount).toBe(13);
    expect(state.sortieForced).toEqual([12, 13, 23, 15, 0]);
    expect(state.sortieExcluded).toEqual([2, 10, 11, 0xffff, 0xffff]);
    // applyTownPanel(visible=true, ...)가 buildSortieList()를 자동으로 돌린다(기존 합류-순서 기본값).
    expect(state.sortieList[0]).toBe(0); // 조조가 맨 앞(제외 목록에 없음)
    expect(state.sortieList).toEqual(expect.arrayContaining([12, 13, 23, 15]));
    expect(state.sortieList).not.toEqual(expect.arrayContaining([2, 10, 11])); // 제외된 인원은 빠진다
    expect(state.sortieList).toContain(99); // 강제·제외 어디에도 없는 동료는 합류 순서대로 채워진다
  });

  it('applySortieSelection: 사용자가 고른 명단도 강제는 포함·제외는 차단·최대 수는 지킨다', async () => {
    const state = new GameState();
    for (const id of [12, 13, 23, 15, 2, 10, 11, 99, 100, 101]) state.partyMembers.add(id);
    await runTownPanelOp(state);
    // 플레이어가 제외 명단(2,10,11)을 포함해 고르려 해도 applySortieSelection이 걸러낸다.
    const list = state.applySortieSelection([2, 10, 11, 99, 100]);
    expect(list).toContain(0);
    expect(list).toEqual(expect.arrayContaining([12, 13, 23, 15])); // 강제는 선택 여부와 무관하게 포함
    expect(list).not.toContain(2);
    expect(list).not.toContain(10);
    expect(list).not.toContain(11);
    expect(list).toEqual(expect.arrayContaining([99, 100])); // 플레이어가 고른 비강제 인원
    expect(list.length).toBeLessThanOrEqual(13);
  });

  it('applySortieSelection: 최대 수(13명)를 넘기면 뒤쪽은 잘린다', async () => {
    const state = new GameState();
    const extra = Array.from({ length: 20 }, (_, i) => 200 + i);
    for (const id of [12, 13, 23, 15, ...extra]) state.partyMembers.add(id);
    await runTownPanelOp(state);
    const list = state.applySortieSelection(extra);
    expect(list.length).toBe(13); // 조조(1) + 강제(4) + 나머지(8) = 13
  });
});
