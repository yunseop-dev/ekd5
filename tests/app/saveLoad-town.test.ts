// 마을 자유 행동 중 저장 → 불러오기. 원작(`0x41d706`/`0x41d5eb`)은 스크립트 위치·인물·플래그를 담아 그 마을에서 이어간다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { createSaveAvailabilityTracker } from '../../src/app/saveAvailability.js';
import { createSaveContext, type SaveViewSource } from '../../src/app/saveContext.js';
import { deserializeGameState, serializeGameState, type SaveSlot } from '../../src/app/saveData.js';
import { MemoryStorage, loadSlot } from '../../src/app/saveStorage.js';
import { NodeGameFiles, type GameFiles } from '../../src/data/fs.js';
import type { SceneRenderer, TownViewState } from '../../src/scene/renderer.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

/** R_01 다음 파일(S_01, R_02)부터는 못 읽게 해 거기서 멈춘다(S 파일이 없으면 이긴 것으로 치고 다음 R 파일을 연다). */
class UntilR01 implements GameFiles {
  readonly reads: string[] = [];
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    const n = name.toUpperCase();
    this.reads.push(n);
    if (n === 'S_01.EEX' || n === 'R_02.EEX') throw new Error(`테스트: ${n} 에서 멈춤`);
    return this.inner.read(name);
  }
}

const town: TownViewState = {
  scene: { mode: 2, vals: [65535, 65535, 8, 65535] },
  actors: [{ id: 0, x: 34, y: 55, dir: 1, pose: 0 }],
  personGfx: [[1, 7]],
  bgm: 12,
  labels: { left: '조조 거병', right: '사수관 조조군 본진' },
};
const view: SaveViewSource = {
  sceneLabels: () => town.labels,
  captureBattleView: () => {
    throw new Error('마을 저장은 전투 화면을 담지 않는다');
  },
  captureTownView: () => town,
  modeInput: () => ({ playerInput: false }),
};

/** 비교용. 플래그 배열의 빈칸은 꺼짐으로 본다. */
const dump = (s: GameState) => ({ ...JSON.parse(JSON.stringify(serializeGameState(s))), flags: Array.from(s.flags, (f, i) => (f ? i : -1)).filter((i) => i >= 0) });

/** 새 게임을 R_01 마을까지 돌려 하후돈과 말한 뒤 저장하고 출진한다. */
async function playAndSave() {
  const storage = new MemoryStorage();
  const state = new GameState();
  const tracker = createSaveAvailabilityTracker({});
  const context = createSaveContext(state, tracker, view, storage);
  let atSave: unknown = null;
  const during: boolean[] = [];
  const renderer = new FakeRenderer({
    freeRoamDriver: async (session) => {
      if (tracker.currentFileLabel !== 'R_01.EEX') return session.sortie();
      expect(context.canSave()).toBe(true);
      const dialog = renderer.showDialog.bind(renderer);
      renderer.showDialog = async (...a: Parameters<typeof dialog>) => {
        during.push(context.canSave());
        return dialog(...a);
      };
      await session.talkTo(1);
      expect(during.length).toBeGreaterThan(0);
      expect(during).not.toContain(true); // 대화가 도는 동안은 막는다
      expect(context.canSave()).toBe(true); // 끝나면 다시 켜진다
      expect(context.save(4)).toBe(true);
      atSave = dump(state);
      during.length = 0;
      await session.sortie();
      expect(during.length).toBeGreaterThan(0);
      expect(during).not.toContain(true); // 출진 확정 도중 저장 금지(g5-26)
      expect(context.canSave()).toBe(false);
    },
  });
  await runGameLoop(new UntilR01(), renderer, state, tracker.hooks);
  return { slot: JSON.parse(JSON.stringify(loadSlot(4, storage))) as SaveSlot, atSave };
}

describe.skipIf(!hasDataDir)('마을 저장 → 불러오기', () => {
  it('말을 건 뒤에도 저장되고, 불러오면 그 마을에서 상태 그대로 이어진다', async () => {
    const { slot, atSave } = await playAndSave();
    expect(slot.town?.section).toBe(7);
    expect(slot.fileLabel).toBe('R_01.EEX');

    const loaded = new GameState();
    deserializeGameState(slot.gameState, loaded);
    loaded.townResume = slot.town!;
    let resumed: unknown = null;
    let targets = 0;
    const r: SceneRenderer & FakeRenderer = new FakeRenderer({
      freeRoamDriver: async (session) => {
        resumed = dump(loaded);
        targets = session.talkTargets.length;
        expect(loaded.sortieMaxCount).toBe(slot.town!.sortie.maxCount);
        await session.talkTo(1);
        await session.sortie();
      },
    });
    const views: TownViewState[] = [];
    r.restoreTownView = async (v: TownViewState) => {
      views.push(v);
    };
    const files = new UntilR01();
    await runGameLoop(files, r, loaded, {});

    expect(resumed).toEqual(atSave); // 플래그·간웅도·금·합류가 두 번 적용되지 않는다
    expect(targets).toBe(6);
    expect(views).toEqual([town]);
    expect(loaded.townResume).toBeNull();
    expect(files.reads.filter((n) => n.endsWith('.EEX'))).toEqual(['R_01.EEX', 'S_01.EEX', 'R_02.EEX']);
    const methods = r.calls.map((c) => c.method);
    expect(methods).not.toContain('chapterScreen'); // 장 처음부터 다시 시작하지 않는다
    expect(methods.indexOf('setTownPanel')).toBeLessThan(methods.indexOf('enterFreeRoam'));
  }, 30_000);

  it('마을 자리가 없는 옛 저장은 예전처럼 파일 처음부터 시작한다', async () => {
    const { slot } = await playAndSave();
    const loaded = new GameState();
    deserializeGameState(slot.gameState, loaded);
    const r = new FakeRenderer({ freeRoamDriver: (s) => s.sortie() });
    await runGameLoop(new UntilR01(), r, loaded, {});
    expect(r.calls.findIndex((c) => c.method === 'sceneSetup')).toBeLessThan(r.calls.findIndex((c) => c.method === 'enterFreeRoam'));
  }, 30_000);
});
