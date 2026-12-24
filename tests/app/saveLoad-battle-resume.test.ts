// 세이브/로드 라운드트립 — 전투 시작 지점(과제 g5-26). 전투 한복판의 저장·복원은 saveLoad-midbattle.test.ts.
// 사수관 전투(S_01)로 예를 들면, 전투 앞의 안전 지점은:
//   1) R_01(패왕 탄생)의 마을 자유 행동 대기 중 — 아직 출진 확정 전.
//   2) S_01 시나리오 경계(戦前処理 BATTLE_INIT 이전) — "전투 시작 지점에서 저장".
// 버그 g5-26은 이 둘 "사이"(출진 확정 트리거가 도는 몇 틱, saveAvailability.ts 수정 참고)가 잘못 안전하다고
// 표시되던 것이었다 — 그 틈에 저장하면 scenarioN이 아직 2(R_01)인 채로 찍혀, 불러오면 R_01 맨 처음(장
// 타이틀 "패왕 탄생" CHAPTER_SCREEN)부터 다시 시작했다. 고친 뒤에는 그 틈에서 safe=false라 저장 자체가
// 막히고, 2)의 진짜 안전 지점(S_01 시나리오 경계)에서 저장하면 불러왔을 때 챕터 화면 없이 S_01부터 바로
// 이어진다는 것을 확인한다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { createSaveAvailabilityTracker } from '../../src/app/saveAvailability.js';
import { createSaveSlot, deserializeGameState } from '../../src/app/saveData.js';
import { NodeGameFiles, type GameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

class StopAt implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  private readonly stopName: string;
  constructor(stopName: string) {
    this.stopName = stopName;
  }
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === this.stopName) throw new Error(`테스트: ${this.stopName} 에서 멈춤`);
    return this.inner.read(name);
  }
}

describe.skipIf(!hasDataDir)('세이브/로드 라운드트립 — 전투(S_01) 시작 지점에서 저장 → 불러오면 챕터 화면 없이 바로 이어진다', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_01 시나리오 경계에서 저장한 슬롯을 불러오면 R_01(패왕 탄생)을 다시 거치지 않고 S_01부터 시작한다', async () => {
    // 1) R_00~S_01 입구까지 평소대로 돌리면서, "진짜 안전한" S_01 시나리오 경계(戦前処理 첫 명령 전)에서
    //    세이브 슬롯을 하나 뜬다 — saveUI.ts가 실제로 하는 일(availability.safe일 때만 createSaveSlot)과 같다.
    const state = new GameState();
    const renderer = new FakeRenderer({});
    let capturedSlot: ReturnType<typeof createSaveSlot> | null = null;
    const tracker = createSaveAvailabilityTracker({
      onScenario: (_n, name) => {
        if (name === 'S_01.EEX' && tracker.safe && !capturedSlot) capturedSlot = createSaveSlot(state);
      },
    });
    const files = new StopAt('R_02.EEX'); // S_01 다음(R_02)에서 멈춘다 — 전투 자체(강제 승리)는 whole-story류가 이미 검증.
    try {
      await runGameLoop(files, renderer, state, tracker.hooks);
    } catch {
      // StopAt이 던진다 — 의도된 중단.
    }

    expect(capturedSlot).not.toBeNull();
    const slot = capturedSlot!;
    expect(slot.scenarioN).toBe(3); // S_01.EEX — R_01(2)이 아니다(버그 때는 이 틈에 2로 찍힐 수 있었다).
    expect(slot.fileLabel).toBe('S_01.EEX');

    // 2) 새 GameState + 새 FakeRenderer로 "이어하기"를 흉내낸다(main.ts resumeState 분기와 같은 순서:
    //    deserializeGameState → scenarioN은 세이브에 이미 들어 있음 → runGameLoop).
    const resumedState = new GameState();
    deserializeGameState(slot.gameState, resumedState);
    const resumedRenderer = new FakeRenderer({});
    const filesAfterLoad = new StopAt('R_02.EEX');
    try {
      await runGameLoop(filesAfterLoad, resumedRenderer, resumedState, {});
    } catch {
      // 다시 StopAt(R_02)에서 멈춘다.
    }

    const fileNames = resumedRenderer.calls.filter((c) => c.method === 'beginBattle' || c.method === 'chapterScreen' || c.method === 'playMovie');
    // 챕터 화면/오프닝 무비(R_01 맨 앞 전용)가 다시 나오면 안 된다 — 바로 S_01 전투로 들어간다.
    expect(resumedRenderer.calls.some((c) => c.method === 'chapterScreen')).toBe(false);
    expect(resumedRenderer.calls.some((c) => c.method === 'playMovie')).toBe(false);
    expect(resumedRenderer.calls.some((c) => c.method === 'beginBattle')).toBe(true);
    void fileNames;
  }, 20000);
});
