// 시나리오 흐름: n 짝수 -> R_(n/2).EEX, 홀수 -> S_(n/2).EEX.
// S 파일(전투)은 전투 자체(유닛 조작·AI)는 스텁(승리/패배 버튼)이지만, 결과가 정해지면 그 S 파일의
// 전후처리(戦後処理) 스크립트를 실제로 돌려 COND_VICTORY/COND_DEFEAT 본문의 이야기 효과(대사·플래그·
// SET_NEXT_SCENARIO·전리품)를 반영한다(Track A 2번, ekd5-analysis.md 4.7 + 실제 S_06/S_07/S_27 덤프 근거).
import type { GameFiles } from '../data/fs.js';
import type { SceneRenderer } from '../scene/renderer.js';
import type { DebugHooks } from '../vm/executor.js';
import { BattleDefeatSignal, GameEndSignal, runFile } from '../vm/executor.js';
import type { GameState } from '../vm/state.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/**
 * 파일 하나가 끝난 뒤 다음에 실행할 시나리오 번호를 정한다(ekd5-scene-notes.md 10.0 "반환 4" 처리처
 * [확인]): SET_NEXT_SCENARIO(0x11)가 이 파일 안에서 호출됐든 안 했든 **항상 scenarioN+1**이 다음
 * 번호다(자연 진행 n+1도 같은 증가라서 한 규칙으로 묶인다). `state.forceScenarioN`(디버그 점프)은
 * 예외: 이 파일이 스스로 SET_NEXT_SCENARIO를 부르지 않았을 때만 그 값을 그대로(+1 없이) 쓴다 — 파일이
 * 스스로 분기했으면 그 값이 우선한다(main.ts jumpTo 주석).
 */
function advanceScenario(state: GameState): void {
  if (state.forceScenarioN !== null && !state.nextScenarioSet) {
    state.scenarioN = state.forceScenarioN;
  } else {
    state.scenarioN = state.scenarioN + 1;
  }
  state.forceScenarioN = null;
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
      // RETURN_TO_GAME(0x0d) → 마지막 섹션 뒤 진행 번호(상태+7) +1 → 다음 EEX(ekd5-scene-notes.md 9.1/10.0).
      advanceScenario(state);
    } else {
      const idx = Math.floor(n / 2);
      const name = `S_${pad2(idx)}.EEX`;
      hooks.onScenario?.(n, name);
      // 전투 자체(유닛 조작)는 스텁: 승리/패배만 먼저 고른다(실제 전투 시뮬레이션은 M1/Track A 범위 밖).
      const result = await renderer.showBattleResultOverlay();
      state.battleOutcome = result;
      let bytes: Uint8Array;
      try {
        bytes = await files.read(name);
      } catch (err) {
        // S 파일이 없으면(데이터 세트가 일부만 있는 등) 기존 스텁 동작으로 대신한다.
        hooks.onError?.(err);
        if (result === 'win') {
          state.scenarioN = n + 1;
          state.forceScenarioN = null;
          continue;
        }
        const choice = await renderer.showGameOver();
        state.battleOutcome = null;
        if (choice === 'retry') continue;
        hooks.onHalt?.(`패배 — 게임 오버(${name} 없음)`);
        return;
      }
      state.nextScenarioSet = false;
      try {
        // COND_VICTORY/COND_DEFEAT(0x42/0x43, cond.ts) 트리거 본문 + 뒤따르는 전후처리(戦後処理) 섹션을
        // 같은 runFile 파이프라인으로 돌린다. 전투 중(戦中処理)의 턴/유닛 조건들은 evalCond가 미구현으로
        // 처리해 항상 거짓이 되므로(cond.ts default), 자동으로 건너뛰고 로그만 남는다.
        await runFile(bytes, { state, renderer, debug: hooks }, name);
      } catch (err) {
        state.battleOutcome = null;
        if (err instanceof GameEndSignal) {
          await renderer.showEnding(err.n);
          hooks.onHalt?.(`게임 종료(엔딩 ${err.n})`);
          return;
        }
        if (err instanceof BattleDefeatSignal) {
          // GAME_OVER(0x0e, ekd5-scene-notes.md 10.4 [확인]): 원작은 진행 번호를 0으로 되돌리고
          // LOGO.E5를 보여준 뒤 "한번 더 플레이하시겠습니까?" → 예: 시작 메뉴(불러오기 등)부터,
          // 아니오: 게임 종료다. 이 재구현에는 타이틀/불러오기 화면이 없어(M1 범위 밖) 그 전체 흐름을
          // 그대로 옮기지 않았다 — 대신 "같은 전투를 다시 고른다"는 재시작을 원작에 없는 편의 기능으로
          // 추가해 뒀다(과제 지시, 둘 다 showGameOver()가 묻는다).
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
      // RETURN_TO_GAME 뒤 전후처리가 끝난 다음 다음 시나리오를 정한다(10.0, advanceScenario 참고).
      advanceScenario(state);
    }
  }
}
