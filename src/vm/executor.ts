// EEX R-파일 실행기. ekd5-analysis.md 4.4(Eex_RunBlock)·ekd5-scene-notes.md 전체.
import { BattleResult, type BattleSession } from '../battle/session.js';
import { NAME, section, sections } from '../data/eex.js';
import type { Arg, Instruction, Trigger } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { execBattleFxOp } from './battleFx.js';
import { runTurnStart } from '../battle/turnStart.js';
import { presentTurnStart } from './resultFx.js';
import { type Direction, UnitStatus } from '../battle/types.js';
import { addLevelGrowth, partyGrowth, rebaseGrowth } from '../battle/stats.js';
import { execBattleOp, finalizeBattle, mapIndexFromFileName, persistBattleEquip } from './battleOps.js';
import { execDuelOp } from './duelOps.js';
import { execBattleMiscOp } from './battleMiscOps.js';
import { resumeBattle } from './battleSnapshot.js';
import { resumeTown } from './townSnapshot.js';
import { presentBattleItemGet } from './itemGetFx.js';
import { storeItem } from './storeItem.js';
import { itemGetCaption } from './josa.js';
import { rememberHandledUnit } from './unitRefs.js';
import { execUnitPresenceOp, withdrawTurnLimitWithFx, withdrawZeroHpWithFx } from './unitPresence.js';
import { resolvePersonMoveTarget } from './personMove.js';
import { scriptMoveUnit } from '../battle/scriptMove.js';
import { turnStartWeather } from '../battle/weather.js';
import { evalCond, showChoiceAndStore } from './cond.js';
import { execTalk, execTalkTo, runTutorial } from './battleTalk.js';
import { precompileBody, type Stmt } from './precompile.js';
import { GameState } from './state.js';
import { battleRewardGold, battleRewardItemLevel, itemGetStoredCopy } from '../town/shop.js';
import { battleTitleFor } from '../scene/battleTitle.js';
import { isFinalReward } from '../scene/victoryScreen.js';

/** 마을 자유 행동(`ユーザーやりとり`) 섹션이 입력 대기 상태일 때 디버거/UI에 보이는 요약. */
export interface FreeRoamWaitInfo {
  talkTargets: { personId: number; label: string | null }[];
}

export interface DebugHooks {
  onFile?(name: string): void;
  onSection?(index: number, total: number): void;
  onTrigger?(label: string | null): void;
  onInstr?(instr: Instruction): void;
  /** 자유 행동 섹션 입력 대기 시작/종료(null = 종료). ekd5-rea-hashed-bubble 계획 2절 디버거 요구사항. */
  onFreeRoam?(info: FreeRoamWaitInfo | null): void;
  /**
   * 전투 루프 시작/종료(null = 종료). 시작 때 넘기는 controls 로 디버거가 "즉시 승리/패배"(forceOutcome)를 걸 수 있다.
   * 시작 호출 시점 = 戦前処理가 끝나고 첫 트리거 검사 전(배치 직후 상태를 들여다보기 좋은 곳).
   */
  onBattle?(session: BattleSession | null, controls: BattlePhaseControls | null): void;
  /** 전투 결과 확정(戦後処理 직전). */
  onBattleEnd?(outcome: 'win' | 'lose'): void;
}

/**
 * 전투 페이즈 동안 renderer 가 쓰는 조작 핸들(SceneRenderer.runBattlePlayerPhase / runBattleAiPhase 인자).
 * 계약:
 * - 플레이어가 유닛 하나의 행동(이동 + 대기 등)을 마칠 때마다 `session.markActionDone(slot)` 등으로 모델을 바꾼 뒤
 *   `await unitActionDone()` 을 부른다(HP 0 유닛 퇴장 + 트리거 검사 — 대사·연출이 끝날 때까지 기다린다).
 * - `unitActionDone()` 이 BattleDefeatSignal/GameEndSignal 을 던지면 잡지 말고 그대로 전파한다(패배 본문의 GAME_OVER).
 * - `ended` 가 true 가 되면(트리거가 END_BATTLE/RETURN_TO_GAME 을 실행했거나 forceOutcome) 곧바로 페이즈를 끝내고 resolve 한다.
 * - 플레이어 페이즈는 "턴 종료"를 누르면 resolve 한다.
 */
export interface BattlePhaseControls {
  /** actorSlot = 방금 행동을 끝낸 유닛(그 유닛의 트리거를 HP 0 퇴장 앞에 한 번 본다). 생략 가능. */
  unitActionDone(actorSlot?: number): Promise<void>;
  /**
   * 유닛을 골랐다가 행동 없이 놓았다(이동할 칸 고르기 취소·행동 메뉴 취소·조작할 수 없는 유닛 살펴보기 끝). 트리거만 한 번 본다 —
   * HP 0 퇴장·둘째 검사·행동 끝 표시는 없다. 던지는 신호와 `ended` 는 unitActionDone 과 같게 다룬다.
   */
  unitDeselected(slot: number): Promise<void>;
  readonly ended: boolean;
  /** 디버그 "즉시 승리/패배". 부른 뒤 renderer 는 페이즈를 끝내면 된다 — 루프가 예전 스텁과 같은 방식으로 마무리한다. */
  forceOutcome(result: 'win' | 'lose'): void;
}

/** RETURN_TO_GAME(0x0d) 등이 실행 중 신호를 올리는 내부 상태. 외부 호출자는 생략 가능(런타임에 자동 생성). */
export interface FlowSignals {
  /** 0x0d RETURN_TO_GAME이 실행됐는지(섹션 넘김 표시, ekd5-scene-notes.md 9.1/10.1). */
  returnToGame: boolean;
  /** 지금 실행 중인 트리거가 속한 섹션의 트리거 총 개수(10.0 "트리거가 여러 개인 섹션" 판정용). */
  triggerCount: number;
}

export interface ExecCtx {
  state: GameState;
  renderer: SceneRenderer;
  debug?: DebugHooks;
  /** 내부용 — runSection/runFile이 없으면 만들어 채운다. 외부에서 직접 넘길 필요 없음. */
  flow?: FlowSignals;
}

function flowOf(ctx: ExecCtx): FlowSignals {
  if (!ctx.flow) ctx.flow = { returnToGame: false, triggerCount: 1 };
  return ctx.flow;
}

/**
 * RETURN_TO_GAME(0x0d)이 블록(IF 본문) 안에서 실행됐을 때 쓰는 내부 탈출 신호(10.1 "반환 7").
 * execStmts의 재귀 호출을 그대로 통과해 selectAndRun 경계까지만 올라간다(바깥으로 새지 않는다) —
 * 그 블록을 닫는 END에서 섹션이 넘어가고 바깥 본문의 나머지는 실행되지 않는 것과 같은 효과다
 * (10.6 "RETURN_TO_GAME이 IF 안", S 파일 33곳. 예: S_10 0x254a 뒤 FLAG_SET(31,1)).
 */
class ReturnToGameEscape {}

/**
 * SET_NEXT_SCENARIO(0x11)가 블록 깊이>0이거나 섹션 트리거가 여러 개일 때 쓰는 내부 탈출 신호
 * (10.0/10.3 "반환 9"). runFile 경계까지만 올라가 남은 트리거 본문·남은 섹션을 모두 버리고 파일을
 * 즉시 끝낸다. 깊이 0이면서 트리거 1개인 섹션에서는 이 신호를 아예 던지지 않는다(신호 무시 = 자연
 * 진행, scenario 값만 k로 남는다).
 */
class FileEndSignal {}

/** GAME_END(0x0f) 신호. 실행 스택을 곧바로 빠져나가 runGameLoop까지 전파된다(ekd5-scene-notes.md 9.0). */
export class GameEndSignal {
  readonly n: number;
  constructor(n: number) {
    this.n = n;
  }
}

/**
 * GAME_OVER(0x0e) 신호. S 파일 COND_DEFEAT 본문에서 END_BATTLE? 바로 뒤에만 나온다(ekd5-analysis.md 4.7
 * "0x0e GAME_OVER?: 패배 본문에서만 END_BATTLE 뒤 [P]"). 원본은 1(계속)을 반환하므로 뒤쪽
 * FLAG_SET(1,1)/RETURN_TO_GAME은 실제로 실행된다(ekd5-scene-notes.md 10.4 [확인]) — 그래서 0x0e
 * 핸들러는 더 이상 여기서 즉시 던지지 않고(state.battleOverPending만 세움), 그 트리거 본문이 끝까지
 * 실행된 뒤 runFile이 섹션 루프에서 이 신호를 던진다. 던지는 시점 자체(그 섹션 이후 — 전후처리/다음
 * 섹션은 실행되지 않음)는 "대부분의 전투에서 패배 = 게임 오버"라는 원작 동작과 같다(10.4 "0x42e65c").
 * GameEndSignal(진짜 엔딩, 스태프롤)과는 분리해 gameLoop이 게임 오버 화면 → 시작 메뉴(원작 `0x42e65c` → `0x41e503`)로 잇는다.
 */
export class BattleDefeatSignal {}

/** 마을 자유 행동 섹션의 입력 처리 핸들: 말 걸기/출진. renderer.enterFreeRoam이 구동한다.
 * 계약: renderer는 sortie()가 끝날 때까지 기다린 뒤에만 enterFreeRoam을 resolve해야 한다. */
export interface FreeRoamSession extends FreeRoamWaitInfo {
  /** personId에게 말을 건다: 트리거가 있으면 동기 실행(TALK는 블로킹), 없으면 조조 쪽으로 돌아봤다 원위치만 한다.
   * 같은 대상에게 여러 번 불러도 매번 트리거가 다시 실행된다(일회성 아님). */
  talkTo(personId: number): Promise<void>;
  /** 출진 확정: COND_SORTIE_CMD(0x07) 트리거(SET_GAME_MODE 0 → TALK → SORTIE_DLG(hide) → FADE_OUT → BGM 정지 → RETURN_TO_GAME)를
   * 실행하고 끝날 때까지 기다린다. selectedIds를 주면(장수 선택 대화상자가 확정한 명단) state.applySortieSelection으로
   * 출진 목록을 만들고, 주지 않으면(기존 호출부 호환) state.buildSortieList()로 합류 순서대로 채운다. */
  sortie(selectedIds?: number[]): Promise<void>;
}

/**
 * 보상 시점의 조조 레벨(`0x418e01`: 장수 0 런타임 구조체의 레벨). 원작은 전투 유닛이 장수 구조체를 공유하므로 전투 중
 * 레벨업이 바로 보인다 — 여기서는 전투 중이면 아군 조조 유닛의 레벨, 아니면 영속 레벨(personLevel)을 쓴다.
 */
function caoLevelNow(state: GameState): number {
  const unit = state.battle?.units.find((u) => u.personId === 0 && u.slot < 15);
  return unit ? unit.level : state.personLevel(0);
}

function tagVal(a: Arg): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number') return a[1] as number;
  if (typeof a === 'number') return a;
  throw new Error(`예상 밖 인자 형태: ${JSON.stringify(a)}`);
}
function tagStr(a: Arg): string {
  if (Array.isArray(a) && a.length === 2 && typeof a[1] === 'string') return a[1];
  throw new Error(`예상 밖 인자 형태(문자열 기대): ${JSON.stringify(a)}`);
}

/**
 * Stmt 트리(=IF/ELSE가 반영된 본문)를 실행한다.
 * PERSON_MOVE(0x32) 뒤 대기(ekd5-scene-notes.md 9.0 미해결1): 연속된 0x32는 동시에 출발하고,
 * 다음 명령이 0x32가 아니면 그 자리에서 걷기가 끝날 때까지 기다린다(0x1e와 같은 메커니즘).
 * 반환값은 "이 블록이 0x32로 끝나서 대기가 아직 안 걸렸는지"이며, 중첩된 IF 블록을 타고 위로 전파된다.
 * depth는 `0x412978 Eex_RunBlock`의 깊이와 같다(10.1) — 트리거 본문 최상위가 0, IF 블록에 들어갈
 * 때마다 +1. RETURN_TO_GAME(ReturnToGameEscape)·SET_NEXT_SCENARIO(FileEndSignal)는 이 함수가
 * 직접 잡지 않고 그대로 위로 던져(여기서 catch하지 않음) selectAndRun/runFile 경계까지 unwind한다.
 */
export async function execStmts(stmts: Stmt[], ctx: ExecCtx, depth = 0): Promise<boolean> {
  let pendingMove = false;
  for (const s of stmts) {
    const isBareMove = s.kind === 'stmt' && s.instr[1] === 0x32;
    if (pendingMove && !isBareMove) {
      await ctx.renderer.waitForActorsIdle();
      pendingMove = false;
    }
    if (s.kind === 'stmt') {
      ctx.debug?.onInstr?.(s.instr);
      await execInstr(s.instr, ctx, depth);
      pendingMove = s.instr[1] === 0x32;
      continue;
    }
    let prevFalse = true;
    let branchPending = false;
    for (const br of s.branches) {
      if (br.cond === null) {
        if (prevFalse) branchPending = await execStmts(br.body, ctx, depth + 1);
        break;
      }
      const result = await evalCond(br.cond, ctx.state, ctx.renderer);
      if (result) {
        branchPending = await execStmts(br.body, ctx, depth + 1);
        break;
      }
      prevFalse = true;
    }
    pendingMove = branchPending;
  }
  return pendingMove;
}

async function execInstr(instr: Instruction, ctx: ExecCtx, depth: number): Promise<void> {
  const [at, op, args] = instr;
  const { state, renderer } = ctx;
  const a = (i: number) => tagVal(args[i]!);
  const s = (i: number) => tagStr(args[i]!);
  switch (op) {
    case 0x14: {
      // TALK — 전투 중이면 블록마다 화자 유닛 칸을 화면 가운데로 옮긴 뒤 대사창, 화자가 맵에 없으면 그 블록은 건너뜀(`0x45b63d`, battleTalk.ts).
      await execTalk(state, renderer, s(0));
      break;
    }
    case 0x15:
      // TALK_TO(장수 A, 장수 B, 본문) — 전투 중에만. 맵 위에 있는 쪽(A 먼저)이 화자(`0x415d10` → `0x45b757`).
      await execTalkTo(state, renderer, a(0), a(1), s(2));
      break;
    case 0x10:
      // TUTORIAL — 허자장의 전투 기본 설명(`0x417d1d` → `0x4354f9`, battleTalk.ts runTutorial).
      await runTutorial(state, renderer);
      break;
    case 0x16: {
      // NARRATION_FULL — 화자 없는 가운데 대사창
      await renderer.showCenterDialog(s(0));
      break;
    }
    case 0x2c: {
      // NARRATION — 하단 띠
      await renderer.narrationBand(s(0), a(1) !== 0, a(2) !== 0, a(3) !== 0);
      break;
    }
    case 0x17:
      await renderer.placeCaption(s(0));
      break;
    case 0x18:
      await renderer.chapterTitle(s(0));
      break;
    case 0x69:
      await renderer.timeCaption(s(0));
      break;
    case 0x0b: {
      // FLAG_SET
      const flag = a(0);
      const val = a(1);
      state.flags[flag] = val !== 0;
      break;
    }
    case 0x0a:
      // FLAG_CLEAR_ALL — 확인된 범위(이벤트 플래그 0~255)만 지운다(state.ts clearEventFlags 주석, 10.0/10.5 [확인]).
      state.clearEventFlags();
      break;
    case 0x3a: {
      // VAR_OP
      state.applyVarOp(a(0), a(1), a(2));
      break;
    }
    case 0x09:
      // WAIT: n * 100ms
      await renderer.wait(a(0) * 100);
      break;
    case 0x27: {
      // SCENE_SETUP
      const mode = a(0);
      // 원본: SCENE_SETUP → 0x40bfb0이 모드를 바꾸고 해석 루프를 빠져나가 0x42e7e3 모드 루프가 장면을 새로 그린다.
      // 모드 1은 0x4354b0 → 0x43541a가 띠 커서·첫 호출 플래그도 초기화한다. NARRATION 띠는 이때 사라진다.
      renderer.clearNarration();
      if (mode === 3 && state.battleDeploy) {
        // 전투 맵 장면: 배치 레코드를 이 시점에 세션으로 굳힌다(戦前処理 뒤쪽 연출이 이미 유닛을 퇴장·이동시키므로).
        // 맵 번호 = tag21(58개 전투 모두 파일 번호와 같다, map 노트 2.2).
        const k = a(4) === 0xffff ? 0 : a(4);
        const session = finalizeBattle(state, k);
        if (session) {
          // 전투 준비(`0x44f481`)가 맵을 읽는 동안 돌 문양 타이틀 「OO 전투」(IMSG 250+k)를 보인다(영상 160 s, D09).
          await renderer.battleTitleCard?.(battleTitleFor(session.mapIndex, state.battleNames));
          await renderer.beginBattle(session);
        }
      }
      await renderer.sceneSetup(mode, [a(1), a(2), a(3), a(4)]);
      break;
    }
    case 0x30: {
      // PERSON_PLACE
      renderer.placePerson(a(0), a(1), a(2), a(3), a(4));
      break;
    }
    case 0x32: {
      // PERSON_MOVE(선택 tag64, 장수, 슬롯, x, y, 방향) — 양보(블로킹 아님): 다음 명령으로 바로 진행
      const x = a(3);
      const y = a(4);
      const dir = a(5);
      if (state.battle) {
        // 전투 중: 선택 1 이면 맵 위 출진 슬롯의 유닛, 0(0xFFFF)이면 장수 인자(`0x4156d3`, vm/personMove.ts). 대상이 없으면 건너뛴다.
        // `0x45b467`: 유닛에 0x80 을 켜고 AI 경로(이동 비용 홍수, 다른 편 칸도 지나감)로 목적지까지 한 칸씩 걷는다 — 다 걸을
        // 때까지 다음 명령으로 가지 않는다(battle/scriptMove.ts). 이동 뒤 태그 43 이 0~3 이면 그 방향(`0x4069f0`), 아니면
        // 마지막 걸음 방향. 예전에는 순간이동(moveUnitTo) + 직선(ㄱ자) 걷기 연출만 했다.
        const person = resolvePersonMoveTarget(state.battle, a(0), a(1), a(2));
        if (person === null) break;
        const moved = scriptMoveUnit(state.battle, person, x, y, dir <= 3 ? (dir as Direction) : null);
        if (moved && moved.path.length >= 2) {
          if (renderer.battleScriptWalk) await renderer.battleScriptWalk(moved.slot, moved.path);
          else renderer.movePerson(person, x, y, dir);
        }
        break;
      }
      // 전투 밖: 선택·슬롯은 보지 않고 장수 인자 그대로(`0x415877`).
      renderer.movePerson(a(1), x, y, dir);
      break;
    }
    case 0x33: {
      // PERSON_DIR
      const person = a(0);
      const pose = a(1);
      const dir = a(2);
      renderer.personDir(person, dir, pose === 0xffff ? undefined : pose);
      break;
    }
    case 0x34: {
      // PERSON_POSE
      renderer.personPose(a(0), a(1));
      break;
    }
    case 0x1c:
      await renderer.fadeIn();
      break;
    case 0x1d:
      await renderer.fadeOut();
      break;
    case 0x2f:
      renderer.clearActors();
      break;
    case 0x11: {
      // SET_NEXT_SCENARIO(10.0/10.3 "반환 9"): 상태는 항상 먼저 쓴다(scenario=k). 블록 깊이>0이거나
      // 섹션 트리거가 여러 개면 남은 본문·남은 섹션을 버리고 파일을 즉시 끝낸다(FileEndSignal).
      // 깊이 0 + 트리거 1개 섹션이면 신호를 무시하고 그대로 진행한다(scenario 값은 k로 남는다).
      // 어느 경우든 gameLoop이 파일이 끝날 때 scenario+1을 로드한다(10.0 "반환 4" 처리처, [확인]).
      state.scenarioN = a(0);
      state.nextScenarioSet = true;
      if (depth > 0 || flowOf(ctx).triggerCount > 1) throw new FileEndSignal();
      break;
    }
    case 0x08:
      // SET_GAME_MODE
      state.gameMode = a(0);
      break;
    case 0x0d:
      // RETURN_TO_GAME(`0x4167ad`) — 반환 7("섹션 넘김" 표시): 트리거 1개짜리 섹션이든 아니든 항상 섹션을
      // 넘긴다(9.1). IF 블록 안에서 실행됐으면 그 블록을 닫는 END에서 바로 섹션이 넘어가고 바깥 본문의
      // 나머지는 실행되지 않는다(10.1/10.6) — ReturnToGameEscape로 즉시 탈출해 selectAndRun까지 unwind한다.
      state.gameMode = 0;
      flowOf(ctx).returnToGame = true;
      throw new ReturnToGameEscape();
    case 0x20:
      // FACE_VARIANT_FLAGS(전역 단일 바이트) — 상위 비트 유지, 하위 4비트 교체(0xFF는 0x10 끄기)
      state.applyFaceVariantFlags(a(0));
      break;
    case 0x67: {
      // CHAPTER_SCREEN: tag4 장 번호, tag5 부제. 나이 단계 = max(장 번호 - 1, 0)
      const chapter = a(0);
      const subtitle = s(1);
      state.applyChapterScreen(chapter);
      await renderer.chapterScreen(chapter, subtitle);
      break;
    }
    case 0x35:
      // SET_PERSON_GFX
      renderer.setPersonGfx(a(0), a(1));
      break;
    case 0x24:
      renderer.playBgm(a(0));
      break;
    case 0x23:
      renderer.playSe(a(0), a(1));
      break;
    case 0x3b: {
      // JOIN_PARTY(장수, 모드 tag14: 0 합류 / 0xFF 이탈, 상대 레벨 tag62) — 레벨·장비 규칙은 state.joinParty(0x40c70f).
      const person = a(0);
      const opt = (i: number, dflt: number) => {
        const x = args[i];
        return x === undefined ? dflt : Array.isArray(x) && x[0] === 'omit' ? 0xffff : a(i);
      };
      const returned: [number, number, number][] = [];
      state.joinParty(person, opt(1, 0), opt(2, 0), (...copy) => returned.push(copy));
      for (const copy of returned) await storeItem(state, renderer, ...copy);
      // 원작 핸들러 `0x416d15` 는 전투가 아닐 때 `0x40c70f`(합류 처리)만 부르고 아무 글자도 띄우지 않는다 — EKD5.EXE 에
      // 「참가했습니다」 문자열 자체가 없다(D07, 영상 23~25 s 새 게임 직후 메시지 없음). 예전 안내 메시지는 지웠다.
      break;
    }
    case 0x3d: {
      // ITEM_GET(`0x4167c1`, 태그23 아이템, 태그73 레벨, 태그38 되돌림, 태그2 받는 사람) [확인]. 아이템 0xFFFF·≥104 면
      // 아무것도 안 한다(`0x416870`~`0x416884`). 레벨 0 이면 무기·방어구는 동료 기준 레벨로 자동(town/shop.ts itemGetStoredCopy).
      // 전투 밖은 자막 "%s%s 손에 넣었습니다!"(`0x4169b5`~`0x4169e1`, `0x431c4c` 모드 2)를 늘 띄우고 창고에 넣는다 — 태그38 은
      // 전투에서 받는 사람 그림을 되돌리는 플래그일 뿐 자막을 끄지 않는다. args 가 비어 있으면(테스트용 합성 명령) 옛 안내만.
      // 전투 중이면 `0x45b8fb`: 받는 사람 만세(UNIT_ANIM 1) → SE14 + 아이콘이 머리 위로 → 자막 → 자세 되돌리기(vm/itemGetFx.ts).
      if (state.battle && args.length > 0) {
        await presentBattleItemGet(state, renderer, args);
        break;
      }
      const itemId = args.length > 0 ? a(0) : undefined;
      if (itemId !== undefined && (itemId === 0xffff || itemId >= 0x68)) break;
      const item = itemId !== undefined ? state.items[itemId] : undefined;
      const name = item?.name;
      await renderer.showMessage(name ? itemGetCaption(name) : '아이템을 손에 넣었습니다!', { strip: true });
      if (itemId !== undefined) {
        const copy = item ? itemGetStoredCopy(item, state.partyBaseLevel(), args.length > 1 ? a(1) : 0) : { level: 1, exp: 0 };
        await storeItem(state, renderer, itemId, copy.level, copy.exp);
        state.record.addTreasures([itemId], state.items); // `0x416ac8`: 창고가 가득해 판 것도 적는다
      }
      break;
    }
    case 0x39: {
      // LEVEL_UP(장수, n)(`0x416e0e` → Person_LevelUp `0x407758`): 장수 레벨 += n(상한 50). 전투 중이면 그 장수의
      // 전투 유닛(같은 장수 ID 를 쓰는 유닛 전부 — 원작은 장수 구조체 하나를 공유한다)의 최대 HP 를 다시 계산하고,
      // 가득이었으면 새 최대치로 채운다(`0x417014~0x417074`) [확인]. 실제 사용은 S_04 의 황건적 무리 +1 뿐이다.
      // 예전 구현은 메시지만 띄우고 레벨을 바꾸지 않았다. 원작은 LevelUp(n, 표시 0)(`0x417077` push 0)으로 불러 레벨업 띠·돌기·
      // 책략 습득 띠가 없다(띠 문자열 `0x495160` 을 쓰는 곳은 `0x4078dc` 표시 1 경로뿐).
      const person = a(0);
      const n = a(1) === 0xffff ? 0 : a(1);
      if (state.battle) {
        for (const u of state.battle.units) {
          if (u.personId !== person || u.status === 0) continue;
          // 원작 LevelUp 은 장수 구조체에 n × g(현재 병과)를 더한다 — NPC 도 지금 성장량을 기준점으로 고정한 뒤 올린다.
          if (!u.growthAnchor && state.classes[u.classId]) rebaseGrowth(u, state.classes);
          u.level = Math.min(u.level + n, 50);
          state.battle.refreshMaxHpMp(u);
        }
      }
      if (person <= 25 && !state.battle) {
        const cur = state.personProgress.get(person) ?? { level: state.personLevel(person), exp: 0 };
        const applied = Math.max(0, Math.min(n, 50 - cur.level));
        const next = { ...cur, level: cur.level + applied };
        const p = state.persons[person];
        if (p && state.classes[p.classId]) {
          // Person_LevelUp(n): 누적 성장에 applied × g(현재 병과)를 더한다(stats.ts addLevelGrowth).
          const grown = partyGrowth(p, state.classes, cur.level, cur.growth);
          next.growth = addLevelGrowth(grown, state.classes[cur.classId ?? p.classId], p.aptitudes, applied);
        }
        state.personProgress.set(person, next);
      }
      break;
    }
    case 0x06: {
      // SORTIE_DLG/TOWN_PANEL(`0x417f55`): tag46 표시 여부, tag4 최대 출진 수, tag56×5 강제, tag57×5 제외.
      const show = a(0) !== 0;
      const maxCount = a(1);
      const forced = [a(2), a(3), a(4), a(5), a(6)];
      const excluded = [a(7), a(8), a(9), a(10), a(11)];
      state.applyTownPanel(show, maxCount, forced, excluded);
      await renderer.setTownPanel(show, state.sortieMaxCount, forced, excluded);
      break;
    }
    case 0x1e:
      // WAIT_ANIM?/YIELD_FRAME(`0x4162f0`): 마을 모드에서는 걷는 액터가 모두 멈출 때까지 대기.
      await renderer.waitForActorsIdle();
      break;
    case 0x29:
      // MAP_FACE_SHOW(id, x, y) — 모드1(중국 전도) 전용.
      await renderer.mapFaceShow(a(0), a(1), a(2));
      break;
    case 0x2a:
      // MAP_FACE_MOVE(id, x, y) — 블로킹.
      await renderer.mapFaceMove(a(0), a(1), a(2));
      break;
    case 0x2b:
      // MAP_FACE_HIDE(id)
      await renderer.mapFaceHide(a(0));
      break;
    case 0x31:
      // BATTLE_UNIT_SPC?/PERSON_REMOVE(마을, `0x4154ec`→`0x42b1f2`): 인자 1번(tag2)이 인물 ID, 나머지는 무시.
      // 전투 중이면 같은 핸들러의 전투 분기(유닛 퇴장) — battleFx.ts.
      if (state.battle) await execBattleFxOp(op, args, state, renderer);
      else renderer.removePersonTown(a(1));
      break;
    case 0x3e: {
      // PERSON_EQUIP(`0x41871f`): personId, weaponId, weaponLevel, armorId, armorLevel, accessoryId.
      state.applyPersonEquip(a(0), a(1), a(2), a(3), a(4), a(5));
      break;
    }
    case 0x0e:
      // GAME_OVER(`0x417ca7`, COND_DEFEAT 본문 전용, 10.4 [확인]): 원본은 1(계속)을 반환해 스크립트를
      // 멈추지 않는다 — 뒤따르는 FLAG_SET(1,1)/RETURN_TO_GAME이 실제로 실행된다. 여기서도 즉시 던지지
      // 않고 "표시"만 남겨 같은 트리거 본문이 끝까지(그 두 명령 포함) 실행되게 한 뒤, runFile이 그 섹션
      // 실행 직후 이 표시를 보고 BattleDefeatSignal을 던진다 — 전후처리/다음 섹션은 원본처럼(10.4
      // "0x42e65c" 게임 오버 화면 전환) 실행되지 않는다. BattleDefeatSignal 클래스 주석 참고.
      if (state.battle) state.battle.result = BattleResult.Lose;
      state.battleOverPending = true;
      break;
    case 0x0f:
      // GAME_END(n, `0x417cc6`): 엔딩 n — 실행 스택을 곧바로 빠져나간다.
      state.gameEnded = true;
      state.endingNumber = a(0);
      state.record.addEnding(a(0));
      throw new GameEndSignal(a(0));
    case 0x19:
      // BATTLE_CONDITIONS(`0x415fd0` → `0x419dab(0x4a1418, 글)`): 글을 스크립트 상태 +0x3d10 에 옮겨 두기만 한다. 화면에는 아무것도
      // 뜨지 않고, 정보 > 승리 조건(`0x44be6c`)이 이 글을 읽는다.
      renderer.setBattleConditions(s(0));
      break;
    case 0x1a:
      // SHOW_CONDITIONS_WND(`0x41600d`→`0x44dd7e`, 디스패처 표 0x4134ff[0x1a]): 전투 중일 때만
      // (`0x40bd02`) 승리 목표 창을 띄운다(전투 밖이면 조용히 무시 — 원작도 그렇다). S_00에서 첫 대화가
      // 끝난 뒤 "장보와 장량을 쓰러뜨려라!"(S_00 @0x3126)가 이 op다 — 사용자 보고 4·5.
      if (state.battle) await renderer.showConditionsWindow(s(0));
      break;
    case 0x59: {
      // BATTLE_REWARD(`0x418c91`) [확인]: tag4 금 보정 + (tag23 아이템, tag73 레벨) × 3 + tag38 표시 플래그.
      // 보상금 = 조조 레벨 × 100 + tag4 + 700 → 소지금에 더한다(999999 상한, `0x40e05b`). 예전 구현은 금을 빠뜨려
      // 영천(S_00)에서 이겨도 다음 마을·전투에 소지금이 0 이었다(#21). 아이템 레벨은 town/shop.ts battleRewardItemLevel.
      const caoLevel = caoLevelNow(state);
      const gold = battleRewardGold(caoLevel, a(0));
      const names: string[] = [];
      const loot: [number, number][] = [];
      let gotAny = false;
      for (let slot = 0; slot < 3; slot++) {
        const itemId = a(1 + slot * 2);
        if (itemId === 0xffff) continue;
        gotAny = true;
        const item = state.items[itemId];
        const level = item ? battleRewardItemLevel(item, caoLevel, a(2 + slot * 2)) : 1;
        loot.push([itemId, level]);
        if (item?.name) names.push(item.name);
      }
      // 원작은 전투 결과 화면(`0x418f1d` → `0x44d5ff`)에 「작전 종료」 + 「보상금 %5u」 + 「전리품」을 그린다(D15, 영상 1051 s).
      // 마지막 인자 tag38 이 켜진 전투는 「전작전 종료」 + 「Congratulations!」(victoryScreen.ts). renderer 가 결과 화면을
      // 못 그리면 예전 안내 메시지로 대신한다.
      if (renderer.battleVictory) {
        await renderer.battleVictory(gold, names, isFinalReward(args.length > 7 ? a(7) : 0));
      } else {
        const lootText = gotAny ? (names.length > 0 ? `\n전리품을 손에 넣었다! (${names.join(', ')})` : '\n전리품을 손에 넣었다!') : '';
        await renderer.showMessage(`보상금 ${gold}${lootText}`);
      }
      // 금(`0x418f2b`)과 아이템(`0x419056`)은 결과 화면을 닫은 뒤에 넣는다.
      state.gold = Math.min(999999, state.gold + gold);
      for (const [itemId, level] of loot) {
        await storeItem(state, renderer, itemId, level);
        state.record.addTreasures([itemId], state.items); // `0x41906f`
      }
      break;
    }
    case 0x22:
      // MENU_ENABLE → PLAY_MOVIE(n, `0x4145bd`): AVI 없음 — 짧은 자막으로 대신한다.
      await renderer.playMovie(a(0));
      break;
    case 0x12:
      // CHOICE가 본문에 단독 문장으로 오는 경우(known defect, 과제 c): 조건 자리(trigger conds/IF
      // 헤더)가 아니라 그냥 본문 명령으로 나온다. 뒤이은 IF(CHOICE_IS n)가 그 결과로 분기한다(예:
      // S_24 "행군을 계속한다/원정을 중단한다.", S_10/S_27/S_28/S_29 등 — cond.ts showChoiceAndStore
      // 주석 참고). evalCond의 0x12 케이스와 같은 효과를 낸다.
      await showChoiceAndStore(instr, state, renderer);
      break;
    case 0x02:
      // LABEL 이 본문에 홀로 놓인 경우(S_04·S_09·S_12·S_24·S_54 전투 준비 섹션): 핸들러 `0x4143ac` 는 글을 읽고 1(계속)만
      // 돌려준다. 동작 없음.
      break;
    case 0x13:
    case 0x05:
    case 0x37:
    case 0x2d:
    case 0x07:
      // 그 밖의 조건 전용 opcode가 본문에 단독으로 나오는 경우는 실제 데이터에 없다 — 안전하게 무시.
      break;
    default:
      // 전투 설정/유닛 조작(0x44~0x54, battleOps.ts), 전투 연출(0x4f·0x50·0x21·0x4d·0x6b·0x5c, battleFx.ts),
      // 일기토(0x5f~0x66·0x68, duelOps.ts), 기타(0x51·0x52·0x55·0x58·0x5a·0x5b·0x5d·0x6a, battleMiscOps.ts).
      // 그 밖은 이름과 함께 미구현 로그만 남긴다.
      if (await execUnitPresenceOp(op, args, state, renderer)) break;
      if (execBattleOp(op, args, state)) break;
      if (await execBattleFxOp(op, args, state, renderer)) break;
      if (await execDuelOp(op, args, state, renderer)) break;
      if (await execBattleMiscOp(op, args, state, renderer)) break;
      state.logUnimplemented(op, at);
      renderer.logUnimplemented(op, NAME[op] ?? `OP_${op.toString(16)}`, at);
      break;
  }
}

/**
 * `0x412471 Eex_SelectTrigger` 재현: 섹션의 트리거를 처음부터 끝까지 돌며 조건을 평가하고,
 * 모두 참인 트리거의 위치를 계속 덮어써 **마지막으로 참인 트리거**만 고른다(원작은 스냅샷이 아니라
 * 매 프레임 다시 훑는 쪽이지만, 한 번의 선택·실행 단위로는 "조건 평가 → 마지막 참 고르기"가 핵심).
 * 고른 트리거가 있으면 본문을 실행하고 RETURN_TO_GAME(0x0d) 실행 여부를 돌려준다.
 */
export async function selectAndRun(triggers: Trigger[], ctx: ExecCtx): Promise<boolean> {
  let bestIdx = -1;
  for (let i = 0; i < triggers.length; i++) {
    let ok = true;
    for (const c of triggers[i]!.conds) {
      if (!(await evalCond(c, ctx.state, ctx.renderer))) {
        ok = false;
        break;
      }
    }
    if (ok) bestIdx = i;
  }
  if (bestIdx === -1) return false;
  ctx.debug?.onTrigger?.(triggers[bestIdx]!.label);
  const flow = flowOf(ctx);
  flow.returnToGame = false;
  flow.triggerCount = triggers.length;
  const stmts = precompileBody(triggers[bestIdx]!.body);
  try {
    await execStmts(stmts, ctx);
  } catch (err) {
    // RETURN_TO_GAME이 블록 안에서 실행됐을 때만 여기서 멈춘다(10.1/10.6) — 그 밖의 신호
    // (FileEndSignal·GameEndSignal·BattleDefeatSignal)는 더 바깥(runFile 이상)까지 전파돼야 한다.
    if (!(err instanceof ReturnToGameEscape)) throw err;
  }
  return flow.returnToGame;
}

/** 0x2d COND_TALK_TO 하나뿐인 트리거에서 대상 인물 ID를 꺼낸다. */
function talkTargetPersonId(t: Trigger): number {
  return tagVal(t.conds[0]![2][0]!);
}

/** 자유 행동(`ユーザーやりとり`) 섹션인지: 트리거가 여러 개이고 그중 하나가 COND_SORTIE_CMD(0x07) 단독 조건이면 그렇다(9.3). */
function isFreeRoamSection(triggers: Trigger[]): boolean {
  return triggers.length > 1 && triggers.some((t) => t.conds.length === 1 && t.conds[0]![1] === 0x07);
}

/**
 * 마을 자유 행동 섹션: 말 걸기(0x2d)·출진(0x07) 트리거들을 쥐고 있다가 입력이 올 때마다
 * `Eex_RunTalkTo`/`Eex_SelectTrigger`와 같은 선택·실행을 동기로 돌린다. 실제 구동은 renderer에 맡긴다
 * (renderer는 session.sortie()가 끝날 때까지 기다린 뒤에만 resolve해야 한다 — FreeRoamSession 계약).
 */
async function runFreeRoamSection(triggers: Trigger[], ctx: ExecCtx): Promise<void> {
  const talkTargets = triggers.filter((t) => t.conds.length === 1 && t.conds[0]![1] === 0x2d).map((t) => ({ personId: talkTargetPersonId(t), label: t.label }));
  const session: FreeRoamSession = {
    talkTargets,
    async talkTo(personId: number) {
      ctx.renderer.turnTowardHero(personId);
      ctx.state.talkFlag = true;
      ctx.state.talkTargetId = personId;
      try {
        await selectAndRun(triggers, ctx);
      } finally {
        ctx.state.talkFlag = false;
      }
      ctx.renderer.restoreDir(personId);
      ctx.debug?.onFreeRoam?.({ talkTargets }); // 대화가 끝나 다시 입력 대기 — 저장이 다시 켜진다
    },
    async sortie(selectedIds?: number[]) {
      // 출진 확정 시점의 동료로 출진 목록을 다시 만든다(패널을 연 뒤 말 걸기로 합류한 동료 포함, 0x41aac4).
      if (selectedIds) ctx.state.applySortieSelection(selectedIds);
      else ctx.state.buildSortieList();
      ctx.state.sortieRequested = true;
      await selectAndRun(triggers, ctx);
    },
  };
  ctx.debug?.onFreeRoam?.({ talkTargets });
  try {
    await ctx.renderer.enterFreeRoam(session);
  } finally {
    ctx.debug?.onFreeRoam?.(null);
  }
}

/**
 * 섹션 하나를 실행한다(ekd5-scene-notes.md 9.1).
 * - 트리거 1개: 조건이 맞으면 실행하고(END 뒤) 항상 다음 섹션으로.
 * - 트리거 여러 개 + 0x07(출진) 트리거 포함: 마을 자유 행동 — 말 걸기/출진 입력을 기다렸다가 처리.
 * - 그 밖(예: R_58 엔딩처럼 깃발로 갈리는 다중 트리거): 한 번 선택·실행한다. 실제 데이터에서는 이 경우
 *   본문이 GAME_END(0x0f)로 끝나 더 돌 일이 없다 — RETURN_TO_GAME 없이 끝나는 경우는 다음 섹션으로 넘어간다
 *   (대기할 입력 수단이 없으므로 무한정 머무르지 않는다).
 */
export async function runSection(triggers: Trigger[], ctx: ExecCtx): Promise<void> {
  if (isFreeRoamSection(triggers)) {
    await runFreeRoamSection(triggers, ctx);
    return;
  }
  await selectAndRun(triggers, ctx);
}

// ---- 전투(S 파일 戦中処理) ----

/**
 * 전투 중 트리거 검사(`0x44e658 Battle_RunTriggers`): 섹션의 트리거를 **처음부터 차례로** 평가해 조건이 참인 것을
 * 모두 실행한다(map 노트 0.6 [확인]: `0x41a5f6` × 트리거 수). 장면 파일의 "마지막 참 하나"(selectAndRun)와 다르다 —
 * 한 번만 실행되게 막는 건 스크립트 몫(본문 끝 FLAG_SET n + 조건 TEST_FLAGS 꺼짐 n)이다.
 * 전투가 끝나면(END_BATTLE/RETURN_TO_GAME/강제 결과 — ended()) 남은 트리거는 건너뛴다.
 */
export async function checkBattleTriggers(triggers: Trigger[], ctx: ExecCtx, ended: () => boolean = () => false): Promise<void> {
  for (const t of triggers) {
    if (ended()) return;
    let ok = true;
    for (const c of t.conds) {
      if (!(await evalCond(c, ctx.state, ctx.renderer))) {
        ok = false;
        break;
      }
    }
    if (!ok) continue;
    ctx.debug?.onTrigger?.(t.label);
    const flow = flowOf(ctx);
    flow.triggerCount = triggers.length;
    try {
      await execStmts(precompileBody(t.body), ctx);
    } catch (err) {
      // RETURN_TO_GAME은 본문 어디서든 ReturnToGameEscape로 빠져나온다(10.1) — 전투는 flow.returnToGame으로 끝난다.
      if (!(err instanceof ReturnToGameEscape)) throw err;
    }
  }
}

/**
 * 디버그/테스트 강제 결과 마무리: 예전 M1 스텁(S 파일 실행 전에 승패를 고르고 섹션을 한 번 선택·실행)과 똑같이
 * "마지막으로 참인 트리거 하나"만 실행한다. 이때 전투 조건(턴·유닛)은 전부 거짓으로 보도록 세션을 잠시 떼어 둔다 —
 * 그래야 예전 스텁에 맞춰 둔 이야기 흐름(post-battle·reachable-scenarios 테스트)이 그대로 재현된다.
 */
async function resolveForcedOutcome(triggers: Trigger[], ctx: ExecCtx, session: BattleSession, outcome: 'win' | 'lose'): Promise<void> {
  ctx.state.battleOutcome = outcome;
  session.result = outcome === 'win' ? BattleResult.Win : BattleResult.Lose;
  ctx.state.battle = null;
  try {
    await selectAndRun(triggers, ctx);
  } finally {
    ctx.state.battle = session;
  }
}

/**
 * 戦中処理 섹션 = 전투 턴 루프(`0x450f0b Battle_TurnLoop` / `0x450dd9 Battle_OneTurn`, map 노트 0.6):
 *   턴마다: 제한 턴 초과면 아군 퇴각 → 패배. 아니면
 *   페이즈 0(아군): 행동 끝 비트 해제 → 트리거 검사 → renderer.runBattlePlayerPhase(유닛 행동마다 트리거 검사)
 *   페이즈 1(우군): 트리거 검사 → renderer.runBattleAiPhase('ally')
 *   페이즈 2(적군): 트리거 검사 → renderer.runBattleAiPhase('enemy') → 턴 + 1
 * 트리거 본문이 END_BATTLE(B.result=2)/RETURN_TO_GAME 을 실행하면 끝난다. GAME_OVER 는 BattleDefeatSignal 로 빠져나간다.
 * state.battleOutcome 이 이미 있으면(테스트가 미리 채움) 또는 도중에 controls.forceOutcome 이 불리면 resolveForcedOutcome.
 * 끝나면 결과를 state.battleOutcome 에 적고 돌려준다.
 * resumed = 전투 중 저장을 불러왔다: 첫 턴은 저장한 자리(아군 조작 대기)부터다 — 날씨 변화·행동 비트 해제·배너·트리거·
 * 턴 시작 처리는 저장 전에 이미 끝났다.
 */
export async function runBattleSection(triggers: Trigger[], ctx: ExecCtx, session: BattleSession, resumed = false): Promise<'win' | 'lose'> {
  const { state, renderer } = ctx;
  const flow = flowOf(ctx);
  flow.returnToGame = false;
  let forced: 'win' | 'lose' | null = state.battleOutcome;
  const ended = (): boolean => forced !== null || flow.returnToGame || session.result !== BattleResult.Running;
  const check = async (): Promise<void> => {
    if (!ended()) await checkBattleTriggers(triggers, ctx, ended);
  };
  /** 그 유닛을 0x400~0x402 가 가리킬 유닛으로 적고(`0x4504a9`·`0x43ce6d`), `0x45d5f7(유닛)`: 맵 위면 트리거를 한 번 본다. */
  const checkAfterUnit = async (slot: number): Promise<void> => {
    const u = session.units[slot];
    if (!u) return;
    rememberHandledUnit(session, u.personId);
    if (u.status === UnitStatus.OnMap) await check();
  };
  const controls: BattlePhaseControls = {
    async unitActionDone(actorSlot?: number) {
      // 추정: AI 행동 뒤 순서(HP 0 유닛 퇴장 0x44ec5a → 트리거 검사, map 노트 0.6)를 플레이어 행동에도 똑같이 쓴다.
      // HP 0 유닛은 공용 퇴장 루틴 `0x4438a5(0, 0)` 연출(퇴각 대사 → SE16 → 깜빡 2번)과 함께 퇴장한다(vm/unitPresence.ts).
      // 원작 아군 행동 끝(`0x4504b7`)은 먼저 `0x45d5f7(행동 유닛)` 이 (그 유닛이 맵 위면) 트리거를 한 번 보고, 그 뒤
      // `0x45064d` HP 0 일괄 퇴장 → `0x450661` 트리거를 다시 본다. 그래서 적장을 쓰러뜨리면 퇴장 깜빡임보다 그 장수의
      // 트리거(마지막 대사 → UNIT_WITHDRAW 마지막 인자 1 = 하얗게 사라짐 → ITEM_GET)가 먼저 나온다. actorSlot 이 없으면(옛 호출)
      // 첫 검사를 건너뛴다.
      if (actorSlot !== undefined) await checkAfterUnit(actorSlot);
      await withdrawZeroHpWithFx(state, renderer);
      await check();
    },
    async unitDeselected(slot: number) {
      // 유닛 처리 `0x43fef3` 은 행동했으면 1, 취소면 0 을 돌려주지만 `0x4504b7`(→ `0x45d5f7`)은 반환값과 상관없이 부른다.
      // 0 이면 그 뒤(`0x45064d` HP 0 퇴장 → `0x450661` 트리거 → 남은 유닛 세기)를 건너뛴다(`0x45063a`). 편도 가리지 않아(`0x450337`
      // 은 맵 위인지만 본다) 적·우군을 살펴보고 닫을 때도 같다.
      await checkAfterUnit(slot);
    },
    get ended() {
      return ended();
    },
    forceOutcome(result) {
      forced = result;
    },
  };
  ctx.debug?.onBattle?.(session, controls);
  try {
    let skipTurnStart = resumed;
    while (!ended()) {
      if (!skipTurnStart) {
        if (session.turn >= session.setup.turnLimit) {
          // 제한 턴 초과(`0x450f4d`~`0x450fe9`): 메시지 → 조조만(없으면 슬롯 0) HP 0 과 같은 방식으로 퇴각(퇴각수 +1) → 결과 3.
          // 트리거를 보지 않고 루프를 나가므로(`0x42e8fe`) 대본의 패배 본문 없이 게임 오버로 간다.
          await renderer.showMessage('전투를 오래 끌었으므로 퇴각하겠습니다.', { strip: true });
          await withdrawTurnLimitWithFx(state, renderer);
          session.result = BattleResult.Lose;
          state.battleOutcome = 'lose';
          renderer.endBattle('lose'); // `0x450fe6` 결과 3 → 루프 끝 정리 `0x450c43` 은 다른 끝과 같다(`0x451085`)
          throw new BattleDefeatSignal();
        }
        // 턴 시작 날씨 변화(0x45100b: 결과 0·턴 > 0 → Weather_Change(0xFF), Rand_Below(8) 1회). battle/weather.ts.
        const wx = turnStartWeather(session);
        if (wx?.kindChanged) await renderer.battleWeatherChanged?.(wx);
        session.startPhase(0);
        session.shownTurn = session.turn;
        // Battle_OneTurn(`0x450dd9`): 턴 표시(`0x47850d`) → 배너 「아군 차례 / 제 N턴」(`0x44cc86`) → B.phase = 0 → 트리거 검사.
        // 배너가 그 턴 트리거(2턴 불·주작·튜토리얼 등)보다 먼저다(D13, 영상 339 s 배너 → 341 s 유비 대사).
        await renderer.battleTurnBanner?.('player', session.turn, session.setup.turnLimit);
        await check();
        if (ended()) break;
        // 아군 페이즈 시작: 슬롯 0~34 턴 시작 처리(상태 회복·증감 감쇠·독·지형 회복, map 노트 0.6 / formula 0.7).
        // 원작은 유닛마다 결과 창(`0x452964`)·레벨업 연출을 바로 띄운다(`0x43eeed`, 표시 1) — 모델을 바꾼 뒤 슬롯 순서로 보여 준다.
        const allyEvents = runTurnStart(session, 'ally');
        await presentTurnStart(renderer, session, (id) => state.personName(id), allyEvents);
        if (ended()) break;
      }
      skipTurnStart = false;
      await renderer.runBattlePlayerPhase(session, controls);
      if (ended()) break;
      session.startPhase(1);
      await check();
      if (ended()) break;
      await renderer.runBattleAiPhase('ally', session, controls);
      if (ended()) break;
      session.startPhase(2);
      // AI_Phases(`0x4508a8`) k=1: 배너 「적군 차례」 → B.phase = 2 → 트리거 검사(D14, 영상 279 s 배너 → 281 s 유비 등장).
      await renderer.battleTurnBanner?.('enemy', session.turn, session.setup.turnLimit);
      await check();
      if (ended()) break;
      const enemyEvents = runTurnStart(session, 'enemy'); // 적군 페이즈 시작: 슬롯 35~114 턴 시작 처리
      await presentTurnStart(renderer, session, (id) => state.personName(id), enemyEvents);
      if (ended()) break;
      await renderer.runBattleAiPhase('enemy', session, controls);
      if (ended()) break;
      session.turn += 1;
    }
    if (forced !== null) await resolveForcedOutcome(triggers, ctx, session, forced);
    const outcome: 'win' | 'lose' = forced ?? (session.result === BattleResult.Lose ? 'lose' : 'win');
    // 추정: RETURN_TO_GAME 만 있고 END_BATTLE 이 없던 경우도 이야기가 이어지므로 승리로 본다.
    if (session.result === BattleResult.Running) session.result = outcome === 'win' ? BattleResult.Win : BattleResult.Lose;
    state.battleOutcome = outcome;
    renderer.endBattle(outcome);
    ctx.debug?.onBattleEnd?.(outcome);
    return outcome;
  } finally {
    ctx.debug?.onBattle?.(null, null);
  }
}

/** 전투 세션의 장수(≤25) 레벨/경험치를 GameState 에 영속화한다(phase 2b, runFile 참고). */
function persistBattleProgress(ctx: ExecCtx, battle: BattleSession): void {
  ctx.state.applyPersonProgress(battle.progressSnapshot());
  persistBattleEquip(ctx.state, battle);
}

/**
 * 옛 전투 중 저장의 승리 조건 글 되찾기. 예전 웹은 0x19(BATTLE_CONDITIONS) 글 대신 0x1a(SHOW_CONDITIONS_WND)의 짧은 글을 담았다.
 * 모든 전투 파일에서 0x19 는 바로 뒤 0x1a 와 짝이므로, 담긴 짧은 글과 같은 0x1a 의 본문에서 앞에 있는 0x19 를 고른다. 짝이 없으면
 * (S_00 은 둘이 다른 트리거) 파일의 0x19 가 한 가지뿐일 때만 그것을 쓴다 — 여러 가지면 어느 것이 유효한지 알 수 없다.
 */
export function legacyConditionsText(data: Uint8Array, shown: string | undefined): string | undefined {
  const all = new Set<string>();
  const paired = new Set<string>();
  const offs = sections(data);
  for (let i = 0; i < offs.length; i++) {
    for (const t of section(data, offs[i]!, offs[i + 1] ?? data.length, true)) {
      let last: string | null = null;
      for (const [, op, args] of t.body) {
        if (op !== 0x19 && op !== 0x1a) continue;
        const text = tagStr(args[0]!);
        if (op === 0x19) all.add((last = text));
        else if (last !== null && text === shown) paired.add(last);
      }
    }
  }
  const found = paired.size > 0 ? paired : all;
  return found.size === 1 ? [...found][0] : undefined;
}

/**
 * EEX 파일 전체를 섹션 순서대로 실행한다.
 * S 파일(전투): 섹션 0(戦前処理)이 배치 op 로 BattleSession 을 만들면(SCENE_SETUP 모드 3, 없으면 섹션 끝), 그다음 섹션
 * (戦中処理)은 runSection 대신 runBattleSection(턴 루프)으로 돌리고, 나머지(戦後処理)는 평소대로 실행한다.
 * 전투 세션은 파일 하나 안에서만 산다 — 다음 runFile 이 시작할 때 비운다(끝난 뒤 들여다볼 수 있게 끝에서는 두고).
 * SET_NEXT_SCENARIO(0x11)가 FileEndSignal을 던지면(10.0/10.3) 남은 섹션을 모두 버리고 즉시 끝낸다
 * (예외로 밖에 새지 않고 여기서 조용히 멈춘다 — gameLoop 쪽에서는 평범한 완료와 구별할 필요가 없다).
 * GAME_OVER(0x0e)는 그 섹션이 끝난 직후 state.battleOverPending으로 확인해 BattleDefeatSignal을
 * 던진다(10.4 [확인] — 뒤이은 FLAG_SET/RETURN_TO_GAME은 이미 실행된 뒤라 전후처리/다음 섹션만 버려진다).
 */
export async function runFile(data: Uint8Array, ctx: ExecCtx, fileName?: string): Promise<void> {
  if (fileName) ctx.debug?.onFile?.(fileName);
  ctx.state.battle = null;
  ctx.state.battleDeploy = null;
  // 앞 파일이 제한 턴 초과(runBattleSection 이 패배 본문의 GAME_OVER 로 표시를 세운 채 곧바로 던짐) 등으로 끝났으면
  // 표시가 남아 있다 — 지우지 않으면 게임 오버 뒤 불러온(또는 새로 시작한) 첫 파일의 첫 섹션이 끝나자마자 엉뚱하게 게임 오버가 된다.
  ctx.state.battleOverPending = false;
  let battle: BattleSession | null = null;
  let battleDone = false;
  const resume = ctx.state.battleResume;
  const town = ctx.state.townResume;
  const offs = sections(data);
  if (town) await resumeTown(town, ctx.state, ctx.renderer);
  ctx.state.townResume = null;
  for (let i = town?.section ?? 0; i < offs.length; i++) {
    ctx.debug?.onSection?.(i, offs.length);
    const end = i + 1 < offs.length ? offs[i + 1]! : data.length;
    const trigs = section(data, offs[i]!, end, true);
    try {
      if (resume && i === 0) {
        // 전투 중 저장에서 이어하기: 戦前処理(섹션 0)의 결과는 스냅샷·GameState 에 이미 들어 있다.
        battle = await resumeBattle(resume, ctx.state, ctx.renderer, (shown) => legacyConditionsText(data, shown));
        ctx.state.battleResume = null;
      } else if (battle && !battleDone) {
        battleDone = true;
        // 戦前処理가 끝났다 — 턴 루프 앞에서 전장 지도 자동 표시(`0x451145`~`0x451168`). 불러온 전투는 resumeBattle 이 했다.
        if (resume === null) ctx.renderer.battleEntered?.();
        try {
          await runBattleSection(trigs, ctx, battle, resume !== null);
        } finally {
          // phase 2b: 결과(승리/패배/제한턴 초과)와 무관하게 장수(≤25) 레벨/경험치를 GameState 에 영속화
          // — 다음 전투가 이 값으로 시작한다. BattleDefeatSignal 등 예외가 나도 거쳐야 하므로 finally.
          persistBattleProgress(ctx, battle);
        }
      } else {
        await runSection(trigs, ctx);
        if (!battle && ctx.state.battleDeploy) {
          // SCENE_SETUP 모드 3 없이 섹션이 끝난 경우의 대체 경로.
          const session = finalizeBattle(ctx.state, mapIndexFromFileName(fileName));
          if (session) await ctx.renderer.beginBattle(session);
        }
        if (!battle && !battleDone && ctx.state.battle) battle = ctx.state.battle;
      }
    } catch (err) {
      if (err instanceof FileEndSignal) break;
      throw err;
    }
    if (ctx.state.battleOverPending) {
      ctx.state.battleOverPending = false;
      throw new BattleDefeatSignal();
    }
  }
  // 파일이 띠를 남긴 채 끝나는 경우(R_25: NARRATION 뒤 바로 END). 원본은 다음 장면이 화면을 새로 그린다 [추정].
  ctx.renderer.clearNarration();
}
