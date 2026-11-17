// 시나리오 점프 시 상태 복원. ekd5-rea-hashed-bubble 계획: 점프 대상 n 이전의 R/S 파일들을
// 순서대로(n 오름차순) 훑어 op 0x20(FACE_VARIANT_FLAGS)·0x67(CHAPTER_SCREEN)·0x3b(JOIN_PARTY)·
// 0x1b(UNIT_STORY_EXIT) 의 효과만 조건 무시하고 다시 적용한다(간웅도·플래그 등 다른 상태는 손대지
// 않는다). 데이터 기반 — 특정 시나리오 번호를 하드코딩하지 않고, 실제 R/S 파일을 읽어 해당 opcode를
// 찾는다.
//
// 동료 목록(partyMembers)을 다시 쌓는 이유: BATTLE_INIT(0x44, battleOps.ts)이 마을 SORTIE_DLG(0x06)를
// 거치지 못했을 때(이 모듈이 다루는 "직접 점프" 상황) 조조 + 합류 순 동료로 출진 목록을 스스로 채우는데
// (state.ts buildSortieList), 그 동료 집합이 비어 있으면 조조조차 빠질 수 있다(실제로 S_27을 n=55부터
// 바로 시작하면 조조가 미출진 상태라 1턴 만에 패배했다). JOIN_PARTY(0x3b)는 전부 R 파일에, 이야기상
// 이탈(UNIT_STORY_EXIT, 0x1b — 전위 전사·곽가 병사·하후연 전사·방덕 전사 등, ekd5-analysis.md 4.7
// 9단계)은 전부 S 파일 戦中処理에 있어 R 파일만 훑던 기존 범위로는 이탈을 못 본다 — 그래서 R/S 둘
// 다 n 순서로 훑는다. 레벨업(0x39 LEVEL_UP)은 재현하지 않는다: 전투 세션(session.ts create)도 아직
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

/** 트리거 본문(flat Instruction[]) 하나를 조건 무시하고 훑어 op 0x20/0x67/0x3b/0x1b 효과만 state에 적용한다. */
function applyScenarioEffects(body: Instruction[], state: GameState): void {
  for (const [, op, args] of body) {
    if (op === 0x20) {
      state.applyFaceVariantFlags(tagVal(args[0]!));
    } else if (op === 0x67) {
      state.applyChapterScreen(tagVal(args[0]!));
    } else if (op === 0x3b) {
      // JOIN_PARTY: executor.ts case 0x3b 와 같은 상태 변화(대사 메시지는 복원 때 보여줄 필요가 없다).
      state.partyMembers.add(tagVal(args[0]!));
    } else if (op === 0x1b) {
      // UNIT_STORY_EXIT: 이야기상 동료 이탈. 전투 유닛 쪽 효과(+0x20=0, 뒤따르는 0x53 UNIT_WITHDRAW)는
      // 그 S 파일 자체를 다시 돌 게 아니므로 범위 밖이고, 그 뒤 출진 후보에서 빠지는 것만 복원하면 된다.
      state.partyMembers.delete(tagVal(args[0]!));
    }
  }
}

/**
 * 시나리오 번호 targetN으로 점프하기 전에 호출한다. faceFlags·ageStage를 0으로, partyMembers를
 * 빈 집합으로, sortieListBuilt를 false로 되돌린 뒤(아래에서 다시 쌓은 partyMembers로 BATTLE_INIT이
 * 처음부터 다시 출진 목록을 만들게 한다), 시나리오 번호 n = 0..targetN-1(R/S 파일, gameLoop.ts와 같은
 * 홀짝 규칙)을 순서대로 읽어 op 0x20/0x67/0x3b/0x1b 효과를 다시 적용한다. 간웅도·전역 플래그 등은
 * 건드리지 않는다. 파일이 없거나 디코딩에 실패하면 조용히 건너뛴다.
 *
 * [한계] 정적 스캔이라 조건(IF/COND_ADJACENT/선택지 분기 등)을 평가하지 않고 본문에 있으면 그냥 적용한다.
 * 실측(precompileBody로 중첩 깊이 확인): JOIN_PARTY(0x3b)·UNIT_STORY_EXIT(0x1b) 둘 다 상당수가 **IF
 * 블록 안**(예: R_09/R_11/R_19/R_25/R_36/R_38/R_39, S_10/S_24)에 있다 — 그 조건(주로 간웅도·선택지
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
