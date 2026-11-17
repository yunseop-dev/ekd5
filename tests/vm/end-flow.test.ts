// vmfix: ekd5-scene-notes.md §10 "END·GAME_OVER·플래그 범위"가 요구하는 분기들을 단위로 확인한다.
// 각 테스트는 노트가 적은 실제 분기 하나씩을 겨냥한다 — 어떤 조건이 발동했는지는 reachable-scenarios
// 테스트(항상 승리 기본 진행)와 다르게, 여기서는 플래그/선택지/간웅도를 직접 만들어 양쪽 분기를 모두 본다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import type { Trigger } from '../../src/data/eex.js';
import { runFile, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!hasDataDir)('SET_NEXT_SCENARIO/RETURN_TO_GAME/PREBATTLE_44 — vmfix', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('R_03 "그만둔다"(CHOICE_IS 2) 선택지에서만 SET_NEXT_SCENARIO(7)이 발동한다 — CHOICE 안(깊이2)이라 그 자리에서 파일이 끝난다(gameLoop+1=8=R_04, S_03 생략)', async () => {
    const data = readFile('R_03.EEX');
    const offs = sections(data);
    const trig = section(data, offs[2]!, offs[3]!, true)[0]!;

    const quit = new GameState();
    await runSection([trig], { state: quit, renderer: new FakeRenderer({ choiceAnswers: [1] }) }).catch(() => {});
    expect(quit.nextScenarioSet).toBe(true);
    expect(quit.scenarioN).toBe(7); // gameLoop을 거치면 +1=8 → R_04.EEX

    const chase = new GameState();
    await runSection([trig], { state: chase, renderer: new FakeRenderer({ choiceAnswers: [0] }) }).catch(() => {});
    expect(chase.nextScenarioSet).toBe(false); // "쫓는다" 쪽은 SET_NEXT_SCENARIO가 없다 — 자연 진행(S_03)
  });

  it('R_32 섹션0(트리거 2개): 간웅도<16이면 SET_NEXT_SCENARIO(91)이 발동한다 — 트리거가 2개라 깊이 0이어도 파일이 즉시 끝난다(+1=92=R_46)', async () => {
    const low = new GameState();
    low.kanyuudo = 10;
    await runFile(readFile('R_32.EEX'), { state: low, renderer: new FakeRenderer() }, 'R_32.EEX');
    expect(low.nextScenarioSet).toBe(true);
    expect(low.scenarioN).toBe(91); // +1=92 → R_46.EEX

    const high = new GameState();
    high.kanyuudo = 50;
    await runFile(readFile('R_32.EEX'), { state: high, renderer: new FakeRenderer() }, 'R_32.EEX');
    expect(high.nextScenarioSet).toBe(false); // 간웅도 ≥16이면 다른(간웅도 무관) 트리거가 선택돼 "한중 공략" 장면이 이어진다
  });

  it('R_36 섹션0: 735(패배성 종료)가 꺼져 있으면 SET_NEXT_SCENARIO(75)가 발동한다(+1=76=R_38, S_36/R_37/S_37 생략) — 735가 켜져 있으면(835 무관) 그대로 한수 전투로 이어진다', async () => {
    const off = new GameState(); // 735=835=false
    await runFile(readFile('R_36.EEX'), { state: off, renderer: new FakeRenderer() }, 'R_36.EEX');
    expect(off.nextScenarioSet).toBe(true);
    expect(off.scenarioN).toBe(75); // +1=76 → R_38.EEX

    const on = new GameState();
    on.flags[735] = true;
    await runFile(readFile('R_36.EEX'), { state: on, renderer: new FakeRenderer() }, 'R_36.EEX');
    expect(on.nextScenarioSet).toBe(false); // 735&!835 → "그대로"(한수 전투로 이어진다, S_36 생략 없음)
  });

  it('S_45 섹션2 戦後処理: flag0이 켜져 있으면(승리 본문들이 켠다) SET_NEXT_SCENARIO(115)가 발동한다 — IF(깊이1) 안이라 그 자리에서 끝난다(+1=116=R_58)', async () => {
    const data = readFile('S_45.EEX');
    const offs = sections(data);
    const trig = section(data, offs[2]!, data.length, true)[0]!;

    const on = new GameState();
    on.flags[0] = true;
    await runSection([trig], { state: on, renderer: new FakeRenderer() }).catch(() => {});
    expect(on.nextScenarioSet).toBe(true);
    expect(on.scenarioN).toBe(115); // +1=116 → R_58.EEX(종결)

    const off = new GameState();
    off.flags[0] = false;
    await runSection([trig], { state: off, renderer: new FakeRenderer() }).catch(() => {});
    expect(off.nextScenarioSet).toBe(false); // flag0이 꺼져 있으면 IF에 들어가지 않는다 — 자연 진행
  });

  it('R_27 섹션5 "적벽 전쟁 A": flag724(곽가 생존)이 꺼져 있으면 SET_NEXT_SCENARIO(55)가 발동한다(+1=56=R_28, S_27 생략) — 켜져 있으면 그대로 이어진다(S_27)', async () => {
    const data = readFile('R_27.EEX');
    const offs = sections(data);
    const trig = section(data, offs[5]!, offs[6]!, true)[0]!;

    const off = new GameState();
    await runSection([trig], { state: off, renderer: new FakeRenderer() }).catch(() => {});
    expect(off.nextScenarioSet).toBe(true);
    expect(off.scenarioN).toBe(55); // +1=56 → R_28.EEX

    const on = new GameState();
    on.flags[724] = true;
    await runSection([trig], { state: on, renderer: new FakeRenderer() }).catch(() => {});
    expect(on.nextScenarioSet).toBe(false); // 724 on → 자연 진행(S_27, 곽가 생존판)
  });

  it('S_27/S_28 섹션2 戦後処理: flag727/728(전멸승) on이면 SET_NEXT_SCENARIO(59)(+1=60=R_30, 탈출전 S_29 생략) — off면 SET_NEXT_SCENARIO(57)(+1=58=R_29, 그대로 S_29로 이어짐)', async () => {
    for (const [name, flagNo] of [
      ['S_27.EEX', 727],
      ['S_28.EEX', 728],
    ] as const) {
      const data = readFile(name);
      const offs = sections(data);
      const trig = section(data, offs[2]!, data.length, true)[0]!;

      const on = new GameState();
      on.flags[flagNo] = true;
      await runSection([trig], { state: on, renderer: new FakeRenderer() }).catch(() => {});
      expect(on.nextScenarioSet).toBe(true);
      expect(on.scenarioN).toBe(59); // +1=60 → R_30.EEX

      const off = new GameState();
      await runSection([trig], { state: off, renderer: new FakeRenderer() }).catch(() => {});
      expect(off.nextScenarioSet).toBe(true);
      expect(off.scenarioN).toBe(57); // +1=58 → R_29.EEX(→ S_29 화용도로 이어짐)
    }
  });

  it('RETURN_TO_GAME이 IF 블록 안에서 실행되면 그 블록을 닫는 END에서 섹션이 넘어가고 바깥 본문의 나머지는 실행되지 않는다(S_10 @0x254a, FLAG_SET(31,1)이 실행되면 안 됨)', async () => {
    // S_10 section1 trigger3: 자기 조건(COND_UNIT_IN_AREA)이 evalCond 미구현이라 항상 거짓이므로
    // conds를 비워 본문만 직접 실행한다(선택 자체가 아니라 본문의 제어 흐름을 검증하는 테스트).
    const data = readFile('S_10.EEX');
    const offs = sections(data);
    const trigs = section(data, offs[1]!, offs[2]!, true);
    const trig3 = trigs[3]!;
    const synthetic: Trigger = { ...trig3, conds: [] };

    // flag53 ON → 첫 IF(깊이1) 진입: FLAG_SET(0,1)(100,1)(610,1) → RETURN_TO_GAME@9546(0x254a) →
    // 탈출 — 그 뒤에 있는 두 번째 IF(flag53 off 분기)와 맨 끝 FLAG_SET(31,1)@10866은 실행되지 않아야 한다.
    const state = new GameState();
    state.flags[53] = true;
    await runSection([synthetic], { state, renderer: new FakeRenderer() });
    expect(state.flags[0]).toBe(true);
    expect(state.flags[100]).toBe(true);
    expect(state.flags[610]).toBe(true);
    expect(state.gameMode).toBe(0); // RETURN_TO_GAME(0x0d) 실행됨
    expect(state.flags[31]).toBe(false); // 바깥 본문의 나머지(맨 끝 FLAG_SET(31,1))는 버려진다

    // flag53 OFF → 두 번째 IF(깊이1) 진입 → CHOICE(본문의 독립 명령, IF 조건이 아님) → CHOICE_IS(1)
    // (깊이2) → RETURN_TO_GAME@10378 → 역시 같은 트리거 본문의 맨 끝 FLAG_SET(31,1)@10866은 실행되지
    // 않아야 한다. 과제 c로 execInstr의 0x12(CHOICE as statement)가 showChoiceAndStore를 실제로 불러
    // choiceResult를 세우게 됐으므로, choiceAnswers[0]=0(1번째 줄 선택 → choiceResult=1)만 주면 된다
    // (이전에는 이 결함 때문에 state2.choiceResult를 테스트가 직접 세팅해야 했다).
    const state2 = new GameState();
    state2.flags[53] = false;
    await runSection([synthetic], { state: state2, renderer: new FakeRenderer({ choiceAnswers: [0] }) });
    expect(state2.choiceResult).toBe(1); // CHOICE가 실제로 실행되어 결과를 세웠다
    expect(state2.flags[101]).toBe(true); // CHOICE_IS(1) 분기의 FLAG_SET
    expect(state2.flags[31]).toBe(false);
  });

  it('PREBATTLE_44(0x44)는 FLAG_CLEAR_ALL(0x0a)과 같은 범위(0~255)만 지운다 — 256 이상 스토리 플래그는 남는다', async () => {
    const state = new GameState();
    state.flags[10] = true;
    state.flags[255] = true;
    state.flags[706] = true;
    const trig: Trigger = { at: 0, label: null, conds: [], body: [[0, 0x44, []]] };
    await runSection([trig], { state, renderer: new FakeRenderer() });
    expect(state.flags[10]).toBe(false);
    expect(state.flags[255]).toBe(false);
    expect(state.flags[706]).toBe(true);
  });
});
