// 시나리오 점프 시 상태 복원. ekd5-rea-hashed-bubble 계획: 점프 대상 n 이전의 R/S 파일들을
// 순서대로(n 오름차순) 훑어 op 0x20(FACE_VARIANT_FLAGS)·0x67(CHAPTER_SCREEN)·0x3b(JOIN_PARTY 합류/이탈)
// 의 효과만 조건 무시하고 다시 적용한다(간웅도·플래그 등 다른 상태는 손대지 않는다). 데이터 기반 — 특정 시나리오 번호를 하드코딩하지 않고, 실제 R/S 파일을 읽어 해당 opcode를
// 찾는다.
//
// 동료 목록(partyMembers)을 다시 쌓는 이유: BATTLE_INIT(0x44, battleOps.ts)이 마을 SORTIE_DLG(0x06)를
// 거치지 못했을 때(이 모듈이 다루는 "직접 점프" 상황) 조조 + 합류 순 동료로 출진 목록을 스스로 채우는데
// (state.ts buildSortieList), 그 동료 집합이 비어 있으면 조조조차 빠질 수 있다(실제로 S_27을 n=55부터
// 바로 시작하면 조조가 미출진 상태라 1턴 만에 패배했다). 이야기상 이탈(전위·곽가·하후연·방덕)도 합류와
// 같은 JOIN_PARTY(0x3b)에 모드 0xFF 를 줘서 한다(`0x416d15` → `0x40c70f`: 모드 0xFF/0xFFFF 면 장비를
// 주머니로 돌리고 동료에서 뺀다). 데이터에서는 그 장수가 쓰러지는 S 파일 다음 R 파일 첫머리에 있다:
// S_10 → R_11 (16, 0xFF), S_24 → R_25 (22, 0xFF), S_35 → R_36 (6, 0xFF), S_38 → R_39 (9, 0xFF).
// S 파일 전투 중의 UNIT_STORY_EXIT(0x1b, `0x416055`)는 동료 목록을 건드리지 않는다 — 전투 중이면 그 장수
// 유닛 +0x20(퇴각 대사 켬)만 쓰고, 전투 밖이면(`0x40bd02` = 0) 아무 일 없이 1 을 돌려준다
// (battleMiscOps.ts case 0x1b). 그래서 여기서는 0x1b 를 보지 않는다. R/S 둘 다 n 순서로 훑는 것은 그대로다. 레벨업(0x39 LEVEL_UP)은 재현하지 않는다: 전투 세션(session.ts create)도 아직
// 장수 레벨업 상태 저장소가 없어 마스터 기본 레벨로 근사하므로[기존 한계, 주석 참고], 점프 복원에서도
// 손대지 않는 것이 일관적이다. 아이템(0x3d ITEM_GET)도 마찬가지로 범위 밖이다.
import type { Arg, Instruction } from '../data/eex.js';
import { section, sections } from '../data/eex.js';
import type { GameFiles } from '../data/fs.js';
import { GameState } from './state.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 시나리오 번호 n(0부터) → 파일 이름. 짝수 = R_(n/2), 홀수 = S_((n-1)/2)(gameLoop.ts 규칙과 같다). */
function fileNameForScenario(n: number): string {
  return n % 2 === 0 ? `R_${pad2(n / 2)}.EEX` : `S_${pad2((n - 1) / 2)}.EEX`;
}

function tagVal(a: Arg): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number') return a[1] as number;
  if (typeof a === 'number') return a;
  throw new Error(`예상 밖 인자 형태: ${JSON.stringify(a)}`);
}

/** JOIN_PARTY 선택 인자: 빠지면 기본값, 'omit' 태그면 0xFFFF(executor.ts case 0x3b 의 opt 와 같다). */
function optArg(args: Arg[], i: number, dflt: number): number {
  const x = args[i];
  if (x === undefined) return dflt;
  if (Array.isArray(x) && x[0] === 'omit') return 0xffff;
  return tagVal(x);
}

/** 트리거 본문(flat Instruction[]) 하나를 조건 무시하고 훑어 op 0x20/0x67/0x3b 효과만 state에 적용한다. */
function applyScenarioEffects(body: Instruction[], state: GameState): void {
  for (const [, op, args] of body) {
    if (op === 0x20) {
      state.applyFaceVariantFlags(tagVal(args[0]!));
    } else if (op === 0x67) {
      state.applyChapterScreen(tagVal(args[0]!));
    } else if (op === 0x3b) {
      // JOIN_PARTY(장수, 모드, 상대 레벨): 동료 집합만 state.joinParty(`0x40c70f`)와 같게 바꾼다 — 모드 0xFF/0xFFFF 는
      // 이탈, 0 은 합류, 그 밖은 아무 일 없음. 레벨·장비는 복원하지 않는다(파일 머리 주석).
      const person = tagVal(args[0]!);
      if (person === 0xffff || person >= 512) continue;
      const mode = optArg(args, 1, 0);
      if (mode === 0xff || mode === 0xffff) state.partyMembers.delete(person);
      else if (mode === 0) state.partyMembers.add(person);
    }
  }
}

/**
 * 시나리오 번호 targetN으로 점프하기 전에 호출한다. faceFlags·ageStage를 0으로, partyMembers를
 * 빈 집합으로, sortieListBuilt를 false로 되돌린 뒤(아래에서 다시 쌓은 partyMembers로 BATTLE_INIT이
 * 처음부터 다시 출진 목록을 만들게 한다), 시나리오 번호 n = 0..targetN-1(R/S 파일, gameLoop.ts와 같은
 * 홀짝 규칙)을 순서대로 읽어 op 0x20/0x67/0x3b 효과를 다시 적용한다. 간웅도·전역 플래그 등은
 * 건드리지 않는다. 파일이 없거나 디코딩에 실패하면 조용히 건너뛴다.
 *
 * [한계] 정적 스캔이라 조건(IF/COND_ADJACENT/선택지 분기 등)을 평가하지 않고 본문에 있으면 그냥 적용한다.
 * 실측(precompileBody로 중첩 깊이 확인): JOIN_PARTY(0x3b) 상당수가 **IF 블록 안**(예: R_09/R_11/R_19/
 * R_25/R_36/R_38/R_39)에 있다 — 그 조건(주로 간웅도·선택지
 * 분기)이 실제 플레이에서 거짓이었다면 점프 복원이 실제로는 없던 합류/이탈을 적용하는 오탐이 날 수
 * 있다. 기존 0x20/0x67 복원도 같은 단순화를 쓰고 있어 일관되게 유지했다 — 더 정확하려면 조건까지 평가
 * (evalCond)하거나 실제로 파일을 끝까지 실행해야 하는데, 그러면 "정적 스캔"이 아니게 된다.
 */
export async function restoreStateForScenarioJump(files: GameFiles, state: GameState, targetN: number): Promise<void> {
  state.faceFlags = 0;
  state.ageStage = 0;
  state.partyMembers.clear();
  state.sortieListBuilt = false;
  for (let n = 0; n < targetN; n++) {
    const name = fileNameForScenario(n);
    let bytes: Uint8Array;
    try {
      bytes = await files.read(name);
    } catch {
      continue;
    }
    let offs: number[];
    try {
      offs = sections(bytes);
    } catch {
      continue;
    }
    for (let s = 0; s < offs.length; s++) {
      const end = s + 1 < offs.length ? offs[s + 1]! : bytes.length;
      try {
        const trigs = section(bytes, offs[s]!, end, true);
        for (const t of trigs) applyScenarioEffects(t.body, state);
      } catch {
        continue;
      }
    }
  }
}
