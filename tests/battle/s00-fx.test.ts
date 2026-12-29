// S_00(영천 전투) 연출: 유관장 불 지르기(MAP_OBJECT 27칸) → 주작 소환(MCALL05) → 적 전원 혼란(0x4d 상태 8) → 대사 중 돌아보기(0x4f)·
// 허둥지둥(0x50 연출 8) 이 모델과 연출 호출로 재현되는지(헤드리스, 실제 데이터). 2턴째 아군 페이즈 시작 때 상태를 본다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { Ailment, Faction, TERRAIN_FIRE, UnitStatus } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason, originalTutorialText } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

const FIRE_CELLS = [
  // 張飛火付け
  [13, 5],
  // 関羽火付け
  [6, 4], [7, 5],
  // 発火(주작 뒤)
  [14, 4], [14, 5], [15, 5], [15, 6], [15, 7], [13, 6], [14, 6], [14, 7], [14, 8], [12, 6], [12, 7], [13, 7], [13, 8], [13, 9],
  [6, 5], [6, 6], [5, 6], [5, 7], [5, 8], [7, 6], [7, 7], [6, 7], [6, 8], [6, 9],
];

describe.skipIf(!hasDataDir)('S_00 전투 연출(헤드리스)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('2턴: 불 27칸·주작·적 전원 혼란·돌아보기/허둥지둥, 미구현 로그 없음', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    let checked = false;
    let snapshot: {
      fire: number[][];
      fireTerrain: boolean;
      enemies: { id: number; confused: boolean }[];
      allies: number[];
      dirs: Record<number, number>;
    } | null = null;
    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        if (session.turn === 1 && !checked) {
          checked = true;
          const onMap = session.units.filter((u) => u.status === UnitStatus.OnMap);
          snapshot = {
            fire: session.mapObjects.map((o) => [o.x, o.y]),
            fireTerrain: session.mapObjects.every((o) => session.terrainAt(o.x, o.y) === TERRAIN_FIRE && o.kind === 0),
            enemies: onMap.filter((u) => u.faction === Faction.Enemy || u.faction === Faction.Third).map((u) => ({ id: u.personId, confused: (u.ailments & Ailment.Confusion) !== 0 })),
            allies: onMap.filter((u) => u.faction === Faction.Player || u.faction === Faction.Ally).map((u) => u.ailments),
            dirs: Object.fromEntries([146, 147, 33, 3].map((id) => [id, session.unitOfPerson(id)!.dir])),
          };
          for (const id of [146, 147]) session.unitOfPerson(id)!.hp = 0;
          await controls.unitActionDone();
        }
      },
    });
    await runGameLoop(new StopAtR01(), renderer, state, {});
    expect(checked).toBe(true);
    const snap = snapshot!;
    expect(snap.fire).toEqual(FIRE_CELLS);
    expect(snap.fireTerrain).toBe(true);
    expect(snap.enemies.length).toBeGreaterThan(5);
    expect(snap.enemies.every((e) => e.confused)).toBe(true); // 黄巾賊混乱: (0,0)-(19,19) 진영 5 상태 8
    expect(snap.allies.every((a) => a === 0)).toBe(true);
    // 黄巾賊混乱: 장보는 관우를 본 뒤 아래(2)로, 장량은 (10,11)→관우(8,5) = 위(0). 劉備会話: 관우·장비 아래(2).
    expect(snap.dirs).toEqual({ 146: 2, 147: 0, 33: 2, 3: 2 });

    const calls = renderer.calls;
    const effects = calls.filter((c) => c.method === 'battleEffect');
    expect(effects.length).toBe(snap.enemies.length); // 적마다 MEFF 48
    expect(effects.every((c) => c.args[0] === 48)).toBe(true);
    const iLoad = calls.findIndex((c) => c.method === 'battleSummonLoad');
    const iPlay = calls.findIndex((c) => c.method === 'battleSummonPlay');
    expect(calls[iLoad]!.args).toEqual([5]);
    expect(calls[iPlay]!.args).toEqual([10, 8]);
    expect(iLoad).toBeLessThan(iPlay);
    // 불 지를 때 효과음 SE19 가 칸마다(27번), 돌아볼 때 SE06.
    expect(calls.filter((c) => c.method === 'playSe' && c.args[0] === 19).length).toBe(27);
    expect(calls.filter((c) => c.method === 'playSe' && c.args[0] === 6).length).toBeGreaterThan(10);
    // 黄巾賊混乱의 황건적11 "부, 불이다!" = 연출 8(두리번), 장비 불 지르기 = 연출 6(휘두름).
    // 허자장 튜토리얼(0x10)의 몸짓(UNIT_ANIM)은 세지 않는다 — 튜토리얼 첫 대사 앞까지만.
    const iTutorial = calls.findIndex((c) => c.method === 'showDialog' && c.args[2] === originalTutorialText()(0x496cf0));
    const anims = calls.slice(0, iTutorial).filter((c) => c.method === 'battleUnitAnim').map((c) => c.args[1]);
    expect(anims).toContain(8);
    expect(anims).toContain(6);
    expect(anims.length).toBe(25);
    const fxOps = [0x21, 0x31, 0x4d, 0x4f, 0x50, 0x5c, 0x6b];
    expect(renderer.unimplementedOps.filter((u) => fxOps.includes(u.op))).toEqual([]);
  });
});
