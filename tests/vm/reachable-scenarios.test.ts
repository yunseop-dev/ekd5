// Track A 3번: "항상 승리"로 처음부터 끝까지 진행했을 때 실제로 어떤 R 파일이 로드되는지 계산한다.
// runGameLoop이 파일명을 계산해 읽는 방식(짝수 n → R_(n/2), 홀수 n → S_(n/2))이 기준이므로, 어떤 R
// 파일이 "읽히지 않는지"는 SET_NEXT_SCENARIO(0x11) 점프만으로 결정되는, 모호함 없는 사실이다
// (END가 if-블록만 닫는지 트리거 전체를 끊는지 같은 해석 차이와 무관하다 — Track A 2번 보고서 참고).
//
// [확인] 2026-11-17 실측(이 실행 결과를 그대로 단언값으로 옮겼다):
//   - R_08.EEX: S_06 승리 → flag706=1 → R_07 선두 가드(SET_NEXT_SCENARIO 17=S_08)가 발동해
//     S_07.EEX·R_08.EEX를 모두 건너뛴다(post-battle.test.ts에서 메커니즘 단위로도 확인).
//   - R_28.EEX·R_29.EEX: S_27(적벽) 승리 → flag727=1 → 전후처리가 SET_NEXT_SCENARIO(59)=S_29로 점프해
//     R_28.EEX·S_28.EEX·R_29.EEX 셋을 건너뛴다.
//   - R_37.EEX: R_36의 트리거 두 곳이 SET_NEXT_SCENARIO(75)=S_37로 점프해 S_36.EEX·R_37.EEX를 건너뛴다
//     (어느 조건에서 발동하는지는 [미확인] — 두 트리거 모두 조건을 만족해 항상 발동했다).
//   - R_32의 "COND_VAR(마초 관련 상태값?) → SET_NEXT_SCENARIO(91)=S_45" 분기는 [미확인] 조건이
//     기본 진행에서는 거짓이라 발동하지 않았다(마초가 장노 막하로 들어가는 대체 분기로 추정 — 변수가
//     무엇을 세는지는 확인하지 못했다).
//   - S_45의 "flag100 AND COND_VICTORY → SET_NEXT_SCENARIO(115)=S_57" 분기도 발동하지 않았다
//     (flag100이 기본 진행에서는 켜지지 않는다 — 어떤 선행 조건인지는 [미확인]).
//   - R_03/R_27의 SET_NEXT_SCENARIO는 자연 진행(n+1)과 같은 값이라 실제로는 아무것도 건너뛰지 않는다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

describe.skipIf(!hasDataDir)('항상 승리 진행에서 도달 가능한 R/S 파일(Track A 3번)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('R_00부터 끝까지 항상 승리하면 R_08/28/29/37, S_07/28/36을 건너뛰고 엔딩에 도달한다', async () => {
    const files = new NodeGameFiles(DATA_DIR);
    const state = new GameState();
    const renderer = new FakeRenderer(); // choiceAnswers 기본값([])=항상 1번, 전투는 기본값 'win'
    const trace: { n: number; name: string }[] = [];
    const halts: string[] = [];
    const errors: unknown[] = [];
    await runGameLoop(files, renderer, state, {
      onScenario: (n, name) => trace.push({ n, name }),
      onHalt: (r) => halts.push(r),
      onError: (e) => errors.push(e),
    });

    expect(errors).toEqual([]);
    expect(halts.length).toBe(1);
    expect(halts[0]).toMatch(/게임 종료\(엔딩/);

    const rFiles = new Set(trace.filter((t) => t.name.startsWith('R_')).map((t) => t.name));
    const sFiles = new Set(trace.filter((t) => t.name.startsWith('S_')).map((t) => t.name));
    const allR = Array.from({ length: 59 }, (_, i) => `R_${pad2(i)}.EEX`);
    const missingR = allR.filter((f) => !rFiles.has(f));

    expect(missingR).toEqual(['R_08.EEX', 'R_28.EEX', 'R_29.EEX', 'R_37.EEX']);
    expect(rFiles.size).toBe(55); // 59 - 4
    expect(sFiles.has('S_07.EEX')).toBe(false);
    expect(sFiles.has('S_28.EEX')).toBe(false);
    expect(sFiles.has('S_36.EEX')).toBe(false);
    // S_08/S_29/S_37은 건너뛴 R 파일 대신 직접 도달한다.
    expect(sFiles.has('S_08.EEX')).toBe(true);
    expect(sFiles.has('S_29.EEX')).toBe(true);
    expect(sFiles.has('S_37.EEX')).toBe(true);
  }, 60000);
});
