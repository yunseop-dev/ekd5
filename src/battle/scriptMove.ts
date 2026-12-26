// 전투 중 PERSON_MOVE(0x32) 모델 쪽. EKD5.EXE `0x45b467`(핸들러 `0x4156d3` 이 전투 중에 부른다):
//   1. 장수로 유닛을 찾는다(`0x458059`). 상태 3(퇴각)이면 목표 좌표만 쓰고 그 칸에 놓는다(`0x45b4a7`~`0x45b4c6`, 걷지 않음).
//   2. 목적지가 맵 밖이면 아무것도 안 한다(`0x45b4d3`~`0x45b4fe`).
//   3. 내부 AI 모드(+0x0E)·플래그(+0x0D)·목표 좌표(+0x09/+0x0A)를 적어 두고, 행동 끝 비트(6)를 지우고 0x80 을 켠 뒤 모드 0.
//   4. 목적지에 다른 유닛이 있으면 가장 가까운 빈 칸(`0x4411b0`), 목표 좌표 = 그 칸(`0x4447e1` — 목표 유닛 +0x08 은 0xFF 로 지워진다).
//   5. AI 본체(`0x43ce0c`)가 0x80 갈래로 걷는다(ai.ts scriptMovePath). 맵 위(상태 2)가 아니거나 혼란이면 본체가 바로 돌아온다.
//   6. 모드·플래그(0x08 비트 빼고)·목표 좌표를 되돌린다(`0x45b5ba`~`0x45b5ef`). 목표 좌표를 되돌릴 때도 `0x4447e1` 을 거치므로
//      목표 유닛(+0x08)은 지워진 채 남는다.
//   7. 태그 43 이 0~3 이면 그 방향을 본다(`0x4069f0`), 아니면 마지막 걸음 방향.
import { scriptMovePath } from './ai.js';
import type { BattleSession } from './session.js';
import { Ailment, type Direction, NO_PERSON, UnitStatus } from './types.js';

export interface ScriptMoveResult {
  slot: number;
  /** 지금 칸부터 도착 칸까지(양 끝 포함). 걷지 않았으면 길이 1. */
  path: { x: number; y: number }[];
}

/** 한 칸 걸음의 방향(0 위, 1 오른쪽, 2 아래, 3 왼쪽). */
function stepDirection(fx: number, fy: number, tx: number, ty: number): Direction | null {
  if (tx > fx) return 1;
  if (tx < fx) return 3;
  if (ty > fy) return 2;
  if (ty < fy) return 0;
  return null;
}

/**
 * 모델을 옮기고 걸을 길을 돌려준다(화면은 호출부가 그 길대로 걷게 한다). 대상 유닛이 없으면 null.
 * runtimeDir = 태그 43(0~3) 또는 null(마지막 걸음 방향).
 */
export function scriptMoveUnit(session: BattleSession, personId: number, x: number, y: number, runtimeDir: Direction | null): ScriptMoveResult | null {
  const u = session.unitOfPerson(personId);
  if (!u) return null;
  if (u.status === UnitStatus.Retreated) {
    u.x = x;
    u.y = y;
    u.aiTargetX = x;
    u.aiTargetY = y;
    u.aiTargetPerson = NO_PERSON;
    return null;
  }
  const g = session.grid;
  if (g && (x < 0 || y < 0 || x >= g.w || y >= g.h)) return null;
  const start = { x: u.x, y: u.y };
  let path: { x: number; y: number }[] = [start];
  if (u.status === UnitStatus.OnMap && (u.ailments & Ailment.Confusion) === 0) {
    // 목적지에 유닛(자기 포함, `0x437a24`)이 있을 때만 근처 빈 칸을 찾는다(`0x45b55f`~`0x45b59f`). 비어 있으면 지형을 따지지 않고
    // 그 칸이 목표다 — 그 병과가 못 들어가는 지형이면 홍수가 닿지 않아 제자리에 남는다.
    const taken = (cx: number, cy: number): boolean => session.units.some((v) => v.status === UnitStatus.OnMap && v.x === cx && v.y === cy);
    const dest = taken(x, y) ? session.nearestFreeCell(x, y, u.slot, taken) : { x, y };
    path = scriptMovePath(session, u, dest);
    const end = path[path.length - 1]!;
    u.x = end.x;
    u.y = end.y;
  }
  // 목표 좌표를 되돌리는 `0x4447e1` 이 목표 유닛을 지운다(모드·좌표·행동 끝 비트는 그대로).
  u.aiTargetPerson = NO_PERSON;
  if (runtimeDir !== null) u.dir = runtimeDir;
  else if (path.length >= 2) {
    const a = path[path.length - 2]!;
    const b = path[path.length - 1]!;
    u.dir = stepDirection(a.x, a.y, b.x, b.y) ?? u.dir;
  }
  return { slot: u.slot, path };
}
