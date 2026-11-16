import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../src/data/eex.js';
import { DATA_DIR, hasDataDir, hasGoldenDir, readGoldenJson, skipReason } from './helpers.js';

describe.skipIf(!hasDataDir || !hasGoldenDir)('eex', () => {
  if (!hasDataDir || !hasGoldenDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const golden = readGoldenJson<Record<string, unknown[][]>>('eex.json');
  const eexFiles = readdirSync(DATA_DIR).filter((n) => n.toUpperCase().endsWith('.EEX'));

  it('골든에 기록된 EEX 파일 수와 실제 파일 수가 같다', () => {
    expect(eexFiles.sort()).toEqual(Object.keys(golden).sort());
  });

  for (const name of Object.keys(golden).sort()) {
    const expectedSecs = golden[name]!;
    it(`${name}: 섹션 ${expectedSecs.length}개 모두 디코드 구조 일치`, () => {
      const bytes = readFileSync(join(DATA_DIR, name));
      const d = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const offs = sections(d);
      expect(offs.length).toBe(expectedSecs.length);
      for (let i = 0; i < offs.length; i++) {
        const end = i + 1 < offs.length ? offs[i + 1]! : d.length;
        const trigs = section(d, offs[i]!, end, true);
        expect(trigs).toEqual(expectedSecs[i]);
      }
    });
  }

  it('전체 469개 섹션이 골든에 있다', () => {
    const total = Object.values(golden).reduce((sum, secs) => sum + secs.length, 0);
    expect(total).toBe(469);
  });
});
