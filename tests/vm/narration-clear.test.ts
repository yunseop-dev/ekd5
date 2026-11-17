// NARRATION(0x2c) 하단 띠가 언제 사라지는지 검증한다. ekd5-scene-notes.md 3.3.1:
// 원본은 띠를 화면에 직접 그리고, SCENE_SETUP(0x27)이 장면 모드 루프를 다시 들어가며 화면을 새로 그릴 때 사라진다.
// 스크립트에서 NARRATION 다음에는 언제나 FADE_OUT → SCENE_SETUP(또는 END)이 오므로 TALK와 겹치는 일이 없다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { applyNarration, narrationVisibleText } from '../../src/scene/narration.js';
import { runFile, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function readEex(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** 호출 기록을 따라가며, 띠가 남아 있는 동안 열린 대사창을 모은다. */
function dialogsOverNarration(calls: FakeRenderer['calls']): unknown[][] {
  let visible = false;
  const hits: unknown[][] = [];
  for (const c of calls) {
    if (c.method === 'narrationBand') visible = true;
    else if (c.method === 'clearNarration') visible = false;
    else if (visible && (c.method === 'showDialog' || c.method === 'showCenterDialog' || c.method === 'showChoice')) hits.push(c.args);
  }
  return hits;
}

describe.skipIf(!hasDataDir)('NARRATION 띠 지우기', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  async function runR01Section3() {
    const d = readEex('R_01.EEX');
    const offs = sections(d);
    const trigs = section(d, offs[3]!, offs[4]!, true);
    const renderer = new FakeRenderer();
    await runSection(trigs, { state: new GameState(), renderer });
    return renderer;
  }

  it('R_01 거병: 마지막 내레이션 뒤 SCENE_SETUP에서 띠가 지워지고 나서 하후돈 "맹덕!"이 나온다', async () => {
    const r = await runR01Section3();
    const m = r.calls;
    const talk = m.findIndex((c) => c.method === 'showDialog' && c.args[2] === '맹덕!');
    expect(talk).toBeGreaterThan(0);
    const lastNarr = m.slice(0, talk).map((c) => c.method).lastIndexOf('narrationBand');
    expect(m[lastNarr]!.args[0]).toBe('쟁쟁한 군웅들이었다.');
    const between = m.slice(lastNarr + 1, talk).map((c) => c.method);
    const clearAt = between.indexOf('clearNarration');
    expect(clearAt).toBeGreaterThanOrEqual(0);
    // 원본 순서: FADE_OUT → SCENE_SETUP(여기서 지움) → … → TALK
    expect(between.indexOf('fadeOut')).toBeLessThan(clearAt);
    expect(between[clearAt + 1]).toBe('sceneSetup');
    expect(dialogsOverNarration(m)).toEqual([]);
  });

  it('R_01 거병: 이어쓰기·줄바꿈 규칙으로 마지막 띠는 두 줄', async () => {
    const r = await runR01Section3();
    let lines = [''];
    for (const c of r.calls) {
      if (c.method === 'narrationBand') {
        const [text, cont, nl] = c.args as [string, boolean, boolean];
        lines = applyNarration(lines, text, cont, nl);
      }
    }
    expect(narrationVisibleText(lines)).toBe(
      '이 격문에 응한 자는 발해태수 원소, 북평태수 공손찬, 서주자사 도겸, \n장사태수 손견, 남양태수 원술 등 쟁쟁한 군웅들이었다.',
    );
  });

  it.each(['R_01.EEX', 'R_26.EEX'])('%s 전체: 띠가 남은 채로 대사창이 열리지 않고, 파일 끝에서 띠가 지워진다', async (name) => {
    const renderer = new FakeRenderer();
    await runFile(readEex(name), { state: new GameState(), renderer }, name);
    expect(renderer.calls.some((c) => c.method === 'narrationBand')).toBe(true);
    expect(dialogsOverNarration(renderer.calls)).toEqual([]);
    expect(renderer.calls.at(-1)!.method).toBe('clearNarration');
  });
});

describe('NARRATION 줄 계산(원본 0x43498f)', () => {
  it('이어쓰기 = 0이면 줄바꿈 인자와 관계없이 첫 줄부터', () => {
    expect(applyNarration(['가', '나'], '다', false, true)).toEqual(['다']);
  });
  it('줄바꿈으로 4번째 줄(y ≥ 440)이 되면 띠를 비우고 첫 줄부터', () => {
    expect(applyNarration(['가', '나', '다'], '라', true, true)).toEqual(['라']);
    expect(applyNarration(['가', '나'], '다', true, true)).toEqual(['가', '나', '다']);
  });
  it('본문 끝의 \\n은 보이는 3줄을 밀어내지 않는다(R_06 "복양을 탈취했다.\\n")', () => {
    const lines = applyNarration(['가', '나'], '다\\n', true, true);
    expect(narrationVisibleText(lines)).toBe('가\n나\n다');
  });
});
