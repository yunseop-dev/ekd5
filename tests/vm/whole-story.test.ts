// 전체 스토리 자동 진행: R_00~R_58을 전부 실행해 미구현 opcode 로그 0, 예외 없음을 확인한다.
// ekd5-rea-hashed-bubble 계획 2절 검증 항목.
//
// [편차] n+1(RETURN_TO_GAME) 진행만으로는 R_08.EEX에 닿지 못한다: R_07.EEX 섹션0의 SET_NEXT_SCENARIO(0x11)가
// 조건 없이(trigger conds=[]) n을 17(=S_08)로 못박아, 자연 진행이라면 거쳤을 n=15(S_07)·16(R_08)을 건너뛴다
// (R_03/27/32/36의 0x11 점프는 대부분 n+1과 같은 값이거나 S 파일만 건너뛰어 R 파일 커버리지에는 영향이 없다 —
// R_08만 예외). 그래서 runGameLoop의 n 진행을 타지 않고 R_00..R_58 파일을 **직접 순서대로** 돌린다
// (각 파일은 독립된 섹션 루프이므로 runFile을 그대로 쓸 수 있다).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GameEndSignal, runFile } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`timeout(${ms}ms): ${label}`)), ms)),
  ]);
}

describe.skipIf(!hasDataDir)('전체 스토리 자동 진행(R_00~R_58)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('모든 R 파일을 미구현 opcode 없이, 예외 없이 끝까지 실행한다', async () => {
    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [] }); // 선택지는 항상 1번(기본값 0), 말 걸기는 목록 순서대로+출진, 전투는 승리
    const reached: string[] = [];
    const gameEnds: number[] = [];

    for (let idx = 0; idx <= 58; idx++) {
      const name = `R_${pad2(idx)}.EEX`;
      const buf = readFileSync(`${DATA_DIR}/${name}`);
      const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      try {
        await withTimeout(runFile(bytes, { state, renderer }, name), 5000, name);
        reached.push(name);
      } catch (err) {
        if (err instanceof GameEndSignal) {
          reached.push(name);
          gameEnds.push(err.n);
          continue;
        }
        throw new Error(`${name} 실행 중 예외: ${String(err)}`);
      }
    }

    expect(reached.length).toBe(59);
    expect(state.unimplemented.size, `state 미구현 opcode: ${[...state.unimplemented.values()].map((e) => `0x${e.op.toString(16)}×${e.count}`).join(', ')}`).toBe(0);
    expect(renderer.unimplementedOps.length, `renderer 미구현 opcode: ${renderer.unimplementedOps.map((e) => `0x${e.op.toString(16)}@${e.at}`).join(', ')}`).toBe(0);
  }, 30000);
});
