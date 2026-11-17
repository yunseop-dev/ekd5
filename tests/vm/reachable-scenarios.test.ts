// Track A 3번(2026-11-17 vmfix로 재실측): "항상 승리"로 처음부터 끝까지 진행했을 때 실제로 어떤 R/S
// 파일이 로드되는지 계산한다. ekd5-scene-notes.md §10 수정 전에는 SET_NEXT_SCENARIO(0x11)의 값 k를
// 그대로 로드해(다음 파일 k+1이 아님) 이 목록이 실제보다 적게 건너뛰었다 — 특히 "depth>0이거나 트리거가
// 여러 개인 섹션이면 파일이 거기서 즉시 끝난다"는 규칙을 몰라서, 어떤 SET_NEXT_SCENARIO는 발동했는데도
// "자연 진행과 같은 값이라 아무것도 안 건너뛴다"고 잘못 적었었다(R_27 케이스). vmfix 이후 수정된 동작
// 기준으로 다시 실측했다.
//
// [확인] 2026-11-17 재실측(이 실행 결과를 그대로 단언값으로 옮겼다 — missingR 3개, missingS 6개):
//   - R_08.EEX: S_06 승리 → flag706=1 → R_07 선두 가드(SET_NEXT_SCENARIO(17), IF 블록 depth>0)가
//     파일을 즉시 끝내 S_07.EEX·R_08.EEX·**S_08.EEX**까지 셋을 건너뛰고 scenario 17+1=18=R_09로
//     이어진다(post-battle.test.ts에서 메커니즘 단위로도 확인). 수정 전에는 k=17을 그대로 써서
//     S_08.EEX에서 멈췄었다 — 지금은 S_08.EEX도 건너뛴다.
//   - R_27.EEX→R_28.EEX: R_27 섹션5에 "IF flag724 OFF { SET_NEXT_SCENARIO(55) }"가 있고(depth>0),
//     flag724는 S_24.EEX의 COND_UNIT_IN_AREA(유닛 위치 조건, evalCond 미구현 → 항상 거짓) 트리거가
//     세우는데 이 조건이 우리 엔진에서는 절대 참이 되지 않아 flag724가 기본 진행에서 항상 OFF다.
//     그 결과 SET_NEXT_SCENARIO(55)가 항상 발동해 55+1=56=R_28로 건너뛴다 — **S_27.EEX(적벽대전
//     전투 자체)가 기본 진행에서 전혀 실행되지 않는다**. 이건 control-flow 수정의 버그가 아니라
//     "전투 자체 미구현(M1 스텁)"이라는 기존 한계가 이번 +1 수정으로 드러난 것이다(사람이 실제로
//     플레이하면 그 battle-state 조건이 보통 거짓이 아닐 수 있다 — [미확인], 재현 비용 대비 범위 밖).
//   - R_28.EEX→S_28.EEX→R_30.EEX: R_28을 거쳐 S_28(n=57)에 도달하면 그 전후처리가 flag727류 조건으로
//     SET_NEXT_SCENARIO(59)(depth>0)를 세워 59+1=60=R_30으로 이어진다. 즉 **S_27.EEX·S_29.EEX 둘 다
//     기본 진행에서 전혀 실행되지 않는다**(S_28.EEX만 실행됨). R_29.EEX도 건너뛴다.
//   - R_37.EEX: R_36 섹션0의 두 IF(735/835 조합)가 모두 SET_NEXT_SCENARIO(75)(depth>0)로 이어지고,
//     기본 진행에서는 735·835 둘 다 꺼져 있어(COND_VICTORY는 이 플래그들을 켜지 않는다 — S_35만
//     20턴 경과/적 특정 위치 도달·하후연 vs 황충 조건으로 켠다) 이 분기가 항상 발동한다. 75+1=76=R_38
//     로 이어져 S_36.EEX·R_37.EEX·**S_37.EEX**까지 셋을 건너뛴다. 수정 전에는 k=75를 그대로 써서
//     S_37.EEX에서 멈췄었다 — 지금은 S_37.EEX도 건너뛴다.
//   - R_32의 "COND_VAR(간웅도, 16, <) → SET_NEXT_SCENARIO(91)=R_46" 분기(트리거 2개라 depth 0이어도
//     발동)는 기본 진행의 간웅도가 16 미만으로 떨어지지 않아 발동하지 않았다(해당 분기는
//     tests/vm/end-flow.test.ts에서 간웅도를 직접 낮춰 단위로 확인한다).
//   - S_45의 "flag0 AND COND_VICTORY → SET_NEXT_SCENARIO(115)=R_58" 분기도 발동하지 않았다
//     (flag0이 기본 진행에서는 이 지점까지 켜져 있지 않다 — end-flow.test.ts에서 단위로 확인).
//   - R_03의 SET_NEXT_SCENARIO(7)은 CHOICE_IS("그만둔다") 쪽이라 기본 진행(첫 선택지 "추격한다")에서는
//     발동하지 않는다(end-flow.test.ts에서 선택지를 바꿔 단위로 확인).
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

  it('R_00부터 끝까지 항상 승리하면 R_08/29/37, S_07/08/27/29/36/37을 건너뛰고 엔딩에 도달한다', async () => {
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
    const allS = Array.from({ length: 58 }, (_, i) => `S_${pad2(i)}.EEX`);
    const missingR = allR.filter((f) => !rFiles.has(f));
    const missingS = allS.filter((f) => !sFiles.has(f));

    expect(missingR).toEqual(['R_08.EEX', 'R_29.EEX', 'R_37.EEX']);
    expect(rFiles.size).toBe(56); // 59 - 3
    expect(missingS).toEqual(['S_07.EEX', 'S_08.EEX', 'S_27.EEX', 'S_29.EEX', 'S_36.EEX', 'S_37.EEX']);
    expect(sFiles.size).toBe(52); // 58 - 6
    // R_28.EEX·S_28.EEX는 실제로 reach된다(각각 건너뛴 파일 대신 들르는 중간 정거장).
    expect(rFiles.has('R_28.EEX')).toBe(true);
    expect(sFiles.has('S_28.EEX')).toBe(true);
  }, 60000);
});
