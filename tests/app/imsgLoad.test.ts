// IMSG.E5(장수열전) 로딩 배선 확인 — 사용자 보고 9, gameLoop.ts ensureBattleData.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { personBiography } from '../../src/scene/unitInfoView.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

/** S_00 전투 데이터 로딩 직후(戦前処理 진입 전)에서 멈춘다. */
class StopAtS00Battle implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'S_00.EEX') throw new Error('테스트: S_00 데이터만 읽고 멈춤');
    return this.inner.read(name);
  }
}

describe.skipIf(!hasDataDir)('gameLoop ensureBattleData가 IMSG.E5를 읽는다', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_00 진입 전에 state.imsg가 채워지고 조조(personId 0) 열전을 읽을 수 있다', async () => {
    const state = new GameState();
    state.scenarioN = 1; // S_00
    const renderer = new FakeRenderer();
    const halts: string[] = [];
    await runGameLoop(new StopAtS00Battle(), renderer, state, { onHalt: (r) => halts.push(r), onError: () => undefined });
    expect(state.imsg.length).toBeGreaterThan(0);
    const bio = personBiography(state.imsg, 0);
    expect(bio).toContain('맹덕');
  });
});
