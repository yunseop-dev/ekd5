// Milestone 1: 장면(드라마 파트) 플레이어. 시작 화면 -> 데이터 로드 -> VM 실행 -> 디버거.
// Milestone 2: ?editor 쿼리로 들어오면 모드/스크립트 편집기(app/editor.ts)를 대신 띄운다.
import { Application } from 'pixi.js';
import './app/style.css';
import { createSaveAvailabilityTracker } from './app/saveAvailability.js';
import { createSaveContext } from './app/saveContext.js';
import { deserializeGameState } from './app/saveData.js';
import { applySavedSettings } from './scene/hud/gameSettings.js';
import { loadSlot } from './app/saveStorage.js';
import { mountSaveUI } from './app/saveUI.js';
import { mountDebugPanel } from './app/debugPanel.js';
import { mountEditor } from './app/editor.js';
import { runGameLoop, startMenuFlow, type GameLoopHooks } from './app/gameLoop.js';
import { mountStartScreen } from './app/startScreen.js';
import { mountMenuBar } from './scene/hud/menuBar.js';
import { PixiRenderer, setDevTimeScale } from './scene/pixiRenderer.js';
import { restoreStateForScenarioJump } from './vm/scenarioRestore.js';
import { recordHeldTreasures } from './town/personSheet.js';
import { GameState } from './vm/state.js';
import { openSystemRecord } from './vm/systemRecord.js';

async function main(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) throw new Error('#app 요소를 찾을 수 없음');

  // 개발 전용: ?fast=20 같은 쿼리로 WAIT/타이핑/걷기 연출을 배속한다(Playwright로 장면을 빠르게 훑어볼 때만).
  if (import.meta.env.DEV) {
    const fast = Number(new URLSearchParams(location.search).get('fast'));
    if (fast > 1) setDevTimeScale(fast);
  }
  if (new URLSearchParams(location.search).has('editor')) {
    mountEditor(app);
    return;
  }

  const { files, scenarioN, resumeState, resumeBattle: resumedBattle, resumeTown: resumedTown, resumeSettings, skipTitle } = await mountStartScreen(app);

  app.innerHTML = '';
  const gameWrap = document.createElement('div');
  gameWrap.id = 'ekd5-game';
  const canvasHost = document.createElement('div');
  canvasHost.id = 'ekd5-canvas-host';
  const debugHost = document.createElement('div');
  const saveHost = document.createElement('div');
  gameWrap.appendChild(canvasHost);
  gameWrap.appendChild(debugHost);
  app.appendChild(gameWrap);
  app.appendChild(saveHost);

  const pixiApp = new Application();
  // 효과 혼합 셰이더(scene/fxBlendFilter.ts)가 이미 그린 화면을 읽으므로 WebGL 과 back buffer 를 쓴다.
  await pixiApp.init({ width: 640, height: 480, backgroundColor: 0x000000, antialias: false, preference: 'webgl', useBackBuffer: true });
  canvasHost.appendChild(pixiApp.canvas as HTMLCanvasElement);
  (pixiApp.canvas as HTMLCanvasElement).style.display = 'block';
  (pixiApp.canvas as HTMLCanvasElement).style.width = '960px';
  (pixiApp.canvas as HTMLCanvasElement).style.height = '720px';

  const state = new GameState();
  state.record = openSystemRecord();
  const renderer = new PixiRenderer(pixiApp, files, state);
  await renderer.preload();
  if (resumeState) {
    // "이어하기": 저장된 스냅샷을 그대로 되먹인다(scenarioN 포함) — 정적 재스캔(restoreStateForScenarioJump)보다
    // 정확하다(실제로 겪은 분기 그대로다). 전투 중 세이브면 전투 상태를 따로 들고 가 그 자리에서 잇는다.
    deserializeGameState(resumeState, state);
    applySavedSettings(resumeSettings);
    recordHeldTreasures(state);
    state.battleResume = resumedBattle ?? null;
    state.townResume = resumedTown ?? null;
  } else {
    // 0이 아닌 번호로 바로 시작하는 것도 "점프"다 — 얼굴 플래그·나이 단계를 앞 R 파일들에서 복원한다.
    if (scenarioN > 0) await restoreStateForScenarioJump(files, state, scenarioN);
    state.scenarioN = scenarioN;
  }

  const panel = mountDebugPanel(debugHost, state, () => renderer.currentBgmTrack);
  const saveAvailability = createSaveAvailabilityTracker(panel.hooks);
  const saveContext = createSaveContext(state, saveAvailability, renderer);
  mountSaveUI(saveHost, saveContext, saveAvailability, (cb) => saveAvailability.onChange(cb));
  // 원작 창 메뉴바(파일/기능/정보, D16) — 캔버스 바로 위. 저장·불러오기는 게임 안 창(338·337), 세이브 파일 내보내기·가져오기는 옆의 저장 패널.
  mountMenuBar(canvasHost, { modeInput: () => renderer.modeInput(), run: (cmd) => renderer.runCommand(cmd) });
  // 툴바·메뉴 「저장」과 승리 뒤 「여기서 저장하겠습니까?」의 「예」가 여는 「데이터 보존」 창.
  renderer.saveStore = saveContext;
  renderer.onUnimplemented = (op, name, at) => {
    const ul = debugHost.querySelector('#dbg-unimpl');
    if (ul) {
      const li = document.createElement('li');
      li.textContent = `0x${op.toString(16)} ${name} @${at}`;
      ul.appendChild(li);
      while (ul.children.length > 50) ul.removeChild(ul.firstChild!);
    }
  };

  let running = false;
  // 처음 켤 때의 원작 흐름(`0x42e065`): LOGO.AVI(`0x42e10b` → `0x42e510` → `0x421dd1`) → 타이틀 그림(`0x42e110` `0x42e352`)
  // → 바깥 루프의 시작 메뉴(`0x42e054` → `0x42e544` → `0x41e503`). LOGO.AVI 는 원본 설치 폴더에 없어(CD 쪽 파일 — EXE 에
  // 「LOGO.AVI」「OPEN.AVI」「END.AVI」 이름만 있다) 건너뛴다. 데이터 선택 화면의 바로 진입(skipTitle)이면 이 단계 없이 들어간다.
  let titleFirst = !skipTitle;
  async function startLoop(): Promise<void> {
    if (running) return;
    running = true;
    const hooks: GameLoopHooks = {
      ...saveAvailability.hooks,
      // 시작 메뉴 「저장 데이터를 불러온다」(처음 켤 때·게임 오버 뒤): 게임 안 「데이터 보존」 창과 같은 슬롯(localStorage).
      loadSlot: (i) => loadSlot(i),
      // 게임 종료(게임 오버 「아니오」·시작 메뉴 「게임 종료」·엔딩 뒤 `0x42dcf0(0)`): 원작은 프로그램이 끝난다(`0x42e658`). 웹은 메뉴 「게임 종료」와
      // 같이 게임 화면을 닫고 데이터 선택 화면(원작을 켜기 전 자리)으로 돌아간다.
      onQuit: () => location.reload(),
    };
    if (titleFirst) {
      titleFirst = false;
      if (!(await startMenuFlow(renderer, state, hooks))) {
        await renderer.showClosing();
        hooks.onHalt?.('게임 종료(시작 메뉴)');
        hooks.onQuit?.();
        running = false;
        return;
      }
    }
    await runGameLoop(files, renderer, state, hooks);
    running = false;
  }

  /** 디버거 점프 입력·window.__ekd5.jump 공용: n 이전 R 파일에서 얼굴 플래그·나이 단계를 복원한 뒤 이어간다. */
  async function jumpTo(n: number): Promise<void> {
    await restoreStateForScenarioJump(files, state, n);
    state.scenarioN = n; // 디버거 표시용 — 아래 running 분기가 실제 로드 시점을 정한다.
    if (running) {
      // 실행 중인 파일이 있으면 그 파일이 끝날 때까지 기다렸다가 이 번호로 이어간다(강제 중단은 하지
      // 않음). forceScenarioN은 그 파일이 끝나는 시점(advanceScenario, gameLoop.ts)에 한 번만 소비된다.
      // 단, 그 파일이 스스로 SET_NEXT_SCENARIO를 호출하면 그 값이 우선한다.
      state.forceScenarioN = n;
    }
    void startLoop();
  }
  panel.onJump((n) => void jumpTo(n));
  void startLoop();

  // 개발 전용 디버그 헬퍼(Playwright 등으로 특정 대사까지 빨리 넘길 때): 운영 빌드에는 포함되지 않는다.
  if (import.meta.env.DEV) {
    (window as unknown as { __ekd5: unknown }).__ekd5 = {
      state,
      jump: (n: number) => jumpTo(n),
      /** 클릭 1회(타자 효과 즉시 완료 또는 다음 대사로 넘김)와 같은 효과. */
      advance: () => ['pointerdown', 'pointerup'].forEach((t) => (pixiApp.canvas as HTMLCanvasElement).dispatchEvent(new PointerEvent(t, { bubbles: true }))),
      dialogText: () => renderer.debugDialogText(),
      /** 이름 말풍선(NameTip)이 지금 보이는지(Track A 1번). */
      hoverTipVisible: () => renderer.debugHoverTipVisible(),
      /** 하단 띠(NARRATION) 상태: { visible, text }. */
      narration: () => renderer.debugNarration(),
      /** 전투 화면 상태: { visible, scroll, mode, selected }. */
      battleView: () => renderer.debugBattleView(),
      /** 전투 칸 (x, y)의 캔버스(640×480) 좌표 가운데 — 클릭 위치 계산용. */
      battleCellToStage: (x: number, y: number) => renderer.debugBattleCellToStage(x, y),
      /** 전투 칸 (x, y)가 가운데 오도록 스크롤. */
      battleScrollTo: (x: number, y: number) => renderer.debugBattleScrollTo(x, y),
      /** 진행 중인 전투 페이즈에 즉시 승리/패배(디버그 패널 버튼과 같은 경로). */
      battleForce: (result: 'win' | 'lose') => renderer.debugForceBattleOutcome(result),
      /** 지금 클릭 가능한 전투 메뉴/확인창 히트 영역(Playwright 로 메뉴 버튼을 좌표로 클릭할 때). */
      battleHits: () => renderer.debugBattleHits(),
      /** 공격/책략/도구 대상 선택 중 고를 수 있는 칸 목록(Playwright 로 유효한 대상 칸을 찾을 때). */
      battleActionCells: () => renderer.debugBattleActionCells(),
      /** 지금 열려 있는 행동 메뉴 버튼의 라벨 + 좌표(Playwright 로 "공격"/"도구" 등을 라벨로 찾아 클릭할 때). */
      battleMenuButtons: () => renderer.debugBattleMenuButtons(),
      /** 배속을 즉시 바꾼다(브라우저 확인용 — 짧게 보이는 연출을 느리게 보려고 임시로 쓴다). */
      setSpeed: (n: number) => setDevTimeScale(n),
      /** 승리 목표 창(SHOW_CONDITIONS_WND 0x1a)이 보이는지(사용자 보고 4·5 확인용). */
      conditionsWindow: () => renderer.debugConditionsWindow(),
      /** 유닛 정보 창이 보이는지(사용자 보고 9 확인용). */
      unitInfoPanel: () => renderer.debugUnitInfoPanel(),
      /** state.battle 과 렌더러가 실제로 쓰는 세션이 같은 객체인지(진단용). */
      battleSessionsMatch: () => renderer.debugBattleSessionsMatch(),
      /** Playwright 등에서 저장/안전 여부를 UI 클릭 없이 바로 확인할 때. */
      saveAvailable: () => saveContext.canSave(),
      saveToSlot: (i: number) => saveContext.save(i),
      /** AI 페이즈 빨리 감기 켜기/끄기(phase 2b, 테스트 전용). */
      battleAiFastForward: (on: boolean) => renderer.setBattleAiFastForward(on),
      /** 일기토 화면이 떠 있는지(Playwright 스크린샷 시점 확인용). */
      duelVisible: () => renderer.debugDuelVisible(),
      /** 전투 시작 배너("OO 전투")가 떠 있는지 + 글자(과제 g5-24, browse/Playwright 스크린샷 시점 확인용). */
      battleBanner: () => renderer.debugBattleBanner(),
      /** 지금 프레임을 base64 PNG로(과제 g5-24 확인용 — canvas.toDataURL은 WebGL 버퍼가 이미 비워져 있어
       * Pixi의 extract API로 직접 뽑는다. 짧게 떴다 사라지는 배너처럼 외부 CLI 왕복 지연보다 빨리 캡처해야
       * 할 때 쓴다). */
      screenshotBase64: async () => pixiApp.renderer.extract.base64(pixiApp.stage),
      /** 연출 배속 런타임 조정(?fast= 와 같은 스케일, 1 = 정상 속도). Playwright 스크린샷 검증 전용. */
      timeScale: (n: number) => setDevTimeScale(n),
      /** 대사창을 즉시 띄운다(스크립트 진행과 무관, 비트맵 글꼴 확인용 Playwright 스크린샷 전용). */
      debugShowDialog: (speakerId: number | undefined, name: string, body: string) => void renderer.showDialog(speakerId, name, body),
      /** 선택지를 즉시 띄운다(Playwright 스크린샷 전용 — 실제 선택지는 전투 중 조건에서만 나온다). */
      debugShowChoice: (lines: string[]) => void renderer.showChoice(lines, 0),
      /** 선택지 i번 줄 강조(마우스 올림과 같은 그림, 헤드리스 확인용). */
      debugHoverChoice: (i: number) => renderer.debugHoverChoice(i),
      /** 선택지 i번 줄을 누른다(헤드리스 진행용). */
      debugPickChoice: (i: number) => renderer.debugPickChoice(i),
      /** 저장 묻기 상자의 예/아니오를 누른다(헤드리스 확인용). */
      answerSavePrompt: (yes: boolean) => renderer.debugAnswerSavePrompt(yes),
      /** 게임 오버·시작 메뉴 상태: { picture(LOGO.E5 번호), prompt, startMenu, loadDialog }. */
      gameOverScreen: () => renderer.debugGameOverScreen(),
      /** 엔딩 장면: title · page0~25 · producer · closing · closingClick · end(null = 엔딩 아님). */
      ending: () => renderer.debugEnding(),
      /** 「한번 더 플레이하시겠습니까?」 예/아니오. */
      answerGameOver: (yes: boolean) => renderer.debugAnswerGameOver(yes),
      /** 시작 메뉴 단추(0 새 게임·1 불러오기·2 환경 설정·3 게임 종료). */
      startMenuPick: (i: number) => renderer.debugStartMenuPick(i),
      /** 「데이터 불러오기」 창의 줄. */
      loadDialogPick: (i: number) => renderer.debugLoadDialogPick(i),
      /** 맨 앞 창의 「text」 단추 가운데(캔버스 640×480 좌표) — 실제 마우스로 누를 때. */
      buttonCenter: (text: string) => renderer.debugButtonCenter(text),
      /** 전투 타이틀·맵 위 큰 글자 연출이 떠 있는지. */
      overlay: () => renderer.debugOverlay(),
      /** 마을 버튼판 입력 상태(panelVisible·eventMode·modalDepth·talkBusy). */
      townInput: () => renderer.debugTownInput(),
      /** 전투 결과 화면을 바로 띄운다(헤드리스 확인용 — 실제로는 BATTLE_REWARD 가 부른다). */
      debugVictory: (gold: number, loot: string[] = []) => void renderer.battleVictory(gold, loot, false),
      /** 개발 전용: 일기토 시작 화면(VS)만 띄운다(C09 확인용). sides = [적 쪽 personId·classId, 아군 쪽]. */
      debugDuelStart: (a: [number, number], b: [number, number]) =>
        void renderer.duel({
          kind: 'start',
          sides: [
            { side: 0, personId: a[0], slot: 40, classId: a[1], faction: 2, level: 10 },
            { side: 1, personId: b[0], slot: 0, classId: b[1], faction: 0, level: 10 },
          ],
        }),
      /** 클릭 대기 커서가 걸려 있는지. */
      waitCursor: () => renderer.debugWaitCursor(),
      /** 원작 창 틀 상태(툴바 켜짐·띠 라벨·전장 지도·유닛 팝업, vid-hud). */
      hud: () => renderer.debugHud(),
      /** 메뉴·툴바 명령 실행(APPMENU 명령 번호, hud/commands.ts Cmd). */
      hudCommand: (cmd: number) => renderer.runCommand(cmd as Parameters<typeof renderer.runCommand>[0]),
      /** 전투 중 ITEM_GET(0x3d) 연출을 바로 돌린다(아이템 획득 양피지 띠 D30 확인용). */
      debugItemGet: async (personId: number, itemId: number) => {
        const { presentBattleItemGet } = await import('./vm/itemGetFx.js');
        await presentBattleItemGet(state, renderer, [itemId, 1, 0, personId]);
      },
      /** 전투 중 퇴각 연출(0x53 마지막 인자 1 = 가운데로 → 깜빡 → 하얗게 사라짐, D31 확인용). */
      debugWithdraw: async (personId: number) => {
        const s = state.battle;
        const u = s?.unitOnMapOfPerson(personId);
        if (!s || !u) return false;
        const { withdrawWithFx } = await import('./vm/unitPresence.js');
        return withdrawWithFx(state, renderer, s, u, { story: false, center: true }, false);
      },
      /** 슬롯의 「장수 정보」 대화상자를 연다(오른쪽 클릭과 같음). */
      generalInfo: (slot: number) => void renderer.openGeneralInfoFor(slot),
    };
  }
}

void main();
