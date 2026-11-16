import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseImsg } from '../src/data/imsg.js';
import { parseMaster } from '../src/data/master.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';

describe.skipIf(!hasDataDir)('master (DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function loadMaster() {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    return parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  }

  it('장수 0 = 조조, 병과 0', () => {
    const { persons } = loadMaster();
    expect(persons[0]!.name).toBe('조조');
    expect(persons[0]!.classId).toBe(0);
  });

  it('장수 1 = 하후돈, 얼굴 기반값 1', () => {
    const { persons } = loadMaster();
    expect(persons[1]!.name).toBe('하후돈');
    expect(persons[1]!.faceBase).toBe(1);
  });

  it('장수 512명, 아이템 104개, 병과 53종, 이동 테이블 27행, 책략 68개', () => {
    const m = loadMaster();
    expect(m.persons).toHaveLength(512);
    expect(m.items).toHaveLength(104);
    expect(m.classes).toHaveLength(53);
    expect(m.moveTable).toHaveLength(27);
    expect(m.tactics).toHaveLength(68);
  });

  it('아이템 23 = 의천검', () => {
    const { items } = loadMaster();
    expect(items[23]!.name).toBe('의천검');
  });

  it('병과 9 이동력 6', () => {
    const { classes } = loadMaster();
    expect(classes[9]!.move).toBe(6);
  });
});

describe.skipIf(!hasDataDir)('imsg (IMSG.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('216B × 932 레코드를 전부 디코드한다', () => {
    const bytes = readFileSync(join(DATA_DIR, 'IMSG.E5'));
    const msgs = parseImsg(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    expect(msgs).toHaveLength(932);
  });
});
