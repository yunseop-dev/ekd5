// 0x1f(이름 표 SCREEN_SHAKE, 핸들러 `0x416656` = 칸을 화면 가운데로)와 본문에 홀로 놓인 0x02 LABEL(핸들러 `0x4143ac` = 동작 없음).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord } from '../../src/battle/types.js';
import { type Instruction, section, sections } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function bodies(file: string): Instruction[][] {
  const d = new Uint8Array(readFileSync(`${DATA_DIR}/${file}`));
  const offs = sections(d);
  return offs.flatMap((o, i) => section(d, o, offs[i + 1] ?? d.length, true).map((t) => t.body));
}
const session = (): BattleSession =>
  BattleSession.create({
    records: Array.from({ length: 115 }, emptyDeployRecord),
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 57,
    grid: { w: 40, h: 40, terrain: new Uint8Array(1600) },
    persons: [],
    classes: [],
    moveTable: [],
  });
const run = async (body: Instruction[], state: GameState): Promise<FakeRenderer> => {
  const r = new FakeRenderer();
  await runSection([{ at: 0, label: '', conds: [], body }], { state, renderer: r });
  return r;
};

describe('0x1f', () => {
  it('화면을 그 칸으로 옮기기만 한다(소리·자체 대기 없음). 전투 밖이면 아무것도 안 한다', async () => {
    const state = new GameState();
    const op: Instruction = [0, 0x1f, [[4, 11], [4, 20]]];
    expect((await run([op], state)).calls).toEqual([]);
    state.battle = session();
    const r = await run([op], state);
    expect(r.calls.map((c) => [c.method, c.args])).toEqual([['battleScrollTo', [11, 20]]]);
    expect(r.unimplementedOps).toEqual([]);
  });

  it.skipIf(!hasDataDir)('S_57 「揺れる」 블록: x 11·13 을 네 번 오가고 사이마다 WAIT(5, 1 ×6, 5)', async () => {
    const all = bodies('S_57.EEX').flat();
    expect(all.filter((i) => i[1] === 0x1f)).toHaveLength(18);
    const at = all.findIndex((i) => i[1] === 0x1f && (i[2][0] as [number, number])[1] === 11);
    const state = new GameState();
    state.battle = session();
    const r = await run(all.slice(at, at + 16), state);
    const seq = r.calls.map((c) => (c.method === 'battleScrollTo' ? c.args[0] : c.method === 'wait' ? `w${c.args[0]}` : c.method));
    expect(seq).toEqual([11, 'w500', 13, 'w100', 11, 'w100', 13, 'w100', 11, 'w100', 13, 'w100', 11, 'w100', 13, 'w500']);
  });
});

describe.skipIf(!hasDataDir)('본문에 홀로 놓인 LABEL', () => {
  it('S_04·S_09·S_12·S_24·S_54 에 하나씩 있고, 아무 일도 하지 않으며 미구현 기록도 남기지 않는다', async () => {
    for (const n of ['04', '09', '12', '24', '54']) {
      const labels = bodies(`S_${n}.EEX`).flat().filter((i) => i[1] === 0x02);
      expect(labels, n).toHaveLength(1);
      const state = new GameState();
      const r = await run(labels, state);
      expect(r.calls).toEqual([]);
      expect(r.unimplementedOps).toEqual([]);
      expect(state.unimplemented.size).toBe(0);
    }
  });

  it('R_46~R_57·S_46~S_57 본문의 명령 종류마다 하나씩 돌려도 미구현 기록이 없다', async () => {
    const samples = new Map<number, { file: string; ins: Instruction }>();
    for (let n = 46; n <= 57; n++) for (const k of ['R', 'S']) for (const ins of bodies(`${k}_${n}.EEX`).flat()) if (!samples.has(ins[1])) samples.set(ins[1], { file: `${k}_${n}`, ins });
    expect(samples.size).toBeGreaterThan(50);
    // 흐름 제어(END·IF·ELSE)는 실행기가 앞 단계에서 풀고, 끝내기 신호(0x0d·0x0f)는 예외라 뺀다.
    for (const op of [0x00, 0x01, 0x03, 0x0d, 0x0f]) samples.delete(op);
    for (const [op, { file, ins }] of samples) {
      const state = new GameState();
      if (file.startsWith('S')) state.battle = session();
      const r = await run([ins], state).catch((e: unknown) => e);
      if (r instanceof FakeRenderer) expect(r.unimplementedOps, `0x${op.toString(16)} ${file}@${ins[0]}`).toEqual([]);
      else throw new Error(`0x${op.toString(16)} ${file}@${ins[0]}: ${String(r)}`);
    }
  });
});
