// 시나리오 점프 복원(restoreStateForScenarioJump): 점프 대상 n 이전 R 파일들의 op 0x20/0x67
// 효과를 조건 무시하고 다시 적용하는지 검증한다. ekd5-rea-hashed-bubble 계획 3절.
//
// 실제 R 파일을 scan_faceflags.py(스크래치패드 스크립트)로 전수 조사해 확인한 n 값:
//   R_14.EEX 트리거 "여포 하비를 향한다"(섹션0, @28)가 op 0x20 arg=0x80을 켠다 -> n=30(=R_15*2)부터 관찰
//   R_26.EEX 트리거 "조조 남하"(섹션0, @24)가 arg=4(하후돈 붕대 나비트)를 켠다 -> n=52 이후
//   R_46.EEX 트리거 "공명, 돌변하다"(섹션3, @5466)가 arg=0x10(제갈양)을 켠다 -> n=92 이후
//   R_58.EEX 트리거 "종결"(섹션1, @59)이 arg=0x20(조비)을 켠다 -> n=116부터가 바로 그 파일이라
//     이 트리거 자체는 "R_58 실행 중"에 적용되는 것이라 n=116 복원(=R_58 이전까지) 스캔에는 포함되지 않는다.
//   R_01.EEX 섹션0이 op 0x67(1,'패왕 탄생') -> ageStage 0, R_25.EEX가 (3,'삼국정립') -> ageStage 2,
//   R_35.EEX가 (4,'천하 통일') -> ageStage 3.
// 조창(4)의 0x40 비트는 R_00~R_58 어느 스크립트에서도 설정되는 사례가 없었다(미관찰).
import { describe, expect, it } from 'vitest';
import { NodeGameFiles } from '../../src/data/fs.js';
import { faceIndexFor } from '../../src/data/gfx.js';
import { parseMaster } from '../../src/data/master.js';
import { restoreStateForScenarioJump } from '../../src/vm/scenarioRestore.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe.skipIf(!hasDataDir)('restoreStateForScenarioJump', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const files = new NodeGameFiles(DATA_DIR);

  async function persons() {
    const dataE5 = await files.read('DATA.E5');
    return parseMaster(dataE5).persons;
  }

  it('n=2(R_01 이전 = R_00만) — 하후돈 0x80 꺼짐 -> 얼굴 0xdf(두 눈)', async () => {
    const state = new GameState();
    await restoreStateForScenarioJump(files, state, 2);
    expect(state.faceFlags & 0x80).toBe(0);
    const ps = await persons();
    expect(faceIndexFor(1, ps[1]!.faceBase, state.faceFlags, state.ageStage)).toBe(0xdf);
  });

  it('n=30(R_15 이전 = R_14까지 포함) — R_14 "여포 하비를 향한다" 이후라 0x80 켜짐', async () => {
    const state = new GameState();
    await restoreStateForScenarioJump(files, state, 30);
    expect(state.faceFlags & 0x80).toBe(0x80);
    const ps = await persons();
    // 0x80 켜짐 + 하위 4비트==4 아님 -> 기본(base+7, 안대)
    expect(faceIndexFor(1, ps[1]!.faceBase, state.faceFlags, state.ageStage)).toBe(ps[1]!.faceBase + 7);
  });

  it('n=116(R_58 이전 = R_57까지) — 제갈양 얼굴 0xd6, 조조 ageStage 3', async () => {
    const state = new GameState();
    await restoreStateForScenarioJump(files, state, 116);
    expect(state.faceFlags & 0x10).toBe(0x10); // R_46 "공명, 돌변하다"
    expect(state.ageStage).toBe(3); // R_35(4장) 이후 — R_52(가상 4장)도 같은 값
    const ps = await persons();
    expect(faceIndexFor(0x23, ps[0x23]!.faceBase, state.faceFlags, state.ageStage)).toBe(0xd6);
    // ageStage>=2 분기 + 표정 나비트 0(스캔 끝 시점 마지막 호출이 0으로 끔) -> 기본 늙은 얼굴 4
    expect(faceIndexFor(0, 0, state.faceFlags, state.ageStage)).toBe(4);
  });

  it('간웅도·0~255 플래그는 건드리지 않는다', async () => {
    const state = new GameState();
    state.kanyuudo = 77;
    state.flags[10] = true;
    await restoreStateForScenarioJump(files, state, 116);
    expect(state.kanyuudo).toBe(77);
    expect(state.flags[10]).toBe(true);
  });

  // 동료 복원: 이탈은 JOIN_PARTY(0x3b) 모드 0xFF(`0x40c70f`)로만 한다. S 파일의 UNIT_STORY_EXIT(0x1b, `0x416055`)는
  // 전투 밖에서는 아무 일도 하지 않으므로 동료 목록에 영향이 없다.
  // 데이터: R_04 (16 전위, 0) 합류 → S_06·S_10 0x1b(16, 0) → R_11 (16, 0xFF) 이탈.
  it('전위(16)는 S_06 의 0x1b 를 지나도 동료로 남는다(n=14, R_07 직전)', async () => {
    const state = new GameState();
    await restoreStateForScenarioJump(files, state, 14);
    expect(state.partyMembers.has(16)).toBe(true);
  });

  it('R_11 의 (16, 0xFF) 뒤로는 전위가 빠진다 — 모드 0xFF 를 합류로 읽지 않는다(n=24, R_12 직전)', async () => {
    const state = new GameState();
    await restoreStateForScenarioJump(files, state, 24);
    expect(state.partyMembers.has(16)).toBe(false);
    expect(state.partyMembers.has(0)).toBe(true);
  });

  // 9 는 R_39 에서 빠졌다가 R_46 섹션 11 에 (9, 0) 이 다시 있어 정적 스캔으로는 돌아온다(조건 미평가 한계).
  it('이탈한 16·22·6 은 끝까지 빠져 있고, 합류만 한 장수는 남는다(n=116)', async () => {
    const state = new GameState();
    await restoreStateForScenarioJump(files, state, 116);
    for (const p of [16, 22, 6]) expect(state.partyMembers.has(p)).toBe(false);
    for (const p of [0, 1, 5, 10, 11, 12, 4, 19]) expect(state.partyMembers.has(p)).toBe(true);
  });
});
