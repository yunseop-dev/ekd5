// 시나리오 점프 시 상태 복원. ekd5-rea-hashed-bubble 계획: 점프 대상 n 이전의 R 파일들을
// 순서대로 훑어 op 0x20(FACE_VARIANT_FLAGS)·op 0x67(CHAPTER_SCREEN)의 효과만 조건 무시하고
// 다시 적용한다(간웅도·플래그 등 다른 상태는 손대지 않는다). 데이터 기반 — 특정 시나리오 번호를
// 하드코딩하지 않고, 실제 R 파일을 읽어 해당 opcode를 찾는다.
import type { Arg, Instruction } from '../data/eex.js';
import { section, sections } from '../data/eex.js';
import type { GameFiles } from '../data/fs.js';
import { GameState } from './state.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function tagVal(a: Arg): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number') return a[1] as number;
  if (typeof a === 'number') return a;
  throw new Error(`예상 밖 인자 형태: ${JSON.stringify(a)}`);
}

/** 트리거 본문(flat Instruction[]) 하나를 조건 무시하고 훑어 op 0x20/0x67 효과만 state에 적용한다. */
function applyScenarioEffects(body: Instruction[], state: GameState): void {
  for (const [, op, args] of body) {
    if (op === 0x20) {
      state.applyFaceVariantFlags(tagVal(args[0]!));
    } else if (op === 0x67) {
      state.applyChapterScreen(tagVal(args[0]!));
    }
  }
}

/**
 * 시나리오 번호 targetN으로 점프하기 전에 호출한다. faceFlags·ageStage를 0으로 되돌린 뒤,
 * R 파일 인덱스 i(=시나리오 번호 i*2)가 i*2 < targetN을 만족하는 파일들을 순서대로 읽어
 * op 0x20/0x67 효과를 다시 적용한다. 간웅도·전역 플래그 등은 건드리지 않는다.
 * 파일이 없거나 디코딩에 실패하면(S 파일 전용 번호 등) 조용히 건너뛴다.
 */
export async function restoreStateForScenarioJump(files: GameFiles, state: GameState, targetN: number): Promise<void> {
  state.faceFlags = 0;
  state.ageStage = 0;
  for (let i = 0; i * 2 < targetN; i++) {
    const name = `R_${pad2(i)}.EEX`;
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
