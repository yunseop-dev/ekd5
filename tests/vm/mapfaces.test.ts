// 중국 전도 얼굴(0x29 MAP_FACE_SHOW/0x2a MOVE/0x2b HIDE, ekd5-scene-notes.md 9.5). R_01.EEX 섹션0
// (ムービー・呂布登場)의 실제 호출 순서로 검증한다: 147 표시 → 146 표시 → 0 표시 → 0 이동 → 147 숨김 → 146 숨김.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

describe.skipIf(!hasDataDir)('R_01 서두(섹션0) 중국 전도 얼굴', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('표시(147→146→0) → 이동(0) → 숨김(147→146) 순서로 호출된다', async () => {
    const buf = readFileSync(`${DATA_DIR}/R_01.EEX`);
    const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const offs = sections(d);
    const trigs = section(d, offs[0]!, offs[1]!, true);
    const state = new GameState();
    const renderer = new FakeRenderer();
    await runSection(trigs, { state, renderer });
    const faceCalls = renderer.calls
      .filter((c) => c.method === 'mapFaceShow' || c.method === 'mapFaceMove' || c.method === 'mapFaceHide')
      .map((c) => [c.method, c.args[0]]);
    expect(faceCalls).toEqual([
      ['mapFaceShow', 147],
      ['mapFaceShow', 146],
      ['mapFaceShow', 0],
      ['mapFaceMove', 0],
      ['mapFaceHide', 147],
      ['mapFaceHide', 146],
    ]);
  });

  it('표시 좌표는 EEX 인자 그대로 renderer로 전달된다(147: 320,180)', async () => {
    const buf = readFileSync(`${DATA_DIR}/R_01.EEX`);
    const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const offs = sections(d);
    const trigs = section(d, offs[0]!, offs[1]!, true);
    const state = new GameState();
    const renderer = new FakeRenderer();
    await runSection(trigs, { state, renderer });
    const show147 = renderer.calls.find((c) => c.method === 'mapFaceShow' && c.args[0] === 147);
    expect(show147?.args).toEqual([147, 320, 180]);
  });
});
