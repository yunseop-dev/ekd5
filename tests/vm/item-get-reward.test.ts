// ITEM_GET(0x3d)·BATTLE_REWARD(0x59) → 창고(state.itemBag)에 더해지는지. 실제 R/S 파일 명령으로 검증한다.
// 근거: R_11.EEX@0x325(소교가 조조에게 봉황깃옷을 준다), S_06.EEX@0x58b0(전투 승리 보상 이광궁)
// — 2026-11-17 scan_items.ts로 R_00~57/S_00~57 전체 ITEM_GET/BATTLE_REWARD 명령을 훑어, 아이템ID
// 위치(ITEM_GET 1번째 인자·BATTLE_REWARD 2/4/6번째 인자)가 실제 아이템 이름과 전부 맞음을 확인했다.
import { describe, expect, it } from 'vitest';
import type { Trigger } from '../../src/data/eex.js';
import { readFileSync } from 'node:fs';
import { parseMaster } from '../../src/data/master.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { bagCopies, bagCount } from '../../src/town/inventory.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

describe.skipIf(!hasDataDir)('ITEM_GET(0x3d)/BATTLE_REWARD(0x59) → 창고', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function stateWithItems(): GameState {
    const bytes = readFileSync(`${DATA_DIR}/DATA.E5`);
    const master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const state = new GameState();
    state.loadItems(master.items);
    return state;
  }

  it('R_11.EEX@0x325 ITEM_GET(봉황깃옷=52)를 실행하면 창고에 봉황깃옷이 1개 들어간다', async () => {
    const state = stateWithItems();
    expect(state.items[52]!.name).toBe('봉황깃옷');
    // 실제 R_11.EEX@0x325 명령 그대로(args 태그 인코딩, dump_instr.ts로 확인): [23,52],[73,0],[38,0],[2,65535].
    const trig: Trigger = {
      at: 0,
      label: null,
      conds: [],
      body: [
        [805, 0x3d, [[23, 52], [73, 0], [38, 0], [2, 65535]]],
        [806, 3, []],
      ],
    };
    const renderer = new FakeRenderer();
    await runSection([trig], { state, renderer });
    expect(bagCount(state, 52)).toBe(1);
    expect(renderer.calls.some((c) => c.method === 'showMessage' && String(c.args[0]).includes('봉황깃옷'))).toBe(true);
  });

  it('R_11 봉황깃옷(고유 방어구, 태그73=0): 자막을 띄우고 레벨은 동료 기준 레벨/4+1 로 들어간다(`0x416912`)', async () => {
    const state = stateWithItems();
    // 동료 Lv 20·16·12 (이미 내림차순 → 맞바꿈 없음) → 기준 16 → min(16/4+1, 9) = 5.
    [20, 16, 12].forEach((lv, id) => {
      state.partyMembers.add(id);
      state.personProgress.set(id, { level: lv, exp: 0, classId: 0 });
    });
    const trig: Trigger = { at: 0, label: null, conds: [], body: [[805, 0x3d, [[23, 52], [73, 0], [38, 0], [2, 65535]]], [806, 3, []]] };
    const renderer = new FakeRenderer();
    await runSection([trig], { state, renderer });
    expect(renderer.calls.filter((c) => c.method === 'showMessage' && String(c.args[0]).includes('봉황깃옷'))).toHaveLength(1);
    expect(bagCopies(state, 52)).toEqual([{ level: 5, exp: 0 }]);
  });

  it('S_06.EEX@0x58b0 BATTLE_REWARD(이광궁=29)를 실행하면 창고에 이광궁이 1개 들어간다', async () => {
    const state = stateWithItems();
    expect(state.items[29]!.name).toBe('이광궁');
    // 실제 S_06.EEX@0x58b0 명령 그대로: tag4=0(모드), 슬롯0=(23,29)/(73,65535), 슬롯1·2는 빈칸(0xFFFF).
    const trig: Trigger = {
      at: 0,
      label: null,
      conds: [],
      body: [
        [
          0x58b0,
          0x59,
          [
            [4, 0],
            [23, 29],
            [73, 65535],
            [23, 65535],
            [73, 65535],
            [23, 65535],
            [73, 65535],
            [38, 65535],
          ],
        ],
        [0x58c0, 3, []],
      ],
    };
    const renderer = new FakeRenderer();
    await runSection([trig], { state, renderer });
    expect(bagCount(state, 29)).toBe(1);
    // 결과 화면(`0x44d5ff`, renderer.battleVictory)에 전리품 이름이 넘어간다(D15).
    expect(renderer.calls.some((c) => c.method === 'battleVictory' && (c.args[1] as string[]).includes('이광궁'))).toBe(true);
  });
});

describe('동료 기준 레벨(`0x40c5d2`)', () => {
  function withLevels(levels: number[]): GameState {
    const state = new GameState();
    levels.forEach((lv, id) => {
      state.partyMembers.add(id);
      state.personProgress.set(id, { level: lv, exp: 0, classId: 0 });
    });
    return state;
  }
  it('이미 내림차순이면 위 15명 평균(버림)', () => {
    expect(withLevels([20, 16, 12]).partyBaseLevel()).toBe(16);
    expect(new GameState().partyBaseLevel()).toBe(1);
  });
  it('원작은 거품 정렬의 맞바꿈 임시값을 합계에 남긴다(`0x40c67d`·`0x40c6c9`): 마지막으로 맞바꾼 작은 값이 더해진다', () => {
    // [12, 20]: 맞바꿈 1번(임시 = 12) → 합계 12 + 20 + 12 = 44 → 44/2 = 22(보통 평균이면 16).
    expect(withLevels([12, 20]).partyBaseLevel()).toBe(22);
  });
});
