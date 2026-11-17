// VM이 기대하는 장면 렌더러 인터페이스. 실제 구현은 PixiRenderer(src/scene/pixiRenderer.ts),
// 테스트용 구현은 tests/vm/fakeRenderer.ts.
import type { DuelCommand } from '../battle/duel.js';
import type { BattleSession } from '../battle/session.js';
import type { WeatherChange } from '../battle/weather.js';
import type { TargetArea } from '../vm/battleMiscOps.js';
import type { BattlePhaseControls, FreeRoamSession } from '../vm/executor.js';

export interface SceneRenderer {
  /** SCENE_SETUP(0x27): mode 0=CG 1=중국전도 2=마을 3=전투 맵(바로 앞 beginBattle 세션의 맵). vals = [tag12, tag26, tag28, tag21] 원본값(0xFFFF 포함). */
  sceneSetup(mode: number, vals: [number, number, number, number]): Promise<void> | void;

  /** 화자 있는 대사창(TALK 0x14 블록 하나). speakerId가 undefined면 이름을 못 찾은 경우. */
  showDialog(speakerId: number | undefined, speakerName: string, body: string): Promise<void>;
  /** 화자 없는 가운데 대사창(NARRATION_FULL 0x16). */
  showCenterDialog(body: string): Promise<void>;
  /** 하단 띠 내레이션(NARRATION 0x2c). */
  narrationBand(text: string, continuation: boolean, linebreak: boolean, wait: boolean): Promise<void>;
  /** 하단 띠를 지운다. 원본은 띠를 화면에 직접 그리고 SCENE_SETUP(장면 다시 그리기) 때 사라진다(ekd5-scene-notes.md 3.3.1). */
  clearNarration(): void;
  /** 장소 자막(0x17). */
  placeCaption(text: string): Promise<void>;
  /** 장 제목(0x18, CHAPTER_TITLE) — 장면별 소제목("조조 거병" 등). */
  chapterTitle(text: string): Promise<void>;
  /** 장 전환 화면(0x67, CHAPTER_SCREEN) — "제N장" + 부제. chapterTitle과는 별개 연출. 클릭 또는 약 3초 뒤 닫힌다. */
  chapterScreen(chapter: number, subtitle: string): Promise<void>;
  /** 시간 경과 자막(0x69). */
  timeCaption(text: string): Promise<void>;
  /** CHOICE(0x12): 줄 목록, 화자 ID. 선택된 0-based 인덱스를 돌려준다. */
  showChoice(lines: string[], speakerId: number): Promise<number>;
  /** 간단한 안내 메시지(참가/아이템 획득/레벨업). */
  showMessage(text: string): Promise<void>;

  wait(ms: number): Promise<void>;
  fadeIn(): Promise<void>;
  fadeOut(): Promise<void>;

  placePerson(personId: number, x: number, y: number, dir: number, pose: number): void;
  /** PERSON_MOVE: 블로킹 아님(양보) — 호출만 하고 기다리지 않는다. */
  movePerson(personId: number, x: number, y: number, dir: number): void;
  personDir(personId: number, dir: number, pose?: number): void;
  personPose(personId: number, pose: number): void;
  setPersonGfx(personId: number, gfxByte: number): void;
  clearActors(): void;

  playBgm(track: number): void;
  playSe(id: number, mode: number): void;

  /** 미구현 opcode 로그(디버거 패널용). name은 NAME 테이블 값. */
  logUnimplemented(op: number, name: string, at: number): void;

  /**
   * 승리/패배를 고르는 오버레이(디버그 "즉시 승리/패배"). 전투 루프가 생긴 뒤로는 gameLoop 이 S 파일을 못 읽었을 때의
   * 대체 경로와, 실제 전투 화면이 없는 renderer 의 자리표시(runBattlePlayerPhase 안에서 forceOutcome 으로 연결)에만 쓴다.
   */
  showBattleResultOverlay(): Promise<'win' | 'lose'>;

  // ---- 전투(S 파일, executor.ts runBattleSection) ----

  /**
   * 전투 세션이 만들어졌다(戦前処理의 SCENE_SETUP 모드 3 직전에 불린다 — 바로 뒤 sceneSetup(3, …) 에서 이 세션의 맵을
   * 그리면 된다). 세션 객체는 전투 내내 같은 것이고, 스크립트 op(등장·퇴장·이동)가 유닛 상태를 직접 바꾸므로
   * 화면은 매 프레임 session.units 를 읽어 그리면 된다.
   */
  beginBattle(session: BattleSession): Promise<void> | void;
  /** 전투 루프가 끝났다(戦後処理 섹션 직전). */
  endBattle(outcome: 'win' | 'lose'): void;
  /**
   * 아군(플레이어) 페이즈. 유닛 선택 → session.moveRangeOf / applyMove → 행동 메뉴(대기 = session.markActionDone)
   * → `await controls.unitActionDone()` 을 반복하고, "턴 종료"를 누르거나 `controls.ended` 가 되면 resolve 한다.
   * 계약은 executor.ts BattlePhaseControls 주석 참고.
   */
  runBattlePlayerPhase(session: BattleSession, controls: BattlePhaseControls): Promise<void>;
  /**
   * 우군(kind='ally', 배너 없음)/적군(kind='enemy', "적군 차례" 배너) AI 페이즈. phase 1 은 AI 가 없다 —
   * session.finishAiUnits(kind) 로 즉시 행동 끝 표시만 하고 resolve 하면 된다(AI 가 생기면 유닛 행동마다 unitActionDone).
   */
  runBattleAiPhase(kind: 'ally' | 'enemy', session: BattleSession, controls: BattlePhaseControls): Promise<void>;
  // ---- 전투 연출(src/vm/battleFx.ts, ekd5-battle-notes-map.md 「전투 연출 op」) ----
  // 모델(방향·상태이상·맵 오브젝트)은 VM 이 바꾸고 화면은 매 프레임 session 을 읽어 그린다. 아래는 그 밖의 "시간이 드는" 연출.

  /** 칸 (x, y)를 화면 가운데로(칸 단위, `0x45701f`). 원작 연출 op 대부분이 그리기 전에 부른다. */
  battleScrollTo(x: number, y: number): Promise<void>;
  /**
   * UNIT_ANIM(0x50) 연출 재생(unitAnim.ts unitAnimPlan: UNIT_SPC/MOV/ATK 프레임 + 효과음). 끝날 때까지 기다린다.
   * 0 = 평소 모습으로 되돌림. 되돌리지 않는 연출은 마지막 장면이 다음 UNIT_ANIM 까지 남는다.
   */
  battleUnitAnim(slot: number, anim: number): Promise<void>;
  /** MEFF.E5[id] 효과를 칸 (x, y) 가운데에 재생(효과음 SE_M_xx 포함). 끝날 때까지 기다린다. */
  battleEffect(id: number, x: number, y: number): Promise<void>;
  /** 소환 연출 MCALL{n}.E5 를 읽어 둔다(0x6b 번호 100~108). */
  battleSummonLoad(n: number): Promise<void>;
  /** 읽어 둔 소환 연출을 칸 (x, y) 가운데에 재생(0x6b 번호 109). 끝날 때까지 기다린다. */
  battleSummonPlay(x: number, y: number): Promise<void>;
  /** 유닛 강조 켜기/끄기(0x5c 깜빡임, slot null = 끄기). */
  battleHighlight(slot: number | null): void;
  /**
   * 날씨 종류가 바뀌었다(턴 시작 자연 변화 0x44c102 또는 날씨 책략, battle/weather.ts). 원작은 MEFF.E5[종류+0x34] 연출 뒤
   * 날씨 그림(WEATHER.E5)을 다시 그린다. 모델(session.setup.weatherStage)은 이미 바뀌었다. 선택 구현.
   */
  battleWeatherChanged?(change: WeatherChange): Promise<void>;
  /** 목표 지역 표시(0x5b SHOW_TARGET_AREA)/지우기(0x6a, area=null). 모델은 session.targetArea(battleMiscOps.ts). 선택 구현. */
  battleTargetArea?(area: TargetArea | null): void;
  /** 전투 시작 배너(0x5a BATTLE_START_BANNER, 0x44db19). 선택 구현. */
  battleStartBanner?(): Promise<void>;
  /**
   * 일기토 화면 명령(src/vm/duelOps.ts, battle/duel.ts DuelCommand 주석). 원작 시간(1틱 = 50 ms)대로 연출이 끝나면 resolve.
   * 모델(경험치)은 VM 이 이미 바꿨다 — 'end' 의 exp 는 표시용.
   */
  duel(cmd: DuelCommand): Promise<void>;

  /** GAME_OVER(0x0e, BattleDefeatSignal) 처리: 원작은 대부분의 전투에서 패배 = 게임 오버다(ekd5-analysis.md 4.7).
   * 세이브/타이틀 복귀 대신 같은 전투를 다시 선택할 수 있게 "재시작"을 고를 수 있다. */
  showGameOver(): Promise<'retry' | 'quit'>;

  // ---- 마을 자유 행동(ekd5-scene-notes.md 9절) ----

  /** 걷는 중인 액터가 모두 멈출 때까지 기다린다(0x1e YIELD_FRAME, 마지막 PERSON_MOVE 뒤). */
  waitForActorsIdle(): Promise<void>;
  /** 명령 버튼판 표시/제거(0x06 SORTIE_DLG/TOWN_PANEL). forced/excluded는 tag56/57 원값(5개, 0/0xFFFF=빈칸). */
  setTownPanel(visible: boolean, maxCount: number, forced: number[], excluded: number[]): Promise<void>;
  /** 마을 자유 행동 섹션 입력 대기 진입. session.sortie()가 끝날 때까지 기다린 뒤에만 resolve해야 한다. */
  enterFreeRoam(session: FreeRoamSession): Promise<void>;
  /** 말 건 인물을 조조 쪽으로 돌린다(걷지 않음, 방향만). */
  turnTowardHero(personId: number): void;
  /** turnTowardHero 이전 방향으로 복귀. */
  restoreDir(personId: number): void;
  /** 마을 모드에서 인물 제거(0x31). */
  removePersonTown(personId: number): void;

  // ---- 중국 전도 얼굴(0x29~0x2b) ----
  mapFaceShow(personId: number, x: number, y: number): Promise<void>;
  mapFaceMove(personId: number, x: number, y: number): Promise<void>;
  mapFaceHide(personId: number): Promise<void>;

  /** PLAY_MOVIE(0x22) — AVI 없음: 짧은 자막으로 대신한다. */
  playMovie(n: number): Promise<void>;
  /** GAME_END(0x0f) 엔딩 화면. */
  showEnding(n: number): Promise<void>;
}
