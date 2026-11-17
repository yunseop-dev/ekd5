// EEX R-파일 실행기. ekd5-analysis.md 4.4(Eex_RunBlock)·ekd5-scene-notes.md 전체.
import { NAME, section, sections } from '../data/eex.js';
import type { Arg, Instruction, Trigger } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { evalCond } from './cond.js';
import { splitTalkBlocks } from './dialog.js';
import { precompileBody, type Stmt } from './precompile.js';
import { GameState } from './state.js';

export interface DebugHooks {
  onFile?(name: string): void;
  onSection?(index: number, total: number): void;
  onTrigger?(label: string | null): void;
  onInstr?(instr: Instruction): void;
}

export interface ExecCtx {
  state: GameState;
  renderer: SceneRenderer;
  debug?: DebugHooks;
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

/** Stmt 트리(=IF/ELSE가 반영된 본문)를 실행한다. */
export async function execStmts(stmts: Stmt[], ctx: ExecCtx): Promise<void> {
  for (const s of stmts) {
    if (s.kind === 'stmt') {
      ctx.debug?.onInstr?.(s.instr);
      await execInstr(s.instr, ctx);
      continue;
    }
    let prevFalse = true;
    for (const br of s.branches) {
      if (br.cond === null) {
        if (prevFalse) await execStmts(br.body, ctx);
        break;
      }
      const result = await evalCond(br.cond, ctx.state, ctx.renderer);
      if (result) {
        await execStmts(br.body, ctx);
        break;
      }
      prevFalse = true;
    }
  }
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
      state.flags.fill(false);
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
      // RETURN_TO_GAME
      state.gameMode = 0;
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
    case 0x06:
      // SORTIE_DLG — 전투 전용 스텁: 계속 진행
      break;
    case 0x12:
    case 0x13:
    case 0x05:
    case 0x37:
      // 조건 전용 opcode가 본문에 단독으로 나오는 경우는 없어야 하지만, 안전하게 무시.
      break;
    default:
      state.logUnimplemented(op, at);
      renderer.logUnimplemented(op, NAME[op] ?? `OP_${op.toString(16)}`, at);
      break;
  }
}

/** 섹션 하나를 실행한다: 모든 트리거의 조건을 먼저 평가(스냅샷)한 뒤, 맞는 트리거의 본문을 순서대로 실행한다. */
export async function runSection(triggers: Trigger[], ctx: ExecCtx): Promise<void> {
  const matches: boolean[] = [];
  for (const t of triggers) {
    let ok = true;
    for (const c of t.conds) {
      if (!(await evalCond(c, ctx.state, ctx.renderer))) {
        ok = false;
        break;
      }
    }
    matches.push(ok);
  }
  for (let i = 0; i < triggers.length; i++) {
    if (!matches[i]) continue;
    ctx.debug?.onTrigger?.(triggers[i]!.label);
    const stmts = precompileBody(triggers[i]!.body);
    await execStmts(stmts, ctx);
  }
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
