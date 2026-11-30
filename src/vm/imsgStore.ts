// IMSG.E5(시스템 메시지 932줄) 보관소. GameState 필드로 두면 세이브 직렬화(saveData.ts TRANSIENT_FIELDS)에 걸리므로
// GameState 를 열쇠로 하는 WeakMap 에 둔다. gameLoop.ensureBattleData 가 전투 데이터와 함께 한 번 읽는다.
// 쓰임: 퇴각 대사(IMSG[650 + 장수], `0x40c3fd`)·필살 대사(IMSG[700…], `0x40c4b2`) — battle/critLine.ts.
import { imsgText } from '../battle/critLine.js';
import type { GameState } from './state.js';

const store = new WeakMap<GameState, readonly string[]>();

export function setImsg(state: GameState, lines: readonly string[]): void {
  store.set(state, lines);
}

export function hasImsg(state: GameState): boolean {
  return store.has(state);
}

/** IMSG[idx] 본문("\n" → 줄바꿈). 못 읽었거나 빈 줄이면 null. */
export function imsgLine(state: GameState, idx: number): string | null {
  const raw = store.get(state)?.[idx];
  return raw ? imsgText(raw) : null;
}
