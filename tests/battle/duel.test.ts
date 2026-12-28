// 일기토(0x68·0x60~0x66·0x5f): 좌우 배정·경험치(모델), 화면 계획(duelPlan.ts), VM 명령 순서(합성 세션, 데이터 없이).
// 근거: ekd5-battle-notes-map.md 「8. 일기토 op」.
import { describe, expect, it } from 'vitest';
import { assignDuelSides, finishDuel, settleDuel, startDuel } from '../../src/battle/duel.js';
import { BattleSession } from '../../src/battle/session.js';
import { type DeployRecord, Faction, emptyDeployRecord } from '../../src/battle/types.js';
import type { Arg } from '../../src/data/eex.js';
import { DUEL_BOX, DUEL_FIGHTER_X, balloonPages, drawX, initialStage, marchSe, walkSe, walkTicks, planAct, planAppear, planClash, planResult } from '../../src/scene/duelPlan.js';
import { activeDuel, execDuelOp } from '../../src/vm/duelOps.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function rec(personId: number, x: number, y: number, faction: Faction): DeployRecord {
  return { ...emptyDeployRecord(), personId, x, y, faction };
}

function setup(enemyLeader: number | null = null): { state: GameState; s: BattleSession; r: FakeRenderer } {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 5, 5, Faction.Player); // 조조
  records[1] = rec(6, 6, 5, Faction.Player); // 하후연
  records[15] = rec(3, 2, 2, Faction.Ally); // 관우(우군)
  records[35] = rec(134, 3, 2, Faction.Enemy); // 화웅
  records[36] = rec(36, 7, 5, Faction.Enemy); // 황충
  const s = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain: new Uint8Array(144).fill(0) },
    persons: [],
    classes: [],
    moveTable: [],
  });
  const state = new GameState();
  state.battle = s;
  return { state, s, r: new FakeRenderer() };
}

const t = (tag: number, v: number | string): Arg => [tag, v];

describe('좌우 배정(0x44bb1f)', () => {
  it('조조군 소속이면 오른쪽(1), 둘 다 아니면 A 의 슬롯이 아군측(<35)이면 A 가 오른쪽', () => {
    const party = new Set([6]);
    const slot = (p: number) => ({ 3: 15, 134: 35, 6: 1, 36: 36 })[p] ?? null;
    expect(assignDuelSides(6, 36, (p) => party.has(p), slot)).toEqual([36, 6]);
    expect(assignDuelSides(36, 6, (p) => party.has(p), slot)).toEqual([36, 6]);
    expect(assignDuelSides(3, 134, () => false, slot)).toEqual([134, 3]); // S_01 관우(우군 슬롯 15)
    expect(assignDuelSides(134, 3, () => false, slot)).toEqual([134, 3]); // A 가 적 슬롯 → 오른쪽 = B
    expect(assignDuelSides(3, 3, () => false, slot)).toBeNull();
    expect(assignDuelSides(0x200, 3, () => false, slot)).toBeNull();
  });

  it('유닛이 없으면 시작하지 않는다(0x479ccc 0xFF)', () => {
    const { s } = setup();
    expect(startDuel(s, 3, 999, new Set())).toBeNull();
    expect(startDuel(s, 3, 134, new Set())?.sides.map((x) => x.personId)).toEqual([134, 3]);
  });
});

describe('경험치(0x44b25a·0x44ba60)', () => {
  it('오른쪽 아군이 이기면 물리 격파 식, 적 총대장이면 두 배, 끝에서 적용', () => {
    const { s } = setup();
    const d = startDuel(s, 6, 36, new Set([6]))!;
    s.units[1]!.level = 10;
    s.units[1]!.exp = 50;
    s.units[36]!.level = 12;
    d.sides[0].level = 12;
    settleDuel(s, d, 1);
    expect(d.exp).toBe(8 * 2 + 32);
    expect(finishDuel(s, d)).toMatchObject({ slot: 1, personId: 6, exp: 48, levelUps: 0, growth: { before: { exp: 50 }, after: { exp: 98 } } });
    expect(s.units[1]!.exp).toBe(98);

    const s2 = setup(36).s;
    const d2 = startDuel(s2, 6, 36, new Set([6]))!;
    s2.units[1]!.level = 20;
    s2.units[36]!.level = 15;
    settleDuel(s2, d2, 1);
    expect(d2.exp).toBe(2 * Math.max(32 - 4 * 5, 10));
  });

  it('왼쪽이 이기거나 오른쪽이 우군이면 경험치 없음', () => {
    const { s } = setup();
    const d = startDuel(s, 6, 36, new Set([6]))!;
    settleDuel(s, d, 0);
    expect(d.exp).toBe(0);
    expect(finishDuel(s, d)).toBeNull();
    const d2 = startDuel(s, 3, 134, new Set())!; // 관우 = 우군
    settleDuel(s, d2, 1);
    expect(d2.exp).toBe(0);
    expect(finishDuel(s, d2)).toBeNull();
  });
});

describe('화면 계획(duelPlan.ts)', () => {
  it('배치: 틀 624×384, 장수 x 168/360(맵 창 (0,56)~(624,440) 과 겹친다)', () => {
    expect(DUEL_BOX).toEqual({ x0: 0, y0: 56, x1: 624, y1: 440 });
    expect(DUEL_FIGHTER_X).toEqual([168, 360]);
  });

  it('등장: 하얀색 15→0 16장 + 5틱, 옆모습(왼쪽 편은 반전)', () => {
    const st = initialStage([0, 0]);
    const fr = planAppear(st, 0);
    expect(fr.map((f) => f.f[0].flash)).toEqual([15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0]);
    expect(fr.at(-1)!.ms).toBe(250);
    expect(st.f[0].img).toEqual({ file: 'mov', frame: 8, flip: true });
  });

  it('자세 2(달리기) 96px, 3(걷기) 32px, 4(물러남) −32px, 1(뒤돌기) 방향 반대', () => {
    const st = initialStage([9, 9]); // 병과 9 = 기병 계열(3) → 이동음 SE24
    const run = planAct(st, 0, 2);
    expect(st.f[0].x).toBe(168 + 96);
    expect(run.map((f) => f.se)).toEqual([[24], [24], [24], [24]]);
    expect(run.map((f) => f.ms)).toEqual([50, 50, 50, 0]);
    planAct(st, 1, 3);
    expect(st.f[1].x).toBe(360 - 32);
    planAct(st, 1, 4);
    expect(st.f[1].x).toBe(360);
    planAct(st, 1, 1);
    expect(st.f[1].facing).toBe(1);
    expect(st.f[1].img).toEqual({ file: 'mov', frame: 8, flip: true });
    expect(planAct(st, 0, 13).at(-1)!.f[0].img).toBeNull();
    expect(planAct(st, 0, 16)).toEqual([]);
    expect(marchSe(0)).toBe(24);
    expect(marchSe(3)).toBe(23);
  });

  it('전투 걷기 소리는 옮겨 간 칸의 지형이 먼저(`0x4414fb` 표 `0x4415f1`)', () => {
    expect([2, 7, 9, 10, 13].map((t) => walkSe(3, t))).toEqual([27, 26, 29, 28, 29]);
    expect([0, 1, 3, 8, 11, 12, 20].map((t) => walkSe(3, t))).toEqual([23, 23, 23, 23, 23, 23, 23]);
    expect([walkSe(0, 7), walkSe(0, 0), walkSe(46, 0), walkSe(0, null)]).toEqual([26, 24, null, 24]);
  });

  it('전투 걷기 틱 수(`0x4444f1`): 기마 1·2·4, 그 밖 1·4·8', () => {
    expect([0, 1, 2].map((v) => walkTicks(0, v as 0 | 1 | 2))).toEqual([1, 2, 4]);
    expect([0, 1, 2].map((v) => walkTicks(3, v as 0 | 1 | 2))).toEqual([1, 4, 8]);
  });

  // 결함 4(이동 무음): animateBattleWalk 가 칸마다 재생하는 marchSe 가 모든 병과 계열을 제대로 가르는지.
  it('이동음: 기병 계열 SE24, 포차·수송 계열 SE25, 선인 없음, 그 밖 SE23', () => {
    expect(marchSe(0)).toBe(24); // 계열 0 군주
    expect(marchSe(33)).toBe(24); // 계열 11 기마책사
    expect(marchSe(39)).toBe(24); // 계열 13 서량기병
    expect(marchSe(12)).toBe(24); // 계열 4 궁기병
    expect(marchSe(15)).toBe(25); // 계열 5 포차
    expect(marchSe(47)).toBe(25); // 계열 21 물자대
    expect(marchSe(48)).toBe(25); // 계열 22 식량대
    expect(marchSe(46)).toBeNull(); // 계열 20 선인
    expect(marchSe(3)).toBe(23); // 계열 1 보병
    expect(marchSe(6)).toBe(23); // 계열 2 궁병
  });

  it('공방 0x65 k4: 공격자가 192px 건너편으로, 상대는 같은 쪽을 봄 / k2: 상대 96px 밀림 / 0x66 k0: 둘 다 32px', () => {
    const st = initialStage([3, 3]);
    planClash(st, 1, 2, 4, 0);
    expect(st.f[1].x).toBe(360 - 192);
    expect(st.f[0].facing).toBe(3);
    const st2 = initialStage([3, 3]);
    const fr = planClash(st2, 0, 2, 2, 1);
    expect(st2.f[1].x).toBe(360 + 96);
    expect(fr.filter((f) => f.se?.includes(33)).length).toBe(2); // 기 모으기: 앞 자세 두 장마다 SE33
    expect(fr.filter((f) => f.se?.includes(31)).length).toBe(2);
    const st3 = initialStage([3, 3]);
    const fr3 = planClash(st3, 1, 3, 0, 0);
    expect([st3.f[0].x, st3.f[1].x]).toEqual([168 - 32, 360 - 32]);
    expect(fr3.filter((f) => f.se?.includes(36)).length).toBe(2);
    // 궁병(계열 2 = 병과 6~8): 앞 자세 1틱씩 + SE37
    const st4 = initialStage([6, 6]);
    const fr4 = planClash(st4, 0, 2, 0, 1);
    expect(fr4[0]!.se).toEqual([37]);
  });

  it('결과: 진 쪽 회색, 그리기 x 는 틀 안으로 묶임, 말풍선 3줄씩', () => {
    const st = initialStage([0, 0]);
    planResult(st, 1);
    expect([st.f[0].grey, st.f[1].grey]).toEqual([true, false]);
    expect(drawX(0, { file: 'atk', frame: 8, flip: false })).toBe(0);
    expect(drawX(600, { file: 'mov', frame: 8, flip: false })).toBe(624 - 96 - 1);
    expect(balloonPages('a\nb\nc\nd')).toEqual([['a', 'b', 'c'], ['d']]);
    expect(balloonPages('a\nb\nc\n')).toEqual([['a', 'b', 'c']]);
  });
});

describe('VM(duelOps.ts)', () => {
  it('S_01 관우↔화웅 블록 그대로: 명령 순서·경험치 없음(우군)', async () => {
    const { state, s, r } = setup();
    const ops: [number, Arg[]][] = [
      [0x68, [t(2, 3), t(2, 134)]],
      [0x60, [t(38, 1), t(5, '내 이름은 관우'), t(76, 9)]],
      [0x60, [t(38, 0), t(5, '의용군 따위가'), t(76, 8)]],
      [0x61, []],
      [0x64, [t(38, 1), t(76, 0)]],
      [0x63, [t(38, 1), t(5, '간다!'), t(38, 1)]],
      [0x66, [t(38, 1), t(78, 1), t(38, 0)]],
      [0x62, [t(38, 1)]],
      [0x5f, []],
    ];
    for (const [op, args] of ops) expect(await execDuelOp(op, args, state, r)).toBe(true);
    const cmds = r.calls.filter((c) => c.method === 'duel').map((c) => c.args[0] as { kind: string });
    expect(cmds.map((c) => c.kind)).toEqual(['start', 'talk', 'talk', 'banner', 'act', 'say', 'clash', 'result', 'end']);
    expect(cmds[0]).toMatchObject({ sides: [{ personId: 134, side: 0 }, { personId: 3, side: 1 }] });
    expect(cmds[6]).toEqual({ kind: 'clash', side: 1, family: 3, k: 1, s: 0 });
    expect(cmds[8]).toEqual({ kind: 'end', exp: null });
    expect(activeDuel(s)).toBeUndefined();
    expect(await execDuelOp(0x14, [], state, r)).toBe(false);
  });

  it('시작하지 못하면(유닛 없음) 나머지 일기토 op 는 아무것도 하지 않는다 / 생략된 인자는 건너뜀', async () => {
    const { state, r } = setup();
    await execDuelOp(0x68, [t(2, 3), t(2, 999)], state, r);
    await execDuelOp(0x64, [t(38, 1), t(76, 0)], state, r);
    expect(r.calls).toEqual([]);
    await execDuelOp(0x68, [t(2, 3), t(2, 134)], state, r);
    await execDuelOp(0x63, [t(38, 1), t(5, 'x'), ['omit', 4]], state, r);
    expect(r.calls.map((c) => (c.args[0] as { kind: string }).kind)).toEqual(['start']);
  });
});
