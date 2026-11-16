import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { load } from '../src/data/ls12.js';
import { DATA_DIR, hasDataDir, hasGoldenDir, readGoldenJson, skipReason } from './helpers.js';

function sha1(bytes: Uint8Array): string {
  return createHash('sha1').update(bytes).digest('hex');
}

describe.skipIf(!hasDataDir || !hasGoldenDir)('ls12', () => {
  if (!hasDataDir || !hasGoldenDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const golden = readGoldenJson<Record<string, string[]>>('ls12.json');
  const ls12Files = readdirSync(DATA_DIR).filter((name) => {
    const buf = readFileSync(join(DATA_DIR, name)).subarray(0, 4);
    return buf.length === 4 && buf[0] === 0x4c && buf[1] === 0x73 && buf[2] === 0x31 && buf[3] === 0x32;
  });

  it('골든에 기록된 Ls12 파일 수와 실제 파일 수가 같다', () => {
    expect(ls12Files.sort()).toEqual(Object.keys(golden).sort());
  });

  for (const name of Object.keys(golden).sort()) {
    it(`${name}: 모든 엔트리 SHA-1 일치`, () => {
      const bytes = readFileSync(join(DATA_DIR, name));
      const parts = load(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
      const hashes = parts.map(sha1);
      expect(hashes).toEqual(golden[name]);
    });
  }
});
