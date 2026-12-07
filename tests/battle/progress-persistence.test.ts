// phase 2b 6번 요구사항: 전투가 끝난 뒤 장수(≤25) 레벨/경험치가 GameState.personProgress 를 거쳐 다음
// 전투의 시작 레벨/경험치로 이어지는지. 근거: formula-notes 0.6(경험치 대상 id<=25), session.ts
// progressSnapshot()/BattleSessionInit.progress, battleOps.ts finalizeBattle, executor.ts runFile.
import { describe, expect, it } from 'vitest';
import type { Class, MoveRow, Person } from '../../src/data/master.js';
import { addExp } from '../../src/battle/exp.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

function flatMap(w: number, h: number) {
  return { w, h, terrain: new Uint8Array(w * h).fill(0) };
}

const CLASS: Class = { move: 4, attackRange: 0, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));

function person(id: number, level: number): Person {
  return {
    name: `p${id}`,
    faceBase: 0,
    gfxByte: 0,
    criticalLineType: 0,
    aptitudes: [40, 40, 40, 40, 40],
    hpBase: 100,
    mpBase: 10,
    classId: 0,
    level,
    exp: 0,
    weaponId: 255,
    armorId: 255,
  };
}

function makeSession(progress?: Map<number, { level: number; exp: number }>): BattleSession {
  const persons = [person(0, 1)];
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 0, y: 0, faction: Faction.Player };
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: flatMap(5, 5),
    persons,
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items: [],
    progress,
  });
}

describe('전투 간 레벨/경험치 영속화(progressSnapshot/progress)', () => {
  it('첫 전투에서 경험치를 얻으면 progressSnapshot()에 조조(id0)가 담긴다', () => {
    const s1 = makeSession();
    const cheng = s1.unitOfPerson(0)!;
    expect(cheng.level).toBe(1);
    expect(cheng.exp).toBe(0);
    addExp(cheng, 45); // 레벨업 없이 exp만 쌓인다(45 < 100).
    const snap = new Map(s1.progressSnapshot());
    // 병과도 영속화(JOIN_PARTY 단계 올림·클래스 업). 누적 성장도 남는다 — 합류 기록이 없는 Lv1 이므로
    // "Lv1 에 합류" 대체값 1 × g(자질 40 = A → (3+3)>>1 = 3, HP 5, MP 1).
    expect(snap.get(0)).toEqual({ level: 1, exp: 45, classId: 0, growth: [3, 3, 3, 3, 3, 5, 1] });
  });

  it('레벨업까지 경험치를 얻으면 레벨·경험치(초과분) 둘 다 스냅샷에 반영된다', () => {
    const s1 = makeSession();
    const cheng = s1.unitOfPerson(0)!;
    const levelUps = addExp(cheng, 245); // 100*2 소비 + 레벨 2 → 45 남음.
    expect(levelUps).toBe(2);
    expect(cheng.level).toBe(3);
    expect(cheng.exp).toBe(45);
    const snap = new Map(s1.progressSnapshot());
    // 레벨업 2번 = 성장 2 × g 를 더 쌓는다(Person_LevelUp 0x407758).
    expect(snap.get(0)).toEqual({ level: 3, exp: 45, classId: 0, growth: [9, 9, 9, 9, 9, 15, 3] });
  });

  it('다음 전투(BattleSession.create)가 progress 를 받으면 마스터 고정 레벨(1) 대신 이어받은 값으로 시작한다', () => {
    const s1 = makeSession();
    const cheng1 = s1.unitOfPerson(0)!;
    addExp(cheng1, 245);
    const progress = new Map(s1.progressSnapshot());

    const s2 = makeSession(progress);
    const cheng2 = s2.unitOfPerson(0)!;
    expect(cheng2.level).toBe(3); // 마스터 person.level(1)이 아니라 progress 값.
    expect(cheng2.exp).toBe(45);
    // 레벨 3으로 다시 계산된 HP/MP(누적 성장 반영) — 레벨 1 때보다 커야 한다.
    const s0 = makeSession();
    expect(cheng2.maxHp).toBeGreaterThan(s0.unitOfPerson(0)!.maxHp);
  });

  it('progress 가 없으면(새 게임) 마스터 기본 레벨·경험치(0)로 시작한다 — 기존 호출부 호환', () => {
    const s = makeSession();
    const cheng = s.unitOfPerson(0)!;
    expect(cheng.level).toBe(1);
    expect(cheng.exp).toBe(0);
  });
});
