// VM이 기대하는 장면 렌더러 인터페이스. 실제 구현은 PixiRenderer(src/scene/pixiRenderer.ts),
// 테스트용 구현은 tests/vm/fakeRenderer.ts.
import type { DuelCommand } from '../battle/duel.js';
import type { BattleSession } from '../battle/session.js';
import type { WeatherChange } from '../battle/weather.js';
import type { TargetArea } from '../vm/battleMiscOps.js';
import type { BattlePhaseControls, FreeRoamSession } from '../vm/executor.js';

/**
 * TUTORIAL(0x10) 시연 단계(ekd5-battle-notes-map.md 10절).
 * - cursor/cursorOff: 흰 테두리를 칸에 그리기(`0x4358c6`)/지우기(`0x43592d`)
 * - unitInfo: 그 유닛의 정보 창(`0x4425ff`), infoClose: 정보·범위 창 닫기(`0x455e12`)
 * - moveRange: 그 유닛의 이동 범위(조작 가능 = 청색 `0x453be3`, 아니면 녹색 `0x437290`) + 지금 칸 기준 공격 범위(빨강 `0x4559bc`)
 * - rangeClear: 범위 지우기
 * - actionMenu: 칸 (x, y) 옆에 행동 메뉴(`0x45dba0` → `0x46069a`)를 띄우고 단추를 누를 때까지 기다린다(결과는 버린다)
 * - terrainInfo: 칸 (x, y)의 지형 정보 창(`0x45774d`: 지형 이름·이동 불가/회복·책략 계통 4개)
 */
export type TutorialDemo =
  | { kind: 'cursor'; x: number; y: number }
  | { kind: 'cursorOff' }
  | { kind: 'unitInfo'; slot: number }
  | { kind: 'infoClose' }
  | { kind: 'moveRange'; slot: number; own: boolean }
  | { kind: 'rangeClear' }
  | { kind: 'actionMenu'; x: number; y: number }
  | { kind: 'terrainInfo'; x: number; y: number };

/** 시작 메뉴(대화상자 193)에서 고른 것. load.slot = 「데이터 불러오기」 창에서 고른 슬롯 번호(0부터). */
export type StartMenuChoice = { kind: 'new' } | { kind: 'load'; slot: number } | { kind: 'quit' };

/** 책략 명중 콜백(`0x42459c`)에서 대상 하나에 보이는 것: 반응 자세와 칸 왼쪽 위 고정 숫자(값 0 이면 숫자 없음). */
export interface TacticHit {
  slot: number;
  x: number;
  y: number;
  /** hit = SPC 3(맞음), cheer = SPC 4(만세), guard = 방향별 막기 자세, null = 그대로. 효과음 없음. */
  pose: 'hit' | 'cheer' | 'guard' | null;
  /** 절댓값(기호 없음). */
  value: number;
  /** true = MP 색(팔레트 0x45), false = HP 색(팔레트 0x12). */
  mp: boolean;
}

/**
 * 책략 연출 중 renderer 고유 단계(src/vm/tacticFx.ts presentTactic, map 노트 10절).
 * - casterPose: 시전자를 지금 방향의 ATK 첫 장(64×64, 칸 −8,−8)으로(효과음은 presentTactic 이 따로 낸다)
 * - caption: 책략 이름 자막(양피지 띠 `0x431a4d`, (W/2, H/2 − 48)). 1초 또는 클릭으로 닫히고, 클릭해도 minMs 는 채우고 넘어간다
 * - restore: 그 유닛들을 평소 모습으로(덮어쓴 자세를 지운다)
 * - summonViewCenter: 읽어 둔 MCALL 을 맵 화면 가운데에서 재생(현무·백호 66·67)
 * - meff: MEFF[id] 를 화면에 보이는 대상 칸마다 동시에 재생하고, 표시 1 단계에서 hits 의 자세·숫자를 보인다(끝나도 남는다)
 * - clearNumbers: meff 가 남긴 숫자를 지운다
 * - reveal: 칸이 화면 밖이면 화면을 옮긴다(`0x456ef0`)
 */
export type TacticFxStep =
  | { kind: 'casterPose'; slot: number }
  | { kind: 'caption'; text: string; minMs: number }
  | { kind: 'restore'; slots: number[] }
  | { kind: 'summonViewCenter' }
  | { kind: 'meff'; id: number; hits: TacticHit[] }
  | { kind: 'clearNumbers' }
  /** 결과 적용 시작(`0x424b40`): 전투 틱을 맞춘다(battleClock.ts). */
  | { kind: 'applyStart' }
  /** 칸이 화면 밖이면 가운데로(`0x456ef0(…, 1)`). */
  | { kind: 'reveal'; x: number; y: number };

/** 전투 중 저장에 함께 담는 화면 상태. */
export interface BattleViewState {
  scroll: { x: number; y: number };
  /** SET_PERSON_GFX(0x35) 덮어쓰기. */
  personGfx: [number, number][];
  bgm: number;
  /** 위 띠 장 제목·장소(다음 저장의 설명 줄에 쓴다). */
  labels: { left: string; right: string };
  /**
   * 정보 > 승리 조건에 뜨는 글(BATTLE_CONDITIONS 0x19, 「승리조건 1. … 패배조건 1. …」). 없거나 예전처럼 0x1a 의 짧은 글이 담긴
   * 옛 저장은 executor 가 스크립트에서 되찾는다.
   */
  conditions?: string;
}

/** 마을 저장에 함께 담는 화면 상태(vm/townSnapshot.ts). */
export interface TownViewState {
  /** 마지막 SCENE_SETUP 인자(모드, 값 4개). */
  scene: { mode: number; vals: [number, number, number, number] };
  actors: { id: number; x: number; y: number; dir: number; pose: number }[];
  personGfx: [number, number][];
  bgm: number;
  labels: { left: string; right: string };
}

/**
 * 유닛 등장·퇴장·아이템 획득·필살 준비의 renderer 고유 그림 단계(map 노트 11절). 효과음·화면 맞춤·사이 대기는 VM
 * (src/vm/unitPresence.ts, src/vm/itemGetFx.ts, src/vm/attackFx.ts)이 따로 부르고, 이 단계는 그림과 그 안의 틱 대기만 맡는다.
 * 1틱 = 50 ms.
 * - withdrawBlink: 공용 퇴장 `0x443b0b(0)` — (지움 3틱 · 그림 3틱) × 2 뒤 지운 채로 둔다
 * - withdrawTurn: `0x443b0b(1)` 앞부분 — 앞모습 정지(UNIT_MOV 6)를 4틱
 * - withdrawSink: `0x443b0b(1)` 뒷부분 — UNIT_SPC 0(앞)을 위에서부터 48 − 4i 줄만(i = 0..11, 1틱씩) 그린 뒤 지운 채로 둔다
 * - withdrawFadeBlink: `0x443b0b(2)` 앞부분 — 지친 모습(UNIT_MOV 9)으로 (지움·그림 3틱) × 4, (1틱) × 6
 * - withdrawFadeAway: `0x443b0b(2)` 뒷부분 — 지친 모습을 16틱 동안 점점 하얗게, 이어서 16틱 동안 배경으로 사라지게
 * - appearRise: 인형 등장 `0x4590ce`/`0x45b181` — 유닛 그림 위쪽 4i 줄을 칸 아래에 붙여(땅에서 솟음) i = 1..12, 1틱씩
 * - itemIcon: `0x45b8fb` — ITEM.E5[itemId](32×32)를 칸 (+8, +7 − i)에 i = 0..7 1틱씩(1px 씩 올라감), 끝나면 5틱 남긴 뒤 지운다
 * - strikeRaise: 물리 공격 0~7단계(`0x404849`) — 2틱 뒤 ATK 방향 첫 장 + 휘두름 소리 se, 6틱
 * - strikeHold: 필살이 아닌 8단계(`0x404e64`) — critWindup 과 같은 준비 그림으로 8틱
 * - strikeSwing: 8~16단계 — 4틱 뒤 ATK 방향 4장(1·1·1·2틱). 마지막 장은 그대로 남는다
 * - critWindup: 필살 준비 `0x404c91` — 공격 준비 그림(ATK 방향 첫 장, 궁병·궁기병은 둘째 장)을 1틱 보인 뒤 6번 밝혀(5번째까지 1틱씩, 마지막 8틱) 하얗게
 * - reveal: 칸이 화면 밖이면 화면을 옮긴다(`0x456ef0`)
 */
export type UnitFxStep =
  | { kind: 'withdrawBlink'; slot: number }
  | { kind: 'withdrawTurn'; slot: number }
  | { kind: 'withdrawSink'; slot: number }
  | { kind: 'withdrawFadeBlink'; slot: number }
  | { kind: 'withdrawFadeAway'; slot: number }
  | { kind: 'appearRise'; slot: number }
  | { kind: 'itemIcon'; slot: number; itemId: number }
  | { kind: 'critWindup'; slot: number }
  | { kind: 'strikeRaise'; slot: number; se: number }
  | { kind: 'strikeHold'; slot: number }
  | { kind: 'strikeSwing'; slot: number }
  /** 인수 변신 앞(`0x41fdc5`~`0x41fe87`): 옛 병과 SPC 4 를 16틱 동안 점점 하얗게(`0x432970((i >> 1) + 1)` 거듭). */
  | { kind: 'classUpOld'; slot: number; classId: number }
  /** 인수 변신 뒤(`0x41fe9a`~`0x41ff90`): 새 병과 SPC 4 를 16틱 동안 `0x432970((16 − i) >> 1)` — 하얀 데서 원래 색으로. 그림은 classUpEnd 까지 남는다. */
  | { kind: 'classUpNew'; slot: number; classId: number }
  | { kind: 'classUpEnd'; slot: number }
  /** 도구 사용 `0x41ecb2` 2): 사용자 앞모습 정지(UNIT_MOV 6) + ITEM.E5 아이콘을 칸 (+8, +16)에 → 5틱. */
  | { kind: 'itemUseFront'; userSlot: number; itemId: number }
  /**
   * 도구 사용 `0x41ecb2` 4)~6): 사용자 SPC 4(만세) + 아이콘 (+8, +0) 10틱 → 아이콘 지움 → 대상 칸 (+8, +0) 에 아이콘을 16틱 동안
   * i/16 만큼 배경과 섞어(`0x43230a`) 스며들게. 사용자 만세 모습과 마지막 아이콘은 itemUseEnd 까지 남는다.
   */
  | { kind: 'itemUseRaise'; userSlot: number; targetSlot: number; itemId: number }
  /** 도구 사용 연출 뒤 다시 그리기(결과 창 끝 `0x455e12` 등): 사용자 만세 모습·남은 아이콘을 지운다. */
  | { kind: 'itemUseEnd'; userSlot: number; targetSlot: number }
  | { kind: 'reveal'; x: number; y: number };

/** 결과 창의 경험치 인자(인물·무기·방어구). */
export interface ResultGains {
  exp: number;
  weaponExp: number;
  armorExp: number;
}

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
  /**
   * CHOICE(0x12): 줄 목록, 화자 ID. 선택된 0-based 인덱스를 돌려준다. viaScript = 스크립트 CHOICE(`0x414189`)인가 — 전투 중
   * 그 경로만 전장 지도를 잠깐 연다. 튜토리얼 선택지(`0x4354f9` → `0x43037f` 직접)는 false.
   */
  showChoice(lines: string[], speakerId: number, viaScript?: boolean): Promise<number>;
  /** 간단한 안내 메시지(참가/아이템 획득/레벨업). */
  /** strip = 원작 `0x431c4c` 모드 2 의 화면 위 양피지 띠(아이템 획득·레벨업). 없으면 일반 안내 자막. */
  showMessage(text: string, opts?: { strip?: boolean }): Promise<void>;
  /**
   * BATTLE_CONDITIONS(0x19, `0x415fd0`): 승리·패배 조건 글을 보관만 한다(스크립트 상태 +0x3d10, 화면에는 아무것도 뜨지 않는다).
   * 정보 > 승리 조건(명령 106, `0x44be6c`)이 이 글을 「승리조건」 상자로 보인다.
   */
  setBattleConditions(text: string): void;
  /**
   * SHOW_CONDITIONS_WND(0x1a, `0x44dd7e`): 전투 중 승리 목표 화면(BATTLE_CONDITIONS 0x19 와 별개). 테두리 상자가 아니라 맵을 어둡게 하고 왼쪽 위 「승리조건」 + 큰 글자 본문 +
   * 「제한 턴 수」(turnBanner.ts conditionsPlan, 영상 491~495 s). 전투 밖에서는 호출되지 않는다(executor.ts).
   */
  showConditionsWindow(text: string): Promise<void>;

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

  /**
   * 칸 (x, y)를 화면 가운데로(칸 단위, `0x45701f`). 원작 연출 op 대부분이 그리기 전에 부른다. also 가 있으면 그 칸까지 보이게 덜 옮긴다
   * (`0x457103` — 공격 `0x405b76` 의 대상, 도구 결과 `0x41f342` 의 사용자).
   */
  battleScrollTo(x: number, y: number, also?: { x: number; y: number }): Promise<void>;
  /**
   * 전투 중 PERSON_MOVE(0x32, `0x45b467` → `0x43ca46`): 모델은 이미 도착 칸으로 옮겨져 있다. 유닛 칸으로 화면을 맞추고
   * (`0x45701f`) path(지금 칸 → 도착 칸)대로 한 칸씩 걷는다. 원작은 다 걸을 때까지 다음 명령으로 가지 않는다. 선택 구현 —
   * 없으면 executor 가 movePerson 으로 대신한다.
   */
  battleScriptWalk?(slot: number, path: readonly { x: number; y: number }[]): Promise<void>;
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
  /**
   * TUTORIAL(0x10, `0x4354f9`) 시연 한 단계(src/vm/battleTalk.ts runTutorial). 선택 구현 — 없으면 대사·몸짓만 나온다.
   * 끝날 때까지 기다린다('actionMenu' 는 플레이어가 메뉴 단추를 누를 때까지).
   */
  battleTutorial?(step: TutorialDemo): Promise<void>;
  /** 책략 연출의 renderer 고유 단계(TacticFxStep). 선택 구현 — 없으면 공통 연출(화면 맞춤·대기·효과음·MEFF)만 나온다. */
  battleTacticStep?(step: TacticFxStep): Promise<void>;
  /** 유닛 등장·퇴장·아이템 획득·필살 준비 그림(UnitFxStep). 선택 구현 — 없으면 효과음·화면 맞춤·대기만 나온다. */
  battleUnitFx?(step: UnitFxStep): Promise<void>;
  /** 유닛 강조 켜기/끄기(0x5c 깜빡임, slot null = 끄기). */
  battleHighlight(slot: number | null): void;
  /**
   * 날씨 종류가 바뀌었다(턴 시작 자연 변화 0x44c102 또는 날씨 책략, battle/weather.ts). 날씨 창에 MEFF.E5[종류+0x34] 를 보인 뒤
   * 날씨 그림(WEATHER.E5)을 바꾼다. 모델(session.setup.weatherStage)은 이미 바뀌었다. 선택 구현.
   */
  battleWeatherChanged?(change: WeatherChange): Promise<void>;
  /**
   * 목표 지역 보이기(0x5b SHOW_TARGET_AREA, `0x45c0c7`): 화면을 옮기고 빨간 체크무늬를 세 번 깜빡인 뒤 끝난다(화면에 남지 않는다).
   * 모델은 battleMiscOps.ts targetAreaOf. 선택 구현.
   */
  battleTargetArea?(area: TargetArea): Promise<void>;
  /** 전투 시작 배너(0x5a BATTLE_START_BANNER, `0x44db19`). 글자는 늘 「작전개시」(문자열 `0x498a04`, turnBanner.ts
   * BATTLE_START_TEXT — 영상 693 s). 전투 이름은 이 배너가 아니라 battleTitleCard 에 나온다. 선택 구현. */
  battleStartBanner?(text?: string): Promise<void>;
  /**
   * 전투 진입 타이틀(`0x44f481`): 돌 문양(LOGO.E5[4]) 위 「OO 전투」(IMSG 250+k). 戦前処理의 SCENE_SETUP 모드 3(beginBattle)
   * 직전에 불린다(영상 160~161.5 s). 선택 구현.
   */
  battleTitleCard?(title: string): Promise<void>;
  /**
   * 턴 배너(`0x44cc86`): 'player' = 「아군 차례 / 제 N턴」(마지막 턴 「마지막 차례」), 'enemy' = 「적군 차례」. 우군 페이즈는
   * 부르지 않는다. executor.runBattleSection 이 그 페이즈의 트리거 검사 **전에** 부른다(영상 339 s → 341 s). turn 은 0부터.
   * 선택 구현.
   */
  battleTurnBanner?(kind: 'player' | 'enemy', turn: number, limit: number): Promise<void>;
  /**
   * 戦前処理가 다 끝나고 턴 루프에 들어가기 직전(`0x451099` → `0x451139`~`0x45117e`, `0x450f0b` 앞). 원작은 여기서 환경설정
   * 「축소 전장도를 자동적으로 표시」(비트 0x8000)가 켜져 있으면 전장 지도를 연다 — 첫 「아군 차례」 배너보다 먼저다. 불러온
   * 전투는 restoreBattleView 가 같은 일을 한다. 선택 구현.
   */
  battleEntered?(): void;
  /**
   * 결과 창 `0x452964(대상, 상대, −HP, −MP, 경험치, 무기, 방어구, 1)`. dHp·dMp 는 오른 양(피해는 음수), 유닛의 HP/MP 는 이미 바뀐
   * 값이고 레벨·경험치는 아직 옛 값이다(vm/resultFx.ts). 모두 0 이면 창이 없다. hold = 마지막 인자(기본 1): 다 찬 창을 8틱 둔다. 선택 구현.
   */
  battleResultPopup?(slot: number, dHp: number, dMp: number, gains: ResultGains, hold?: boolean): Promise<void>;
  /** 장비 레벨업 창(`0x4087df` 뒷부분, 화면 가운데 256×96). level = 오른 뒤 레벨. 선택 구현. */
  battleEquipWindow?(info: { itemId: number; level: number; personName: string }): Promise<void>;
  /**
   * 전투 결과 화면(BATTLE_REWARD 0x59 → `0x44d5ff`): 「작전 종료」 + 「보상금 %5u」(final 이면 「전작전 종료」 +
   * 「Congratulations!」). loot = 전리품 이름. 없으면 executor 가 showMessage 로 대신한다. 선택 구현.
   */
  battleVictory?(gold: number, loot: string[], final: boolean): Promise<void>;
  /** 이긴 전투 파일이 끝난 뒤 「여기서 저장하겠습니까?」(`0x450da1`). 예면 저장 창을 연다. 선택 구현. */
  battleSavePrompt?(): Promise<void>;
  /**
   * 창고 200칸이 가득 찼는데 장비를 얻었을 때(`0x40dc0a` → `0x431c4c(0, …)` + 창 329 `0x471136`): 안내 상자 뒤 하나를 팔게 한다.
   * 돌려주는 값 = 새 장비를 팔았는가. 선택 구현(없으면 한도를 넘겨 넣는다).
   */
  sellForFullStorage?(copy: { itemId: number; level: number; exp: number }): Promise<boolean>;
  /** 전투 중 저장을 불러왔을 때 화면 쪽 상태(스크롤·띠·BGM 등)를 되돌린다(beginBattle·sceneSetup(3) 뒤). 선택 구현. */
  restoreBattleView?(view: BattleViewState): void;
  /** 마을 저장을 불러왔을 때 배경·인물·라벨·BGM 을 되돌린다. 선택 구현. */
  restoreTownView?(view: TownViewState): Promise<void>;
  /**
   * 일기토 화면 명령(src/vm/duelOps.ts, battle/duel.ts DuelCommand 주석). 원작 시간(1틱 = 50 ms)대로 연출이 끝나면 resolve.
   * 모델(경험치)은 VM 이 이미 바꿨다 — 'end' 의 exp 는 표시용.
   */
  duel(cmd: DuelCommand): Promise<void>;

  /**
   * 게임 오버 화면(`0x42e65c`, scene/gameOverScreen.ts): BGM 정지·SE40 → 페이드 아웃 → LOGO.E5[7] 페이드 인 → 2.5 s →
   * 「한번 더 플레이하시겠습니까?」 → 페이드 아웃. true = 「예」(시작 메뉴로), false = 「아니오」(게임 종료).
   * 진행 번호를 0 으로 되돌리는 것은 gameLoop 이 한다.
   */
  showGameOver(): Promise<boolean>;
  /**
   * 타이틀 그림(`0x42e352`) + 시작 메뉴(`0x41e503`, 대화상자 193). 불러오기는 「데이터 불러오기」 창에서 슬롯을 고를 때까지,
   * 환경 설정은 창을 닫을 때까지 메뉴 안에서 처리하고, 새 게임·불러오기·게임 종료 중 하나를 돌려준다.
   */
  showStartMenu(): Promise<StartMenuChoice>;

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
  /** GAME_END(0x0f) 엔딩 스태프롤(scene/endingPlan.ts). 끝까지 보여 준 뒤 돌아온다 — 그 뒤 처리는 gameLoop 이 한다. */
  showEnding(n: number): Promise<void>;
}
