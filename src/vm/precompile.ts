// 트리거 본문(flat Instruction[])을 IF/ELSE 블록 트리로 바꾼다.
// ekd5-analysis.md 4.4: IF <cond> len { ... END }, 거짓이면 Eex_Skip(len)으로 END 뒤까지 건너뜀.
// ELSE(op03)가 조건 자리에 오면 "직전 IF가 거짓일 때만 진입".
import type { Instruction } from '../data/eex.js';

export type Stmt = { kind: 'stmt'; instr: Instruction } | { kind: 'if'; branches: IfBranch[] };
export interface IfBranch {
  /** null = else(직전 조건이 거짓일 때만 진입). */
  cond: Instruction | null;
  body: Stmt[];
}

export class PrecompileError extends Error {}

function buildOffsetIndex(body: Instruction[]): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = 0; i < body.length; i++) m.set(body[i]![0], i);
  const last = body[body.length - 1];
  if (last) m.set(last[0] + 2, body.length); // END는 인자 없이 2바이트 — 끝 센티넬
  return m;
}

function findIndex(idx: Map<number, number>, offset: number, at: number): number {
  const i = idx.get(offset);
  if (i === undefined) throw new PrecompileError(`블록 끝 오프셋을 찾을 수 없음: @${at} target=${offset}`);
  return i;
}

function ifHeaderParts(instr: Instruction): { cond: Instruction; len: number } {
  const args = instr[2];
  const condArg = args[0] as unknown as ['cond', Instruction];
  const lenArg = args[1] as unknown as ['len', number];
  return { cond: condArg[1], len: lenArg[1] };
}

function parseRange(body: Instruction[], idx: Map<number, number>, start: number, end: number): Stmt[] {
  const stmts: Stmt[] = [];
  let i = start;
  while (i < end) {
    const instr = body[i]!;
    const op = instr[1];
    if (op === 0) {
      // END 마커: 블록 경계는 end로 이미 처리되므로 no-op으로 지나간다.
      i += 1;
      continue;
    }
    if (op === 1) {
      const { cond, len } = ifHeaderParts(instr);
      const blockStart = i + 1 < body.length ? body[i + 1]![0] : instr[0] + 4;
      const target = blockStart + len;
      const blockEndIdx = findIndex(idx, target, instr[0]);
      const innerEnd = blockEndIdx - 1; // 마지막 원소(END) 제외
      const thenBody = parseRange(body, idx, i + 1, innerEnd);
      const branches: IfBranch[] = [{ cond, body: thenBody }];
      i = blockEndIdx;
      // 바로 뒤에 ELSE(조건이 op03)인 IF가 오면 같은 if/else로 묶는다.
      for (;;) {
        const nxt = i < end ? body[i] : undefined;
        if (!nxt || nxt[1] !== 1) break;
        const { cond: nCond, len: nLen } = ifHeaderParts(nxt);
        if (nCond[1] !== 3) break;
        const nBlockStart = i + 1 < body.length ? body[i + 1]![0] : nxt[0] + 4;
        const nTarget = nBlockStart + nLen;
        const nEndIdx = findIndex(idx, nTarget, nxt[0]);
        const nInnerEnd = nEndIdx - 1;
        const elseBody = parseRange(body, idx, i + 1, nInnerEnd);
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

/** 트리거 본문을 실행 가능한 Stmt 트리로 바꾼다. */
export function precompileBody(body: Instruction[]): Stmt[] {
  if (body.length === 0) return [];
  const idx = buildOffsetIndex(body);
  return parseRange(body, idx, 0, body.length);
}
