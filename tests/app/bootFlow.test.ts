// 처음 켤 때의 원작 흐름(EKD5.EXE `0x42e065`): LOGO.AVI(`0x42e10b`, 원본 폴더에 없음) → 타이틀 그림(`0x42e110` `0x42e352`)
// → 바깥 루프 시작 메뉴(`0x42e054` → `0x42e544` → `0x41e503`). 웹은 데이터 선택 화면 「시작」(번호 0) 뒤에 이 흐름을 탄다.
// 0 이 아닌 번호·이어하기·URL `?start=N` 은 테스트·디버그용 바로 진입(타이틀 건너뜀).
import { describe, expect, it } from 'vitest';
import { startMenuFlow, type GameLoopHooks } from '../../src/app/gameLoop.js';
import { serializeGameState } from '../../src/app/saveData.js';
import { skipTitleForScenario, startParam } from '../../src/app/startScreen.js';
import type { StartMenuChoice } from '../../src/scene/renderer.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function run(menu: StartMenuChoice[], slots: Record<number, GameState> = {}, state = new GameState()) {
  const renderer = new FakeRenderer({ startMenuAnswers: menu });
  const loaded: number[] = [];
  const hooks: GameLoopHooks = {
    loadSlot: (i) => {
      loaded.push(i);
      const s = slots[i];
      return s ? { gameState: serializeGameState(s) } : null;
    },
  };
  return { renderer, state, loaded, done: startMenuFlow(renderer, state, hooks) };
}

describe('처음 켤 때: 타이틀 그림 → 시작 메뉴', () => {
  it('「새로운 게임을 시작한다」 → 진행 번호 0, state 처음 값', async () => {
    const state = new GameState();
    state.gold = 999;
    const t = run([{ kind: 'new' }], {}, state);
    expect(await t.done).toBe(true);
    expect(t.renderer.calls.filter((c) => c.method === 'showStartMenu')).toHaveLength(1);
    expect(state.scenarioN).toBe(0);
    expect(state.gold).toBe(0);
  });

  it('「저장 데이터를 불러온다」 → 그 슬롯의 state 로 시작', async () => {
    const saved = new GameState();
    saved.scenarioN = 12;
    saved.gold = 345;
    const t = run([{ kind: 'load', slot: 4 }], { 4: saved });
    expect(await t.done).toBe(true);
    expect(t.loaded).toEqual([4]);
    expect(t.state.scenarioN).toBe(12);
    expect(t.state.gold).toBe(345);
  });

  it('못 읽는 슬롯이면 메뉴로 돌아가고, 「게임 종료」면 false', async () => {
    const t = run([{ kind: 'load', slot: 1 }, { kind: 'quit' }]);
    expect(await t.done).toBe(false);
    expect(t.renderer.calls.filter((c) => c.method === 'showStartMenu')).toHaveLength(2);
  });
});

describe('데이터 선택 화면의 바로 진입(테스트·디버그용)', () => {
  it('「시작」 번호 0 = 원작 흐름(타이틀·시작 메뉴), 그 밖의 번호 = 바로 진입', () => {
    expect(skipTitleForScenario(0)).toBe(false);
    expect(skipTitleForScenario(1)).toBe(true);
    expect(skipTitleForScenario(36)).toBe(true);
  });

  it('URL ?start=N', () => {
    expect(startParam('?dataUrl=/__ekd5/&start=0')).toBe(0);
    expect(startParam('?dataUrl=/__ekd5/&start=37')).toBe(37);
    expect(startParam('?dataUrl=/__ekd5/')).toBeNull();
    expect(startParam('?start=')).toBeNull();
    expect(startParam('?start=x')).toBeNull();
    expect(startParam('?start=-1')).toBeNull();
  });
});
