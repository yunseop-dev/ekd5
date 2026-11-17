// R_58 "종결" 엔딩: 간웅도 >=85 / <85 에 따라 COND_VAR(0x37) IF가 다른 블록으로 들어가는지 검증.
// ekd5-analysis.md 3.8: "85 이상이면 황제 즉위 엔딩, 85 미만이면 능신 엔딩".
// 트리거2(flag645 off)는 역사 루트(S_45)를 거치지 않은 가상 루트가 도달하는 엔딩이다(§4.8.1 #18) — GAME_END(2).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { GameEndSignal, runFile, runSection } from '../../src/vm/executor.js';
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
    // 엔딩 트리거는 분기 대사 뒤 GAME_END(0x0f)로 끝난다(ekd5-rea-hashed-bubble 계획 2절 구현) —
    // 실행 스택을 곧바로 빠져나가는 신호라 여기서 받아 무시한다. 그 전까지 쌓인 대사는 이미 기록돼 있다.
    try {
      await runSection([target!], { state, renderer });
    } catch (err) {
      if (!(err instanceof GameEndSignal)) throw err;
    }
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

  it('flag645 off(가상 루트, S_45를 거치지 않음) → 트리거2가 적용돼 GAME_END(2)로 끝난다(간웅도는 더 이상 보지 않는다)', async () => {
    // §4.8.1 #17/#18: 645 on/off는 서로 배타적이라 섹션 안에서 트리거1·2 중 정확히 하나만 조건을 만족한다.
    const state = new GameState();
    state.flags[645] = false;
    state.kanyuudo = 90; // 간웅도가 높아도(가상 루트는 R_32 이후 간웅도를 전혀 바꾸지 않지만) 645 off면 무관하다
    const renderer = new FakeRenderer({});
    await expect(runFile(readR58(), { state, renderer }, 'R_58.EEX')).rejects.toMatchObject({ n: 2 });
  });

  it('flag645 on이면(역사 루트) 트리거2(off{645})는 발동하지 않는다 — 트리거1만 적용된다', async () => {
    const { renderer } = await runEndingTrigger(90);
    // 트리거2 본문(오장원 마왕 제갈량 대사)은 실행되지 않아야 한다.
    const joined = renderer.dialogTexts.join('\n');
    expect(joined).not.toContain('마왕은 쓰러뜨렸습니다');
  });
});
