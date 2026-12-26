// TEST_FLAGS(0x05, 처리기 `0x413b71`): [53,N] + N개(전부 켜짐) + [53,M] + M개(전부 꺼짐).
// S_18 「동쪽 요새」 트리거 @0x513b 의 조건 (53,1),2,(53,2),23,33 = on{2}(군량고 습격을 골랐다) off{23, 33}.
// 23 은 (19,8) 보물 트리거 @0x44c3 이 켜는 플래그라, 보물을 **줍지 않았을 때만** 유인이 걸린다(주우면 안 걸린다).
import { describe, expect, it } from 'vitest';
import type { Instruction } from '../../src/data/eex.js';
import { evalCond } from '../../src/vm/cond.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from './fakeRenderer.js';

const S18_EAST_FORT: Instruction = [0x5170, 0x05, [[53, 1], 2, [53, 2], 23, 33]];

describe('TEST_FLAGS on/off 목록', () => {
  it('S_18 동쪽 요새: 플래그 2 켜짐 + 23·33 꺼짐이면 참', async () => {
    const state = new GameState();
    state.flags[2] = true;
    expect(await evalCond(S18_EAST_FORT, state, new FakeRenderer())).toBe(true);
  });
  it('보물(플래그 23)을 이미 주웠으면 거짓', async () => {
    const state = new GameState();
    state.flags[2] = true;
    state.flags[23] = true;
    expect(await evalCond(S18_EAST_FORT, state, new FakeRenderer())).toBe(false);
  });
  it('군량고 습격(플래그 2)을 고르지 않았으면 거짓', async () => {
    const state = new GameState();
    expect(await evalCond(S18_EAST_FORT, state, new FakeRenderer())).toBe(false);
  });
});
