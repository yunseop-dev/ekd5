// EEX 스크립트 디코더. ekd5-tools/eex_decode.py 의 포팅(ekd5-analysis.md 4.2~4.4).
// 테이블(SIG/PROG/NAME/SPECIAL_UNIT/EQUIP_BASE)은 tools/gen_tables.py 가 뽑은
// eex-tables.json 에서 가져온다.
import { txt } from './codec.js';
import tablesJson from './eex-tables.json';

export { txt };

interface SigEntry {
  kind: 'blk' | 'op';
  tags: number[];
}
type ProgItem = number | { loop: number; prog: ProgItem[] } | { cnt: number };

const SIG: Record<number, SigEntry> = Object.fromEntries(
  Object.entries(tablesJson.SIG as Record<string, SigEntry>).map(([k, v]) => [Number(k), v]),
);
const PROG: Record<number, ProgItem[]> = Object.fromEntries(
  Object.entries(tablesJson.PROG as Record<string, ProgItem[]>).map(([k, v]) => [Number(k), v]),
);
export const NAME: Record<number, string> = Object.fromEntries(
  Object.entries(tablesJson.NAME as Record<string, string>).map(([k, v]) => [Number(k), v]),
);
export const SPECIAL_UNIT: Record<number, string> = Object.fromEntries(
  Object.entries(tablesJson.SPECIAL_UNIT as Record<string, string>).map(([k, v]) => [Number(k), v]),
);
export const EQUIP_BASE: Record<number, number> = Object.fromEntries(
  Object.entries(tablesJson.EQUIP_BASE as Record<string, number>).map(([k, v]) => [Number(k), v]),
);

/** readarg 가 돌려주는 인자 값 하나. 태그가 맞으면 [태그, 값], ty=1(raw)이면 맨 값,
 * 어긋나면 ['omit', 실제태그], loop 서브프로그램이 2개 이상이면 중첩 배열. */
export type Arg = [number, number | string] | number | ['omit', number] | ['cond', Instruction] | ['len', number] | Arg[];
/** 명령 1개: [오프셋, opcode, 인자들]. */
export type Instruction = [number, number, Arg[]];
export interface Trigger {
  at: number;
  label: string | null;
  conds: Instruction[];
  body: Instruction[];
}

export class Bad extends Error {}

function u16(d: Uint8Array, p: number): number {
  return d[p] | (d[p + 1] << 8);
}
function i32(d: Uint8Array, p: number): number {
  return d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24);
}
function u32(d: Uint8Array, p: number): number {
  return (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0;
}

/** Eex_GetTypedArg(0x41a951) 재현. 태그가 다르면 태그만 소비하고 값은 생략된다. */
function readarg(d: Uint8Array, p: number, ty: number, strict: boolean): [Arg, number] {
  const tag = u16(d, p);
  p += 2;
  if (ty === 1) return [tag, p];
  if (tag !== ty) {
    if (strict) throw new Bad(`MISMATCH@${p - 2} ty=${ty} tag=${tag}`);
    return [['omit', tag], p];
  }
  if (ty === 4) {
    const v = i32(d, p);
    return [[ty, v], p + 4];
  }
  if (ty === 5) {
    let e = p;
    while (d[e] !== 0) e++;
    const v = txt(d.subarray(p, e));
    return [[ty, v], e + 1];
  }
  const v = u16(d, p);
  return [[ty, v], p + 2];
}

function execprog(d: Uint8Array, p: number, prog: ProgItem[], args: Arg[], strict: boolean): number {
  for (const item of prog) {
    if (typeof item === 'number') {
      const [a, np] = readarg(d, p, item, strict);
      args.push(a);
      p = np;
    } else if ('loop' in item) {
      for (let i = 0; i < item.loop; i++) {
        const sub: Arg[] = [];
        p = execprog(d, p, item.prog, sub, strict);
        args.push(sub.length > 1 ? sub : sub[0]!);
      }
    } else {
      const [a, np] = readarg(d, p, item.cnt, strict);
      args.push(a);
      p = np;
      const count = Array.isArray(a) && a[0] === item.cnt ? (a[1] as number) : 0;
      for (let i = 0; i < count; i++) {
        const [a2, np2] = readarg(d, p, 1, strict);
        args.push(a2);
        p = np2;
      }
    }
  }
  return p;
}

/** 명령 1개 -> [[offset, op, args], next]. IF(op01)는 조건 명령을 args 에 품는다. */
export function ins(d: Uint8Array, p: number, strict = true): [Instruction, number] {
  const st = p;
  const op = u16(d, p);
  p += 2;
  if (!(op in SIG)) throw new Bad(`BADOP@${st} op=${op}`);
  const a: Arg[] = [];
  if (op === 1) {
    const [c, p1] = ins(d, p, strict);
    a.push(['cond', c]);
    const len = u16(d, p1);
    a.push(['len', len]);
    p = p1 + 2;
  } else if (op !== 0 && op !== 3) {
    const prog = PROG[op] ?? SIG[op]!.tags;
    p = execprog(d, p, prog, a, strict);
  }
  return [[st, op, a], p];
}

/** 섹션 -> 트리거 목록. 실패하면 Bad. */
export function section(d: Uint8Array, o: number, end: number, strict = true): Trigger[] {
  const n = u16(d, o);
  let p = o + 2;
  const trigs: Trigger[] = [];
  for (let i = 0; i < n; i++) {
    const ln = u16(d, p);
    const tend = p + 2 + ln;
    let q = p + 2;
    const [lab, q1] = ins(d, q, strict);
    q = q1;
    if (lab[1] !== 2) throw new Bad(`NOLABEL@${lab[0]} op=${lab[1]}`);
    const conds: Instruction[] = [];
    while (u16(d, q) !== 0) {
      const [c, q2] = ins(d, q, strict);
      conds.push(c);
      q = q2;
    }
    q += 2;
    const blen = u16(d, q);
    q += 2;
    if (q + blen !== tend) throw new Bad(`TRIGLEN@${q} tend=${tend}`);
    const body: Instruction[] = [];
    while (q < tend) {
      const [one, q3] = ins(d, q, strict);
      body.push(one);
      q = q3;
    }
    if (q !== tend) throw new Bad(`OVER@${q} tend=${tend}`);
    const first = lab[2][0];
    const label = Array.isArray(first) && first.length === 2 && first[0] === 5 ? (first[1] as string) : null;
    trigs.push({ at: p, label, conds, body });
    p = tend;
  }
  if (p !== end) throw new Bad(`SECLEN@${p} end=${end}`);
  return trigs;
}

/** 파일 헤더를 지나 섹션 오프셋 테이블을 돌려준다. */
export function sections(d: Uint8Array): number[] {
  if (d[0] !== 0x45 || d[1] !== 0x45 || d[2] !== 0x58 || d[3] !== 0) {
    throw new Bad('EEX 서명이 아님');
  }
  let p = 6; // "EEX\0" + major + minor
  for (;;) {
    const t = u16(d, p);
    const sz = u16(d, p + 2);
    p += 4;
    if (t === 0) break;
    p += sz;
  }
  const first = u32(d, p);
  const count = (first - p) / 4;
  const offs: number[] = [];
  for (let i = 0; i < count; i++) offs.push(u32(d, p + 4 * i));
  return offs;
}
