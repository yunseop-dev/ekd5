// R_00 첫 섹션: CHOICE 선택에 따라 간웅도가 50 -> 60 / 50 -> 40 로 갈라지는지 검증.
// ekd5-scene-notes.md 0절 + ekd5-analysis.md 3.8.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

describe.skipIf(!hasDataDir)('R_00 간웅도 분기', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function readR00(): Uint8Array {
    const buf = readFileSync(`${DATA_DIR}/R_00.EEX`);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  async function runFirstSectionWithChoice(choiceIndex: number) {
    const d = readR00();
    const offs = sections(d);
    const trigs = section(d, offs[0]!, offs.length > 1 ? offs[1]! : d.length, true);
    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [choiceIndex] });
    await runSection(trigs, { state, renderer });
    return { state, renderer };
  }

  it('선택지 1("그것도 내 바램이지.") 선택 시 간웅도 50 -> 60', async () => {
    const { state } = await runFirstSectionWithChoice(0);
    expect(state.kanyuudo).toBe(60);
  });

  it('선택지 2("좀 마음에 걸리는군.") 선택 시 간웅도 50 -> 40', async () => {
    const { state } = await runFirstSectionWithChoice(1);
    expect(state.kanyuudo).toBe(40);
  });

  it('CHOICE 창에 두 줄이 전달된다', async () => {
    const { renderer } = await runFirstSectionWithChoice(0);
    const call = renderer.calls.find((c) => c.method === 'showChoice');
    expect(call?.args[0]).toEqual(['그것도 내 바램이지.', '좀 마음에 걸리는군.']);
  });
});
