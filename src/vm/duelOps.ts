// 일기토 opcode(0x68 DUEL_START, 0x60 DUEL_TALK, 0x61 DUEL_BANNER, 0x62 DUEL_RESULT, 0x63 DUEL_SAY, 0x64 DUEL_ACT,
// 0x65 DUEL_CLASH2, 0x66 DUEL_CLASH3, 0x5f DUEL_END). 근거: ekd5-battle-notes-map.md 「8. 일기토 op」.
// 핸들러(디스패처 표 `0x4134ff`): 0x68 `0x41993b`, 0x60 `0x419a02`, 0x61 `0x419aae`, 0x62 `0x419ac2`, 0x63 `0x419b07`,
// 0x64 `0x419bbc`, 0x65 `0x419c2c`, 0x66 `0x419ccc`, 0x5f `0x4199ee` — 모두 인자를 읽어 일기토 객체 `0x4be3f8` 의 메서드를 부른다.
// 모델(좌우 배정·경험치)은 battle/duel.ts, 화면은 SceneRenderer.duel(명령) 하나로 넘긴다(시간·그림은 scene/duelPlan.ts).
import type { BattleSession } from '../battle/session.js';
import { type DuelSide, type DuelState, finishDuel, settleDuel, startDuel } from '../battle/duel.js';
import type { Arg } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import type { GameState } from './state.js';

export const DUEL_OPS: ReadonlySet<number> = new Set([0x5f, 0x60, 0x61, 0x62, 0x63, 0x64, 0x65, 0x66, 0x68]);

/** 전투 세션마다 진행 중인 일기토(원작은 전역 객체 하나, +0 = 활성). */
const duels = new WeakMap<BattleSession, DuelState>();

/** 테스트·디버그용: 지금 진행 중인 일기토. */
export function activeDuel(session: BattleSession): DuelState | undefined {
  return duels.get(session);
}

/** 인자 값. 태그가 달라 생략된 인자(['omit', tag])는 null — 원작 핸들러는 그때 0x8000 을 받아 아무것도 하지 않는다(반환 5). */
function num(a: Arg | undefined): number | null {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return null;
}
function str(a: Arg | undefined): string | null {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'string') return a[1];
  return null;
}
const sideOf = (v: number): DuelSide => (v !== 0 ? 1 : 0);

/**
 * 일기토 op 하나를 실행한다. 일기토 op 가 아니면 false. 전투 밖이거나 일기토가 시작되지 않았으면(0x68 실패) 아무것도 하지
 * 않고 true(원작 0x60 은 +0 을 보고 건너뛰고, 나머지는 그리기만 하므로 화면이 없는 여기서는 건너뛰는 것과 같다).
 */
export async function execDuelOp(op: number, args: Arg[], state: GameState, r: SceneRenderer): Promise<boolean> {
  if (!DUEL_OPS.has(op)) return false;
  const s = state.battle;
  if (!s) return true;
  if (op === 0x68) {
    // DUEL_START(장수 A tag2, 장수 B tag2) → `0x44bb1f`.
    const a = num(args[0]);
    const b = num(args[1]);
    duels.delete(s);
    if (a === null || b === null) return true;
    const duel = startDuel(s, a, b, state.partyMembers);
    if (!duel) return true;
    duels.set(s, duel);
    await r.duel({ kind: 'start', sides: duel.sides });
    return true;
  }
  const duel = duels.get(s);
  if (!duel) return true;
  switch (op) {
    case 0x60: {
      // DUEL_TALK(편 tag38, 대사 tag5, 자세 tag76) → `0x44b600`: 등장 → 자세(≠0) → `0x44532f`(편, 대사, 자동 1).
      const side = num(args[0]);
      const text = str(args[1]);
      const act = num(args[2]);
      if (side === null || text === null || act === null) return true;
      await r.duel({ kind: 'talk', side: sideOf(side), text, act: act & 0xff });
      return true;
    }
    case 0x61:
      // DUEL_BANNER(인자 없음) → `0x44b175` "승 부".
      await r.duel({ kind: 'banner' });
      return true;
    case 0x62: {
      // DUEL_RESULT(승자 tag38) → `0x44b25a`: 진 쪽 회색, 오른쪽이 이기면 경험치 계산.
      const side = num(args[0]);
      if (side === null) return true;
      const winner = sideOf(side);
      settleDuel(s, duel, winner);
      await r.duel({ kind: 'result', winner });
      return true;
    }
    case 0x63: {
      // DUEL_SAY(편 tag38, 대사 tag5, 자동 tag38) → `0x44532f`.
      const side = num(args[0]);
      const text = str(args[1]);
      const auto = num(args[2]);
      if (side === null || text === null || auto === null) return true;
      await r.duel({ kind: 'say', side: sideOf(side), text, auto: auto !== 0 });
      return true;
    }
    case 0x64: {
      // DUEL_ACT(편 tag38, 자세 tag76) → `0x44a6a4`.
      const side = num(args[0]);
      const act = num(args[1]);
      if (side === null || act === null) return true;
      await r.duel({ kind: 'act', side: sideOf(side), act: act & 0xff });
      return true;
    }
    case 0x65:
    case 0x66: {
      // DUEL_CLASH2(편 tag38, 종류 tag77, 기 모으기 tag38) → `0x44a514` / DUEL_CLASH3(편, 종류 tag78, 막기 tag38) → `0x44a5fb`.
      const side = num(args[0]);
      const k = num(args[1]);
      const flag = num(args[2]);
      if (side === null || k === null || flag === null) return true;
      await r.duel({ kind: 'clash', side: sideOf(side), family: op === 0x65 ? 2 : 3, k: k & 0xff, s: flag });
      return true;
    }
    case 0x5f: {
      // DUEL_END(인자 없음) → `0x44ba60`: 화면 걷기·BGM 복귀 → 오른쪽이 아군이면 경험치.
      const exp = finishDuel(s, duel);
      duels.delete(s);
      await r.duel({ kind: 'end', exp, ...(exp && { foeSlot: duel.sides[0].slot }) });
      return true;
    }
    default:
      return true;
  }
}
