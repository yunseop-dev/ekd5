// 사용자 보고 4·5: S_00(영천 전투) 첫 대화(戦前処理 연출)가 다 끝난 뒤 승리 목표 창(SHOW_CONDITIONS_WND, 0x1a)이
// 나와야 하는데 미구현 로그만 남고 화면에 아무것도 안 떴다. 디스패처 표 `0x4134ff`[0x1a] → 스텁 `0x412fb0` →
// 핸들러 `0x41600d`→`0x44dd7e`(전투 중일 때만 그린다)로 확인했다. 실제 S_00.EEX @0x3126 의 본문은
// '장보와 장량을 쓰러뜨려라!'이고, BATTLE_CONDITIONS(0x19, @0x1e2e, "승리조건…패배조건" 긴 안내문)와는
// 별개 — 0x19 핸들러(`0x415fd0`)는 텍스트를 백로그에만 복사하고 창을 그리지 않는다(이미 구현된 showMessage
// 그대로 둔다).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { parseMaster } from '../../src/data/master.js';
import { runFile } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function stateWithMaster(): GameState {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  return state;
}

describe.skipIf(!hasDataDir)('S_00 승리 목표 창(SHOW_CONDITIONS_WND 0x1a)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('첫 대화(튜토리얼 포함)가 끝난 뒤 showConditionsWindow가 실제 본문으로 호출된다', async () => {
    // SHOW_CONDITIONS_WND(S_00 @0x3126)는 section 0(戦前処理) 안이 아니라 "黄巾賊混乱"→"劉備会話"→
    // "曹操軍登場"(전투 중 트리거) 체인 끝에 있다 — 기본 FakeRenderer(첫 플레이어 페이즈 즉시 승리)로는 그
    // 체인에 닿기 전에 전투가 끝나 버린다. s00-fx.test.ts 와 같은 드라이버로 1턴까지 진행해야 한다.
    const state = stateWithMaster();
    let checked = false;
    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        if (session.turn === 1 && !checked) {
          checked = true;
          for (const id of [146, 147]) session.unitOfPerson(id)!.hp = 0;
          await controls.unitActionDone();
        }
      },
    });
    await runFile(readFile('S_00.EEX'), { state, renderer }, 'S_00.EEX');

    const calls = renderer.calls;
    const iCondMsg = calls.findIndex(
      (c) => c.method === 'setBattleConditions' && (c.args[0] as string).startsWith('승리조건'),
    );
    const iCond = calls.findIndex((c) => c.method === 'showConditionsWindow');
    expect(iCond).toBeGreaterThan(-1);
    expect(calls[iCond]!.args).toEqual(['장보와 장량을 쓰러뜨려라!']);
    // BATTLE_CONDITIONS(0x19, 글을 보관만 한다, setBattleConditions)가 먼저(戦前処理 대화 중) 나오고, 그 뒤
    // "黄巾賊混乱→劉備会話→曹操軍登場" 체인 끝에 SHOW_CONDITIONS_WND(0x1a, showConditionsWindow)가 나온다.
    expect(iCondMsg).toBeGreaterThan(-1);
    expect(iCond).toBeGreaterThan(iCondMsg);
    // 원작 `0x415fd0` 은 글을 옮겨 둘 뿐 화면에 띄우지 않는다.
    expect(calls.filter((c) => c.method === 'showMessage' && String(c.args[0]).startsWith('승리조건'))).toEqual([]);

    // 0x1a가 더 이상 미구현 로그에 남지 않는다.
    expect(renderer.unimplementedOps.filter((u) => u.op === 0x1a)).toEqual([]);
  });
});
