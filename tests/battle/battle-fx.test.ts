// 전투 연출 op(0x4f·0x50·0x21·0x4d·0x6b·0x5c·전투 중 0x31)의 모델 효과와 연출 호출 순서(합성 세션, 데이터 없이).
// 근거: ekd5-battle-notes-map.md 「전투 연출 op」.
import { describe, expect, it } from 'vitest';
import { facingToward, oppositeDir } from '../../src/battle/facing.js';
import { BattleSession } from '../../src/battle/session.js';
import { Ailment, type DeployRecord, Faction, TERRAIN_FIRE, UnitStatus, emptyDeployRecord } from '../../src/battle/types.js';
import { meffForAilment, meffForBuff, execBattleFxOp } from '../../src/vm/battleFx.js';
import type { Arg } from '../../src/data/eex.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function rec(personId: number, x: number, y: number, faction: Faction, scriptDir = 0): DeployRecord {
  return { ...emptyDeployRecord(), personId, x, y, faction, scriptDir };
}

function setup(): { state: GameState; s: BattleSession; r: FakeRenderer } {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 5, 5, Faction.Player, 1); // 조조, 스크립트 방향 1 = 런타임 1(오른쪽, 항등)
  records[15] = rec(32, 5, 2, Faction.Ally); // 유비: 조조 바로 위 3칸
  records[35] = rec(146, 8, 6, Faction.Enemy); // 장보: 오른쪽 3, 아래 1
  records[36] = rec(147, 9, 9, Faction.Enemy);
  records[37] = rec(480, 0, 0, Faction.Enemy);
  const terrain = new Uint8Array(144).fill(3);
  const s = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain },
    persons: [],
    classes: [],
    moveTable: [],
  });
  const state = new GameState();
  state.battle = s;
  return { state, s, r: new FakeRenderer() };
}

const t = (tag: number, v: number): Arg => [tag, v];
const OMIT = 0xffff;
const methods = (r: FakeRenderer) => r.calls.map((c) => c.method);

describe('방향 계산(0x43737a)', () => {
  it('세로 거리가 더 클 때만 위/아래, 같거나 작으면 좌우', () => {
    expect(facingToward(5, 5, 5, 2)).toBe(0);
    expect(facingToward(5, 5, 8, 6)).toBe(1);
    expect(facingToward(5, 5, 4, 9)).toBe(2);
    expect(facingToward(5, 5, 2, 2)).toBe(3); // |dx| == |dy| → 가로
    expect(facingToward(1, 1, 1, 1)).toBeNull();
    expect(oppositeDir(0)).toBe(2);
    expect(oppositeDir(1)).toBe(3);
  });
});

describe('0x4f UNIT_FACE', () => {
  it('B 를 바라보게: 화면맞춤(기본) → 8틱 → SE06 → 방향 → 8틱(기본)', async () => {
    const { state, s, r } = setup();
    const cao = s.unitOfPerson(0)!;
    expect(cao.dir).toBe(1);
    await execBattleFxOp(0x4f, [t(2, 0), t(2, 32), t(43, OMIT), t(38, OMIT), t(38, OMIT), t(38, OMIT)], state, r);
    expect(cao.dir).toBe(0);
    expect(r.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['battleScrollTo', 5, 5],
      ['wait', 400],
      ['playSe', 6, 1],
      ['wait', 400],
    ]);
  });

  it('이미 그 방향이면 아무것도 안 한다 / 등돌림(s4) / 방향 직접 지정 / 화면맞춤·대기 끔', async () => {
    const { state, s, r } = setup();
    const cao = s.unitOfPerson(0)!;
    await execBattleFxOp(0x4f, [t(2, 0), t(2, 146), t(43, OMIT), t(38, OMIT), t(38, 1), t(38, 1)], state, r);
    expect(r.calls).toEqual([]); // 장보는 오른쪽(이미 오른쪽을 봄)
    await execBattleFxOp(0x4f, [t(2, 0), t(2, 146), t(43, OMIT), t(38, OMIT), t(38, 1), t(38, 1)], state, r);
    cao.dir = 0;
    await execBattleFxOp(0x4f, [t(2, 0), t(2, 146), t(43, OMIT), t(38, 1), t(38, 0), t(38, 0)], state, r);
    expect(cao.dir).toBe(3); // 장보 반대쪽
    expect(methods(r)).toEqual(['playSe']);
    await execBattleFxOp(0x4f, [t(2, 146), t(2, OMIT), t(43, 2), t(38, OMIT), t(38, 0), t(38, 1)], state, r);
    expect(s.unitOfPerson(146)!.dir).toBe(2);
  });
});

describe('0x50 UNIT_ANIM', () => {
  it('화면맞춤 → (앞대기) → 연출 → (뒤대기), 0·11 은 대기 없음', async () => {
    const { state, s, r } = setup();
    const slot = s.unitOfPerson(146)!.slot;
    await execBattleFxOp(0x50, [t(2, 146), t(70, 6), t(38, 0), t(38, 1)], state, r);
    await execBattleFxOp(0x50, [t(2, 146), t(70, 0), t(38, 0), t(38, 0)], state, r);
    await execBattleFxOp(0x50, [t(2, 146), t(70, 11), t(38, 1), t(38, 1)], state, r);
    expect(r.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['battleScrollTo', 8, 6],
      ['battleUnitAnim', slot, 6],
      ['wait', 400],
      ['battleScrollTo', 8, 6],
      ['battleUnitAnim', slot, 0],
      ['battleScrollTo', 8, 6],
      ['battleUnitAnim', slot, 11],
    ]);
  });
});

describe('0x21 MAP_OBJECT', () => {
  it('놓기: 지형 26(불) + 오브젝트 목록, 화면맞춤은 s4, SE19 + 1틱 / 치우기: 지형 복원', async () => {
    const { state, s, r } = setup();
    await execBattleFxOp(0x21, [t(4, 6), t(4, 4), t(16, 0), t(38, 1), t(38, 0)], state, r);
    await execBattleFxOp(0x21, [t(4, 7), t(4, 5), t(16, 0), t(38, 0), t(38, 0)], state, r);
    expect(s.mapObjects.map((o) => [o.x, o.y, o.kind, o.prevTerrain])).toEqual([
      [6, 4, 0, 3],
      [7, 5, 0, 3],
    ]);
    expect(s.terrainAt(6, 4)).toBe(TERRAIN_FIRE);
    expect(r.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['battleScrollTo', 6, 4],
      ['playSe', 19, 'keep'],
      ['wait', 50],
      ['playSe', 19, 'keep'],
      ['wait', 50],
    ]);
    await execBattleFxOp(0x21, [t(4, 6), t(4, 4), t(16, 1), t(38, 0), t(38, OMIT)], state, r);
    expect(s.terrainAt(6, 4)).toBe(3);
    expect(s.mapObjects.length).toBe(1);
  });
});

describe('0x4d UNIT_STATUS_SET', () => {
  it('사각형 + 진영 5(적): 적마다 화면맞춤 → MEFF 48(혼란) → 혼란 비트, 아군은 그대로', async () => {
    const { state, s, r } = setup();
    const args = [t(65, 2), t(2, OMIT), t(4, 0), t(4, 0), t(4, 0), t(4, 11), t(4, 11), t(3, 5), t(47, OMIT), t(24, OMIT), t(48, 8), t(4, 0), t(4, 0)];
    await execBattleFxOp(0x4d, args, state, r);
    for (const id of [146, 147, 480]) expect(s.unitOfPerson(id)!.ailments & Ailment.Confusion).toBe(Ailment.Confusion);
    for (const id of [0, 32]) expect(s.unitOfPerson(id)!.ailments).toBe(0);
    // y 바깥·x 안쪽 순서: (0,0) 황건적7 → (8,6) 장보 → (9,9) 장량
    expect(r.calls.filter((c) => c.method === 'battleEffect').map((c) => c.args)).toEqual([
      [48, 0, 0],
      [48, 8, 6],
      [48, 9, 9],
    ]);
  });

  it('장수 지정 HP 피해(죽지 않음, 효과 없음) / 0x80 해제', async () => {
    const { state, s, r } = setup();
    const u = s.unitOfPerson(146)!;
    u.hp = 100;
    await execBattleFxOp(0x4d, [t(65, 0), t(2, 146), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(3, OMIT), t(47, OMIT), t(24, OMIT), t(48, OMIT), t(4, 80), t(4, 0)], state, r);
    expect(u.hp).toBe(20);
    await execBattleFxOp(0x4d, [t(65, 0), t(2, 146), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(3, OMIT), t(47, OMIT), t(24, OMIT), t(48, OMIT), t(4, 200), t(4, 0)], state, r);
    expect(u.hp).toBe(1);
    expect(r.calls).toEqual([]);
    s.applyAilment(u.slot, 0x18);
    expect(meffForAilment(0x88)).toBe(0x2c);
    s.applyAilment(u.slot, 0x88);
    expect(u.ailments).toBe(0x10);
  });

  it('MEFF 번호 표(0x44080f)', () => {
    expect(meffForAilment(0x02)).toBe(50);
    expect(meffForAilment(0x04)).toBe(51);
    expect(meffForAilment(0x08)).toBe(48);
    expect(meffForAilment(0x18)).toBe(49); // 독이 이긴다
    expect(meffForBuff(0, 3, 6)).toBe(34);
    expect(meffForBuff(5, 3, 0)).toBe(47);
    expect(meffForBuff(1, 3, 3)).toBeNull();
  });
});

describe('0x6b·0x5c·0x31', () => {
  it('BATTLE_EFFECT: 105 = MCALL05 읽기, 109 = 재생 + 4틱, 그 밖 = MEFF', async () => {
    const { state, r } = setup();
    await execBattleFxOp(0x6b, [t(4, 10), t(4, 8), t(75, 105), t(38, 0)], state, r);
    await execBattleFxOp(0x6b, [t(4, 10), t(4, 8), t(75, 109), t(38, 1)], state, r);
    await execBattleFxOp(0x6b, [t(4, 3), t(4, 4), t(75, 7), t(38, 0)], state, r);
    expect(r.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['battleSummonLoad', 5],
      ['battleScrollTo', 10, 8],
      ['battleSummonPlay', 10, 8],
      ['wait', 200],
      ['battleEffect', 7, 3, 4],
    ]);
  });

  it('UNIT_BLINK: 화면맞춤 뒤 강조 켬/끔 × 3(10틱씩) / 전투 중 0x31 = 퇴각', async () => {
    const { state, s, r } = setup();
    const slot = s.unitOfPerson(147)!.slot;
    await execBattleFxOp(0x5c, [t(2, 147)], state, r);
    expect(methods(r)).toEqual(['battleScrollTo', ...Array(3).fill(['battleHighlight', 'wait', 'battleHighlight', 'wait']).flat()]);
    expect(r.calls[1]!.args).toEqual([slot]);
    expect(r.calls[3]!.args).toEqual([null]);
    await execBattleFxOp(0x31, [t(44, 0), t(2, 147), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(3, OMIT)], state, r);
    expect(s.unitOfPerson(147)!.status).toBe(UnitStatus.Retreated);
  });

  it('전투 밖이면 연출 op 는 아무것도 하지 않는다(처리됨으로 본다)', async () => {
    const state = new GameState();
    const r = new FakeRenderer();
    expect(await execBattleFxOp(0x4f, [t(2, 0), t(2, 32)], state, r)).toBe(true);
    expect(await execBattleFxOp(0x60, [], state, r)).toBe(false);
    expect(r.calls).toEqual([]);
  });

  it('세션은 지형 사본을 쓴다(원본 HEXZMAP 배열을 바꾸지 않는다)', () => {
    const terrain = new Uint8Array(4);
    const s = BattleSession.create({
      records: Array.from({ length: 115 }, emptyDeployRecord),
      setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 1 },
      mapIndex: 0,
      grid: { w: 2, h: 2, terrain },
      persons: [],
      classes: [],
      moveTable: [],
    });
    s.placeMapObject(1, 1, 0);
    expect(s.terrainAt(1, 1)).toBe(TERRAIN_FIRE);
    expect(terrain[3]).toBe(0);
  });
});
