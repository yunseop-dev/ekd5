// 전투 중 저장·복원(D-T1)과 승리 뒤 저장 묻기(B15). 실제 S_01(사수관)을 gameLoop 로 돌린다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { createSaveAvailabilityTracker } from '../../src/app/saveAvailability.js';
import { createSaveContext, type SaveViewSource } from '../../src/app/saveContext.js';
import { deserializeGameState, type SaveSlot } from '../../src/app/saveData.js';
import { MemoryStorage, loadSlot } from '../../src/app/saveStorage.js';
import { runAiPhase } from '../../src/battle/battleActions.js';
import type { BattleSession } from '../../src/battle/session.js';
import { NodeGameFiles, type GameFiles } from '../../src/data/fs.js';
import type { BattleViewState, SceneRenderer } from '../../src/scene/renderer.js';
import type { BattlePhaseControls } from '../../src/vm/executor.js';
import { captureBattle, restoreBattleSession } from '../../src/vm/battleSnapshot.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer, type FakeRendererOptions } from '../vm/fakeRenderer.js';

class StopAt implements GameFiles {
  readonly reads: string[] = [];
  private readonly inner = new NodeGameFiles(DATA_DIR);
  private readonly stopName: string;
  constructor(stopName: string) {
    this.stopName = stopName;
  }
  async read(name: string): Promise<Uint8Array> {
    this.reads.push(name.toUpperCase());
    if (name.toUpperCase() === this.stopName) throw new Error(`테스트: ${this.stopName} 에서 멈춤`);
    return this.inner.read(name);
  }
}

const view: SaveViewSource = {
  sceneLabels: () => ({ left: '조조 거병', right: '사수관 조조군 본진' }),
  captureBattleView: () => ({ scroll: { x: 48, y: 96 }, personGfx: [], bgm: 3, labels: { left: '조조 거병', right: '사수관 조조군 본진' } }),
  captureTownView: () => {
    throw new Error('전투·장면 경계 저장은 마을 화면을 담지 않는다');
  },
  modeInput: () => ({ playerInput: true }),
};

const aiDriver: NonNullable<FakeRendererOptions['battleAiDriver']> = async (session, kind, controls) => {
  await runAiPhase(session, kind, {
    onUnitActed: async () => {
      if (!controls.ended) await controls.unitActionDone();
    },
  });
};

/** 비교용: 화면 상태를 뺀 전투 전체. */
const dump = (s: BattleSession) => captureBattle(s, 3, null);

describe.skipIf(!hasDataDir)('전투 중 저장 → 불러오기', () => {
  it('2턴 조작 대기에서 저장하면 그 자리(턴·유닛·RNG·플래그)부터 이어지고, 이어진 결과가 원래 진행과 같다', async () => {
    const storage = new MemoryStorage();
    const state = new GameState();
    state.nextBattleSeed = 0x1234;
    const tracker = createSaveAvailabilityTracker({});
    const context = createSaveContext(state, tracker, view, storage);
    let atSave: ReturnType<typeof dump> | null = null;
    let next: ReturnType<typeof dump> | null = null;
    const renderer = new FakeRenderer({
      battleAiDriver: aiDriver,
      battleDriver: async (session, controls: BattlePhaseControls) => {
        if (state.scenarioN !== 3) return controls.forceOutcome('win');
        if (session.turn === 1) {
          // 유닛 하나를 행동 끝으로 만든 뒤 저장한다 — 행동 끝 비트가 남아야 한다.
          const u = session.controllableUnits()[0]!;
          session.markActionDone(u.slot);
          await controls.unitActionDone(u.slot);
          expect(context.canSave()).toBe(true);
          expect(context.save(2)).toBe(true);
          atSave = dump(session);
        } else if (session.turn === 2) {
          next = dump(session);
          controls.forceOutcome('win');
        }
      },
    });
    await runGameLoop(new StopAt('R_02.EEX'), renderer, state, tracker.hooks);
    expect(atSave).not.toBeNull();
    expect(next).not.toBeNull();

    const slot = JSON.parse(JSON.stringify(loadSlot(2, storage))) as SaveSlot;
    expect(slot.fileLabel).toBe('S_01.EEX');
    expect(slot.title).toBe('조조 거병 - 사수관 전투 - (제 2턴)');
    expect(slot.level).toBeGreaterThanOrEqual(1);

    // 원작은 불러올 때 난수 씨앗을 GetTickCount 로 새로 뿌린다(`0x42e8cb`) — 저장한 씨앗을 쓰지 않으니 이어진 결과는 불러올
    // 때마다 다르다. 아래 셋째 불러오기가 그것을 본다. 여기서는 테스트 훅으로 저장 순간의 씨앗을 넣어 「나머지 상태가 그대로 이어지는지」만 본다.
    const noHook = new GameState();
    deserializeGameState(slot.gameState, noHook);
    noHook.nextBattleSeed = null; // 이 테스트가 처음에 넣은 훅 값(0x1234)이 저장에 따라온다 — 배포 코드에서는 늘 null
    const reseeded = restoreBattleSession(slot.battle!, noHook);
    expect(reseeded.rng.getSeed()).not.toBe(slot.battle!.rngSeed);

    const loaded = new GameState();
    deserializeGameState(slot.gameState, loaded);
    loaded.battleResume = slot.battle!;
    loaded.nextBattleSeed = slot.battle!.rngSeed;
    let resumedAt: ReturnType<typeof dump> | null = null;
    let resumedNext: ReturnType<typeof dump> | null = null;
    const resumed = new FakeRenderer({
      battleAiDriver: aiDriver,
      battleDriver: async (session, controls) => {
        if (session.turn === 1) {
          resumedAt = dump(session);
          expect(session.itemBag).toBe(loaded.itemBag);
        } else {
          resumedNext = dump(session);
          controls.forceOutcome('win');
        }
      },
    });
    const files = new StopAt('R_02.EEX');
    await runGameLoop(files, resumed, loaded, {});

    expect(files.reads.filter((n) => n.endsWith('.EEX'))).toEqual(['S_01.EEX', 'R_02.EEX']);
    expect(resumedAt).toEqual(atSave);
    expect(resumedNext).toEqual(next);
    expect(loaded.battleResume).toBeNull();
    const methods = resumed.calls.map((c) => c.method);
    // 저장한 자리부터라 첫 아군 차례 앞에 턴 배너·챕터 화면이 없다.
    const firstPhase = methods.indexOf('runBattlePlayerPhase');
    expect(methods.slice(0, firstPhase)).not.toContain('battleTurnBanner');
    expect(methods).not.toContain('chapterScreen');
    expect(methods).toContain('beginBattle');
  }, 60_000);

  it('불러온 전투는 승리 조건 문구를 되찾는다(저장된 값 우선, 옛 저장은 스크립트에서)', async () => {
    const storage = new MemoryStorage();
    const state = new GameState();
    const tracker = createSaveAvailabilityTracker({});
    const context = createSaveContext(state, tracker, view, storage);
    const renderer = new FakeRenderer({
      battleDriver: async (_session, controls) => {
        if (state.scenarioN !== 3) return controls.forceOutcome('win');
        expect(context.save(1)).toBe(true);
        controls.forceOutcome('win');
      },
    });
    await runGameLoop(new StopAt('R_02.EEX'), renderer, state, tracker.hooks);
    const slot = loadSlot(1, storage)!;

    const order: string[] = [];
    const restored = async (conditions: string | undefined): Promise<string | undefined> => {
      const loaded = new GameState();
      deserializeGameState(slot.gameState, loaded);
      loaded.battleResume = { ...slot.battle!, view: { ...slot.battle!.view!, conditions } };
      let got: string | undefined;
      const r: SceneRenderer = new FakeRenderer({ battleDriver: async (_s, controls) => controls.forceOutcome('win') });
      r.restoreBattleView = (v: BattleViewState) => {
        got = v.conditions;
      };
      r.battleTitleCard = async (title, resumed) => void order.push(`title:${title}:${resumed}`);
      const fake = r as FakeRenderer;
      r.battleResumed = () => void fake.calls.push({ method: 'battleResumed', args: [] });
      await runGameLoop(new StopAt('R_02.EEX'), r, loaded, {});
      order.push(...fake.calls.slice(0, 6).map((c) => `${c.method}(${c.method === 'beginBattle' ? '' : c.args.join(',')})`));
      return got;
    };
    // 정보 > 승리 조건은 0x19 가 보관한 글을 보인다(`0x44be6c`). 예전 웹은 0x1a 의 짧은 글을 담았다.
    const full = await restored(undefined);
    expect(full).toMatch(/^승리조건\n[\s\S]*패배조건\n/);
    // 불러올 때도 전투 준비 화면이 먼저 나오고(`0x44f0e9`), 맵이 그려진 뒤 밝아지며 저장된 BGM 이 걸린다.
    expect(order[0]).toMatch(/^title:.*전투:true$/);
    expect(order.slice(1)).toEqual(['beginBattle()', 'sceneSetup(3,0,0,0,0)', 'fadeIn()', 'battleResumed()', `playBgm(${slot.battle!.view!.bgm})`, 'wait(250)']);
    expect(await restored('승리조건\n   1. 저장된 글.')).toBe('승리조건\n   1. 저장된 글.');
    expect(await restored('적을 전멸시켜라!')).toBe(full);
  }, 60_000);

  it('[B15] 승리 뒤 저장 묻기 동안 다음 파일을 열지 않고, 저장하면 다음 시나리오에서 이어진다', async () => {
    const storage = new MemoryStorage();
    const state = new GameState();
    state.scenarioN = 3;
    const tracker = createSaveAvailabilityTracker({});
    const context = createSaveContext(state, tracker, view, storage);
    const files = new StopAt('R_02.EEX');
    const renderer = new FakeRenderer({});
    let checked = false;
    renderer.battleSavePrompt = async () => {
      await new Promise((r) => setTimeout(r, 20));
      expect(files.reads).not.toContain('R_02.EEX');
      expect(context.canSave()).toBe(true);
      expect(context.save(3)).toBe(true);
      checked = true;
    };
    await runGameLoop(files, renderer, state, tracker.hooks);

    expect(checked).toBe(true);
    expect(files.reads).toContain('R_02.EEX');
    const slot = loadSlot(3, storage)!;
    expect(slot.scenarioN).toBe(4);
    expect(slot.fileLabel).toBe('R_02.EEX');
    expect(slot.battle).toBeUndefined();
    expect(slot.title).toBe('조조 거병 - 사수관 전투 - 전투 종료');
  }, 30_000);
});
