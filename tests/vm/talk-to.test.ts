// TALK_TO(0x15, `0x415d10` → `0x45b757`) 화자 고르기와 전투 중 TALK 의 화면 이동(`0x45b63d`). 합성 세션, 데이터 없이.
import { describe, expect, it } from 'vitest';
import { BattleSession } from '../../src/battle/session.js';
import { type DeployRecord, Faction, UnitStatus, emptyDeployRecord } from '../../src/battle/types.js';
import { battleTalk, execTalk, execTalkTo } from '../../src/vm/battleTalk.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from './fakeRenderer.js';

function rec(personId: number, x: number, y: number, faction: Faction): DeployRecord {
  return { ...emptyDeployRecord(), personId, x, y, faction };
}

function setup(withBattle = true): { state: GameState; r: FakeRenderer } {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 5, 5, Faction.Player);
  records[1] = rec(1, 3, 4, Faction.Player);
  const s = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain: new Uint8Array(144).fill(3) },
    persons: [],
    classes: [],
    moveTable: [],
  });
  const state = new GameState();
  if (withBattle) state.battle = s;
  return { state, r: new FakeRenderer() };
}

describe('TALK_TO(0x15)', () => {
  it('A 가 맵 위면 A 가 화자, 그 칸으로 화면을 옮긴 뒤 대사', async () => {
    const { state, r } = setup();
    await execTalkTo(state, r, 1, 186, '주공!');
    expect(r.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['battleScrollTo', 3, 4],
      ['showDialog', 1, state.personName(1), '주공!'],
    ]);
  });

  it('A 가 맵에 없고 B 가 있으면 B', async () => {
    const { state, r } = setup();
    await execTalkTo(state, r, 22, 0, '소근소근');
    expect(r.calls.map((c) => [c.method, ...c.args])).toEqual([
      ['battleScrollTo', 5, 5],
      ['showDialog', 0, state.personName(0), '소근소근'],
    ]);
  });

  it('둘 다 맵에 없으면 화자 B 로 대사창만', async () => {
    const { state, r } = setup();
    await execTalkTo(state, r, 22, 186, '전령');
    expect(r.calls.map((c) => [c.method, c.args[0]])).toEqual([['showDialog', 186]]);
  });

  it('전투가 아니거나 B 가 0xFFFF 면 아무것도 하지 않는다', async () => {
    const a = setup(false);
    await execTalkTo(a.state, a.r, 0, 0, 'x');
    expect(a.r.calls).toEqual([]);
    const b = setup();
    await execTalkTo(b.state, b.r, 0, 0xffff, 'x');
    expect(b.r.calls).toEqual([]);
  });
});

describe('전투 중 TALK 블록(0x45b63d)', () => {
  it('화자 유닛이 맵 위면 화면 이동 → 대사, 마을(전투 아님)이면 대사만', async () => {
    const { state, r } = setup();
    await battleTalk(state, r, 0, '조조', '가자');
    expect(r.calls.map((c) => c.method)).toEqual(['battleScrollTo', 'showDialog']);
    const town = setup(false);
    await battleTalk(town.state, town.r, 0, '조조', '가자');
    expect(town.r.calls.map((c) => c.method)).toEqual(['showDialog']);
  });
});

describe('전투 중 TALK(0x14, `0x415a60`) — 화자가 맵에 없을 때', () => {
  /** 장수 0 조조(맵 위), 1 하후돈(맵 위), 2 이전(출진 안 함), 3 우금(숨은 유닛). */
  function withNames() {
    const t = setup();
    const p = (name: string) => ({ name }) as never;
    t.state.loadPersons([p('조조'), p('하후돈'), p('이전'), p('우금')]);
    return t;
  }

  it('출진하지 않은 장수의 블록은 건너뛰고 나머지 블록은 그대로 띄운다(S_19 매복 대사의 이전·우금)', async () => {
    const { state, r } = withNames();
    await execTalk(state, r, '&하후돈\n가자!\n&이전\n나갈 때인가.\n&조조\n좋다.');
    expect(r.calls.filter((c) => c.method === 'showDialog').map((c) => c.args[1])).toEqual(['하후돈', '조조']);
  });

  it('유닛은 있지만 맵 위가 아니면(숨음) 그 블록도 건너뛴다', async () => {
    const { state, r } = withNames();
    const u = state.battle!.unitOfPerson(1)!;
    u.status = UnitStatus.Waiting;
    await execTalk(state, r, '&하후돈\n가자!\n&조조\n좋다.');
    expect(r.calls.filter((c) => c.method === 'showDialog').map((c) => c.args[1])).toEqual(['조조']);
  });

  it('「&숫자」(슬롯) 화자가 맵 위가 아니면 TALK 전체를 그만둔다(`0x415bd7`)', async () => {
    const { state, r } = withNames();
    await execTalk(state, r, '&1\n먼저.\n&조조\n뒤.');
    expect(r.calls.filter((c) => c.method === 'showDialog').map((c) => c.args[1])).toEqual(['하후돈', '조조']);
    const b = withNames();
    await execTalk(b.state, b.r, '&7\n없음.\n&조조\n뒤.');
    expect(b.r.calls.filter((c) => c.method === 'showDialog')).toEqual([]);
  });

  it('전투가 아니면 화자가 맵에 없어도 그대로 띄운다', async () => {
    const t = setup(false);
    t.state.loadPersons([{ name: '조조' } as never, { name: '이전' } as never]);
    await execTalk(t.state, t.r, '&이전\n안녕.');
    expect(t.r.calls.filter((c) => c.method === 'showDialog').map((c) => c.args[1])).toEqual(['이전']);
  });
});
