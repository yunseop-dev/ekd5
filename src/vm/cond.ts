// IF/트리거 조건 평가. ekd5-analysis.md 4.4("조건으로 쓰이는 명령: 0x05, 0x12, 0x13, 0x02, 0x03").
import type { Arg, Instruction } from '../data/eex.js';
import { BattleResult } from '../battle/session.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { GameState } from './state.js';
import { rememberMatchedUnit } from './unitRefs.js';

function tagVal(a: Arg): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number') return a[1] as number;
  if (typeof a === 'number') return a;
  throw new Error(`예상 밖 인자 형태: ${JSON.stringify(a)}`);
}
function tagStr(a: Arg): string {
  if (Array.isArray(a) && a.length === 2 && typeof a[1] === 'string') return a[1];
  throw new Error(`예상 밖 인자 형태(문자열 기대): ${JSON.stringify(a)}`);
}

/** 비교(태그 36): 0 = ≥, 1 = <, 그 밖(2) = ==(map 노트 0.7). */
function compare(cur: number, value: number, cmp: number): boolean {
  if (cmp === 0) return cur >= value;
  if (cmp === 1) return cur < value;
  return cur === value;
}

/** CHOICE_IS의 "화자 없음" 값. */
const NO_CHOICE_SPEAKER = 0xffff;
/** 조조 personId — CHOICE 화자가 0xFFFF면 여기로 바뀐다(아래 주석). */
const PERSON_SOUSOU = 0;

/**
 * CHOICE(0x12, `0x414189`→`0x43037f`, scene-notes.md 3.5) 실제 효과: 화면에 선택지를 보여주고
 * 결과(1부터)를 state.choiceResult에 저장한다. 두 자리에서 쓰인다 —
 * (1) 트리거의 conds(IF 조건 자리)에 직접 오면 evalCond가, (2) 본문(body) 안에 **단독 문장**으로 오면
 * execInstr(executor.ts case 0x12)가 각각 이 함수를 불러 같은 효과를 낸다. 단독 문장 쪽은 보통 뒤이은
 * IF(CHOICE_IS 1)/IF(CHOICE_IS 2) 로 분기한다(예: S_24 "행군을 계속한다/원정을 중단한다." @7093 →
 * CHOICE_IS(1)/CHOICE_IS(2) 블록). 과거에는 execInstr 쪽이 이 opcode를 조건 전용으로 보고 무시해서
 * state.choiceResult가 전혀 안 바뀌었다 — 그 뒤 CHOICE_IS가 이전 선택(또는 0)으로 잘못 판정했다.
 *
 * 사용자 보고 15(「칠성검」): 디스패처 `0x414189`는 화자 tag2 값을 읽은 뒤(`0x4141fc`~`0x41420d`)
 * **0xFFFF면 0(조조)으로 바꿔서** `0x43037f Choice_Show`에 넘긴다 — TALK/Dialog_Show(`0x42fa65`)가
 * 0xFFFF를 "화자 없음"(가운데 창, 얼굴 없음)으로 다루는 것과 다르다. R_01 "칠성검" 선택(「떠맡는다/
 * 나에게는 무리다」)은 EEX상 화자가 (2, 65535)이지만, 원작은 이 규칙으로 조조 얼굴을 그린다.
 */
export async function showChoiceAndStore(instr: Instruction, state: GameState, renderer: SceneRenderer): Promise<void> {
  const [, , args] = instr;
  const text = tagStr(args[0]!);
  const rawSpeaker = tagVal(args[1]!);
  const speaker = rawSpeaker === NO_CHOICE_SPEAKER ? PERSON_SOUSOU : rawSpeaker;
  const lines = text.split('\n').filter((l) => l.length > 0);
  const idx = await renderer.showChoice(lines, speaker);
  state.choiceResult = idx + 1;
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
      await showChoiceAndStore(instr, state, renderer);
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
    case 0x42: {
      // COND_VICTORY(0x44e6af, 본문 "적을 전멸시켰다! 우리 군의 승리다!"). 강제 결과(디버그·테스트)가 있으면 그것을,
      // 아니면 "이미 결과가 있으면 참 / 적 총대장 퇴장 / 맵 위 적·제3세력 0명"(battle/victory.ts).
      if (state.battleOutcome !== null) return state.battleOutcome === 'win';
      const b = state.battle;
      return b !== null && (b.result === BattleResult.Win || b.isVictory());
    }
    case 0x43: {
      // COND_DEFEAT(0x44e7a4, 본문 "조조는 …에게 패하고 말았다."): 아군 총대장 퇴장 또는 아군 전멸.
      if (state.battleOutcome !== null) return state.battleOutcome === 'lose';
      const b = state.battle;
      return b !== null && (b.result === BattleResult.Lose || b.isDefeat());
    }
    // ---- 전투 조건(state.battle 이 없으면 = 전투 밖이면 거짓) ----
    case 0x3f: {
      // COND_TURN(T, 비교): 현재 턴(B+2, 0부터) + 1 과 비교.
      const b = state.battle;
      return b !== null && compare(b.turn + 1, tagVal(args[0]!), tagVal(args[1]!));
    }
    case 0x40: {
      // COND_PHASE(p): 0 아군, 1 우군, 2 적군.
      const b = state.battle;
      return b !== null && b.phase === tagVal(args[0]!);
    }
    case 0x36: {
      // COND_PERSON_STAT(장수, k, 값, 비교): k = 7 이면 그 장수 전투 유닛의 현재 HP. 실제 S 파일 565+4회 전부 k = 7.
      const b = state.battle;
      if (b === null) return false;
      const k = tagVal(args[1]!);
      if (k !== 7) {
        // k ≤ 6 = 장수 능력치(0x407127) — 실제 데이터에 사용례가 없어 아직 연결하지 않았다.
        state.logUnimplemented(op, at);
        return false;
      }
      const u = b.unitOfPerson(tagVal(args[0]!));
      return u !== null && compare(u.hp, tagVal(args[2]!), tagVal(args[3]!));
    }
    case 0x41: {
      // COND_UNIT_COUNT(진영필터, N, 비교, 영역사용, x1, y1, x2, y2): 맵 위 유닛 수(0x44e93d).
      const b = state.battle;
      if (b === null) return false;
      const useArea = tagVal(args[3]!) !== 0;
      const rect = useArea ? { x1: tagVal(args[4]!), y1: tagVal(args[5]!), x2: tagVal(args[6]!), y2: tagVal(args[7]!) } : undefined;
      return compare(b.countUnits(tagVal(args[0]!), rect), tagVal(args[1]!), tagVal(args[2]!));
    }
    case 0x25: {
      // COND_UNIT_AT(유닛, x, y): 그 칸의 맵 위 유닛이 지정과 맞는가(0x45d36a, 0x400~0x402 특수값).
      // 지정이 무엇이든(장수·누구나·아군·적군) 먼저 HP > 0 을 본다(`0x45d422`) — 반격으로 HP 0 이 되고 아직 퇴장하지 않은 유닛은 세지 않는다.
      const b = state.battle;
      if (b === null) return false;
      const u = b.unitAt(tagVal(args[1]!), tagVal(args[2]!));
      const ref = tagVal(args[0]!);
      const ok = u !== null && u.hp > 0 && b.matchesRef(u, ref);
      // 특수값으로 맞춘 유닛을 기억해 둔다(ITEM_GET 받는 사람 0x400~0x402 → `0x45800b`, vm/unitRefs.ts) [추정].
      if (ok && ref >= 0x400 && ref <= 0x402) rememberMatchedUnit(b, u.personId);
      return ok;
    }
    case 0x26: {
      // COND_UNIT_IN_AREA(유닛, x1, y1, x2, y2): 지정과 맞는 맵 위 유닛이 사각형(양 끝 포함) 안에 있는가(0x45d49e).
      // 0x25 와 같이 HP > 0 인 유닛만 본다(`0x45d574`). 유닛 수 조건 0x41(`0x44e93d`)에는 이 검사가 없다.
      const b = state.battle;
      if (b === null) return false;
      const [x1, y1, x2, y2] = [tagVal(args[1]!), tagVal(args[2]!), tagVal(args[3]!), tagVal(args[4]!)];
      return b
        .onMapUnitsMatching(tagVal(args[0]!))
        .some((u) => u.hp > 0 && u.x >= Math.min(x1, x2) && u.x <= Math.max(x1, x2) && u.y >= Math.min(y1, y2) && u.y <= Math.max(y1, y2));
    }
    case 0x2e: {
      // COND_ADJACENT(유닛A, 유닛B, 태그38): 주변 8칸 인접(`0x45cfc3`). 셋째 인자(1: 158회, 0: 70회 — 전부 장수끼리)는
      // 0 이면 「서로의 공격 범위 안」을 더 본다(일기토 트리거). 생략(0xFFFF)은 호출부 `0x413ee2` 가 0 으로 바꾼다.
      // 자세한 규칙은 BattleSession.isAdjacent.
      const b = state.battle;
      if (b === null) return false;
      const plainArg = args[2] === undefined ? 0 : tagVal(args[2]);
      return b.isAdjacent(tagVal(args[0]!), tagVal(args[1]!), plainArg === 0xffff ? 0 : plainArg);
    }
    default:
      state.logUnimplemented(op, at);
      return false;
  }
}
