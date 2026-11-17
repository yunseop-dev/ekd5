// Ls12 컨테이너 리패커(M2). 해더(ekd5-analysis.md 3.1)는
// "Ls12"+공백패딩(16B) | 사전 u8[256](0x10) | {u32BE csize,usize,offset}[](0x110,csize=0 끝) | 데이터.
// 압축 해제(ls12.ts, Ls12_Decompress 0x422147)는 그대로 둔다 — 여기선 그 비트코드를 쓰는
// 압축기만 새로 만든다. 원작 인코더의 실제 동작은 모른다(ls12.py 에 없음) — 이 압축기는
// "decompress(compress(x))==x" 만 보장하는 우리 자체 구현이고, 원작 EKD5.EXE 가 이 바이트를
// 그대로 받아들이는지는 미확인이다.
import { unpack } from './ls12.js';

export interface PackEntry {
  /** 압축 안 한 원본 바이트. */
  data: Uint8Array;
  /** false 면 압축 시도 없이 그대로 저장(csize===usize). */
  compress?: boolean;
  /** 주어지면 압축/저장 로직을 전부 건너뛰고 이 바이트를 그대로 엔트리로 쓴다(csize=이 길이,
   * usize=data.length). masterWriter 가 수정 안 된 블록을 원본 압축 바이트 그대로 재사용해
   * 파일 전체 바이트를 원본과 똑같이 만들 때 쓴다(우리 압축기는 원작 인코더와 달라 같은
   * 내용이라도 다시 압축하면 바이트가 달라지므로). */
  literal?: Uint8Array;
}

function u32be(v: number): Uint8Array {
  return Uint8Array.of((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff);
}
function concat(...parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.length;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

/** MSB부터 쓰는 비트스트림. ls12.ts 의 Bits 리더와 정확히 반대. */
class BitWriter {
  private readonly bytes: number[] = [];
  private cur = 0;
  private nbits = 0;

  bit(v: number): void {
    this.cur = (this.cur << 1) | (v & 1);
    this.nbits += 1;
    if (this.nbits === 8) {
      this.bytes.push(this.cur);
      this.cur = 0;
      this.nbits = 0;
    }
  }
  bits(v: number, n: number): void {
    for (let i = n - 1; i >= 0; i--) this.bit((v >>> i) & 1);
  }
  /** code() 의 역: n=1비트 이상의 1 다음 0, 그 뒤 n비트 나머지. ls12.ts code() 와 정확히 짝. */
  code(v: number): void {
    let m = 0;
    let lo = 0; // m=0 구간: [0,1]
    for (;;) {
      const hi = (1 << (m + 2)) - 3;
      if (v <= hi) break;
      m += 1;
      lo = (1 << (m + 1)) - 2;
    }
    for (let i = 0; i < m; i++) this.bit(1);
    this.bit(0);
    this.bits(v - lo, m + 1);
  }
  finish(): Uint8Array {
    if (this.nbits > 0) {
      this.bytes.push(this.cur << (8 - this.nbits));
      this.cur = 0;
      this.nbits = 0;
    }
    return Uint8Array.from(this.bytes);
  }
}

/** 바이트값별 빈도 기준 사전: 자주 나오는 바이트일수록 코드 0 에 가깝게(짧은 비트) 배정해서
 * 압축률을 높인다. dic[code] = byte값. */
export function buildDictionary(samples: Uint8Array[]): Uint8Array {
  const freq = new Array<number>(256).fill(0);
  for (const s of samples) for (const b of s) freq[b as number] += 1;
  const order = Array.from({ length: 256 }, (_, i) => i);
  order.sort((a, b) => freq[b]! - freq[a]!);
  return Uint8Array.from(order);
}

const MIN_MATCH = 3;
const MAX_MATCH = 4096;
const MAX_CANDIDATES = 64;

/** 탐욕적 LZ: 3바이트 해시로 이전 위치 후보를 찾아 가장 긴 일치를 고른다. 창 제한 없음(오프셋은
 * 버퍼 전체를 가리킬 수 있다 — Ls12_Decompress 가 거리 제한을 두지 않는다, ekd5-analysis.md 3.1). */
function compressWith(dic: Uint8Array, data: Uint8Array): Uint8Array {
  const revDic = new Int16Array(256).fill(-1);
  for (let c = 0; c < 256; c++) revDic[dic[c]!] = c;

  const bw = new BitWriter();
  const chains = new Map<number, number[]>();
  const key = (p: number): number => (data[p]! << 16) | (data[p + 1]! << 8) | data[p + 2]!;

  let i = 0;
  const n = data.length;
  while (i < n) {
    let bestLen = 0;
    let bestOff = 0;
    if (i + MIN_MATCH <= n) {
      const k = key(i);
      const cands = chains.get(k);
      if (cands) {
        for (let ci = cands.length - 1; ci >= 0 && cands.length - ci <= MAX_CANDIDATES; ci--) {
          const pos = cands[ci]!;
          const off = i - pos;
          if (off < 1) continue;
          let len = 0;
          const maxLen = Math.min(MAX_MATCH, n - i);
          while (len < maxLen && data[pos + len] === data[i + len]) len++;
          if (len > bestLen) {
            bestLen = len;
            bestOff = off;
          }
        }
      }
    }
    const registerChain = (p: number): void => {
      if (p + MIN_MATCH > n) return;
      const k2 = key(p);
      let arr = chains.get(k2);
      if (!arr) {
        arr = [];
        chains.set(k2, arr);
      }
      arr.push(p);
      if (arr.length > 4096) arr.splice(0, arr.length - 4096);
    };
    if (bestLen >= MIN_MATCH) {
      bw.code(256 + bestOff);
      bw.code(bestLen - 3);
      for (let j = 0; j < bestLen; j++) registerChain(i + j);
      i += bestLen;
    } else {
      const code = revDic[data[i]!]!;
      bw.code(code);
      registerChain(i);
      i++;
    }
  }
  return bw.finish();
}

export interface PackedLs12 {
  bytes: Uint8Array;
  /** 엔트리별 {csize, usize} — 압축률 보고용. */
  stats: { csize: number; usize: number }[];
}

/** 엔트리 목록을 Ls12 컨테이너 바이트로 묶는다. 압축이 원본보다 크거나 같으면 그냥 저장한다
 * (csize===usize, ls12.ts load() 가 압축 안 한 것으로 읽는 조건). */
/** dict 를 주면(원본 Ls12 파일에서 그대로 가져온 것 등) 그걸 쓰고, 없으면 압축 대상 엔트리들의
 * 바이트 빈도로 새로 만든다 — literal 엔트리(원본 압축 바이트 그대로 재사용)가 하나라도 있으면
 * 그 바이트가 참조하는 사전과 같아야 하므로 반드시 원본 dict 를 넘겨야 한다. */
export function packLs12(entries: PackEntry[], dict?: Uint8Array): PackedLs12 {
  const compressible = entries.filter((e) => e.compress !== false && !e.literal).map((e) => e.data);
  const dic = dict ?? buildDictionary(compressible.length > 0 ? compressible : entries.map((e) => e.data));

  const packed: { csize: number; usize: number; bytes: Uint8Array }[] = [];
  for (const e of entries) {
    const usize = e.data.length;
    if (e.literal) {
      packed.push({ csize: e.literal.length, usize, bytes: e.literal });
      continue;
    }
    if (e.compress === false) {
      packed.push({ csize: usize, usize, bytes: e.data });
      continue;
    }
    const comp = compressWith(dic, e.data);
    if (comp.length >= usize) {
      packed.push({ csize: usize, usize, bytes: e.data });
    } else {
      packed.push({ csize: comp.length, usize, bytes: comp });
    }
  }

  const header = concat(new TextEncoder().encode('Ls12'), new Uint8Array(12).fill(0x20));
  const tableStart = 0x110;
  // ls12.ts entries(): csize==0 이면 usize/offset 은 읽지도 않고 바로 멈춘다 — 그래서 종료
  // 표지는 12바이트 행이 아니라 u32BE 4바이트 0 하나뿐이다(실제 DATA.E5 로 확인: 엔트리 6개
  // 테이블(6*12=72B) 뒤 0 4바이트, 그 바로 다음부터 엔트리 데이터가 시작한다. 72+4+0x110=348
  // = 첫 엔트리 offset 과 정확히 일치).
  const tableLen = 12 * packed.length + 4;
  let offset = tableStart + tableLen;
  const tableRows: Uint8Array[] = [];
  const dataParts: Uint8Array[] = [];
  for (const p of packed) {
    tableRows.push(concat(u32be(p.csize), u32be(p.usize), u32be(offset)));
    dataParts.push(p.bytes);
    offset += p.bytes.length;
  }
  tableRows.push(u32be(0)); // 종료 표지(4바이트)

  const bytes = concat(header, dic, ...tableRows, ...dataParts);
  return { bytes, stats: packed.map((p) => ({ csize: p.csize, usize: p.usize })) };
}

/** 검증용: packLs12 로 만든 바이트를 ls12.ts 의 unpack 과 같은 방식으로 풀어본다. */
export function unpackForVerify(dic: Uint8Array, comp: Uint8Array, usize: number): Uint8Array {
  return unpack(dic, comp, usize);
}
