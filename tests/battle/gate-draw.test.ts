// 성문·얼음벽 그림(GATE.E5): 놓기 `0x458120`·치우기 `0x4587a1`·불러오기 재생 `0x458dc6`, 0x58 의 소리·대기.
import { describe, expect, it } from 'vitest';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord } from '../../src/battle/types.js';
import { TILE_BYTES, TILE_PX } from '../../src/data/battleMap.js';
import type { Arg } from '../../src/data/eex.js';
import { gateImage } from '../../src/scene/gateView.js';
import { execBattleMiscOp } from '../../src/vm/battleMiscOps.js';
import { captureBattle, restoreBattleSession } from '../../src/vm/battleSnapshot.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function setup() {
  const grid = { w: 20, h: 20, terrain: new Uint8Array(400).fill(3) };
  const s = BattleSession.create({
    records: Array.from({ length: 115 }, emptyDeployRecord),
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 31,
    grid,
    persons: [],
    classes: [],
    moveTable: [],
  });
  const state = new GameState();
  state.battle = s;
  state.battleGrids = Array.from({ length: 58 }, () => ({ w: 20, h: 20, terrain: new Uint8Array(400).fill(3) }));
  const r = new FakeRenderer();
  const op = (kind: number, action: number, terrain: number, x: number, y: number, quiet = 0) =>
    execBattleMiscOp(0x58, [kind, action, terrain, x, y, 0, quiet].map((v) => [4, v] as unknown as Arg), state, r);
  const fx = () => r.calls.splice(0).map((c) => [c.method, c.args[0]]);
  return { s, state, op, fx };
}

describe('GATE.E5 그림', () => {
  it('S_31 얼음벽(종류 27, 성벽 15): 닫힌 그림 46 을 올리고 성벽 소리 15 를 낸다', async () => {
    const { s, op, fx } = setup();
    await op(27, 0, 15, 5, 0);
    expect(s.gateDraws).toEqual([{ x: 5, y: 0, image: 46 }]);
    expect(s.terrainAt(5, 0)).toBe(15);
    expect(fx()).toEqual([['playSe', 15]]);
  });

  it('불·배(종류 0~3)는 GATE 그림이 아니다', async () => {
    const { s, op } = setup();
    await op(0, 0, 26, 5, 5);
    expect(s.gateDraws).toEqual([]);
  });

  it('두 칸 성문: 소리는 첫 칸에서, 여운은 마지막 칸 뒤. 열면 열린 그림이 맨 위에 남는다', async () => {
    const { s, op, fx } = setup();
    await op(4, 0, 17, 8, 2);
    expect(fx()).toEqual([['playSe', 18], ['wait', 1500]]);
    await op(5, 0, 17, 9, 2);
    expect(fx()).toEqual([['wait', 2500]]);
    await op(4, 1, 16, 8, 2);
    expect(fx()).toEqual([['playSe', 18], ['wait', 1500]]);
    await op(5, 1, 16, 9, 2);
    expect(fx()).toEqual([['wait', 2500]]);
    expect(s.gateDraws).toEqual([{ x: 8, y: 2, image: 1 }, { x: 9, y: 2, image: 3 }]);
  });

  it('조용히 놓으면 소리·대기가 없고, 종류가 다른 치우기는 아무것도 하지 않는다', async () => {
    const { s, op, fx } = setup();
    await op(4, 0, 17, 8, 2, 1);
    await op(5, 1, 16, 8, 2);
    expect(fx()).toEqual([]);
    expect(s.mapObjectAt(8, 2)?.kind).toBe(4);
  });

  it('저장·불러오기 뒤에는 남아 있는 것만 닫힌 그림으로 다시 그린다', async () => {
    const { s, state, op } = setup();
    await op(27, 0, 15, 5, 0);
    await op(4, 0, 17, 8, 2);
    await op(4, 1, 16, 8, 2);
    const snap = JSON.parse(JSON.stringify(captureBattle(s, 63, null)));
    const back = restoreBattleSession(snap, state);
    expect(back.gateDraws).toEqual([{ x: 5, y: 0, image: 46 }]);
    expect(back.terrainAt(5, 0)).toBe(15);
  });

  it('3×3 칸 중 맵 안쪽만 그린다(행 우선 48×48 타일)', () => {
    const entry = new Uint8Array(TILE_BYTES * 9);
    for (let i = 0; i < 9; i++) entry.fill(i + 1, i * TILE_BYTES, (i + 1) * TILE_BYTES);
    const mid = gateImage(entry, { x: 5, y: 5, image: 0 }, 20, 20)!;
    expect([mid.x, mid.y, mid.w, mid.h]).toEqual([4, 4, 3, 3]);
    expect([mid.pixels[0], mid.pixels[TILE_PX], mid.pixels.at(-1)]).toEqual([1, 2, 9]);
    const top = gateImage(entry, { x: 0, y: 0, image: 0 }, 20, 20)!;
    expect([top.x, top.y, top.w, top.h]).toEqual([0, 0, 2, 2]);
    expect([top.pixels[0], top.pixels.at(-1)]).toEqual([5, 9]);
  });
});
