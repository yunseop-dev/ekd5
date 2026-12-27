// 과제 c: CHOICE(0x12)가 트리거/IF 조건 자리가 아니라 "본문의 독립 명령"으로 오는 경우(known defect).
// 실제 데이터에 58개 S 파일 대부분·R_03 등 아주 흔하다(戦前処理/戦中処理 분기 대부분이 이 형태) —
// 지금까지 execInstr(executor.ts case 0x12)이 이 opcode를 조건 전용으로만 보고 본문에서는 그냥 무시해
// state.choiceResult가 전혀 안 바뀌었다. cond.ts의 showChoiceAndStore를 양쪽(evalCond·execInstr)이
// 공유하도록 고쳐 본문 CHOICE도 실제로 선택지를 표시하고 결과를 저장하게 했다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!hasDataDir)('본문 독립 CHOICE(0x12) — 과제 c', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_24 戦前処理: 본문 CHOICE("행군을 계속한다."/"원정을 중단한다.") 선택에 따라 승리 조건(BATTLE_CONDITIONS)이 갈린다', async () => {
    const data = readFile('S_24.EEX');
    const offs = sections(data);
    const trig = section(data, offs[0]!, offs[1]!, true)[0]!;
    expect(trig.conds).toEqual([]); // 戦前処理는 무조건 트리거 — 선택 결과만으로 분기를 본다

    // 0번째 줄("행군을 계속한다.") 선택 → choiceResult 1 → CHOICE_IS(1) → 전군 돌격 → "원상을 쓰러뜨려라!"
    const attack = new GameState();
    const attackRenderer = new FakeRenderer({ choiceAnswers: [0] });
    await runSection([trig], { state: attack, renderer: attackRenderer });
    expect(attack.choiceResult).toBe(1);
    expect(attackRenderer.calls.some((c) => c.method === 'setBattleConditions' && String(c.args[0]).includes('원상을 퇴각시킨다'))).toBe(true);
    expect(attackRenderer.calls.some((c) => c.method === 'setBattleConditions' && String(c.args[0]).includes('곽가를 남동쪽으로'))).toBe(false);

    // 1번째 줄("원정을 중단한다.") 선택 → choiceResult 2 → CHOICE_IS(2) → 원정 중단, 곽가를 피신시키는
    // 쪽으로 승리 조건이 바뀐다(과제 지시 "choice 2 → 곽가 escape objective").
    const rescue = new GameState();
    const rescueRenderer = new FakeRenderer({ choiceAnswers: [1] });
    await runSection([trig], { state: rescue, renderer: rescueRenderer });
    expect(rescue.choiceResult).toBe(2);
    expect(rescueRenderer.calls.some((c) => c.method === 'setBattleConditions' && String(c.args[0]).includes('곽가를 남동쪽으로 도달시킨다'))).toBe(true);
    expect(rescueRenderer.calls.some((c) => c.method === 'setBattleConditions' && String(c.args[0]).includes('원상을 퇴각시킨다'))).toBe(false);

    // 과거 결함 재현 확인: 두 선택 모두 같은 트리거·같은 state(choiceResult 공유 없음)인데도 서로 다른
    // 결과가 나온다 — execInstr이 0x12를 계속 무시했다면 choiceResult가 항상 0으로 남아 두 IF(CHOICE_IS
    // 1/2) 모두 거짓이 되고, BATTLE_CONDITIONS(원상/곽가) 둘 다 setBattleConditions에 안 잡혔을 것이다.
  });

  it('showChoice가 실제로 불린다(renderer.calls) — 과거에는 execInstr이 0x12를 조건 전용으로 보고 무시해 호출 자체가 없었다', async () => {
    const data = readFile('S_24.EEX');
    const offs = sections(data);
    const trig = section(data, offs[0]!, offs[1]!, true)[0]!;
    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [0] });
    await runSection([trig], { state, renderer });
    const call = renderer.calls.find((c) => c.method === 'showChoice');
    expect(call).toBeDefined();
    expect(call!.args[0]).toEqual(['행군을 계속한다.', '원정을 중단한다.']);
  });
});
