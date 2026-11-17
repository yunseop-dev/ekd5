import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type RawTable,
  decodeEexFile,
  disassembleFile,
  encodeEexFile,
  encodeEexFileFromParsedSections,
  parseFileText,
} from '../src/data/eexWriter.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';

describe.skipIf(!hasDataDir)('eexWriter — 잠금 테스트(수정 없이 디코드->인코드 바이트 동일)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const eexFiles = readdirSync(DATA_DIR).filter((n) => n.toUpperCase().endsWith('.EEX')).sort();

  it(`EEX 파일이 117개 있다(참고용, 실제 개수로 검증)`, () => {
    expect(eexFiles.length).toBeGreaterThan(0);
  });

  let totalSections = 0;
  for (const name of eexFiles) {
    it(`${name}: decode->encode 바이트 완전 일치`, () => {
      const buf = readFileSync(join(DATA_DIR, name));
      const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const doc = decodeEexFile(d);
      totalSections += doc.sections.length;
      const out = encodeEexFile(doc);
      expect(out.length).toBe(d.length);
      expect(Buffer.from(out).equals(Buffer.from(d))).toBe(true);
    });
  }

  it('전체 469개 섹션을 모두 디코드했다', () => {
    let total = 0;
    for (const name of eexFiles) {
      const buf = readFileSync(join(DATA_DIR, name));
      const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      total += decodeEexFile(d).sections.length;
    }
    expect(total).toBe(469);
  });

  for (const name of eexFiles) {
    it(`${name}: 텍스트 포맷 출력->파싱->인코드 바이트 완전 일치`, () => {
      const buf = readFileSync(join(DATA_DIR, name));
      const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const doc = decodeEexFile(d);
      const table: RawTable = [];
      const text = disassembleFile(doc, table);
      const parsed = parseFileText(text, table);
      const out = encodeEexFileFromParsedSections(doc, parsed);
      expect(Buffer.from(out).equals(Buffer.from(d))).toBe(true);
    });
  }
});
