// 시나리오 흐름: n 짝수 -> R_(n/2).EEX, 홀수 -> S_(n/2).EEX.
// S 파일(전투)은 runFile 이 戦前処理(배치) → 戦中処理(전투 턴 루프, executor.ts runBattleSection) → 戦後処理 순으로
// 돌린다. 승패는 전투 모델·트리거가 정하고(COND_VICTORY/COND_DEFEAT 본문의 대사·플래그·SET_NEXT_SCENARIO·전리품이
// 그대로 반영된다), 디버그 "즉시 승리/패배"는 renderer 가 BattlePhaseControls.forceOutcome 으로 건다.
import { loadHexzmap } from '../data/battleMap.js';
import { readExeOnce } from '../data/exeFile.js';
import type { GameFiles } from '../data/fs.js';
import { parseImsg } from '../data/imsg.js';
import { parseMaster } from '../data/master.js';
import { parseTutorialText } from '../data/tutorialText.js';
import type { SceneRenderer } from '../scene/renderer.js';
import type { DebugHooks } from '../vm/executor.js';
import { BattleDefeatSignal, GameEndSignal, runFile } from '../vm/executor.js';
import { battleTitleFor } from '../scene/battleTitle.js';
import { LoadGameSignal } from '../vm/loadGame.js';
import { hasImsg, setImsg } from '../vm/imsgStore.js';
import { GameState } from '../vm/state.js';
import { recordHeldTreasures } from '../town/personSheet.js';
import { applySavedSettings } from '../scene/hud/gameSettings.js';
import { deserializeGameState, serializeGameState, type SaveSlot } from './saveData.js';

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
  /** 시작 메뉴(처음 켤 때·게임 오버 뒤)를 띄우기 직전 — 고를 때까지 진행 중인 게임이 없다. */
  onStartMenu?(): void;
  onError?(err: unknown): void;
  /** 이긴 전투 뒤 「여기서 저장하겠습니까?」의 시작/끝(null) — 저장해도 되는 경계(state 는 다음 시나리오를 가리킨다). */
  onSavePoint?(info: { battleTitle: string } | null): void;
  /** 시작 메뉴 「저장 데이터를 불러온다」에서 고른 슬롯을 읽는다(main.ts = localStorage). 없거나 못 읽으면 null(메뉴로 돌아간다). */
  loadSlot?(index: number): Pick<SaveSlot, 'gameState' | 'battle' | 'town' | 'settings'> | null;
  /** 게임 종료(게임 오버의 「아니오」, 시작 메뉴 「게임 종료」, 엔딩이 끝난 뒤). 원작은 여기서 프로그램이 끝난다(`0x42e658`). onHalt 다음에 부른다. */
  onQuit?(): void;
}

/** 새 게임 직전처럼 GameState 를 생성자 기본값으로 되돌린다(마스터 데이터 — 장수·병과·아이템 표·지형 — 는 다시 읽지 않고 둔다). */
export function resetGameState(state: GameState): void {
  deserializeGameState(serializeGameState(new GameState()) as Record<string, unknown>, state);
  state.battle = null;
  state.battleResume = null;
  state.townResume = null;
  state.battleDeploy = null;
  state.battleOutcome = null;
  state.battleOverPending = false;
  state.forceScenarioN = null;
  state.nextScenarioSet = false;
  state.talkFlag = false;
  state.talkTargetId = -1;
  state.sortieRequested = false;
  state.townPanelVisible = false;
  state.sortieMaxCount = 1;
  state.sortieForced = [];
  state.sortieExcluded = [];
}

/**
 * 타이틀 그림 + 시작 메뉴(`0x42e352` → `0x41e503`, renderer.showStartMenu)를 돌려 다음 게임을 정한다.
 * 처음 켤 때(`0x42e110` → `0x42e054`)와 게임 오버 「예」 뒤(`0x42e551`)가 같은 길을 쓴다.
 * 새 게임 = state 를 처음으로 되돌리고 진행 번호 0, 불러오기 = 그 슬롯으로 state 를 바꾼다(못 읽으면 메뉴로 돌아간다).
 * @returns true = 게임을 시작한다, false = 「게임 종료」를 골랐다(onHalt·onQuit 는 부르는 쪽이 정한다).
 */
export async function startMenuFlow(renderer: SceneRenderer, state: GameState, hooks: GameLoopHooks): Promise<boolean> {
  for (;;) {
    hooks.onStartMenu?.();
    const choice = await renderer.showStartMenu();
    if (choice.kind === 'quit') return false;
    if (choice.kind === 'new') {
      resetGameState(state);
      state.scenarioN = 0;
      return true;
    }
    if (applySlot(state, hooks, choice.slot)) return true;
  }
}

/** state 를 그 슬롯의 세이브로 바꾼다. 못 읽으면 false(state 는 그대로). */
function applySlot(state: GameState, hooks: GameLoopHooks, index: number): boolean {
  const slot = hooks.loadSlot?.(index) ?? null;
  if (!slot) return false;
  resetGameState(state);
  deserializeGameState(slot.gameState, state);
  recordHeldTreasures(state);
  state.battleResume = slot.battle ?? null;
  state.townResume = slot.town ?? null;
  applySavedSettings(slot.settings);
  return true;
}

/**
 * 게임 중 「불러오기」(LoadGameSignal): 고른 세이브로 이어 간다. 그 사이 슬롯을 읽을 수 없게 됐으면 되돌아갈 게임이 없으므로 시작 메뉴로 간다.
 * @returns false = 시작 메뉴에서 「게임 종료」를 골랐다.
 */
async function loadInGame(renderer: SceneRenderer, state: GameState, hooks: GameLoopHooks, index: number): Promise<boolean> {
  if (applySlot(state, hooks, index)) return true;
  if (await startMenuFlow(renderer, state, hooks)) return true;
  await renderer.showClosing?.();
  hooks.onHalt?.('게임 종료(시작 메뉴)');
  hooks.onQuit?.();
  return false;
}

/**
 * 게임 오버(GAME_OVER 0x0e → BattleDefeatSignal)의 원작 흐름(ekd5-scene-notes.md 10.4, scene/gameOverScreen.ts):
 * 진행 번호 0(`0x42e69d`) → 게임 오버 화면 → 「예」면 시작 메뉴(`0x41e503`) — 새 게임이면 처음부터, 불러오기면 그 세이브부터.
 * 「아니오」나 시작 메뉴 「게임 종료」면 게임이 끝난다. 원작에는 「같은 전투 다시 하기」가 없다.
 * @returns true = 루프를 이어 간다(state 를 새 게임·불러온 세이브로 바꿨다), false = 게임 종료(onHalt·onQuit 를 불렀다).
 */
async function gameOver(renderer: SceneRenderer, state: GameState, hooks: GameLoopHooks, fileName: string): Promise<boolean> {
  state.battleOutcome = null;
  state.battle = null;
  state.forceScenarioN = null;
  state.scenarioN = 0;
  if (await renderer.showGameOver()) {
    if (await startMenuFlow(renderer, state, hooks)) return true;
  }
  await renderer.showClosing?.();
  hooks.onHalt?.(`게임 종료(게임 오버 — ${fileName})`);
  hooks.onQuit?.();
  return false;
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
      if (state.items.length === 0) state.loadItems(master.items);
      if (state.shops.length === 0) state.loadShops(master.shops);
      if (state.tactics.length === 0) state.loadTactics(master.tactics);
      state.loadBattleData(master.classes, master.moveTable, null);
    }
    if (!state.battleGrids) state.battleGrids = loadHexzmap(await files.read('HEXZMAP.E5'));
  } catch (err) {
    hooks.onError?.(err);
  }
  // IMSG.E5 한 번 읽어 세 곳에 쓴다: 퇴각·필살 대사(650…/700…, vm/imsgStore.ts), 전투 이름(250+맵, battleTitle.ts),
  // 장수열전(450+장수, unitInfoView.ts). 못 읽어도 전투는 돈다(대사·제목·열전만 빠진다).
  try {
    if (!hasImsg(state) || state.imsg.length === 0) {
      const records = parseImsg(await files.read('IMSG.E5'));
      setImsg(state, records);
      state.loadImsg(records);
    }
  } catch (err) {
    hooks.onError?.(err);
  }
}

/**
 * GAME_END(n)(`0x417cc6` → `0x42ded0`): 엔딩 연출 뒤 원작은 타이틀로 가지 않고 프로그램이 끝난다(`0x42dcf0(0)`) — 다음에 켤 때 타이틀에 본 엔딩
 * 표시가 뜬다. 웹은 다른 「게임 종료」와 같이 onQuit 으로 데이터 선택 화면(원작을 켜기 전 자리)에 돌아간다. 진행 번호는 건드리지 않는다.
 */
async function ending(files: GameFiles, renderer: SceneRenderer, state: GameState, hooks: GameLoopHooks, n: number): Promise<void> {
  await ensureBattleData(files, state, hooks); // 스태프 명단(IMSG 800~). 엔딩 직전 저장을 불러왔으면 아직 안 읽었다
  await renderer.showEnding(n);
  hooks.onHalt?.(`게임 종료(엔딩 ${n})`);
  hooks.onQuit?.();
}

/** 시나리오 번호 state.scenarioN부터 실행한다. 되돌아갈 다음 번호가 없으면(halt) 멈춘다. */
export async function runGameLoop(files: GameFiles, renderer: SceneRenderer, state: GameState, hooks: GameLoopHooks = {}): Promise<void> {
  state.tutorialText = parseTutorialText(await readExeOnce(files));
  for (;;) {
    // 전투·마을 한복판 저장을 불러온 경우는 그때 돌리던 파일을 다시 연다(state.scenarioN 은 저장 때 값 그대로).
    const n = state.battleResume?.fileScenarioN ?? state.townResume?.fileScenarioN ?? state.scenarioN;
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
        if (err instanceof LoadGameSignal) {
          if (await loadInGame(renderer, state, hooks, err.slot)) continue;
          return;
        }
        if (err instanceof GameEndSignal) {
          await ending(files, renderer, state, hooks, err.n);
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
          state.forceScenarioN = null;
          continue;
        }
        if (await gameOver(renderer, state, hooks, `${name} 없음`)) continue;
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
        if (err instanceof LoadGameSignal) {
          if (await loadInGame(renderer, state, hooks, err.slot)) continue;
          return;
        }
        if (err instanceof GameEndSignal) {
          await ending(files, renderer, state, hooks, err.n);
          return;
        }
        if (err instanceof BattleDefeatSignal) {
          // GAME_OVER(0x0e, ekd5-scene-notes.md 10.4 [확인]): 진행 번호 0 → 게임 오버 화면 → 예: 시작 메뉴, 아니오: 게임 종료.
          if (await gameOver(renderer, state, hooks, name)) continue;
          return;
        }
        hooks.onError?.(err);
        hooks.onHalt?.(`${name} 실행 중 오류`);
        return;
      }
      const won = state.battleOutcome === 'win';
      state.battleOutcome = null;
      state.battle = null;
      // RETURN_TO_GAME 뒤 전후처리가 끝난 다음 다음 시나리오를 정한다(10.0, advanceScenario 참고).
      advanceScenario(state);
      // 이긴 전투가 끝나면 원작은 「여기서 저장하겠습니까?」를 묻는다(`0x450c43` → `0x450da1`, 영상 1053~1063 s:
      // 결과 화면 → 저장 묻기 → 「데이터 보존」 슬롯 창 → 다음 장면 동영상). 다음 파일 시작 전 = 저장해도 되는 경계.
      if (won && renderer.battleSavePrompt) {
        hooks.onSavePoint?.({ battleTitle: battleTitleFor(idx, state.battleNames) });
        await renderer.battleSavePrompt();
        hooks.onSavePoint?.(null);
      }
    }
  }
}
