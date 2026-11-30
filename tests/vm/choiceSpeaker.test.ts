// 사용자 보고 15(「칠성검」): CHOICE(0x12) 화자가 0xFFFF면 조조(personId 0)로 바뀌어야 한다 —
// 디스패처 `0x414189`가 `0x4141fc`~`0x41420d`에서 그렇게 바꾼 뒤 `0x43037f Choice_Show`를 부른다.
// TALK/Dialog_Show(`0x42fa65`)의 0xFFFF("화자 없음", 가운데 창·얼굴 없음)와는 다른 규칙이다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections, type Trigger } from '../../src/data/eex.js';
import { showChoiceAndStore } from '../../src/vm/cond.js';
import type { Instruction } from '../../src/data/eex.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

describe('showChoiceAndStore 화자 치환(0xFFFF → 조조)', () => {
  it('화자가 0xFFFF면 renderer.showChoice에 0(조조)으로 넘어간다', async () => {
    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [0] });
    const instr: Instruction = [0, 0x12, [[5, '떠맡는다.\n나에게는 무리다.'], [2, 0xffff]]];
    await showChoiceAndStore(instr, state, renderer);
    const call = renderer.calls.find((c) => c.method === 'showChoice');
    expect(call!.args).toEqual([['떠맡는다.', '나에게는 무리다.'], 0]);
  });

  it('화자가 명시돼 있으면(예: 하후돈) 그대로 넘어간다', async () => {
    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [0] });
    const instr: Instruction = [0, 0x12, [[5, '앞쪽 부대만으로 추격한다.\n전군으로 추격한다.'], [2, 1]]];
    await showChoiceAndStore(instr, state, renderer);
    const call = renderer.calls.find((c) => c.method === 'showChoice');
    expect(call!.args[1]).toBe(1);
  });
});

describe.skipIf(!hasDataDir)('실제 R_01.EEX 「칠성검」 선택(사용자 보고 15)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('EEX상 화자는 (2, 65535)이지만 showChoice에는 조조(0)로 넘어간다', async () => {
    const buf = readFileSync(`${DATA_DIR}/R_01.EEX`);
    const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const offs = sections(d);
    const triggers: Trigger[] = offs.flatMap((off, i) => section(d, off, i + 1 < offs.length ? offs[i + 1]! : d.length, true));
    const trigger = triggers.find((t) => t.label === '칠성검');
    expect(trigger).toBeDefined();
    // CHOICE는 본문 중간의 중첩 IF 조건(['cond', Instruction])으로 들어 있다(본문 IF 헤더) —
    // evalCond가 이 내장 Instruction을 평가할 때 showChoiceAndStore를 부른다.
    const found: Instruction[] = [];
    for (const instr of trigger!.body) {
      for (const a of instr[2]) {
        if (Array.isArray(a) && a[0] === 'cond' && (a[1] as Instruction)[1] === 0x12) found.push(a[1] as Instruction);
      }
    }
    const choiceInstr = found.find((instr) => String((instr[2][0] as [number, string])[1]).includes('떠맡는다'));
    expect(choiceInstr).toBeDefined();
    const rawSpeaker = (choiceInstr![2][1] as [number, number])[1];
    expect(rawSpeaker).toBe(0xffff);
    expect((choiceInstr![2][0] as [number, string])[1]).toBe('떠맡는다.\n나에게는 무리다.');

    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [0] });
    await showChoiceAndStore(choiceInstr!, state, renderer);
    const call = renderer.calls.find((c) => c.method === 'showChoice');
    expect(call!.args).toEqual([['떠맡는다.', '나에게는 무리다.'], 0]);
  });
});
