import { describe, expect, it } from 'vitest';
import { NodeGameFiles } from '../src/data/fs.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';

describe.skipIf(!hasDataDir)('NodeGameFiles', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('대소문자를 가리지 않고 파일을 찾는다', async () => {
    const gf = new NodeGameFiles(DATA_DIR);
    const upper = await gf.read('DATA.E5');
    const lower = await gf.read('data.e5');
    const mixed = await gf.read('DaTa.E5');
    expect(upper.length).toBeGreaterThan(0);
    expect(Array.from(lower)).toEqual(Array.from(upper));
    expect(Array.from(mixed)).toEqual(Array.from(upper));
  });

  it('없는 파일은 에러를 던진다', async () => {
    const gf = new NodeGameFiles(DATA_DIR);
    await expect(gf.read('NOPE.E5')).rejects.toThrow();
  });
});
