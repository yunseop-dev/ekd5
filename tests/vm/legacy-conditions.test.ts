// 0x1a 의 짧은 글을 담던 옛 전투 저장에서 0x19 의 승리·패배 조건 글을 되찾는다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { legacyConditionsText } from '../../src/vm/executor.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const read = (n: string) => new Uint8Array(readFileSync(`${DATA_DIR}/${n}`));

describe.skipIf(!hasDataDir)('legacyConditionsText', () => {
  it('S_00 은 0x19 가 한 가지라 짝이 없어도 찾는다', () => {
    expect(legacyConditionsText(read('S_00.EEX'), '장보와 장량을 쓰러뜨려라!')).toContain('20턴을 넘긴다.');
  });
  it('조건이 바뀌는 전투(S_32)는 담긴 짧은 글로 고르고, 모르면 비워 둔다', () => {
    const d = read('S_32.EEX');
    expect(legacyConditionsText(d, undefined)).toBeUndefined();
    expect(legacyConditionsText(d, '장노를 포박하라!')).not.toContain('인접');
    expect(legacyConditionsText(d, '장노를 설득시켜라!')).toContain('조조와 장노를 인접시킨다.');
  });
});
