// EEX R-파일 실행기. ekd5-analysis.md 4.4(Eex_RunBlock)·ekd5-scene-notes.md 전체.
import { NAME, section, sections } from '../data/eex.js';
import type { Arg, Instruction, Trigger } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { evalCond } from './cond.js';
import { splitTalkBlocks } from './dialog.js';
import { precompileBody, type Stmt } from './precompile.js';
import { GameState } from './state.js';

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
}

/** RETURN_TO_GAME(0x0d) 등이 실행 중 신호를 올리는 내부 상태. 외부 호출자는 생략 가능(런타임에 자동 생성). */
export interface FlowSignals {
  /** 0x0d RETURN_TO_GAME이 실행됐는지(섹션 넘김 표시, ekd5-scene-notes.md 9.1). */
  returnToGame: boolean;
}

export interface ExecCtx {
  state: GameState;
  renderer: SceneRenderer;
  debug?: DebugHooks;
  /** 내부용 — runSection/runFile이 없으면 만들어 채운다. 외부에서 직접 넘길 필요 없음. */
  flow?: FlowSignals;
}

function flowOf(ctx: ExecCtx): FlowSignals {
  if (!ctx.flow) ctx.flow = { returnToGame: false };
  return ctx.flow;
}

/** GAME_END(0x0f) 신호. 실행 스택을 곧바로 빠져나가 runGameLoop까지 전파된다(ekd5-scene-notes.md 9.0). */
export class GameEndSignal {
  readonly n: number;
  constructor(n: number) {
    this.n = n;
  }
}

/**
 * GAME_OVER(0x0e) 신호. S 파일 COND_DEFEAT 본문에서 END_BATTLE? 바로 뒤에만 나온다(ekd5-analysis.md 4.7
 * "0x0e GAME_OVER?: 패배 본문에서만 END_BATTLE 뒤 [P]"). 패배 본문 뒤쪽 FLAG_SET/RETURN_TO_GAME이
 * 실제로도 실행되는지(계속 진행)까지는 정적 분석만으로 확정하지 못했다 — "대부분의 전투에서 패배 = 게임
 * 오버"라는 원작 통념(과제 지시)에 맞춰, GameEndSignal과 같은 방식으로 실행 스택을 즉시 빠져나가게 했다.
 * GameEndSignal(진짜 엔딩, 스태프롤)과는 분리해 gameLoop이 "재시작" 선택지를 줄 수 있게 한다.
 */
export class BattleDefeatSignal {}

/** 마을 자유 행동 섹션의 입력 처리 핸들: 말 걸기/출진. renderer.enterFreeRoam이 구동한다.
 * 계약: renderer는 sortie()가 끝날 때까지 기다린 뒤에만 enterFreeRoam을 resolve해야 한다. */
export interface FreeRoamSession extends FreeRoamWaitInfo {
  /** personId에게 말을 건다: 트리거가 있으면 동기 실행(TALK는 블로킹), 없으면 조조 쪽으로 돌아봤다 원위치만 한다.
   * 같은 대상에게 여러 번 불러도 매번 트리거가 다시 실행된다(일회성 아님). */
  talkTo(personId: number): Promise<void>;
  /** 출진 확정: COND_SORTIE_CMD(0x07) 트리거(SET_GAME_MODE 0 → TALK → SORTIE_DLG(hide) → FADE_OUT → BGM 정지 → RETURN_TO_GAME)를
   * 실행하고 끝날 때까지 기다린다. */
  sortie(): Promise<void>;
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
 */
export async function execStmts(stmts: Stmt[], ctx: ExecCtx): Promise<boolean> {
  let pendingMove = false;
  for (const s of stmts) {
    const isBareMove = s.kind === 'stmt' && s.instr[1] === 0x32;
    if (pendingMove && !isBareMove) {
      await ctx.renderer.waitForActorsIdle();
      pendingMove = false;
    }
    if (s.kind === 'stmt') {
      ctx.debug?.onInstr?.(s.instr);
      await execInstr(s.instr, ctx);
      pendingMove = s.instr[1] === 0x32;
      continue;
    }
    let prevFalse = true;
    let branchPending = false;
    for (const br of s.branches) {
      if (br.cond === null) {
        if (prevFalse) branchPending = await execStmts(br.body, ctx);
        break;
      }
      const result = await evalCond(br.cond, ctx.state, ctx.renderer);
      if (result) {
        branchPending = await execStmts(br.body, ctx);
        break;
      }
      prevFalse = true;
    }
    pendingMove = branchPending;
  }
  return pendingMove;
}

async function execInstr(instr: Instruction, ctx: ExecCtx): Promise<void> {
  const [at, op, args] = instr;
  const { state, renderer } = ctx;
  const a = (i: number) => tagVal(args[i]!);
  const s = (i: number) => tagStr(args[i]!);
  switch (op) {
    case 0x14: {
      // TALK
      for (const blk of splitTalkBlocks(s(0))) {
        const id = state.findPersonByName(blk.speakerName);
        await renderer.showDialog(id, blk.speakerName, blk.body);
      }
      break;
    }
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
      // FLAG_CLEAR_ALL — 확인된 범위(이벤트 플래그 256개)만 지운다(state.ts clearEventFlags 주석 참고).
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
      await renderer.sceneSetup(mode, [a(1), a(2), a(3), a(4)]);
      break;
    }
    case 0x30: {
      // PERSON_PLACE
      renderer.placePerson(a(0), a(1), a(2), a(3), a(4));
      break;
    }
    case 0x32: {
      // PERSON_MOVE — 양보(블로킹 아님): 다음 명령으로 바로 진행
      const person = a(1);
      const x = a(3);
      const y = a(4);
      const dir = a(5);
      renderer.movePerson(person, x, y, dir);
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
    case 0x11:
      // SET_NEXT_SCENARIO
      state.scenarioN = a(0);
      state.nextScenarioSet = true;
      break;
    case 0x08:
      // SET_GAME_MODE
      state.gameMode = a(0);
      break;
    case 0x0d:
      // RETURN_TO_GAME(`0x4167ad`) — 반환 7("섹션 넘김" 표시): 트리거 1개짜리 섹션이든 아니든 항상 섹션을 넘긴다(9.1).
      state.gameMode = 0;
      flowOf(ctx).returnToGame = true;
      break;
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
      // JOIN_PARTY
      const person = a(0);
      state.partyMembers.add(person);
      await renderer.showMessage(`${state.personName(person)}이(가) 참가했습니다.`);
      break;
    }
    case 0x3d:
      // ITEM_GET
      await renderer.showMessage('아이템을 손에 넣었습니다!');
      break;
    case 0x39:
      // LEVEL_UP
      await renderer.showMessage(`${state.personName(a(0))} 레벨 ${a(1)}이(가) 되었다!`);
      break;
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
      renderer.removePersonTown(a(1));
      break;
    case 0x3e: {
      // PERSON_EQUIP(`0x41871f`): personId, weaponId, weaponLevel, armorId, armorLevel, accessoryId.
      state.applyPersonEquip(a(0), a(1), a(2), a(3), a(4), a(5));
      break;
    }
    case 0x0e:
      // GAME_OVER(COND_DEFEAT 본문, BattleDefeatSignal 주석 참고): 실행 스택을 곧바로 빠져나간다.
      throw new BattleDefeatSignal();
    case 0x0f:
      // GAME_END(n, `0x417cc6`): 엔딩 n — 실행 스택을 곧바로 빠져나간다.
      state.gameEnded = true;
      state.endingNumber = a(0);
      throw new GameEndSignal(a(0));
    case 0x19:
      // BATTLE_CONDITIONS: 전투 전 "승리조건…패배조건" 안내문 — 전투 자체는 스텁이지만 본문은 그대로 보여준다.
      await renderer.showMessage(s(0));
      break;
    case 0x59: {
      // BATTLE_REWARD(ekd5-analysis.md 4.5 "0x59 BATTLE_REWARD?"): tag4 모드 + (아이템ID tag23, 수량/레벨 tag73) × 3.
      // 아이템 마스터 연결은 M1 범위 밖이라 ITEM_GET(0x3d)과 같은 수준의 일반 메시지로 대신한다(0xFFFF=빈칸 생략).
      let gotAny = false;
      for (let slot = 0; slot < 3; slot++) {
        const itemId = a(1 + slot * 2);
        if (itemId !== 0xffff) gotAny = true;
      }
      if (gotAny) await renderer.showMessage('전리품을 손에 넣었다!');
      break;
    }
    case 0x22:
      // MENU_ENABLE → PLAY_MOVIE(n, `0x4145bd`): AVI 없음 — 짧은 자막으로 대신한다.
      await renderer.playMovie(a(0));
      break;
    case 0x12:
    case 0x13:
    case 0x05:
    case 0x37:
    case 0x2d:
    case 0x07:
      // 조건 전용 opcode가 본문에 단독으로 나오는 경우는 없어야 하지만, 안전하게 무시.
      break;
    default:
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
async function selectAndRun(triggers: Trigger[], ctx: ExecCtx): Promise<boolean> {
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
  const stmts = precompileBody(triggers[bestIdx]!.body);
  await execStmts(stmts, ctx);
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
    },
    async sortie() {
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

/** R 파일(EEX) 전체를 섹션 순서대로 실행한다. */
export async function runFile(data: Uint8Array, ctx: ExecCtx, fileName?: string): Promise<void> {
  if (fileName) ctx.debug?.onFile?.(fileName);
  const offs = sections(data);
  for (let i = 0; i < offs.length; i++) {
    ctx.debug?.onSection?.(i, offs.length);
    const end = i + 1 < offs.length ? offs[i + 1]! : data.length;
    const trigs = section(data, offs[i]!, end, true);
    await runSection(trigs, ctx);
  }
  // 파일이 띠를 남긴 채 끝나는 경우(R_25: NARRATION 뒤 바로 END). 원본은 다음 장면이 화면을 새로 그린다 [추정].
  ctx.renderer.clearNarration();
}
