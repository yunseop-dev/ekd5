// 회귀 테스트: "S_01에서 조조가 조조가 조작 불가(actionDone 고착)" 조사(integ, battle-wire 보고)에서 나온
// 핵심 불변식 — 아군 페이즈가 새로 시작하면(startPhase(0)) 맵 위 유닛이든 퇴각/사망한 유닛이든 전원
// actionDone/moveDone 이 false 로 되돌아가야 한다. 어느 한 유닛이라도 이전 페이즈의 값을 그대로 들고
// 있으면 다음 턴에 플레이어가 그 유닛을 조작할 수 없다(trySelectBattleUnit의 "행동이 이미 끝났습니다" 분기).
import { describe, expect, it } from 'vitest';
import type { Class, MoveRow, Person } from '../../src/data/master.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction, UnitStatus } from '../../src/battle/types.js';

function flatMap(w: number, h: number) {
  return { w, h, terrain: new Uint8Array(w * h).fill(0) };
}

const CLASS: Class = { move: 4, attackRange: 0, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));

function person(id: number): Person {
  return { name: `p${id}`, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40], hpBase: 100, mpBase: 10, classId: 0, level: 1, exp: 0, weaponId: 255, armorId: 255 };
}

describe('startPhase(0) 는 모든 유닛(사망·퇴각 포함)의 actionDone/moveDone 을 되돌린다', () => {
  it('맵 위 유닛이 행동을 마친 뒤 다음 아군 페이즈가 시작되면 actionDone/moveDone 이 false 로 풀린다', () => {
    const persons = [person(0), person(1)];
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 0, y: 0, faction: Faction.Player };
    records[1] = { ...emptyDeployRecord(), personId: 1, x: 1, y: 0, faction: Faction.Player };
    const s = BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
      mapIndex: 0,
      grid: flatMap(5, 5),
      persons,
      classes: CLASSES,
      moveTable: MOVE_TABLE,
      items: [],
    });
    const cheng = s.unitOfPerson(0)!;
    const ally = s.unitOfPerson(1)!;

    s.startPhase(0);
    s.markActionDone(cheng.slot); // 조조가 "대기" 등으로 행동을 마쳤다 — actionDone/moveDone = true.
    expect(cheng.actionDone).toBe(true);
    expect(cheng.moveDone).toBe(true);
    expect(ally.actionDone).toBe(false); // 다른 유닛은 아직.

    s.startPhase(1); // 우군 페이즈로 넘어가도 phase 0 에서 끝낸 값은 그대로 남는다(다음 phase 0 전까지).
    s.startPhase(2); // 적군 페이즈.

    // 다음 턴의 아군 페이즈 시작 — 조조가 지난 턴에 행동을 마쳤어도 반드시 다시 조작할 수 있어야 한다.
    s.startPhase(0);
    expect(cheng.actionDone).toBe(false);
    expect(cheng.moveDone).toBe(false);
    expect(ally.actionDone).toBe(false);
    expect(ally.moveDone).toBe(false);
  });

  it('퇴각·사망한 유닛도 startPhase(0) 가 actionDone/moveDone 을 되돌린다(다음 전투/조회 때 stale 값이 남지 않음)', () => {
    const persons = [person(0), person(1)];
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 0, y: 0, faction: Faction.Player };
    records[1] = { ...emptyDeployRecord(), personId: 1, x: 1, y: 0, faction: Faction.Player };
    const s = BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
      mapIndex: 0,
      grid: flatMap(5, 5),
      persons,
      classes: CLASSES,
      moveTable: MOVE_TABLE,
      items: [],
    });
    const ally = s.unitOfPerson(1)!;
    s.startPhase(0);
    s.markActionDone(ally.slot);
    s.withdraw(ally.slot, true); // 전투 중 사망(상태 4) — actionDone/moveDone 은 손대지 않는다(markActionDone 값 그대로).
    expect(ally.status).toBe(UnitStatus.Dead);
    expect(ally.actionDone).toBe(true);

    s.startPhase(0); // 다음 턴: 죽은 유닛이라도 플래그 자체는 풀려 있어야 한다(조회·디버그 표시 등에서 혼동 방지).
    expect(ally.actionDone).toBe(false);
    expect(ally.moveDone).toBe(false);
  });
});
