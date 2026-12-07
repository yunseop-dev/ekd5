// #21 영천(S_00) 승리 보상금이 다음 마을(R_01)과 세이브에 남는지 — 실제 S_00/R_01 을 gameLoop 로 돌린다.
// 근거: BATTLE_REWARD(0x59, `0x418c91`) 보상금 = 조조 Lv×100 + tag4(0) + 700, 소지금에 더함(`0x40e05b`, 999999 상한).
import { describe, expect, it } from 'vitest';
import { createSaveSlot, deserializeGameState } from '../../src/app/saveData.js';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';
import { runAiPhase } from '../../src/battle/battleActions.js';
import { createAggressivePlayerDriver } from './playerAi.js';

class StopAt {}

describe.skipIf(!hasDataDir)('S_00 승리 보상금 → R_01 · 세이브', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_00(n=1)을 이기면 금 = 조조 Lv×100+700 이 R_01(n=2) 시작 시점까지 남고, 세이브·불러오기로도 유지된다', async () => {
    const files = new NodeGameFiles(DATA_DIR);
    const state = new GameState();
    state.scenarioN = 1;
    state.nextBattleSeed = 0x5eed;
    // 강제 승리(forceOutcome)는 S_00 의 실제 승리 트리거(장보·장량 사망 → 플래그 50·51 → 0x3615 본문)를 거치지 않으므로,
    // 캠페인 테스트와 같은 헤드리스 플레이어 AI 로 실제로 싸워 이긴다.
    const renderer = new FakeRenderer({
      battleDriver: createAggressivePlayerDriver(state),
      battleAiDriver: async (session, kind, controls) => {
        await runAiPhase(session, kind, {
          onUnitActed: async () => {
            if (!controls.ended) await controls.unitActionDone();
          },
        });
      },
    });
    let goldAtR01: number | null = null;
    let caoLevel = 0;
    let battleSession: import('../../src/battle/session.js').BattleSession | null = null;
    await expect(
      runGameLoop(files, renderer, state, {
        onBattle: (session) => {
          if (session) battleSession = session;
        },
        onScenario: (n) => {
          if (n >= 2) {
            goldAtR01 = state.gold;
            caoLevel = state.personLevel(0);
            throw new StopAt();
          }
        },
      }),
    ).rejects.toBeInstanceOf(StopAt);
    expect(state.flags[600]).toBe(true); // S_00 승리 본문(FLAG_SET 600)까지 실제로 실행됐다
    expect(battleSession).not.toBeNull();
    expect(caoLevel).toBeGreaterThanOrEqual(1);
    expect(goldAtR01).toBe(caoLevel * 100 + 700);
    // 결과 화면(「작전 종료」 + 「보상금 %5u」, renderer.battleVictory)에 보상금이 넘어간다(D15, 영상 1051 s 「보상금 1000」).
    expect(renderer.calls.some((c) => c.method === 'battleVictory' && c.args[0] === caoLevel * 100 + 700 && c.args[2] === false)).toBe(true);
    // 결과 화면 → 「여기서 저장하겠습니까?」 → 다음 파일(R_01) 순서(`0x450da1`, 영상 1051 → 1053 → 1063 s).
    const iVictory = renderer.calls.findIndex((c) => c.method === 'battleVictory');
    const iSave = renderer.calls.findIndex((c) => c.method === 'battleSavePrompt');
    expect(iSave).toBeGreaterThan(iVictory);
    expect(renderer.calls.slice(iSave + 1).length).toBe(0); // 저장 묻기 뒤 곧바로 R_01 경계(onScenario 2)에서 멈췄다

    const slot = JSON.parse(JSON.stringify(createSaveSlot(state))) as ReturnType<typeof createSaveSlot>;
    expect(slot.gold).toBe(goldAtR01);
    const loaded = new GameState();
    deserializeGameState(slot.gameState, loaded);
    expect(loaded.gold).toBe(goldAtR01);
    expect(loaded.scenarioN).toBe(2);
  });
});
