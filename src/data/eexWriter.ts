// EEX 스크립트 라이터(M2). eex.ts 의 디코더는 손대지 않는다 — Arg 튜플 길이(예: tag=5가
// [5,text] 2원소)에 vm/cond.ts(tagStr: a.length===2 로 모양 검사)가 기대고 있어서, 문자열 원본
// 바이트처럼 "쓰기 전용으로만 필요한 정보"를 거기 끼워 넣으면 실행기를 깨뜨릴 위험이 있다.
// 그래서 이 파일은 같은 바이트를 독립적으로 다시 디코드해 쓰기 전용 트리(WInstr 등)를 만든다.
// SIG/PROG 표는 eex.ts 와 같은 eex-tables.json 을 그대로 쓴다.
//
// 설계(ekd5-analysis.md 4.2~4.4):
//  - op01(IF)의 len 필드는 디코드 당시 값을 그대로 베끼면(수정 없음) 항상 원본과 바이트가 같다 —
//    그래서 "잠금 테스트"는 별도 패스 없이 encodeInstrPlain 하나로 끝난다.
//  - 삽입/삭제·문자열 길이 변경을 지원하려면 본문(body)을 IF/ELSE 블록 트리로 바꿔 다시 쓸 때
//    len·blen·섹션 오프셋을 항상 새로 계산해야 한다 — vm/precompile.ts 의 블록 찾기 로직(오프셋
//    기반)을 거의 그대로 복제하되, op00(END)를 "블록 끝이라 스킵"하지 않고 평범한 statement로 남겨
//    (정확히 한 줄 다름) 트리거 끝에 매달린 END 까지 보존한다.
import { txt, txtEncode } from './codec.js';
import tablesJson from './eex-tables.json';
import { NAME } from './eex.js';

export { NAME };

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
const NAME_TO_OP: Record<string, number> = Object.fromEntries(
  Object.entries(NAME).map(([k, v]) => [v, Number(k)]),
);

export class WBad extends Error {}

/** 인자 하나(원자). tag===5(문자열)만 raw(원본 바이트)를 들고, 그 외는 value 만으로 바이트가
 * 결정된다. omit 이면 값 없이 태그만 있던 자리(엄격 모드 불일치, 실제 데이터에선 발생하지 않음). */
export interface WAtom {
  tag: number;
  value?: number | string;
  raw?: Uint8Array;
  omit?: boolean;
}
export type WArg = WAtom | WArg[];
/** 명령 1개. op===1(IF)만 cond/len 을 쓰고 args 는 비운다. at 은 원본 절대 오프셋(구조 파악용 —
 * 인코드할 땐 쓰지 않고 항상 새로 계산한다). */
export interface WInstr {
  op: number;
  args: WArg[];
  cond?: WInstr;
  len?: number;
  at: number;
}
export interface WTrigger {
  at: number;
  label: WInstr;
  conds: WInstr[];
  body: WInstr[];
}
export interface WSection {
  triggers: WTrigger[];
}
/** 디버그 청크 하나. type===0(종료)이면 size 필드는 보존하되 데이터는 원본처럼 읽지 않는다
 * (Eex_LoadScript 가 종료 청크 뒤 size 만큼 건너뛰지 않는 동작 그대로). */
export interface WChunk {
  type: number;
  size: number;
  data: Uint8Array;
}
export interface WDoc {
  verMajor: number;
  verMinor: number;
  chunks: WChunk[];
  sections: WSection[];
}

function u16(d: Uint8Array, p: number): number {
  return d[p]! | (d[p + 1]! << 8);
}
function i32(d: Uint8Array, p: number): number {
  return d[p]! | (d[p + 1]! << 8) | (d[p + 2]! << 16) | (d[p + 3]! << 24);
}
function u32(d: Uint8Array, p: number): number {
  return (d[p]! | (d[p + 1]! << 8) | (d[p + 2]! << 16) | (d[p + 3]! << 24)) >>> 0;
}
function u16le(v: number): Uint8Array {
  return Uint8Array.of(v & 0xff, (v >>> 8) & 0xff);
}
/** i32/u32 공용: 리틀엔디언 4바이트는 부호와 무관하게 같은 비트패턴이다. */
function u32le(v: number): Uint8Array {
  return Uint8Array.of(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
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

// ---------- 디코드(쓰기 전용 트리로) ----------

function decodeReadArg(d: Uint8Array, p: number, ty: number): [WAtom, number] {
  const tag = u16(d, p);
  p += 2;
  if (ty === 1) return [{ tag }, p];
  if (tag !== ty) return [{ tag, omit: true }, p];
  if (ty === 4) return [{ tag, value: i32(d, p) }, p + 4];
  if (ty === 5) {
    let e = p;
    while (d[e] !== 0) e++;
    const raw = d.slice(p, e);
    return [{ tag, value: txt(raw), raw }, e + 1];
  }
  return [{ tag, value: u16(d, p) }, p + 2];
}

function decodeExecprog(d: Uint8Array, p: number, prog: ProgItem[]): [WArg[], number] {
  const args: WArg[] = [];
  for (const item of prog) {
    if (typeof item === 'number') {
      const [a, np] = decodeReadArg(d, p, item);
      args.push(a);
      p = np;
    } else if ('loop' in item) {
      for (let i = 0; i < item.loop; i++) {
        const [sub, np] = decodeExecprog(d, p, item.prog);
        p = np;
        args.push(item.prog.length > 1 ? sub : sub[0]!);
      }
    } else {
      const [a, np] = decodeReadArg(d, p, item.cnt);
      args.push(a);
      p = np;
      const count = !a.omit ? (a.value as number) : 0;
      for (let i = 0; i < count; i++) {
        const [a2, np2] = decodeReadArg(d, p, 1);
        args.push(a2);
        p = np2;
      }
    }
  }
  return [args, p];
}

function decodeIns(d: Uint8Array, p: number): [WInstr, number] {
  const st = p;
  const op = u16(d, p);
  p += 2;
  if (!(op in SIG)) throw new WBad(`BADOP@${st} op=${op}`);
  if (op === 1) {
    const [cond, p1] = decodeIns(d, p);
    const len = u16(d, p1);
    return [{ op, args: [], cond, len, at: st }, p1 + 2];
  }
  if (op === 0 || op === 3) return [{ op, args: [], at: st }, p];
  const prog = PROG[op] ?? SIG[op]!.tags;
  const [args, np] = decodeExecprog(d, p, prog);
  return [{ op, args, at: st }, np];
}

function decodeTrigger(d: Uint8Array, p: number): [WTrigger, number] {
  const ln = u16(d, p);
  const tend = p + 2 + ln;
  let q = p + 2;
  const [label, q1] = decodeIns(d, q);
  q = q1;
  if (label.op !== 2) throw new WBad(`NOLABEL@${label.at} op=${label.op}`);
  const conds: WInstr[] = [];
  while (u16(d, q) !== 0) {
    const [c, q2] = decodeIns(d, q);
    conds.push(c);
    q = q2;
  }
  q += 2;
  const blen = u16(d, q);
  q += 2;
  if (q + blen !== tend) throw new WBad(`TRIGLEN@${q} tend=${tend}`);
  const body: WInstr[] = [];
  while (q < tend) {
    const [one, q3] = decodeIns(d, q);
    body.push(one);
    q = q3;
  }
  if (q !== tend) throw new WBad(`OVER@${q} tend=${tend}`);
  return [{ at: p, label, conds, body }, tend];
}

function decodeSectionW(d: Uint8Array, o: number, end: number): WSection {
  const n = u16(d, o);
  let p = o + 2;
  const triggers: WTrigger[] = [];
  for (let i = 0; i < n; i++) {
    const [t, np] = decodeTrigger(d, p);
    triggers.push(t);
    p = np;
  }
  if (p !== end) throw new WBad(`SECLEN@${p} end=${end}`);
  return { triggers };
}

/** EEX 파일 전체를 쓰기 전용 트리로 디코드한다. */
export function decodeEexFile(d: Uint8Array): WDoc {
  if (d[0] !== 0x45 || d[1] !== 0x45 || d[2] !== 0x58 || d[3] !== 0) {
    throw new WBad('EEX 서명이 아님');
  }
  const verMajor = d[4]!;
  const verMinor = d[5]!;
  let p = 6;
  const chunks: WChunk[] = [];
  for (;;) {
    const type = u16(d, p);
    const size = u16(d, p + 2);
    p += 4;
    if (type === 0) {
      chunks.push({ type, size, data: new Uint8Array(0) });
      break;
    }
    chunks.push({ type, size, data: d.slice(p, p + size) });
    p += size;
  }
  const first = u32(d, p);
  const count = (first - p) / 4;
  if (!Number.isInteger(count) || count < 0) throw new WBad(`섹션 오프셋 테이블 깨짐@${p}`);
  const offs: number[] = [];
  for (let i = 0; i < count; i++) offs.push(u32(d, p + 4 * i));
  const sections: WSection[] = [];
  for (let i = 0; i < count; i++) {
    const end = i + 1 < count ? offs[i + 1]! : d.length;
    sections.push(decodeSectionW(d, offs[i]!, end));
  }
  return { verMajor, verMinor, chunks, sections };
}

// ---------- IF/ELSE 블록 트리 ----------

export type WStmt = { kind: 'stmt'; instr: WInstr } | { kind: 'if'; branches: WBranch[] };
export interface WBranch {
  /** null = ELSE(직전 IF가 거짓일 때만 진입). */
  cond: WInstr | null;
  body: WStmt[];
}

function buildOffsetIndex(body: WInstr[]): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = 0; i < body.length; i++) m.set(body[i]!.at, i);
  const last = body[body.length - 1];
  if (last) m.set(last.at + 2, body.length);
  return m;
}
function findIdx(idx: Map<number, number>, offset: number): number {
  const i = idx.get(offset);
  if (i === undefined) throw new WBad(`블록 끝 오프셋을 찾을 수 없음: target=${offset}`);
  return i;
}

/** vm/precompile.ts 의 parseRange 와 거의 동일하지만, op00(END)를 "블록 경계라 스킵"하지 않고
 * 평범한 statement 로 남긴다 — 트리거 본문 끝에 매달린 END(블록을 닫는 용도가 아닌)까지
 * 그대로 보존해야 인코드했을 때 바이트가 원본과 같아진다. */
function parseRangeW(body: WInstr[], idx: Map<number, number>, start: number, end: number): WStmt[] {
  const stmts: WStmt[] = [];
  let i = start;
  while (i < end) {
    const instr = body[i]!;
    if (instr.op === 1) {
      const cond = instr.cond!;
      const len = instr.len!;
      const blockStart = i + 1 < body.length ? body[i + 1]!.at : instr.at + 4;
      const target = blockStart + len;
      const blockEndIdx = findIdx(idx, target);
      const innerEnd = blockEndIdx - 1; // 마지막 원소(END) 제외
      const thenBody = parseRangeW(body, idx, i + 1, innerEnd);
      const branches: WBranch[] = [{ cond, body: thenBody }];
      i = blockEndIdx;
      for (;;) {
        const nxt = i < end ? body[i] : undefined;
        if (!nxt || nxt.op !== 1) break;
        const nCond = nxt.cond!;
        const nLen = nxt.len!;
        if (nCond.op !== 3) break;
        const nBlockStart = i + 1 < body.length ? body[i + 1]!.at : nxt.at + 4;
        const nTarget = nBlockStart + nLen;
        const nEndIdx = findIdx(idx, nTarget);
        const nInnerEnd = nEndIdx - 1;
        const elseBody = parseRangeW(body, idx, i + 1, nInnerEnd);
        branches.push({ cond: null, body: elseBody });
        i = nEndIdx;
      }
      stmts.push({ kind: 'if', branches });
      continue;
    }
    stmts.push({ kind: 'stmt', instr });
    i += 1;
  }
  return stmts;
}

/** 본문(flat WInstr[])을 IF/ELSE 블록 트리로 바꾼다. 수정(삽입/삭제/문자열 길이 변경) 은
 * 이 트리를 고친 뒤 encodeStmts 로 다시 바이트화하면 len·blen 이 전부 새로 계산된다. */
export function buildBlocks(body: WInstr[]): WStmt[] {
  if (body.length === 0) return [];
  const idx = buildOffsetIndex(body);
  return parseRangeW(body, idx, 0, body.length);
}

// ---------- 인코드 ----------

function encodeAtom(a: WAtom, ty: number): Uint8Array {
  if (ty === 1) return u16le(a.tag);
  if (a.omit) return u16le(a.tag);
  if (ty === 4) return concat(u16le(ty), u32le(a.value as number));
  if (ty === 5) {
    const raw = a.raw ?? txtEncode(a.value as string);
    return concat(u16le(ty), raw, Uint8Array.of(0));
  }
  return concat(u16le(ty), u16le(a.value as number));
}

function encodeProg(prog: ProgItem[], args: WArg[]): Uint8Array {
  const out: Uint8Array[] = [];
  let ai = 0;
  for (const item of prog) {
    if (typeof item === 'number') {
      out.push(encodeAtom(args[ai++] as WAtom, item));
    } else if ('loop' in item) {
      for (let i = 0; i < item.loop; i++) {
        const sub = args[ai++]!;
        const subArr = item.prog.length > 1 ? (sub as WArg[]) : [sub];
        out.push(encodeProg(item.prog, subArr));
      }
    } else {
      const a = args[ai++] as WAtom;
      out.push(encodeAtom(a, item.cnt));
      const count = !a.omit ? (a.value as number) : 0;
      for (let i = 0; i < count; i++) out.push(encodeAtom(args[ai++] as WAtom, 1));
    }
  }
  return concat(...out);
}

/** 명령 1개를 바이트로. op===1(IF)은 len 을 재계산하지 않고 저장된 값을 그대로 쓴다 —
 * body 트리를 거치는 encodeStmts 만 len 을 새로 계산한다. */
export function encodeInstrPlain(ins: WInstr): Uint8Array {
  if (ins.op === 1) return concat(u16le(1), encodeInstrPlain(ins.cond!), u16le(ins.len!));
  if (ins.op === 0 || ins.op === 3) return u16le(ins.op);
  const prog = PROG[ins.op] ?? SIG[ins.op]!.tags;
  return concat(u16le(ins.op), encodeProg(prog, ins.args));
}

export function encodeStmts(stmts: WStmt[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const s of stmts) {
    if (s.kind === 'stmt') {
      parts.push(encodeInstrPlain(s.instr));
      continue;
    }
    for (const br of s.branches) {
      const bodyBytes = encodeStmts(br.body);
      const condInstr: WInstr = br.cond ?? { op: 3, args: [], at: -1 };
      parts.push(u16le(1), encodeInstrPlain(condInstr), u16le(bodyBytes.length + 2), bodyBytes, u16le(0));
    }
  }
  return concat(...parts);
}

/** 본문을 블록 트리로 바꿨다가 다시 바이트로(len·blen 새로 계산). 수정 없는 본문이면 원본과
 * 바이트가 같아야 한다(잠금 테스트). */
export function encodeBody(body: WInstr[]): Uint8Array {
  return encodeStmts(buildBlocks(body));
}

export function encodeTrigger(t: WTrigger): Uint8Array {
  const labelBytes = encodeInstrPlain(t.label);
  const condBytes = concat(...t.conds.map(encodeInstrPlain));
  const bodyBytes = encodeBody(t.body);
  const content = concat(labelBytes, condBytes, u16le(0), u16le(bodyBytes.length), bodyBytes);
  return concat(u16le(content.length), content);
}

export function encodeSection(s: WSection): Uint8Array {
  return concat(u16le(s.triggers.length), ...s.triggers.map(encodeTrigger));
}

/** 쓰기 전용 트리를 EEX 파일 바이트로. 섹션 오프셋 테이블은 항상 새로 계산한다(수정 없으면
 * 원본과 같은 값이 나온다). */
export function encodeEexFile(doc: WDoc): Uint8Array {
  const header = Uint8Array.of(0x45, 0x45, 0x58, 0, doc.verMajor, doc.verMinor);
  const chunkParts: Uint8Array[] = [];
  for (const c of doc.chunks) {
    chunkParts.push(u16le(c.type), u16le(c.size));
    if (c.type !== 0) chunkParts.push(c.data);
  }
  const chunkBytes = concat(...chunkParts);
  const sectionBytesList = doc.sections.map(encodeSection);
  const count = doc.sections.length;
  const tableStart = header.length + chunkBytes.length;
  const offs: number[] = [];
  let pos = tableStart + 4 * count;
  for (const sb of sectionBytesList) {
    offs.push(pos);
    pos += sb.length;
  }
  const table = concat(...offs.map(u32le));
  return concat(header, chunkBytes, table, ...sectionBytesList);
}

// ---------- 문자열 찾기/바꾸기(검색-치환용) ----------

function walkArgs(args: WArg[], visit: (a: WAtom) => void): void {
  for (const a of args) {
    if (Array.isArray(a)) walkArgs(a, visit);
    else visit(a);
  }
}
function walkInstrAtoms(instr: WInstr, visit: (a: WAtom) => void): void {
  if (instr.cond) walkInstrAtoms(instr.cond, visit);
  walkArgs(instr.args, visit);
}

export interface StringRef {
  atom: WAtom;
  sectionIdx: number;
  triggerIdx: number;
  part: 'label' | 'cond' | 'body';
  partIdx: number;
}

/** 파일 안의 모든 tag===5(문자열) 인자를 찾는다(라벨 포함, 대사 검색/치환용). */
export function collectStrings(doc: WDoc): StringRef[] {
  const out: StringRef[] = [];
  doc.sections.forEach((sec, si) => {
    sec.triggers.forEach((t, ti) => {
      walkInstrAtoms(t.label, (a) => {
        if (a.tag === 5) out.push({ atom: a, sectionIdx: si, triggerIdx: ti, part: 'label', partIdx: 0 });
      });
      t.conds.forEach((c, ci) =>
        walkInstrAtoms(c, (a) => {
          if (a.tag === 5) out.push({ atom: a, sectionIdx: si, triggerIdx: ti, part: 'cond', partIdx: ci });
        }),
      );
      t.body.forEach((b, bi) =>
        walkInstrAtoms(b, (a) => {
          if (a.tag === 5) out.push({ atom: a, sectionIdx: si, triggerIdx: ti, part: 'body', partIdx: bi });
        }),
      );
    });
  });
  return out;
}

/** 문자열 인자를 고친다 — raw(원본 바이트)를 지워서 인코드할 때 txtEncode 로 새로 바이트를 만들게 한다. */
export function setString(atom: WAtom, text: string): void {
  atom.value = text;
  atom.raw = undefined;
}

// ---------- 텍스트(어셈블리 리스팅) 포맷: 파싱 <-> 출력 왕복 ----------

/** 문자열 인자 하나의 "원본 바이트를 글자만 다시 인코드해서 그대로 복원할 수 있는가"를 가린다.
 * 실제 데이터(117파일/469섹션, tools/golden.py 기준) 12,360개 문자열 중 12,357개는 true 다 —
 * 그래서 대부분의 대사 줄은 텍스트 포맷에 hex 꼬리가 전혀 안 붙는다. false 인 나머지(깨진 바이트가
 * txt() 에서 U+FFFD 로 치환돼 되돌릴 수 없는 경우 등)만 ~#N 토큰으로 원본 바이트를 보존한다. */
function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function needsLock(raw: Uint8Array, value: string): boolean {
  try {
    return !bytesEqual(txtEncode(value), raw);
  } catch {
    return true;
  }
}
function escapeStr(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}
function unescapeStr(s: string): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && i + 1 < s.length) {
      const n = s[i + 1];
      if (n === 'n') out += '\n';
      else if (n === '"') out += '"';
      else if (n === '\\') out += '\\';
      else out += n;
      i++;
    } else out += s[i];
  }
  return out;
}

/** fmtAtom 이 "원본 바이트를 꼭 보존해야 하는" 문자열을 만났을 때, 텍스트 포맷에 긴 hex 를
 * 그대로 박는 대신 짧은 토큰(`~#N`)만 남기고 실제 바이트는 이 표(파일/섹션 하나를 디스어셈블하는
 * 동안 disassembleSection/disassembleFile 이 채움)에 넣어 둔다. parseSectionText/parseFileText
 * 는 반드시 "같은" 표 인스턴스를 받아야 토큰을 원본 바이트로 되찾을 수 있다 — 디스어셈블과 파싱을
 * 따로 호출하면서 표를 안 이어주면(또는 매번 새로 만들면) 그 소수의 문자열만 깨진다. */
export type RawTable = Uint8Array[];

function fmtStringAtom(a: WAtom, table: RawTable): string {
  const text = `"${escapeStr(a.value as string)}"`;
  if (!a.raw || !needsLock(a.raw, a.value as string)) return text; // 대부분(12,357/12,360)은 꼬리 없이 깔끔
  const idx = table.length;
  table.push(a.raw);
  return `${text}~#${idx}`;
}

function fmtAtom(a: WAtom, table: RawTable): string {
  if (a.omit) return `omit(${a.tag})`;
  if (a.value === undefined) return `#${a.tag}`; // ty===1 raw 통과(값 없이 태그 자리가 곧 값)
  if (a.tag === 5) return fmtStringAtom(a, table);
  return String(a.value);
}
function fmtArg(a: WArg, table: RawTable): string {
  if (Array.isArray(a)) return `[${a.map((x) => fmtArg(x, table)).join(', ')}]`;
  return fmtAtom(a, table);
}
function fmtInstrCall(ins: WInstr, table: RawTable): string {
  if (ins.op === 1) return fmtInstrCall(ins.cond!, table); // IF 는 블록 문법에서만 등장(여기 안옴)
  const name = NAME[ins.op] ?? `op${ins.op.toString(16)}`;
  const argStr = ins.args.map((a) => fmtArg(a, table)).join(', ');
  return `${name}(${argStr})`;
}

function indentLines(lines: string[], n: number): string[] {
  const pad = '  '.repeat(n);
  return lines.map((l) => pad + l);
}

function fmtStmts(stmts: WStmt[], depth: number, table: RawTable): string[] {
  const out: string[] = [];
  for (const s of stmts) {
    if (s.kind === 'stmt') {
      out.push(...indentLines([fmtInstrCall(s.instr, table)], depth));
      continue;
    }
    s.branches.forEach((br, i) => {
      const head = i === 0 ? `IF ${fmtInstrCall(br.cond!, table)} {` : 'ELSE {';
      out.push(...indentLines([head], depth));
      out.push(...fmtStmts(br.body, depth + 1, table));
      out.push(...indentLines(['}'], depth));
    });
  }
  return out;
}

/** 섹션 하나를 어셈블리 텍스트로. eex_decode.py dump 스타일(이름 붙은 opcode, 블록 들여쓰기)을
 * 본떴지만 괄호 문법이라 파싱이 결정적이다. table 은 호출자가 들고 있다가 짝이 되는
 * parseSectionText/parseFileText 호출에 그대로 다시 넘겨야 한다(위 RawTable 설명 참고). */
export function disassembleSection(sec: WSection, table: RawTable): string {
  const out: string[] = [];
  sec.triggers.forEach((t) => {
    out.push(`TRIGGER {`);
    out.push(...indentLines([`LABEL ${fmtInstrCall(t.label, table)}`], 1));
    t.conds.forEach((c) => out.push(...indentLines([`WHEN ${fmtInstrCall(c, table)}`], 1)));
    out.push(...indentLines(['BODY {'], 1));
    out.push(...fmtStmts(buildBlocks(t.body), 2, table));
    out.push(...indentLines(['}'], 1));
    out.push('}');
  });
  return out.join('\n') + '\n';
}

export function disassembleFile(doc: WDoc, table: RawTable): string {
  return doc.sections.map((s, i) => `SECTION ${i} {\n${disassembleSection(s, table)}}\n`).join('\n');
}

/** 섹션 하나 안에서 "원본 바이트를 보존해야만 바이트가 맞는" 문자열만 추려 돌려준다(에디터가
 * 토큰 옆에 참고용 안내를 붙일 때 씀 — disassembleSection 이 토큰을 매기는 순서와 같다). */
export function collectLockedStrings(sec: WSection): Array<{ value: string; raw: Uint8Array }> {
  const out: Array<{ value: string; raw: Uint8Array }> = [];
  const visit = (a: WAtom): void => {
    if (a.tag === 5 && a.raw && needsLock(a.raw, a.value as string)) out.push({ value: a.value as string, raw: a.raw });
  };
  sec.triggers.forEach((t) => {
    walkInstrAtoms(t.label, visit);
    t.conds.forEach((c) => walkInstrAtoms(c, visit));
    t.body.forEach((b) => walkInstrAtoms(b, visit));
  });
  return out;
}

// ---- 파서 ----

type Tok = { k: 'ident' | 'num' | 'str' | 'sym'; v: string; lockIdx?: number };

function tokenize(text: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    // /* ... */ 주석: fmtStringAtom 이 안 붙이고, 에디터가 "원본 보존" 안내를 옆 패널에 보여줄 때만
    // 쓴다 — 그래도 텍스트 안에 수동으로 적어 넣어도 파서가 그냥 건너뛰도록 둔다(안내문 보존 불필요).
    if (c === '/' && text[i + 1] === '*') {
      let j = i + 2;
      while (j < text.length && !(text[j] === '*' && text[j + 1] === '/')) j++;
      i = j + 2;
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      let s = '';
      while (j < text.length && text[j] !== '"') {
        if (text[j] === '\\') {
          s += text[j] + text[j + 1];
          j += 2;
        } else {
          s += text[j];
          j++;
        }
      }
      j++; // 닫는 "
      // ~#N : 원본 바이트 보존 토큰(RawTable 의 인덱스). 평범한 대사에는 거의 안 붙는다 —
      // needsLock()이 true 인 극소수(실제 데이터 12,360개 중 3개)만 해당.
      let lockIdx: number | undefined;
      if (text[j] === '~' && text[j + 1] === '#') {
        let k = j + 2;
        const start = k;
        while (k < text.length && /[0-9]/.test(text[k]!)) k++;
        lockIdx = Number(text.substring(start, k));
        j = k;
      }
      toks.push({ k: 'str', v: unescapeStr(s), lockIdx });
      i = j;
      continue;
    }
    if (c === '#' || /[-0-9]/.test(c)) {
      let j = i + (c === '#' ? 1 : 0);
      const start = j;
      if (text[j] === '-') j++;
      while (j < text.length && /[0-9a-fx]/i.test(text[j]!)) j++;
      toks.push({ k: c === '#' ? 'sym' : 'num', v: (c === '#' ? '#' : '') + text.substring(c === '#' ? start : i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < text.length && /[A-Za-z0-9_?]/.test(text[j]!)) j++;
      toks.push({ k: 'ident', v: text.substring(i, j) });
      i = j;
      continue;
    }
    if ('(){}[],'.includes(c)) {
      toks.push({ k: 'sym', v: c });
      i++;
      continue;
    }
    throw new WBad(`알 수 없는 문자 @${i}: ${c}`);
  }
  return toks;
}

class Parser {
  private pos = 0;
  private readonly toks: Tok[];
  private readonly table: RawTable;
  constructor(toks: Tok[], table: RawTable) {
    this.toks = toks;
    this.table = table;
  }
  peek(): Tok | undefined {
    return this.toks[this.pos];
  }
  next(): Tok {
    const t = this.toks[this.pos];
    if (!t) throw new WBad('예상치 못한 끝');
    this.pos++;
    return t;
  }
  expectSym(v: string): void {
    const t = this.next();
    if (t.k !== 'sym' || t.v !== v) throw new WBad(`"${v}" 기대, "${t.v}" 나옴`);
  }
  expectIdent(v: string): void {
    const t = this.next();
    if (t.k !== 'ident' || t.v !== v) throw new WBad(`"${v}" 기대, "${t.v}" 나옴`);
  }

  parseArg(): WArg {
    const t = this.peek();
    if (!t) throw new WBad('인자 기대');
    if (t.k === 'sym' && t.v === '[') {
      this.next();
      const items: WArg[] = [];
      if (!(this.peek()?.k === 'sym' && this.peek()?.v === ']')) {
        items.push(this.parseArg());
        while (this.peek()?.k === 'sym' && this.peek()?.v === ',') {
          this.next();
          items.push(this.parseArg());
        }
      }
      this.expectSym(']');
      return items;
    }
    if (t.k === 'str') {
      this.next();
      if (t.lockIdx === undefined) return { tag: 5, value: t.v };
      const raw = this.table[t.lockIdx];
      if (!raw) throw new WBad(`원본 바이트 테이블에 없는 토큰: ~#${t.lockIdx}`);
      return { tag: 5, value: t.v, raw };
    }
    if (t.k === 'sym' && t.v.startsWith('#')) {
      this.next();
      return { tag: Number(t.v.slice(1)) };
    }
    if (t.k === 'ident' && t.v === 'omit') {
      this.next();
      this.expectSym('(');
      const tag = Number(this.next().v);
      this.expectSym(')');
      return { tag, omit: true };
    }
    if (t.k === 'num') {
      this.next();
      return { tag: -1, value: Number(t.v) };
    }
    throw new WBad(`인자로 해석할 수 없음: ${t.v}`);
  }

  /** OPNAME(arg, arg, ...) 하나를 읽어 WInstr 로. */
  parseCall(): WInstr {
    const name = this.next();
    if (name.k !== 'ident') throw new WBad(`opcode 이름 기대: ${name.v}`);
    const op = name.v.startsWith('op') && /^op[0-9a-f]+$/.test(name.v) && !(name.v in NAME_TO_OP)
      ? parseInt(name.v.slice(2), 16)
      : (NAME_TO_OP[name.v] ?? (() => { throw new WBad(`모르는 opcode 이름: ${name.v}`); })());
    this.expectSym('(');
    const args: WArg[] = [];
    if (!(this.peek()?.k === 'sym' && this.peek()?.v === ')')) {
      args.push(this.parseArg());
      while (this.peek()?.k === 'sym' && this.peek()?.v === ',') {
        this.next();
        args.push(this.parseArg());
      }
    }
    this.expectSym(')');
    return { op, args, at: -1 };
  }

  /** BODY { ... } 안의 statement 목록. */
  parseStmts(): WStmt[] {
    const stmts: WStmt[] = [];
    for (;;) {
      const t = this.peek();
      if (!t || (t.k === 'sym' && t.v === '}')) break;
      if (t.k === 'ident' && t.v === 'IF') {
        this.next();
        const cond = this.parseCall();
        this.expectSym('{');
        const body = this.parseStmts();
        this.expectSym('}');
        const branches: WBranch[] = [{ cond, body }];
        while (this.peek()?.k === 'ident' && this.peek()?.v === 'ELSE') {
          this.next();
          this.expectSym('{');
          const ebody = this.parseStmts();
          this.expectSym('}');
          branches.push({ cond: null, body: ebody });
        }
        stmts.push({ kind: 'if', branches });
        continue;
      }
      stmts.push({ kind: 'stmt', instr: this.parseCall() });
    }
    return stmts;
  }

  /** WStmt 트리를 flat WInstr[] 로 되돌린다(인코드는 어차피 buildBlocks 를 다시 타지만, 저장용
   * WTrigger.body 는 flat 형태를 쓰므로 변환해 둔다. IF 는 len 을 알 수 없으니 0 으로 두고,
   * encodeBody 가 트리를 통해 다시 계산한다 — 그래서 body 필드 대신 바로 트리를 들고 있는
   * WTrigger 변형을 돌려준다). */
}

export interface ParsedTrigger {
  label: WInstr;
  conds: WInstr[];
  stmts: WStmt[];
}

function parseTriggerBlock(p: Parser): ParsedTrigger {
  p.expectIdent('TRIGGER');
  p.expectSym('{');
  p.expectIdent('LABEL');
  const label = p.parseCall();
  const conds: WInstr[] = [];
  while (p.peek()?.k === 'ident' && p.peek()?.v === 'WHEN') {
    p.next();
    conds.push(p.parseCall());
  }
  p.expectIdent('BODY');
  p.expectSym('{');
  const stmts = p.parseStmts();
  p.expectSym('}');
  p.expectSym('}');
  return { label, conds, stmts };
}

/** WStmt 트리 그대로 담는 섹션(파서 전용 중간 표현) — encodeSection 은 flat body 를 받으므로
 * 트리를 바로 바이트화하는 전용 인코더를 함께 둔다. */
export interface ParsedSection {
  triggers: ParsedTrigger[];
}

function encodeParsedTrigger(t: ParsedTrigger): Uint8Array {
  const labelBytes = encodeInstrPlain(t.label);
  const condBytes = concat(...t.conds.map(encodeInstrPlain));
  const bodyBytes = encodeStmts(t.stmts);
  const content = concat(labelBytes, condBytes, u16le(0), u16le(bodyBytes.length), bodyBytes);
  return concat(u16le(content.length), content);
}
export function encodeParsedSection(s: ParsedSection): Uint8Array {
  return concat(u16le(s.triggers.length), ...s.triggers.map(encodeParsedTrigger));
}

/** 섹션 하나의 어셈블리 텍스트를 파싱한다. table 은 이 텍스트를 만든 disassembleSection 호출에
 * 넘겼던 바로 그 RawTable 이어야 한다(~#N 토큰이 가리키는 원본 바이트를 거기서 되찾는다). */
export function parseSectionText(text: string, table: RawTable): ParsedSection {
  const toks = tokenize(text);
  const p = new Parser(toks, table);
  const triggers: ParsedTrigger[] = [];
  while (p.peek()) triggers.push(parseTriggerBlock(p));
  return { triggers };
}

/** 파일 전체 어셈블리 텍스트(SECTION 0 { ... } SECTION 1 { ... } ...)를 파싱해 섹션 바이트 목록을
 * 돌려준다. table 은 disassembleFile 에 넘겼던 것과 같은 RawTable 이어야 한다. */
export function parseFileText(text: string, table: RawTable): ParsedSection[] {
  const toks = tokenize(text);
  const p = new Parser(toks, table);
  const sections: ParsedSection[] = [];
  while (p.peek()) {
    p.expectIdent('SECTION');
    p.next(); // 번호(표시용, 파싱에 쓰지 않음)
    p.expectSym('{');
    const triggers: ParsedTrigger[] = [];
    while (!(p.peek()?.k === 'sym' && p.peek()?.v === '}')) triggers.push(parseTriggerBlock(p));
    p.expectSym('}');
    sections.push({ triggers });
  }
  return sections;
}

/** doc 의 헤더/청크는 그대로 두고 섹션들만 텍스트에서 다시 만든 것으로 바꾼다. */
export function encodeEexFileFromParsedSections(doc: WDoc, parsed: ParsedSection[]): Uint8Array {
  const header = Uint8Array.of(0x45, 0x45, 0x58, 0, doc.verMajor, doc.verMinor);
  const chunkParts: Uint8Array[] = [];
  for (const c of doc.chunks) {
    chunkParts.push(u16le(c.type), u16le(c.size));
    if (c.type !== 0) chunkParts.push(c.data);
  }
  const chunkBytes = concat(...chunkParts);
  const sectionBytesList = parsed.map(encodeParsedSection);
  const count = parsed.length;
  const tableStart = header.length + chunkBytes.length;
  const offs: number[] = [];
  let pos = tableStart + 4 * count;
  for (const sb of sectionBytesList) {
    offs.push(pos);
    pos += sb.length;
  }
  const table = concat(...offs.map(u32le));
  return concat(header, chunkBytes, table, ...sectionBytesList);
}
