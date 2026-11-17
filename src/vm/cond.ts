// IF/트리거 조건 평가. ekd5-analysis.md 4.4("조건으로 쓰이는 명령: 0x05, 0x12, 0x13, 0x02, 0x03").
import type { Arg, Instruction } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { GameState } from './state.js';

function tagVal(a: Arg): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number') return a[1] as number;
  if (typeof a === 'number') return a;
  throw new Error(`예상 밖 인자 형태: ${JSON.stringify(a)}`);
}
function tagStr(a: Arg): string {
  if (Array.isArray(a) && a.length === 2 && typeof a[1] === 'string') return a[1];
  throw new Error(`예상 밖 인자 형태(문자열 기대): ${JSON.stringify(a)}`);
}

/** 조건 명령 하나를 평가한다. CHOICE(0x12)는 부수효과(선택지 표시)를 내고 항상 true를 돌려준다. */
export async function evalCond(instr: Instruction, state: GameState, renderer: SceneRenderer): Promise<boolean> {
  const [at, op, args] = instr;
  switch (op) {
    case 0x02: // LABEL — 조건으로 쓰이면 항상 참(주석용)
      return true;
    case 0x03: // ELSE — IF 헤더에서 특별 처리되므로 직접 평가되면 안전하게 true
      return true;
    case 0x05: {
      // TEST_FLAGS: [53,N] + N개 raw(ON) + [53,M] + M개 raw(OFF)
      let i = 0;
      const onCount = tagVal(args[i]!);
      i += 1;
      const onFlags: number[] = [];
      for (let k = 0; k < onCount; k++) {
        onFlags.push(tagVal(args[i]!));
        i += 1;
      }
      const offCount = tagVal(args[i]!);
      i += 1;
      const offFlags: number[] = [];
      for (let k = 0; k < offCount; k++) {
        offFlags.push(tagVal(args[i]!));
        i += 1;
      }
      return onFlags.every((f) => state.flags[f] === true) && offFlags.every((f) => state.flags[f] !== true);
    }
    case 0x12: {
      // CHOICE as guard: 표시하고 결과를 저장, 항상 true
      const text = tagStr(args[0]!);
      const speaker = tagVal(args[1]!);
      const lines = text.split('\n').filter((l) => l.length > 0);
      const idx = await renderer.showChoice(lines, speaker);
      state.choiceResult = idx + 1;
      return true;
    }
    case 0x13: {
      // CHOICE_IS
      const val = tagVal(args[0]!);
      return state.choiceResult === val;
    }
    case 0x37: {
      // COND_VAR: (대상, 값, 비교) — 비교 0 = >=, 1 = <
      const target = tagVal(args[0]!);
      const value = tagVal(args[1]!);
      const cmp = tagVal(args[2]!);
      const cur = state.getVar(target);
      return cmp === 0 ? cur >= value : cur < value;
    }
    case 0x2d: {
      // COND_TALK_TO(id, `0x413db7`): 말 걸기 플래그(0x20)가 켜져 있고 EEX 변수 1 == id.
      const id = tagVal(args[0]!);
      return state.talkFlag && state.talkTargetId === id;
    }
    case 0x07: {
      // COND_SORTIE_CMD(`0x418056`): g_SortieRequested != 0 이면 참 — 그리고 참이면 0으로 지운다(한 번만 참).
      if (state.sortieRequested) {
        state.sortieRequested = false;
        return true;
      }
      return false;
    }
    case 0x42: // COND_VICTORY(ekd5-analysis.md 4.7 7단계: 본문 "적을 전멸시켰다! 우리 군의 승리다!"). gameLoop이 S 파일 실행 전 battleOutcome을 채운다.
      return state.battleOutcome === 'win';
    case 0x43: // COND_DEFEAT(본문 "조조는 …에게 패하고 말았다.")
      return state.battleOutcome === 'lose';
    default:
      state.logUnimplemented(op, at);
      return false;
  }
}
