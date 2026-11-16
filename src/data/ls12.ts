// Ls12 컨테이너 압축 해제. ekd5-tools/ls12.py 의 정확한 포팅.
// 포맷(ekd5-analysis.md 3.1): "Ls12" + 공백 패딩(16B) | u8[256] 사전(0x10) |
// {u32BE 압축크기, u32BE 원본크기, u32BE 오프셋}[] (0x110, 압축크기 0 = 끝) | 엔트리별 비트스트림

/** 엔트리 테이블의 한 행. */
export interface Ls12Entry {
  csize: number;
  usize: number;
  offset: number;
}

/** MSB부터 읽는 비트스트림. Ls12_ReadBits/Ls12_ReadCode(0x421f94/0x42202a) 대응. */
class Bits {
  private readonly b: Uint8Array;
  private p = 0;
  constructor(b: Uint8Array) {
    this.b = b;
  }

  bit(): number {
    const v = (this.b[this.p >> 3] >> (7 - (this.p & 7))) & 1;
    this.p += 1;
    return v;
  }

  bits(n: number): number {
    let v = 0;
    for (let i = 0; i < n; i++) v = (v << 1) | this.bit();
    return v;
  }

  /** 가변 길이 정수: 1비트를 n번 읽다가 0을 만나면 n+1비트 값을 더 읽어 (2^(n+1)-2)+v. */
  code(): number {
    let n = 0;
    while (this.bit()) n += 1;
    n += 1;
    return (1 << n) - 2 + this.bits(n);
  }
}

/** 사전 치환 + LZ 역참조 압축 해제. Ls12_Decompress(0x422147) 대응. */
export function unpack(dic: Uint8Array, comp: Uint8Array, size: number): Uint8Array {
  const b = new Bits(comp);
  const out = new Uint8Array(size);
  let n = 0;
  while (n < size) {
    const v = b.code();
    if (v < 256) {
      out[n++] = dic[v];
    } else {
      const off = v - 256;
      const len = b.code() + 3;
      for (let i = 0; i < len; i++) {
        out[n] = out[n - off];
        n++;
      }
    }
  }
  return out;
}

function u32be(d: Uint8Array, p: number): number {
  return ((d[p] << 24) | (d[p + 1] << 16) | (d[p + 2] << 8) | d[p + 3]) >>> 0;
}

/** 0x110부터 이어지는 엔트리 테이블. 압축크기 0이면 끝. */
export function entries(d: Uint8Array): Ls12Entry[] {
  let p = 0x110;
  const e: Ls12Entry[] = [];
  for (;;) {
    const csize = u32be(d, p);
    if (csize === 0) break;
    const usize = u32be(d, p + 4);
    const offset = u32be(d, p + 8);
    e.push({ csize, usize, offset });
    p += 12;
  }
  return e;
}

/** 파일 전체 바이트를 받아 엔트리별로 압축 해제한 바이트 배열 목록을 돌려준다. */
export function load(d: Uint8Array): Uint8Array[] {
  if (d[0] !== 0x4c || d[1] !== 0x73 || d[2] !== 0x31 || d[3] !== 0x32) {
    throw new Error('Ls12 서명이 아님');
  }
  const dic = d.subarray(16, 0x110);
  return entries(d).map(({ csize, usize, offset }) =>
    csize !== usize ? unpack(dic, d.subarray(offset, offset + csize), usize) : d.subarray(offset, offset + csize),
  );
}
