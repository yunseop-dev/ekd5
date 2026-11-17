// R_58 "종결" 엔딩: 간웅도 >=85 / <85 에 따라 COND_VAR(0x37) IF가 다른 블록으로 들어가는지 검증.
// ekd5-analysis.md 3.8: "85 이상이면 황제 즉위 엔딩, 85 미만이면 능신 엔딩".
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

describe.skipIf(!hasDataDir)('R_58 엔딩 분기(간웅도)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function readR58(): Uint8Array {
    const buf = readFileSync(`${DATA_DIR}/R_58.EEX`);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  /** 섹션 1의 첫 "종결" 트리거(플래그 645 ON 조건)만 골라 실행한다. */
  async function runEndingTrigger(kanyuudo: number) {
    const d = readR58();
    const offs = sections(d);
    expect(offs.length).toBeGreaterThanOrEqual(2);
    const end = offs.length > 2 ? offs[2]! : d.length;
    const trigs = section(d, offs[1]!, end, true);
    const target = trigs.find((t) => t.label === '종결');
    expect(target).toBeDefined();
    const state = new GameState();
    state.kanyuudo = kanyuudo;
    state.flags[645] = true; // 이 트리거의 조건(TEST_FLAGS 645 ON)
    const renderer = new FakeRenderer({});
    await runSection([target!], { state, renderer });
    return { state, renderer };
  }

  it('간웅도 90(>=85) → 황제 즉위를 받아들이는 대사로 들어간다', async () => {
    const { renderer } = await runEndingTrigger(90);
    const joined = renderer.dialogTexts.join('\n');
    expect(joined).toContain('……알겠습니다.');
    expect(joined).toContain('이것으로 잘 됐소.');
    expect(joined).not.toContain('그것은 사양하겠습니다.');
  });

  it('간웅도 50(<85) → 제위를 사양하는 대사로 들어간다', async () => {
    const { renderer } = await runEndingTrigger(50);
    const joined = renderer.dialogTexts.join('\n');
    expect(joined).toContain('그것은 사양하겠습니다.');
    expect(joined).not.toContain('……알겠습니다.');
  });

  it('경계값 85(>=85) → 즉위 분기로 들어간다', async () => {
    const { renderer } = await runEndingTrigger(85);
    const joined = renderer.dialogTexts.join('\n');
    expect(joined).toContain('……알겠습니다.');
  });
});
