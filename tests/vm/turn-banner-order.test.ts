// 턴 배너 순서(D13·D14): 원작 Battle_OneTurn(`0x450dd9`)은 배너(`0x44cc86`)를 그 턴 트리거 검사보다 먼저 띄우고,
// AI_Phases(`0x4508a8`) 적군 차례도 배너 → 트리거 검사 순서다. 영상 339 s 「아군 차례 제 2턴」 → 341 s 유비 「관우, 장비, 잠깐
// 기다려라!」, 279 s 「적군 차례」 → 281 s 유비 3형제 등장. 실제 S_00 을 직접 점프로 돌려 FakeRenderer 호출 순서를 본다.
import { describe, expect, it } from 'vitest';
import type { BattleSession } from '../../src/battle/session.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import { runFile } from '../../src/vm/executor.js';
import { restoreStateForScenarioJump } from '../../src/vm/scenarioRestore.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

/** 배너가 불린 순간의 세션 턴·페이즈도 남긴다. */
class PhaseRecordingRenderer extends FakeRenderer {
  readonly bannerPhases: { kind: string; turn: number; phase: number }[] = [];
  session: BattleSession | null = null;
  override beginBattle(session: BattleSession): void {
    this.session = session;
    super.beginBattle(session);
  }
  override async battleTurnBanner(kind: 'player' | 'enemy', turn: number, limit: number): Promise<void> {
    this.bannerPhases.push({ kind, turn, phase: this.session?.phase ?? -1 });
    await super.battleTurnBanner(kind, turn, limit);
  }
}

describe.skipIf(!hasDataDir)('턴 배너는 그 페이즈의 트리거보다 먼저(S_00)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('2턴 아군 배너 → 2턴 불 지르기 대사, 1턴 적군 배너 → 유비 등장 대사', async () => {
    const files = new NodeGameFiles(DATA_DIR);
    const state = new GameState();
    const master = parseMaster(await files.read('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(await files.read('HEXZMAP.E5')));
    state.loadImsg(parseImsg(await files.read('IMSG.E5')));
    await restoreStateForScenarioJump(files, state, 1);
    state.scenarioN = 1;
    // 플레이어는 아무것도 하지 않고 「턴 종료」, 3턴째에 강제 승리.
    const renderer = new PhaseRecordingRenderer({
      battleDriver: async (session, controls) => {
        if (session.turn >= 2) controls.forceOutcome('win');
      },
    });
    await runFile(await files.read('S_00.EEX'), { state, renderer }, 'S_00.EEX');

    const calls = renderer.calls;
    const banners = calls.filter((c) => c.method === 'battleTurnBanner').map((c) => [c.args[0], c.args[1]]);
    expect(banners.slice(0, 4)).toEqual([
      ['player', 0],
      ['enemy', 0],
      ['player', 1],
      ['enemy', 1],
    ]);
    const idx = (pred: (c: { method: string; args: unknown[] }) => boolean) => calls.findIndex(pred);
    // 전장 지도 자동 표시(`0x451145`~`0x451168`)는 戦前処理 뒤(전투 화면 시작 beginBattle 보다 뒤), 첫 「아군 차례」 배너 앞에 한 번.
    const iEntered = idx((c) => c.method === 'battleEntered');
    expect(iEntered).toBeGreaterThan(idx((c) => c.method === 'beginBattle'));
    expect(iEntered).toBeLessThan(idx((c) => c.method === 'battleTurnBanner'));
    expect(calls.filter((c) => c.method === 'battleEntered')).toHaveLength(1);
    const iPlayer2 = idx((c) => c.method === 'battleTurnBanner' && c.args[0] === 'player' && c.args[1] === 1);
    const iFire = idx((c) => c.method === 'showDialog' && String(c.args[2]).includes('잠깐 기다려라'));
    expect(iPlayer2).toBeGreaterThanOrEqual(0);
    expect(iFire).toBeGreaterThan(iPlayer2);
    // 2턴 아군 배너와 불 지르기 대사 사이에 다른 배너가 없다(예전에는 불·주작·튜토리얼이 끝난 뒤에야 배너가 떴다).
    expect(calls.slice(iPlayer2 + 1, iFire).some((c) => c.method === 'battleTurnBanner')).toBe(false);
    // 2턴 트리거(불·주작·혼란·튜토리얼)는 2턴 아군 플레이어 페이즈보다 앞이다.
    const iPhase2 = idx((c) => c.method === 'runBattlePlayerPhase' && c.args[0] === 1);
    expect(iPhase2).toBeGreaterThan(iFire);

    const iEnemy1 = idx((c) => c.method === 'battleTurnBanner' && c.args[0] === 'enemy' && c.args[1] === 0);
    const iLiubei = idx((c) => c.method === 'showDialog' && String(c.args[2]).includes('때맞춰 왔군'));
    expect(iLiubei).toBeGreaterThan(iEnemy1);
    expect(calls.slice(iEnemy1 + 1, iLiubei).some((c) => c.method === 'battleTurnBanner')).toBe(false);

    // 배너 때 HUD 가 읽는 페이즈는 이미 새 페이즈다(아군 0, 적군 2 — 예전엔 2턴 이벤트 동안 「턴 수 1/20 적군 차례」로 남았다).
    expect(renderer.bannerPhases.slice(0, 4)).toEqual([
      { kind: 'player', turn: 0, phase: 0 },
      { kind: 'enemy', turn: 0, phase: 2 },
      { kind: 'player', turn: 1, phase: 0 },
      { kind: 'enemy', turn: 1, phase: 2 },
    ]);
  });
});
