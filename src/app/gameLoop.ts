// 시나리오 흐름: n 짝수 -> R_(n/2).EEX, 홀수 -> S_(n/2).EEX.
// S 파일(전투)은 runFile 이 戦前処理(배치) → 戦中処理(전투 턴 루프, executor.ts runBattleSection) → 戦後処理 순으로
// 돌린다. 승패는 전투 모델·트리거가 정하고(COND_VICTORY/COND_DEFEAT 본문의 대사·플래그·SET_NEXT_SCENARIO·전리품이
// 그대로 반영된다), 디버그 "즉시 승리/패배"는 renderer 가 BattlePhaseControls.forceOutcome 으로 건다.
import { loadHexzmap } from '../data/battleMap.js';
import type { GameFiles } from '../data/fs.js';
import { parseMaster } from '../data/master.js';
import type { SceneRenderer } from '../scene/renderer.js';
import type { DebugHooks } from '../vm/executor.js';
import { BattleDefeatSignal, GameEndSignal, runFile } from '../vm/executor.js';
import type { GameState } from '../vm/state.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export interface GameLoopHooks extends DebugHooks {
  onScenario?(n: number, fileName: string): void;
  onHalt?(reason: string): void;
  onError?(err: unknown): void;
}

/**
 * 전투에 필요한 데이터(DATA.E5 장수·병과·이동 표, HEXZMAP.E5 지형)를 아직 안 읽었으면 읽는다.
 * 못 읽어도 전투는 돈다(세션이 자리표시 HP 를 쓰고 이동 범위만 없다) — 오류는 훅으로만 알린다.
 */
async function ensureBattleData(files: GameFiles, state: GameState, hooks: GameLoopHooks): Promise<void> {
  try {
    if (state.classes.length === 0 || state.persons.length === 0) {
      const master = parseMaster(await files.read('DATA.E5'));
      if (state.persons.length === 0) state.loadPersons(master.persons);
      state.loadBattleData(master.classes, master.moveTable, null);
    }
    if (!state.battleGrids) state.battleGrids = loadHexzmap(await files.read('HEXZMAP.E5'));
  } catch (err) {
    hooks.onError?.(err);
  }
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
      try {
        await runFile(bytes, { state, renderer, debug: hooks }, name);
      } catch (err) {
        if (err instanceof GameEndSignal) {
          await renderer.showEnding(err.n);
          hooks.onHalt?.(`게임 종료(엔딩 ${err.n})`);
          return;
        }
        hooks.onError?.(err);
        hooks.onHalt?.(`${name} 실행 중 오류`);
        return;
      }
      // RETURN_TO_GAME(0x0d) → 마지막 섹션 뒤 진행 번호(상태+7) +1 → 다음 EEX(ekd5-scene-notes.md 9.1).
      // SET_NEXT_SCENARIO(0x11)가 호출됐으면(특정 분기 점프) 그 값이 우선한다.
      if (!state.nextScenarioSet) state.scenarioN = n + 1;
    } else {
      const idx = Math.floor(n / 2);
      const name = `S_${pad2(idx)}.EEX`;
      hooks.onScenario?.(n, name);
      state.battleOutcome = null;
      let bytes: Uint8Array;
      try {
        bytes = await files.read(name);
      } catch (err) {
        // S 파일이 없으면(데이터 세트가 일부만 있는 등) 전투를 돌릴 수 없으니 예전 스텁처럼 승패만 묻는다.
        hooks.onError?.(err);
        const result = await renderer.showBattleResultOverlay();
        if (result === 'win') {
          state.scenarioN = n + 1;
          continue;
        }
        const choice = await renderer.showGameOver();
        state.battleOutcome = null;
        if (choice === 'retry') continue;
        hooks.onHalt?.(`패배 — 게임 오버(${name} 없음)`);
        return;
      }
      state.nextScenarioSet = false;
      await ensureBattleData(files, state, hooks);
      try {
        // 戦前処理 → 전투 턴 루프(戦中処理) → 戦後処理. 결과는 루프가 state.battleOutcome 에 적는다.
        await runFile(bytes, { state, renderer, debug: hooks }, name);
      } catch (err) {
        state.battleOutcome = null;
        state.battle = null;
        if (err instanceof GameEndSignal) {
          await renderer.showEnding(err.n);
          hooks.onHalt?.(`게임 종료(엔딩 ${err.n})`);
          return;
        }
        if (err instanceof BattleDefeatSignal) {
          // GAME_OVER(0x0e): 원작은 대부분 여기서 게임 오버다. 같은 전투를 다시 고를 수 있게 해준다.
          const choice = await renderer.showGameOver();
          if (choice === 'retry') continue;
          hooks.onHalt?.(`패배 — 게임 오버(${name})`);
          return;
        }
        hooks.onError?.(err);
        hooks.onHalt?.(`${name} 실행 중 오류`);
        return;
      }
      state.battleOutcome = null;
      state.battle = null;
      // RETURN_TO_GAME 뒤 전후처리가 SET_NEXT_SCENARIO를 부르지 않았으면 자연 진행(n+1).
      if (!state.nextScenarioSet) state.scenarioN = n + 1;
    }
  }
}
