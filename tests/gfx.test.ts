import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeFace, decodeMmap, palette, toRGBA, unitFrame } from '../src/data/gfx.js';
import { DATA_DIR, hasDataDir, hasGoldenDir, readGoldenJson, skipReason } from './helpers.js';

function sha1(bytes: Uint8Array): string {
  return createHash('sha1').update(bytes).digest('hex');
}

function readFile(name: string): Uint8Array {
  const bytes = readFileSync(join(DATA_DIR, name));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

describe.skipIf(!hasDataDir || !hasGoldenDir)('gfx', () => {
  if (!hasDataDir || !hasGoldenDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const golden = readGoldenJson<{
    faces: Record<string, string>;
    unit_mov_108_frame0: string;
    mmap_0_pal_0: string;
  }>('gfx.json');

  it('얼굴 0/8/223 RGBA SHA-1 일치', () => {
    const pal = palette(readFile('PMPALET.E5'), 0);
    const face = readFile('FACE.E5');
    for (const idx of [0, 8, 223]) {
      const rgba = toRGBA(decodeFace(face, idx), pal);
      expect(sha1(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))).toBe(golden.faces[String(idx)]);
    }
  });

  it('유닛 108 MOV 0프레임 RGBA SHA-1 일치(투명 인덱스 0)', () => {
    const pal = palette(readFile('PMPALET.E5'), 0);
    const frame0 = unitFrame('MOV', readFile('UNIT_MOV.E5'), 108, 0);
    const rgba = toRGBA(frame0, pal, 0);
    expect(sha1(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))).toBe(golden.unit_mov_108_frame0);
  });

  it('MMAP 0번 + PMPALET 0 RGBA SHA-1 일치', () => {
    const pal = palette(readFile('PMPALET.E5'), 0);
    const bg = decodeMmap(readFile('MMAP.E5'), 0);
    const rgba = toRGBA(bg, pal);
    expect(sha1(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))).toBe(golden.mmap_0_pal_0);
  });
});
