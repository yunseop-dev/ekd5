// 테스트용 SceneRenderer: 모든 연출을 즉시 완료하고 호출을 기록한다.
import type { DuelCommand } from '../../src/battle/duel.js';
import type { BattleSession } from '../../src/battle/session.js';
import type { BattlePhaseControls, FreeRoamSession } from '../../src/vm/executor.js';
import type { SceneRenderer, StartMenuChoice, TacticFxStep, TutorialDemo, UnitFxStep } from '../../src/scene/renderer.js';

export interface FakeRendererOptions {
  /** showChoice가 호출될 때마다 순서대로 돌려줄 0-based 선택 인덱스. */
  choiceAnswers?: number[];
  /**
   * 선택지 본문(줄)으로 분기하는 콜백 — choiceAnswers보다 먼저 시도된다. 숫자를 돌려주면 그 인덱스를 쓰고,
   * undefined/생략이면 choiceAnswers(없으면 idx0) 로 넘어간다. 전체 플레이(whole-story류)에서 특정 전투
   * 하나의 CHOICE만 골라잡고 나머지는 기본값(idx0)으로 두고 싶을 때 쓴다 — 선택지 "순번"을 몰라도 된다.
   */
  chooseByText?: (lines: string[], speakerId: number) => number | undefined;
  /**
   * movePerson 호출을 자동으로 완료 처리할지(기본 true — 대부분 테스트는 걷기 완료를 기다릴 필요가 없다).
   * false면 waitForActorsIdle()이 finishMoves()를 부를 때까지 멈춘다(0x1e/0x32 대기 테스트용).
   */
  autoFinishMoves?: boolean;
  /**
   * 자유 행동(0x06 패널) 섹션 진입 시 구동 방식. 기본은 "대기 목록 순서대로 한 번씩 말 걸고 출진"
   * (whole-story 자동 진행·기존 전체 파일 실행 테스트가 이 기본값에 의존한다).
   */
  freeRoamDriver?: (session: FreeRoamSession) => Promise<void>;
  /**
   * 전투 결과 큐. battleDriver 가 없을 때 플레이어 페이즈마다 하나씩 꺼내 controls.forceOutcome 으로 "즉시 승리/패배"를
   * 건다(= 예전 S 파일 실행 전 승패 오버레이와 같은 결과). showBattleResultOverlay 도 같은 큐를 쓴다. 기본은 항상 'win'.
   */
  battleResults?: ('win' | 'lose')[];
  /**
   * 플레이어 페이즈 구동(헤드리스 전투 시나리오용). 주면 battleResults 대신 매 아군 페이즈마다 불린다 — 유닛 HP·위치를
   * 바꾸고 `await controls.unitActionDone()` 으로 트리거 검사를 돌리는 식. 그냥 resolve 하면 "턴 종료".
   */
  battleDriver?: (session: BattleSession, controls: BattlePhaseControls) => Promise<void>;
  /**
   * AI 페이즈 구동(phase 2b, 헤드리스 실전투 AI 시나리오용). 주면 session.finishAiUnits 대신 매 AI 페이즈마다
   * 불린다 — 보통 battleActions.runAiPhase(session, kind, hooks) 를 그대로 불러 실전 AI 를 돌리는 식.
   */
  battleAiDriver?: (session: BattleSession, kind: 'ally' | 'enemy', controls: BattlePhaseControls) => Promise<void>;
  /** 「한번 더 플레이하시겠습니까?」에 순서대로 돌려줄 답(true = 예). 기본은 항상 false(아니오 — 게임 종료, 즉시 멈춤). */
  gameOverAnswers?: boolean[];
  /** 게임 오버 때 부를 콜백(있으면 gameOverAnswers 보다 먼저). */
  onGameOver?: () => boolean;
  /** 시작 메뉴에서 순서대로 고를 것. 기본은 게임 종료. */
  startMenuAnswers?: StartMenuChoice[];
  /** 시작 메뉴 때 부를 콜백(있으면 startMenuAnswers 보다 먼저). 캠페인 재시도(세이브 불러오기)용. */
  onStartMenu?: () => StartMenuChoice;
}

const defaultFreeRoamDriver = async (session: FreeRoamSession): Promise<void> => {
  for (const t of session.talkTargets) await session.talkTo(t.personId);
  await session.sortie();
};

export class FakeRenderer implements SceneRenderer {
  readonly calls: { method: string; args: unknown[] }[] = [];
  readonly dialogTexts: string[] = [];
  readonly unimplementedOps: { op: number; name: string; at: number }[] = [];
  private choiceAnswers: number[];
  private choiceIdx = 0;
  private readonly chooseByText: ((lines: string[], speakerId: number) => number | undefined) | null;
  private readonly autoFinishMoves: boolean;
  private readonly freeRoamDriver: (session: FreeRoamSession) => Promise<void>;
  private pendingMoveResolvers: (() => void)[] = [];
  private pendingMovePromises: Promise<void>[] = [];
  private readonly battleResults: ('win' | 'lose')[];
  private battleResultIdx = 0;
  private readonly gameOverAnswers: boolean[];
  private gameOverIdx = 0;
  private readonly onGameOver: (() => boolean) | null;
  private readonly startMenuAnswers: StartMenuChoice[];
  private startMenuIdx = 0;
  private readonly onStartMenu: (() => StartMenuChoice) | null;
  private readonly battleDriver: ((session: BattleSession, controls: BattlePhaseControls) => Promise<void>) | null;
  private readonly battleAiDriver: ((session: BattleSession, kind: 'ally' | 'enemy', controls: BattlePhaseControls) => Promise<void>) | null;

  constructor(opts: FakeRendererOptions = {}) {
    this.choiceAnswers = opts.choiceAnswers ?? [];
    this.chooseByText = opts.chooseByText ?? null;
    this.autoFinishMoves = opts.autoFinishMoves ?? true;
    this.freeRoamDriver = opts.freeRoamDriver ?? defaultFreeRoamDriver;
    this.battleResults = opts.battleResults ?? [];
    this.gameOverAnswers = opts.gameOverAnswers ?? [];
    this.onGameOver = opts.onGameOver ?? null;
    this.startMenuAnswers = opts.startMenuAnswers ?? [];
    this.onStartMenu = opts.onStartMenu ?? null;
    this.battleDriver = opts.battleDriver ?? null;
    this.battleAiDriver = opts.battleAiDriver ?? null;
  }

  private log(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
  }

  sceneSetup(mode: number, vals: [number, number, number, number]): void {
    this.log('sceneSetup', [mode, vals]);
  }
  async showDialog(speakerId: number | undefined, speakerName: string, body: string): Promise<void> {
    this.log('showDialog', [speakerId, speakerName, body]);
    this.dialogTexts.push(body);
  }
  async showCenterDialog(body: string): Promise<void> {
    this.log('showCenterDialog', [body]);
    this.dialogTexts.push(body);
  }
  async narrationBand(text: string, continuation: boolean, linebreak: boolean, wait: boolean): Promise<void> {
    this.log('narrationBand', [text, continuation, linebreak, wait]);
    this.dialogTexts.push(text);
  }
  clearNarration(): void {
    this.log('clearNarration', []);
  }
  async placeCaption(text: string): Promise<void> {
    this.log('placeCaption', [text]);
  }
  async chapterTitle(text: string): Promise<void> {
    this.log('chapterTitle', [text]);
  }
  async chapterScreen(chapter: number, subtitle: string): Promise<void> {
    this.log('chapterScreen', [chapter, subtitle]);
  }
  async timeCaption(text: string): Promise<void> {
    this.log('timeCaption', [text]);
  }
  async showChoice(lines: string[], speakerId: number): Promise<number> {
    this.log('showChoice', [lines, speakerId]);
    const byText = this.chooseByText?.(lines, speakerId);
    if (byText !== undefined) return byText;
    const idx = this.choiceAnswers[this.choiceIdx] ?? 0;
    this.choiceIdx += 1;
    return idx;
  }
  async showMessage(text: string): Promise<void> {
    this.log('showMessage', [text]);
  }
  setBattleConditions(text: string): void {
    this.log('setBattleConditions', [text]);
  }
  async showConditionsWindow(text: string): Promise<void> {
    this.log('showConditionsWindow', [text]);
  }
  async wait(ms: number): Promise<void> {
    this.log('wait', [ms]);
  }
  async fadeIn(): Promise<void> {
    this.log('fadeIn', []);
  }
  async fadeOut(): Promise<void> {
    this.log('fadeOut', []);
  }
  placePerson(personId: number, x: number, y: number, dir: number, pose: number): void {
    this.log('placePerson', [personId, x, y, dir, pose]);
  }
  movePerson(personId: number, x: number, y: number, dir: number): void {
    this.log('movePerson', [personId, x, y, dir]);
    if (this.autoFinishMoves) return;
    let resolve!: () => void;
    const p = new Promise<void>((r) => (resolve = r));
    this.pendingMoveResolvers.push(resolve);
    this.pendingMovePromises.push(p);
  }
  async waitForActorsIdle(): Promise<void> {
    this.log('waitForActorsIdle', []);
    if (this.autoFinishMoves) return;
    const pending = this.pendingMovePromises.splice(0);
    await Promise.all(pending);
  }
  /** 테스트 전용: autoFinishMoves:false일 때 대기 중인 movePerson들을 완료 처리한다(걷기 끝 시뮬레이션). */
  finishMoves(): void {
    const resolvers = this.pendingMoveResolvers.splice(0);
    resolvers.forEach((r) => r());
  }
  async setTownPanel(visible: boolean, maxCount: number, forced: number[], excluded: number[]): Promise<void> {
    this.log('setTownPanel', [visible, maxCount, forced, excluded]);
  }
  async enterFreeRoam(session: FreeRoamSession): Promise<void> {
    this.log('enterFreeRoam', [session.talkTargets]);
    await this.freeRoamDriver(session);
  }
  turnTowardHero(personId: number): void {
    this.log('turnTowardHero', [personId]);
  }
  restoreDir(personId: number): void {
    this.log('restoreDir', [personId]);
  }
  removePersonTown(personId: number): void {
    this.log('removePersonTown', [personId]);
  }
  async mapFaceShow(personId: number, x: number, y: number): Promise<void> {
    this.log('mapFaceShow', [personId, x, y]);
  }
  async mapFaceMove(personId: number, x: number, y: number): Promise<void> {
    this.log('mapFaceMove', [personId, x, y]);
  }
  async mapFaceHide(personId: number): Promise<void> {
    this.log('mapFaceHide', [personId]);
  }
  async playMovie(n: number): Promise<void> {
    this.log('playMovie', [n]);
  }
  async showEnding(n: number): Promise<void> {
    this.log('showEnding', [n]);
  }
  personDir(personId: number, dir: number, pose?: number): void {
    this.log('personDir', [personId, dir, pose]);
  }
  personPose(personId: number, pose: number): void {
    this.log('personPose', [personId, pose]);
  }
  setPersonGfx(personId: number, gfxByte: number): void {
    this.log('setPersonGfx', [personId, gfxByte]);
  }
  clearActors(): void {
    this.log('clearActors', []);
  }
  playBgm(track: number): void {
    this.log('playBgm', [track]);
  }
  playSe(id: number, mode: number): void {
    this.log('playSe', [id, mode]);
  }
  logUnimplemented(op: number, name: string, at: number): void {
    this.unimplementedOps.push({ op, name, at });
  }
  private nextBattleResult(): 'win' | 'lose' {
    const result = this.battleResults[this.battleResultIdx] ?? 'win';
    this.battleResultIdx += 1;
    return result;
  }
  async showBattleResultOverlay(): Promise<'win' | 'lose'> {
    this.log('showBattleResultOverlay', []);
    return this.nextBattleResult();
  }
  beginBattle(session: BattleSession): void {
    this.log('beginBattle', [session.mapIndex]);
  }
  endBattle(outcome: 'win' | 'lose'): void {
    this.log('endBattle', [outcome]);
  }
  async runBattlePlayerPhase(session: BattleSession, controls: BattlePhaseControls): Promise<void> {
    this.log('runBattlePlayerPhase', [session.turn]);
    if (this.battleDriver) {
      await this.battleDriver(session, controls);
      return;
    }
    // 기본: 유닛은 아무도 움직이지 않고 "즉시 승리/패배"(기존 테스트가 기대하는 항상 승리 진행).
    controls.forceOutcome(this.nextBattleResult());
  }
  async runBattleAiPhase(kind: 'ally' | 'enemy', session: BattleSession, controls: BattlePhaseControls): Promise<void> {
    this.log('runBattleAiPhase', [kind, session.turn]);
    if (this.battleAiDriver) {
      await this.battleAiDriver(session, kind, controls);
      return;
    }
    session.finishAiUnits(kind);
  }
  async battleScrollTo(x: number, y: number): Promise<void> {
    this.log('battleScrollTo', [x, y]);
  }
  async battleStartBanner(text?: string): Promise<void> {
    this.log('battleStartBanner', [text]);
  }
  async battleTitleCard(title: string): Promise<void> {
    this.log('battleTitleCard', [title]);
  }
  /** 戦前処理 끝, 턴 루프 앞(전장 지도 자동 표시 자리). */
  battleEntered(): void {
    this.log('battleEntered', []);
  }
  /** 턴 배너(kind, 0부터 센 턴, 제한 턴). */
  async battleTurnBanner(kind: 'player' | 'enemy', turn: number, limit: number): Promise<void> {
    this.log('battleTurnBanner', [kind, turn, limit]);
  }
  async battleVictory(gold: number, loot: string[], final: boolean): Promise<void> {
    this.log('battleVictory', [gold, loot, final]);
  }
  async battleSavePrompt(): Promise<void> {
    this.log('battleSavePrompt', []);
  }
  async battleUnitAnim(slot: number, anim: number): Promise<void> {
    this.log('battleUnitAnim', [slot, anim]);
  }
  async battleEffect(id: number, x: number, y: number): Promise<void> {
    this.log('battleEffect', [id, x, y]);
  }
  async battleSummonLoad(n: number): Promise<void> {
    this.log('battleSummonLoad', [n]);
  }
  async battleSummonPlay(x: number, y: number): Promise<void> {
    this.log('battleSummonPlay', [x, y]);
  }
  async battleUnitFx(step: UnitFxStep): Promise<void> {
    this.log('battleUnitFx', [step]);
  }
  battleHighlight(slot: number | null): void {
    this.log('battleHighlight', [slot]);
  }
  async battleTutorial(step: TutorialDemo): Promise<void> {
    this.log('battleTutorial', [step]);
  }
  async battleTacticStep(step: TacticFxStep): Promise<void> {
    this.log('battleTacticStep', [step]);
  }

  async duel(cmd: DuelCommand): Promise<void> {
    this.log('duel', [cmd]);
  }
  async showGameOver(): Promise<boolean> {
    this.log('showGameOver', []);
    if (this.onGameOver) return this.onGameOver();
    const answer = this.gameOverAnswers[this.gameOverIdx] ?? false;
    this.gameOverIdx += 1;
    return answer;
  }
  async showStartMenu(): Promise<StartMenuChoice> {
    if (this.onStartMenu) {
      const c = this.onStartMenu();
      this.log('showStartMenu', [c]);
      return c;
    }
    const c = this.startMenuAnswers[this.startMenuIdx] ?? { kind: 'quit' };
    this.startMenuIdx += 1;
    this.log('showStartMenu', [c]);
    return c;
  }
}
