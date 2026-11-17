// CP932(Shift-JIS)·CP949(한글 확장 EUC-KR) 디코더. 브라우저/Node 내장 TextDecoder는
// WHATWG 표준 범위만 구현해서(예: 0x80 를 리드바이트로 착각, CP949 확장 한글(리드바이트
// 0x81~0xA0)을 모른다), 한글판 작업 도구가 깨뜨린 라벨(ekd5-analysis.md 4.7)을 파이썬의
// cp932/cp949 와 다르게 디코드한다. tools/gen_codec_tables.py 가 파이썬 codecs 모듈에서
// 직접 뽑은 전체 매핑 테이블로 바이트 단위까지 똑같이 디코드한다.
import cp932Table from './cp932-table.json';
import cp949Table from './cp949-table.json';

interface CodecTable {
  singleByte: number[];
  doubleByte: Record<string, Record<string, number>>;
}

/** 단일/이중 바이트 테이블로 디코드. strict 는 매핑 없는 바이트에서 바로 던지고(파이썬
 * UnicodeDecodeError 대응), replace 는 U+FFFD 로 바꾸고 1바이트만 건너뛴다. */
function decodeTable(bytes: Uint8Array, table: CodecTable, mode: 'strict' | 'replace'): string {
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i]!;
    const single = table.singleByte[b];
    if (single !== undefined && single !== -1) {
      out += String.fromCodePoint(single);
      i += 1;
      continue;
    }
    const row = table.doubleByte[String(b)];
    const trail = row && i + 1 < bytes.length ? row[String(bytes[i + 1])] : undefined;
    if (trail !== undefined) {
      out += String.fromCodePoint(trail);
      i += 2;
      continue;
    }
    if (mode === 'strict') throw new Error(`decode error: byte 0x${b.toString(16)} at ${i}`);
    out += '�';
    i += 1;
  }
  return out;
}

export function decodeCp932(bytes: Uint8Array, mode: 'strict' | 'replace' = 'strict'): string {
  return decodeTable(bytes, cp932Table as CodecTable, mode);
}

export function decodeCp949(bytes: Uint8Array, mode: 'strict' | 'replace' = 'strict'): string {
  return decodeTable(bytes, cp949Table as CodecTable, mode);
}

/** 인코드 방향(쓰기 전용 기능, M2). 코드포인트 -> 바이트 역방향 테이블을 한 번만 만든다.
 * cp949 는 코드포인트마다 바이트열이 유일(중복 없음, tools/ 로 확인됨)해서 역방향이 결정적이다.
 * cp932 는 일부 코드포인트가 여러 바이트열에 대응해서(미확인 사유로 중복 396개) 먼저 나온 것을 쓴다 —
 * 라벨처럼 원본 바이트를 모르는 새 문자열에만 해당, 기존 문자열은 원본 바이트를 그대로 보존해 쓴다. */
function buildReverse(table: CodecTable): Map<number, number[]> {
  const rev = new Map<number, number[]>();
  table.singleByte.forEach((cp, b) => {
    if (cp !== -1 && cp !== undefined && !rev.has(cp)) rev.set(cp, [b]);
  });
  for (const [b1, row] of Object.entries(table.doubleByte)) {
    for (const [b2, cp] of Object.entries(row)) {
      if (!rev.has(cp)) rev.set(cp, [Number(b1), Number(b2)]);
    }
  }
  return rev;
}

let revCp949: Map<number, number[]> | null = null;
let revCp932: Map<number, number[]> | null = null;

export class EncodeError extends Error {}

function encodeWith(rev: Map<number, number[]>, s: string): Uint8Array {
  const out: number[] = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    const b = rev.get(cp);
    if (!b) throw new EncodeError(`문자를 인코드할 수 없음: ${ch} (U+${cp.toString(16)})`);
    out.push(...b);
  }
  return Uint8Array.from(out);
}

export function encodeCp949(s: string): Uint8Array {
  revCp949 ??= buildReverse(cp949Table as CodecTable);
  return encodeWith(revCp949, s);
}

export function encodeCp932(s: string): Uint8Array {
  revCp932 ??= buildReverse(cp932Table as CodecTable);
  return encodeWith(revCp932, s);
}

const HALFWIDTH_KATAKANA = /[｡-ﾟ]/;
const KANA_KANJI_FULLWIDTH = /[぀-ヿ一-鿿！-～]/;

/** eex_decode.py 의 txt(): CP932 로 읽어 반각 가타카나가 없고 가나/한자가 있으면 채택,
 * 아니면 CP949, 그래도 안 되면 손실 허용 CP949. */
export function txt(bytes: Uint8Array): string {
  try {
    const j = decodeCp932(bytes, 'strict');
    if (!HALFWIDTH_KATAKANA.test(j) && KANA_KANJI_FULLWIDTH.test(j)) return j;
  } catch {
    // CP932 로 디코드 불가 → 다음 후보로
  }
  try {
    return decodeCp949(bytes, 'strict');
  } catch {
    return decodeCp949(bytes, 'replace');
  }
}

/** txt() 의 역방향(쓰기 전용, M2 신규): 가나/한자/전각이 있고 반각 가타카나가 없으면 CP932 로,
 * 아니면 CP949 로 인코드한다. 어느 쪽으로도 인코드 못 하면 EncodeError. */
export function txtEncode(s: string): Uint8Array {
  if (!HALFWIDTH_KATAKANA.test(s) && KANA_KANJI_FULLWIDTH.test(s)) {
    try {
      return encodeCp932(s);
    } catch {
      // CP932 로 인코드 불가 → CP949 로
    }
  }
  return encodeCp949(s);
}
