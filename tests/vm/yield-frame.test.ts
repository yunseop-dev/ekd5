// 0x1e(WAIT_ANIM?/YIELD_FRAME)·PERSON_MOVE(0x32) 뒤 대기: 걷는 액터가 멈출 때까지 다음 명령을 실행하지
// 않는다(ekd5-scene-notes.md 9.0 미해결1/9.1). FakeRenderer를 "가짜 시계"로 써서 걷기 완료를 수동으로
// 제어하고, waitForActorsIdle()이 정말 막는지/뚫는지를 확인한다.
import { describe, expect, it } from 'vitest';
import type { Trigger } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from './fakeRenderer.js';

function moveInstr(personId: number, x: number, y: number, dir: number, at = 0): Trigger['body'][number] {
  // PERSON_MOVE(0x32) PROG = [64,2,4,4,4,43] -> a(1)=person a(3)=x a(4)=y a(5)=dir(executor.ts 참고).
  return [at, 0x32, [[64, 0xffff], [2, personId], [4, 0], [4, x], [4, y], [43, dir]]];
}
function markerInstr(at: number): Trigger['body'][number] {
  return [at, 0x3d, []]; // ITEM_GET — renderer.showMessage 호출을 표식으로 쓴다
}

function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

describe('0x1e YIELD_FRAME: 걷기 완료 대기', () => {
  it('명시적 0x1e는 걷기가 끝날 때까지 다음 명령을 막는다', async () => {
    const trig: Trigger = {
      at: 0,
      label: null,
      conds: [],
      body: [moveInstr(1, 10, 10, 0, 0), [1, 0x1e, []], markerInstr(2), [3, 0, []]],
    };
    const renderer = new FakeRenderer({ autoFinishMoves: false });
    const state = new GameState();
    const done = runSection([trig], { state, renderer });
    await flush();
    await flush();
    expect(renderer.calls.some((c) => c.method === 'movePerson')).toBe(true);
    expect(renderer.calls.some((c) => c.method === 'waitForActorsIdle')).toBe(true);
    expect(renderer.calls.some((c) => c.method === 'showMessage')).toBe(false);
    renderer.finishMoves();
    await done;
    expect(renderer.calls.some((c) => c.method === 'showMessage')).toBe(true);
  });

  it('PERSON_MOVE 뒤 바로 다른 명령이 오면(명시적 0x1e 없이도) 걷기 완료까지 막는다(마지막 0x32는 양보)', async () => {
    const trig: Trigger = {
      at: 0,
      label: null,
      conds: [],
      body: [moveInstr(1, 10, 10, 0, 0), markerInstr(1), [2, 0, []]],
    };
    const renderer = new FakeRenderer({ autoFinishMoves: false });
    const state = new GameState();
    const done = runSection([trig], { state, renderer });
    await flush();
    await flush();
    expect(renderer.calls.some((c) => c.method === 'showMessage')).toBe(false);
    renderer.finishMoves();
    await done;
    expect(renderer.calls.some((c) => c.method === 'showMessage')).toBe(true);
  });

  it('연속된 PERSON_MOVE는 동시에 출발하고(각각 바로 반환), 마지막 것만 걷기 대기를 건다', async () => {
    const trig: Trigger = {
      at: 0,
      label: null,
      conds: [],
      body: [moveInstr(1, 10, 10, 0, 0), moveInstr(2, 5, 5, 0, 1), markerInstr(2), [3, 0, []]],
    };
    const renderer = new FakeRenderer({ autoFinishMoves: false });
    const state = new GameState();
    const done = runSection([trig], { state, renderer });
    await flush();
    await flush();
    const moveCalls = renderer.calls.filter((c) => c.method === 'movePerson');
    expect(moveCalls.length).toBe(2); // 둘 다 이미 호출됨(동시 출발)
    expect(renderer.calls.some((c) => c.method === 'showMessage')).toBe(false);
    renderer.finishMoves();
    await done;
    expect(renderer.calls.some((c) => c.method === 'showMessage')).toBe(true);
  });
});
