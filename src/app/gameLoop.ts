// 시나리오 흐름: n 짝수 -> R_(n/2).EEX, 홀수 -> S_(n/2).EEX.
// S 파일은 M1 범위 밖이라 실행하지 않고 전투 결과 스텁 오버레이만 보여준다.
import type { GameFiles } from '../data/fs.js';
import type { SceneRenderer } from '../scene/renderer.js';
import type { DebugHooks } from '../vm/executor.js';
import { runFile } from '../vm/executor.js';
import type { GameState } from '../vm/state.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface GameLoopHooks extends DebugHooks {
  onScenario?(n: number, fileName: string): void;
  onHalt?(reason: string): void;
  onError?(err: unknown): void;
}

/** 시나리오 번호 state.scenarioN부터 실행한다. 되돌아갈 다음 번호가 없으면(halt) 멈춘다. */
export async function runGameLoop(files: GameFiles, renderer: SceneRenderer, state: GameState, hooks: GameLoopHooks = {}): Promise<void> {
  for (;;) {
    const n = state.scenarioN;
    if (n % 2 === 0) {
      const idx = Math.floor(n / 2);
      const name = `R_${pad2(idx)}.EEX`;
      hooks.onScenario?.(n, name);
      let bytes: Uint8Array;
      try {
        bytes = await files.read(name);
      } catch (err) {
        hooks.onError?.(err);
        hooks.onHalt?.(`${name}을 찾을 수 없음`);
        return;
      }
      state.nextScenarioSet = false;
      await runFile(bytes, { state, renderer, debug: hooks }, name);
      if (!state.nextScenarioSet) {
        hooks.onHalt?.(`${name} 끝 — 다음 시나리오 번호를 지정하지 않음`);
        return;
      }
    } else {
      const idx = Math.floor(n / 2);
      hooks.onScenario?.(n, `S_${pad2(idx)}.EEX(스텁)`);
      const result = await renderer.showBattleResultOverlay();
      if (result === 'win') {
        state.scenarioN = n + 1;
      } else {
        renderer.showGameOver();
        hooks.onHalt?.('패배 — 게임 오버');
        return;
      }
    }
  }
}
