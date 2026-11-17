// 트리거 선택 규칙(ekd5-scene-notes.md 9.1, `0x412471 Eex_SelectTrigger`): 섹션의 모든 트리거 조건을
// 처음부터 끝까지 평가하고, 참인 트리거 중 **마지막 것**만 실행한다(모두 실행하는 게 아니다).
// 실제 데이터 없이도 검증할 수 있도록 합성 트리거로 테스트한다.
import { describe, expect, it } from 'vitest';
import type { Trigger } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from './fakeRenderer.js';

/** op 0x02(LABEL)은 조건으로 쓰이면 항상 참(cond.ts) — 두 트리거 모두 "참"으로 만든다. */
function alwaysTrueTrigger(label: string, caption: string): Trigger {
  return {
    at: 0,
    label,
    conds: [[0, 0x02, []]],
    body: [
      [0, 0x17, [[5, caption]]], // PLACE_CAPTION(문자열) — renderer.placeCaption 호출을 표식으로 쓴다
      [1, 0, []], // END
    ],
  };
}

describe('트리거 선택: 마지막으로 참인 트리거만 실행', () => {
  it('둘 다 조건이 참이면 마지막 트리거만 실행된다(둘 다 실행되지 않음)', async () => {
    const trigA = alwaysTrueTrigger('A', 'A표시');
    const trigB = alwaysTrueTrigger('B', 'B표시');
    const state = new GameState();
    const renderer = new FakeRenderer();
    await runSection([trigA, trigB], { state, renderer });
    const captions = renderer.calls.filter((c) => c.method === 'placeCaption').map((c) => c.args[0]);
    expect(captions).toEqual(['B표시']);
  });

  it('트리거 순서를 바꾸면 선택도 바뀐다(순서상 마지막이 이긴다)', async () => {
    const trigA = alwaysTrueTrigger('A', 'A표시');
    const trigB = alwaysTrueTrigger('B', 'B표시');
    const state = new GameState();
    const renderer = new FakeRenderer();
    await runSection([trigB, trigA], { state, renderer });
    const captions = renderer.calls.filter((c) => c.method === 'placeCaption').map((c) => c.args[0]);
    expect(captions).toEqual(['A표시']);
  });

  it('하나만 조건이 참이면 그것만 실행된다', async () => {
    const trigFalse: Trigger = {
      at: 0,
      label: 'F',
      // TEST_FLAGS(0x05): ON 1개(999, 평소 꺼져 있음) -> 거짓
      conds: [[0, 0x05, [[53, 1], [53, 999], [53, 0]]]],
      body: [
        [0, 0x17, [[5, 'F표시']]],
        [1, 0, []],
      ],
    };
    const trigTrue = alwaysTrueTrigger('T', 'T표시');
    const state = new GameState();
    const renderer = new FakeRenderer();
    await runSection([trigFalse, trigTrue], { state, renderer });
    const captions = renderer.calls.filter((c) => c.method === 'placeCaption').map((c) => c.args[0]);
    expect(captions).toEqual(['T표시']);
  });
});
