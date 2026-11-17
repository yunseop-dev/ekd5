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
//     flag724는 S_24.EEX의 COND_UNIT_IN_AREA(곽가, 남동 탈출구역) 트리거가 세운다 — 이 조건은
//     evalCond에 완전히 구현돼 있다([확인] tests/battle/scenario-branches.test.ts). 다만 이 기본
//     진행 테스트는 battleDriver 없이 "아무도 움직이지 않고 즉시 승리"만 걸기 때문에 곽가가 실제로
//     그 구역까지 걸어갈 일이 없어 flag724가 늘 OFF로 남는다(엔진 결함이 아니라 이 테스트의 구동
//     방식 때문). 그 결과 SET_NEXT_SCENARIO(55)가 항상 발동해 55+1=56=R_28로 건너뛴다 —
//     **S_27.EEX(적벽대전 곽가 생존판)는 이 기본 진행에서 실행되지 않는다**. "곽가 생존+적벽 전멸"
//     경로는 아래 별도 테스트(battleDriver로 곽가를 실제로 옮기고 적을 전멸시킴)가 S_27.EEX를
//     실제로 거쳐 724·727이 모두 서는 것을 보여 준다.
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
import { Faction, UnitStatus } from '../../src/battle/types.js';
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

  it('곽가 생존(724) + 적벽 전멸(727) 경로: S_24에서 "원정을 중단한다"를 고르고 곽가를 탈출구역으로 옮기면 S_27(곽가 생존판)을 거치고, 적을 전멸시키면 S_29(화용도)를 생략하고 R_30으로 합류한다', async () => {
    const files = new NodeGameFiles(DATA_DIR);
    const state = new GameState();
    const trace: { n: number; name: string }[] = [];
    const halts: string[] = [];
    const errors: unknown[] = [];
    const renderer = new FakeRenderer({
      // S_24 戦前処理의 CHOICE만 "원정을 중단한다."로 바꾸고 나머지는 전부 기본값(idx0)을 쓴다.
      chooseByText: (lines) => (lines.includes('원정을 중단한다.') ? 1 : undefined),
      battleDriver: async (session, controls) => {
        if (session.mapIndex === 24) {
          const gaokga = session.unitOfPerson(22);
          if (gaokga) {
            gaokga.x = 23;
            gaokga.y = 20; // 남동 탈출구역(22~23,20~23) 안 — COND_UNIT_IN_AREA → flag724
          }
          await controls.unitActionDone();
          return;
        }
        if (session.mapIndex === 27) {
          // 적을 전멸시켜 COND_VICTORY로 727=1(전멸승) 경로를 탄다(퇴각 CHOICE를 거치지 않는다).
          for (const u of session.units) {
            if ((u.faction === Faction.Enemy || u.faction === Faction.Third) && u.status === UnitStatus.OnMap) session.withdraw(u.slot, true);
          }
          await controls.unitActionDone();
          return;
        }
        controls.forceOutcome('win'); // 그 밖의 전투는 기존 기본 진행과 같다
      },
    });
    await runGameLoop(files, renderer, state, {
      onScenario: (n, name) => trace.push({ n, name }),
      onHalt: (r) => halts.push(r),
      onError: (e) => errors.push(e),
    });

    expect(errors).toEqual([]);
    expect(halts.length).toBe(1);
    expect(halts[0]).toMatch(/게임 종료\(엔딩/);
    expect(state.flags[724]).toBe(true); // 곽가 생존
    expect(state.flags[727]).toBe(true); // 적벽A 전멸승
    expect(state.flags[728]).not.toBe(true); // 곽가 사망판(S_28) 쪽 플래그는 안 선다

    const names = new Set(trace.map((t) => t.name));
    expect(names.has('S_27.EEX')).toBe(true); // 곽가 생존판 적벽이 실제로 실행됐다
    expect(names.has('S_28.EEX')).toBe(false); // 곽가 사망판은 실행되지 않는다
    expect(names.has('S_29.EEX')).toBe(false); // 전멸승이라 화용도 탈출전이 생략된다
    expect(names.has('R_29.EEX')).toBe(false);
    expect(names.has('R_30.EEX')).toBe(true); // 724/727 조합 서브신을 거쳐 합류
  }, 60000);
});

describe.skipIf(!hasDataDir)('가상 루트(간웅도<16, R_32→R_46…S_57→R_58)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('R_32에서 간웅도<16이면 S_32~S_45(역사 루트)를 건너뛰고 R_46부터 S_57까지 가상 루트를 거쳐 GAME_END(2)로 끝난다', async () => {
    // R_00부터 재생하지 않는다 — R_32까지 가는 공통 줄기는 reachable-scenarios 기본 테스트가 이미 돈다.
    // 여기서는 시나리오 번호를 R_32로 직접 맞추고 간웅도만 낮춰 분기 이후(가상 루트)만 본다
    // (s00-headless-win.test.ts와 같은 "중간 지점에서 시작" 패턴).
    const files = new NodeGameFiles(DATA_DIR);
    const state = new GameState();
    state.scenarioN = 64; // R_32
    state.kanyuudo = 10; // < 16
    state.sortieList = [0];
    state.sortieListBuilt = true;
    const renderer = new FakeRenderer();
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
    expect(halts[0]).toBe('게임 종료(엔딩 2)'); // 645가 한 번도 안 켜져 트리거2(off{645}) → GAME_END(2)
    expect(state.flags[645]).not.toBe(true);

    const names = trace.map((t) => t.name);
    // 가상 루트 전용 파일(§4.8.5 "가상 루트"): R_46~S_57. 역사 루트 전용 파일(S_32~S_45)은 하나도 없어야 한다.
    const historyOnly = ['S_32.EEX', 'S_33.EEX', 'S_34.EEX', 'S_41.EEX', 'S_42.EEX', 'S_43.EEX', 'S_44.EEX', 'S_45.EEX'];
    for (const f of historyOnly) expect(names).not.toContain(f);
    for (const f of ['R_46.EEX', 'S_46.EEX', 'S_57.EEX']) expect(names).toContain(f);
  }, 60000);
});
