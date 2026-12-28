// 장수 전적(출진수·퇴각수)을 세는 경로 전수. 원작에서 퇴각수를 쓰는 곳은 공용 퇴장 `0x4438a5`(a = 0) 하나, 출진수는 Unit_Init `0x4448a1` 하나다.
// `0x4438a5` 호출부 5곳: HP 0 일괄 `0x44ecd1`, 제한 턴 `0x450fb0`·`0x450fe1`, 장수 지정 퇴장 `0x45c7eb`(0x31·0x53), `0x45c58c`(진영 바꾸기
// `0x45c467` — 부르는 곳이 없는 함수). `0x4448a1` 호출부 6곳: 배치 4곳(`0x44eda2`·`0x44ee07`·`0x44ee51`·`0x44efbb`), 0x55 재등장 2곳.
import { describe, expect, it } from 'vitest';
import { deserializeGameState, serializeGameState } from '../../src/app/saveData.js';
import { BattleSession } from '../../src/battle/session.js';
import { type DeployRecord, Faction, UnitStatus, emptyDeployRecord } from '../../src/battle/types.js';
import type { Arg, Instruction } from '../../src/data/eex.js';
import { captureBattle, restoreBattleSession } from '../../src/vm/battleSnapshot.js';
import { BattleDefeatSignal, checkBattleTriggers, runBattleSection, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer, type FakeRendererOptions } from './fakeRenderer.js';

const rec = (personId: number, x: number, y: number, faction: Faction): DeployRecord => ({ ...emptyDeployRecord(), personId, x, y, faction });
const t = (tag: number, v: number): Arg => [tag, v];
const I = (op: number, args: Arg[]): Instruction => [0, op, args];
/** 0x53 UNIT_WITHDRAW 장수 지정 / 0x31 이야기 퇴장. */
const withdraw = (person: number, how: number): Instruction => I(0x53, [t(44, 0), t(2, person), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(3, 6), t(38, how)]);
const story = (person: number): Instruction => I(0x31, [t(44, 0), t(2, person), t(4, 0), t(4, 0), t(4, 0), t(4, 0), t(3, 6)]);
const reenter = (person: number): Instruction => I(0x55, [t(64, 0), t(2, person), t(4, 0), t(4, 3), t(4, 3), t(43, 2)]);

function setup(opts: FakeRendererOptions = {}): { state: GameState; s: BattleSession; r: FakeRenderer; run: (...body: Instruction[]) => Promise<void>; rec: (id: number) => [number, number] } {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 5, 5, Faction.Player);
  records[1] = rec(2, 6, 5, Faction.Player);
  records[15] = rec(32, 7, 5, Faction.Ally); // 동료가 아닌 우군
  records[35] = rec(146, 1, 1, Faction.Enemy);
  const s = BattleSession.create({
    records,
    setup: { turnLimit: 2, levelOffsetTag: 52, enemyLeader: 146, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain: new Uint8Array(144) },
    persons: [],
    classes: [],
    moveTable: [],
  });
  const state = new GameState();
  state.partyMembers.add(0).add(2);
  state.battle = s;
  const r = new FakeRenderer(opts);
  const run = (...body: Instruction[]): Promise<void> => checkBattleTriggers([{ at: 0, label: '', conds: [], body }], { state, renderer: r });
  return { state, s, r, run, rec: (id) => [state.battleRecord(id).sorties, state.battleRecord(id).retreats] };
}

describe('퇴각수: 퇴장 경로마다', () => {
  it('0x53 은 방식 0·1 모두 세고, 0x31 이야기 퇴장은 세지 않는다', async () => {
    for (const how of [0, 1]) {
      const b = setup();
      await b.run(withdraw(2, how), withdraw(2, how)); // 두 번째는 이미 퇴각한 유닛
      expect(b.rec(2)).toEqual([0, 1]);
      expect(b.s.unitOfPerson(2)!.status).toBe(UnitStatus.Retreated);
    }
    const b = setup();
    await b.run(story(2));
    expect(b.s.unitOfPerson(2)!.status).toBe(UnitStatus.Retreated);
    expect(b.rec(2)).toEqual([0, 0]);
  });

  it('0x54·행동 뒤 HP 0 퇴장: 맞아 쓰러진 동료마다 한 번', async () => {
    const b = setup();
    b.s.unitOfPerson(2)!.hp = 0;
    b.s.unitOfPerson(32)!.hp = 0;
    b.s.unitOfPerson(146)!.hp = 0;
    await b.run(I(0x54, []), I(0x54, []));
    expect([b.rec(2), b.rec(32), b.rec(146), b.rec(0)]).toEqual([[0, 1], [0, 0], [0, 0], [0, 0]]);
  });

  it('적 차례의 행동 뒤(unitActionDone)에도 한 번만 센다', async () => {
    const b = setup({
      battleDriver: async () => undefined,
      battleAiDriver: async (session, kind, controls) => {
        if (kind !== 'enemy') return;
        session.unitOfPerson(2)!.hp = 0;
        await controls.unitActionDone(35);
        await controls.unitActionDone(35);
        controls.forceOutcome('win');
      },
    });
    await runBattleSection([], { state: b.state, renderer: b.r }, b.s);
    expect(b.rec(2)).toEqual([0, 1]);
  });

  it('제한 턴 초과: 조조만 퇴각(+1)하고 대본의 패배 본문은 돌지 않는다(`0x450f0b`)', async () => {
    const b = setup({ battleDriver: async () => undefined, battleAiDriver: async () => undefined });
    const defeat = { at: 0, label: '', conds: [I(0x43, [])], body: [I(0x16, [[5, '패배 본문']])] };
    await expect(runBattleSection([defeat], { state: b.state, renderer: b.r }, b.s)).rejects.toBeInstanceOf(BattleDefeatSignal);
    expect([b.rec(0), b.rec(2)]).toEqual([[0, 1], [0, 0]]);
    expect(b.s.unitOfPerson(2)!.status).toBe(UnitStatus.OnMap);
    expect(b.r.dialogTexts).not.toContain('패배 본문');
    expect(b.r.calls.filter((c) => c.method === 'endBattle').map((c) => c.args)).toEqual([['lose']]); // 루프 끝 정리 `0x450c43` 은 이 길에서도 돈다
  });

  it('일기토 뒤 진 동료는 대본의 0x53 으로 물러나며 한 번 센다(일기토 op 자체는 세지 않는다)', async () => {
    const b = setup();
    await b.run(I(0x68, [t(2, 2), t(2, 146)]), I(0x62, [t(38, 1)]), I(0x5f, []));
    expect(b.r.calls.filter((c) => c.method === 'duel').length).toBeGreaterThan(0);
    expect(b.rec(2)).toEqual([0, 0]);
    await b.run(withdraw(2, 1));
    expect(b.rec(2)).toEqual([0, 1]);
  });
});

describe('출진수', () => {
  it('0x55 재등장은 출진 +1(퇴각한 유닛만). 동료가 아니면 0 으로 되돌린다', async () => {
    const b = setup();
    b.state.countSortie(2);
    await b.run(reenter(2)); // 맵 위라 아무 일도 없다
    expect(b.rec(2)).toEqual([1, 0]);
    await b.run(withdraw(2, 0), reenter(2));
    expect(b.s.unitOfPerson(2)!.status).toBe(UnitStatus.OnMap);
    expect(b.rec(2)).toEqual([2, 1]);
    b.state.battleRecords.set(32, { sorties: 4, retreats: 2 });
    await b.run(withdraw(32, 0), reenter(32));
    expect(b.rec(32)).toEqual([0, 0]);
  });

  it('JOIN_PARTY: 이탈은 전적을 두고, 다시 합류하면 0 으로 돌아간다. 이미 동료면 그대로', async () => {
    const state = new GameState();
    const run = (...body: Instruction[]) => runSection([{ at: 0, label: '', conds: [], body }], { state, renderer: new FakeRenderer() });
    const join = (mode: number) => I(0x3b, [t(2, 7), t(14, mode), t(62, 0)]);
    await run(join(0));
    state.countSortie(7);
    state.countRetreat(7);
    await run(join(0));
    expect(state.battleRecord(7)).toEqual({ sorties: 1, retreats: 1 });
    await run(join(0xff));
    expect(state.partyMembers.has(7)).toBe(false);
    expect(state.battleRecord(7)).toEqual({ sorties: 1, retreats: 1 });
    await run(join(0));
    expect(state.battleRecord(7)).toEqual({ sorties: 0, retreats: 0 });
  });
});

describe('저장·불러오기', () => {
  it('전투 중 저장을 불러와도 전적이 그대로이고 다시 세지 않으며, 이어서 퇴각하면 1 만 는다', async () => {
    const b = setup();
    b.state.countSortie(0);
    b.state.countSortie(2);
    await b.run(withdraw(2, 0), reenter(2));
    const saved = JSON.parse(JSON.stringify({ g: serializeGameState(b.state), battle: captureBattle(b.s, 1, null) })) as { g: ReturnType<typeof serializeGameState>; battle: ReturnType<typeof captureBattle> };
    const state = new GameState();
    deserializeGameState(saved.g, state);
    state.battle = restoreBattleSession(saved.battle, state);
    expect([state.battleRecord(0), state.battleRecord(2)]).toEqual([{ sorties: 1, retreats: 0 }, { sorties: 2, retreats: 1 }]);
    await checkBattleTriggers([{ at: 0, label: '', conds: [], body: [withdraw(2, 0)] }], { state, renderer: new FakeRenderer() });
    expect(state.battleRecord(2)).toEqual({ sorties: 2, retreats: 2 });
    expect(b.rec(2)).toEqual([2, 1]);
  });
});
