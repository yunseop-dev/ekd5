// IMSG.E5: 무압축, 216B 고정폭 CP949 텍스트 932개(구간표는 ekd5-analysis.md 3.5).
import { decodeCp949 } from './codec.js';

const RECORD = 216;
const COUNT = 932;

function cp949z(bytes: Uint8Array): string {
  let end = 0;
  while (end < bytes.length && bytes[end] !== 0) end++;
  return decodeCp949(bytes.subarray(0, end), 'replace');
}

/** IMSG.E5 원본 바이트를 받아 216B 레코드 932개를 CP949 문자열로 돌려준다. */
export function parseImsg(data: Uint8Array): string[] {
  const out: string[] = [];
  for (let i = 0; i < COUNT; i++) {
    out.push(cp949z(data.subarray(i * RECORD, (i + 1) * RECORD)));
  }
  return out;
}
