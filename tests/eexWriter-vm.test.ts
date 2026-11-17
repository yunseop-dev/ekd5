// M2 요구사항: R_00 의 대사 한 줄을 고쳐서 다시 EEX 바이트로 만들고, 그 바이트를 "원작 그대로의"
// 디코드/실행 경로(eex.ts + vm/executor.ts, eexWriter.ts 가 아니라)로 돌려도 고친 줄이 그대로
// 나오는지 확인한다 — 즉 에디터가 만든 파일이 플레이어(VM)에서 그대로 먹힌다는 뜻.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../src/data/eex.js';
import { collectStrings, decodeEexFile, encodeEexFile, setString } from '../src/data/eexWriter.js';
import { runSection } from '../src/vm/executor.js';
import { GameState } from '../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';
import { FakeRenderer } from './vm/fakeRenderer.js';

describe.skipIf(!hasDataDir)('eexWriter + VM 통합 — R_00 대사 한 줄 수정', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function readR00(): Uint8Array {
    const buf = readFileSync(`${DATA_DIR}/R_00.EEX`);
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  it('CHOICE 선택지 문구를 바꾸면 VM 실행 결과(showChoice 인자)에 바뀐 문구가 나온다', async () => {
    const original = readR00();
    const doc = decodeEexFile(original);
    const refs = collectStrings(doc);
    // CHOICE 인자는 "줄1\n줄2" 하나의 문자열이다(cond.ts case 0x12: text.split('\n')).
    const target = refs.find((r) => typeof r.atom.value === 'string' && r.atom.value.includes('그것도 내 바램이지.'));
    expect(target).toBeDefined();
    const newText = (target!.atom.value as string).replace('그것도 내 바램이지.', '이것은 수정된 대사다.');
    setString(target!.atom, newText);

    const patched = encodeEexFile(doc);
    // 수정한 바이트를 eexWriter 가 아니라 실제 플레이어가 쓰는 디코더/실행기로 돌린다.
    const offs = sections(patched);
    const trigs = section(patched, offs[0]!, offs.length > 1 ? offs[1]! : patched.length, true);
    const state = new GameState();
    const renderer = new FakeRenderer({ choiceAnswers: [0] });
    await runSection(trigs, { state, renderer });

    const call = renderer.calls.find((c) => c.method === 'showChoice');
    expect(call?.args[0]).toEqual(['이것은 수정된 대사다.', '좀 마음에 걸리는군.']);
    // 수정 안 한 섹션/다른 파일 내용에는 영향이 없어야 한다 — 전체 섹션 수가 그대로.
    expect(offs.length).toBe(sections(original).length);
  });

  it('수정 없이 decode->encode 하면 R_00.EEX 전체 바이트가 원본과 같다(회귀 확인)', () => {
    const original = readR00();
    const doc = decodeEexFile(original);
    const out = encodeEexFile(doc);
    expect(Buffer.from(out).equals(Buffer.from(original))).toBe(true);
  });
});
