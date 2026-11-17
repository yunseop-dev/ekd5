import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { entries, load, unpack } from '../src/data/ls12.js';
import { packLs12, type PackEntry } from '../src/data/ls12Writer.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';

function seededRandomBytes(n: number, seed: number): Uint8Array {
  let s = seed >>> 0;
  const out = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    s = (s * 1664525 + 1013904223) >>> 0;
    out[i] = (s >>> 24) & 0xff;
  }
  return out;
}

describe('ls12Writer — 합성 데이터 왕복', () => {
  // 길이 0(usize===0) 엔트리는 테스트하지 않는다: 포맷 자체가 csize===0 을 "테이블 끝"
  // 표지로 쓰므로(ls12.ts entries()), 길이 0인 엔트리는 애초에 표현할 방법이 없다(포맷 제약,
  // 원작 Ls12 파일에도 그런 엔트리는 없었다).

  it('완전 랜덤(압축 안 됨 — 그대로 저장)', () => {
    const data = seededRandomBytes(5000, 1);
    const packed = packLs12([{ data }]);
    const [out] = load(packed.bytes);
    expect(Buffer.from(out!).equals(Buffer.from(data))).toBe(true);
    expect(packed.stats[0]!.csize).toBe(packed.stats[0]!.usize); // 저장
  });

  it('반복 패턴(잘 압축됨)', () => {
    const one = new Uint8Array(37);
    for (let i = 0; i < one.length; i++) one[i] = i % 17;
    const parts: number[] = [];
    for (let i = 0; i < 300; i++) parts.push(...one);
    const data = Uint8Array.from(parts);
    const packed = packLs12([{ data }]);
    const [out] = load(packed.bytes);
    expect(Buffer.from(out!).equals(Buffer.from(data))).toBe(true);
    expect(packed.stats[0]!.csize).toBeLessThan(packed.stats[0]!.usize / 4);
  });

  it('여러 엔트리(압축/비압축 혼합)', () => {
    const e1 = seededRandomBytes(200, 2);
    const e2 = new Uint8Array(1000).fill(0x41);
    const e3 = seededRandomBytes(50, 3);
    const entriesIn: PackEntry[] = [{ data: e1 }, { data: e2 }, { data: e3, compress: false }];
    const packed = packLs12(entriesIn);
    const out = load(packed.bytes);
    expect(out).toHaveLength(3);
    expect(Buffer.from(out[0]!).equals(Buffer.from(e1))).toBe(true);
    expect(Buffer.from(out[1]!).equals(Buffer.from(e2))).toBe(true);
    expect(Buffer.from(out[2]!).equals(Buffer.from(e3))).toBe(true);
    expect(packed.stats[2]!.csize).toBe(packed.stats[2]!.usize); // compress:false 는 항상 저장
  });

  it('바이트 0~255 전부 포함', () => {
    const data = new Uint8Array(256 * 10);
    for (let i = 0; i < data.length; i++) data[i] = i % 256;
    const packed = packLs12([{ data }]);
    const [out] = load(packed.bytes);
    expect(Buffer.from(out!).equals(Buffer.from(data))).toBe(true);
  });
});

describe.skipIf(!hasDataDir)('ls12Writer — 실제 게임 데이터 엔트리로 compress(x)->decompress==x', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const ls12Files = readdirSync(DATA_DIR).filter((name) => {
    const buf = readFileSync(join(DATA_DIR, name)).subarray(0, 4);
    return buf.length === 4 && buf[0] === 0x4c && buf[1] === 0x73 && buf[2] === 0x31 && buf[3] === 0x32;
  });

  it(`Ls12 파일 ${ls12Files.length}개 전부: 엔트리 재압축 왕복 + 압축률 보고`, () => {
    let totalUsize = 0;
    let totalOriginalCsize = 0;
    let totalRepackedCsize = 0;
    let entryCount = 0;
    for (const name of ls12Files.sort()) {
      const buf = readFileSync(join(DATA_DIR, name));
      const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      const rows = entries(d);
      const parts = load(d);
      for (let i = 0; i < rows.length; i++) {
        const usize = rows[i]!.usize;
        const original = parts[i]!;
        expect(original.length).toBe(usize);
        const packed = packLs12([{ data: original }]);
        const [roundtripped] = load(packed.bytes);
        expect(Buffer.from(roundtripped!).equals(Buffer.from(original))).toBe(true);
        totalUsize += usize;
        totalOriginalCsize += rows[i]!.csize;
        totalRepackedCsize += packed.stats[0]!.csize;
        entryCount++;
      }
    }
    // eslint-disable-next-line no-console
    console.log(
      `[ls12Writer] 엔트리 ${entryCount}개, 원본 압축 합계 ${totalOriginalCsize}/${totalUsize}B ` +
        `(${((totalOriginalCsize / totalUsize) * 100).toFixed(1)}%), 우리 압축기 ${totalRepackedCsize}/${totalUsize}B ` +
        `(${((totalRepackedCsize / totalUsize) * 100).toFixed(1)}%)`,
    );
    expect(entryCount).toBeGreaterThan(0);
  });
});

describe('ls12Writer — unpack 직접 호출(압축 비트코드가 실제로 쓰였는지까지 확인)', () => {
  it('반복이 많아 실제로 압축되는 데이터는 csize<usize 이고, 그 비트스트림을 unpack 이 그대로 푼다', () => {
    // 짧은 패턴을 반복해서 백레퍼런스가 실제로 많이 쓰이게 한다(무작위 데이터는 이 코드가
    // 균등분포에 불리해 오히려 커지므로 packLs12 가 저장으로 폴백한다 — 별도 테스트로 확인).
    const pattern = seededRandomBytes(64, 7);
    const parts: number[] = [];
    for (let i = 0; i < 100; i++) parts.push(...pattern);
    const dup = Uint8Array.from(parts);
    const packed = packLs12([{ data: dup }]);
    const { csize, usize } = packed.stats[0]!;
    expect(csize).toBeLessThan(usize);
    const dic = packed.bytes.subarray(16, 0x110);
    const comp = packed.bytes.subarray(0x110 + 16, 0x110 + 16 + csize); // 1엔트리 테이블(12B)+종료표지(4B)
    const out = unpack(dic, comp, usize);
    expect(Buffer.from(out).equals(Buffer.from(dup))).toBe(true);
  });
});
