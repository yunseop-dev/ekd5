// 헤드리스 자동 플레이용 "전투 스크립트 읽기"(균형 조사, balance 브랜치). S 파일의 戦中処理 섹션(섹션 1) 트리거를
// 읽어 플레이어 전략이 쓸 정보를 뽑는다 — 엔진(src/)은 건드리지 않는다.
// - 승리 트리거 = 본문에 END_BATTLE(0x49)이 있고 GAME_OVER(0x0e)는 없는 트리거. 그 조건에서
//   COND_UNIT_IN_AREA(0x26)/COND_UNIT_AT(0x25) → "그 유닛을 그 구역에 보내라", COND_ADJACENT(0x2e) → "둘을 붙여라",
//   COND_PERSON_STAT(0x36, k=7, 0, ==) → "그 장수를 쓰러뜨려라".
// - 패배 트리거 = 본문에 GAME_OVER 가 있는 트리거. 조건이 모두 참이 되면 곧 게임 오버(안전망이 미리 본다). 적군 유닛의
//   구역 도달 조건(예: S_38 번성 (17,13), S_34 요새)은 "막아야 할 칸"으로도 쓴다.
// 근거: map 노트 0.7(전투 조건 opcode), scene 노트 10.4(GAME_OVER 는 같은 본문을 끝까지 실행).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BattleSession } from '../../src/battle/session.js';
import type { Rect } from '../../src/battle/victory.js';
import { type Instruction, type Trigger, section, sections } from '../../src/data/eex.js';
import type { SceneRenderer } from '../../src/scene/renderer.js';
import { evalCond } from '../../src/vm/cond.js';
import type { GameState } from '../../src/vm/state.js';
import { DATA_DIR } from '../helpers.js';

export const UNIT_ANY = 0x400;
export const UNIT_ANY_ALLY = 0x401;
export const UNIT_ANY_ENEMY = 0x402;

export interface ReachGoal {
  unit: number; // 장수 ID 또는 0x401(아군 아무나)
  rect: Rect;
  /** 위치와 무관한 조건(플래그·변수 등) — 모두 참일 때만 지금 유효한 목표로 본다. */
  gate: Instruction[];
}

export interface AdjacentGoal {
  a: number;
  b: number;
  gate: Instruction[];
}

export interface DefendGoal {
  /** 이 칸/구역에 적이 들어오면 진다. */
  rect: Rect;
  gate: Instruction[];
}

export interface BattleScript {
  victory: Trigger[];
  loss: Trigger[];
  reach: ReachGoal[];
  adjacent: AdjacentGoal[];
  killTargets: number[];
  defend: DefendGoal[];
}

const POSITIONAL = new Set([0x25, 0x26, 0x2e, 0x36, 0x3f, 0x40, 0x41, 0x42, 0x43]);

function val(a: unknown): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return 0xffff;
}

function bodyHas(body: readonly Instruction[], op: number): boolean {
  return body.some((i) => i[1] === op || (i[1] === 1 && Array.isArray(i[2][0]) && (i[2][0] as unknown[])[0] === 'cond' && ((i[2][0] as unknown[])[1] as Instruction)[1] === op));
}

const cache = new Map<number, BattleScript>();

/** S_xx 의 戦中処理(섹션 1) 트리거를 읽어 목표·패배 조건을 뽑는다(전투 번호별로 캐시). */
export function loadBattleScript(mapIndex: number): BattleScript {
  const hit = cache.get(mapIndex);
  if (hit) return hit;
  const empty: BattleScript = { victory: [], loss: [], reach: [], adjacent: [], killTargets: [], defend: [] };
  let d: Uint8Array;
  try {
    d = new Uint8Array(readFileSync(join(DATA_DIR, `S_${String(mapIndex).padStart(2, '0')}.EEX`)));
  } catch {
    cache.set(mapIndex, empty);
    return empty;
  }
  const offs = sections(d);
  if (offs.length < 2) {
    cache.set(mapIndex, empty);
    return empty;
  }
  const end = offs.length > 2 ? offs[2]! : d.length;
  const trigs = section(d, offs[1]!, end, false);
  const out: BattleScript = { victory: [], loss: [], reach: [], adjacent: [], killTargets: [], defend: [] };
  for (const t of trigs) {
    const gate = t.conds.filter((c) => !POSITIONAL.has(c[1]));
    const isLoss = bodyHas(t.body, 0x0e);
    const isWin = !isLoss && bodyHas(t.body, 0x49);
    if (isLoss) out.loss.push(t);
    if (isWin) out.victory.push(t);
    for (const c of t.conds) {
      const a = c[2];
      if (c[1] === 0x26 || c[1] === 0x25) {
        const unit = val(a[0]);
        const rect: Rect = c[1] === 0x26 ? { x1: val(a[1]), y1: val(a[2]), x2: val(a[3]), y2: val(a[4]) } : { x1: val(a[1]), y1: val(a[2]), x2: val(a[1]), y2: val(a[2]) };
        if (isWin && unit !== UNIT_ANY_ENEMY) out.reach.push({ unit, rect, gate });
        if (isLoss && (unit === UNIT_ANY_ENEMY || unit >= 26)) out.defend.push({ rect, gate });
      } else if (c[1] === 0x2e && isWin) {
        out.adjacent.push({ a: val(a[0]), b: val(a[1]), gate });
      } else if (c[1] === 0x36 && isWin && val(a[1]) === 7 && val(a[2]) === 0) {
        const p = val(a[0]);
        if (!out.killTargets.includes(p)) out.killTargets.push(p);
      }
    }
  }
  cache.set(mapIndex, out);
  return out;
}

const NULL_RENDERER = {} as SceneRenderer;

/** 조건 목록이 지금 모두 참인가(evalCond 재사용 — CHOICE 류는 패배·목표 조건에 나오지 않는다). */
export async function allTrue(conds: readonly Instruction[], state: GameState): Promise<boolean> {
  for (const c of conds) if (!(await evalCond(c, state, NULL_RENDERER))) return false;
  return true;
}

/**
 * 패배 트리거 중 하나라도 조건이 모두 참인가. projectPhase 를 주면 그 페이즈(와 턴)로 잠시 바꿔서 본다 —
 * "다음 페이즈 시작 때 검사될 조건"(예: S_38 의 "20턴 적군 페이즈 + 플래그")을 미리 보기 위해.
 */
export async function lossImminent(session: BattleSession, state: GameState, project?: { phase: 0 | 1 | 2; turn: number }): Promise<boolean> {
  const script = loadBattleScript(session.mapIndex);
  if (script.loss.length === 0) return false;
  const savedPhase = session.phase;
  const savedTurn = session.turn;
  if (project) {
    session.phase = project.phase;
    session.turn = project.turn;
  }
  try {
    for (const t of script.loss) {
      // COND_DEFEAT 는 안전망의 wouldBeDefeated 가 따로 본다(퇴장 처리 전 HP 0 찰나까지). 여기선 나머지 패배 조건만.
      if (t.conds.some((c) => c[1] === 0x43)) continue;
      if (await allTrue(t.conds, state)) return true;
    }
    return false;
  } finally {
    session.phase = savedPhase;
    session.turn = savedTurn;
  }
}
