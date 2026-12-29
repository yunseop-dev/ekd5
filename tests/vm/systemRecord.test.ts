// 공용 기록(SVCMN.E5S `0x41c730`/`0x41c804`)과 허자장의 깬 기록·보물도감 완성 이벤트(`0x43699f`·`0x436ed3`). 합성 세션과 지어낸 글, 데이터 없이.
import { describe, expect, it, vi } from 'vitest';
import { MemoryStorage } from '../../src/app/saveStorage.js';
import { deserializeGameState, serializeGameState } from '../../src/app/saveData.js';
import { BattleSession } from '../../src/battle/session.js';
import { type DeployRecord, Faction, emptyDeployRecord } from '../../src/battle/types.js';
import type { Item } from '../../src/data/master.js';
import { TUTORIAL_TEXT_HASHES } from '../../src/data/tutorialText.js';
import { bagCount } from '../../src/town/inventory.js';
import { runTutorial } from '../../src/vm/battleTalk.js';
import { GameState } from '../../src/vm/state.js';
import { SystemRecord } from '../../src/vm/systemRecord.js';
import { FakeRenderer } from './fakeRenderer.js';

const item = (name: string, type: number, uniqueFlag: number): Item => ({ name, type, uniqueFlag, price: 1, icon: 0, power: 1, powerGrowth: 0, specialEffectCode: 255, specialEffectValue: 0, raw: new Uint8Array(25) });
const ITEMS = [item('철검', 0, 0), item('의천검', 0, 1), item('보검', 0, 1), item('태평요술서', 0x14, 1)];

/** 지어낸 튜토리얼 글: 대사·띠 글은 주소가 드러나는 짧은 말, 선택지는 원작처럼 「1.…\n2.…」 한 문자열. */
const L = (va: number): string => `글${va.toString(16)}`;
const MENUS = new Map([0x496ccc, 0x496e94, 0x4980fc, 0x498274, 0x4983f0, 0x498638].map((va) => [va, va === 0x4983f0 ? 3 : 2]));
const option = (va: number, i: number): string => `${L(va)}-${i}`;
const menu = (va: number): string => Array.from({ length: MENUS.get(va)! }, (_, i) => option(va, i)).join('/');
const FAKE_TEXT = new Map(
  TUTORIAL_TEXT_HASHES.map(([va]) => [va, MENUS.has(va) ? Array.from({ length: MENUS.get(va)! }, (_, i) => `${i + 1}.${option(va, i)}`).join('\n') : L(va)]),
);

function setup(record: SystemRecord): { state: GameState; r: FakeRenderer } {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  const rec = (personId: number, x: number, y: number, faction: Faction): DeployRecord => ({ ...emptyDeployRecord(), personId, x, y, faction });
  records[0] = rec(0, 5, 8, Faction.Player);
  records[15] = rec(157, 5, 2, Faction.Ally);
  const state = new GameState();
  state.loadItems(ITEMS);
  state.record = record;
  state.tutorialText = FAKE_TEXT;
  state.battle = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain: new Uint8Array(144).fill(0) },
    persons: [],
    classes: [],
    moveTable: [],
  });
  return { state, r: new FakeRenderer() };
}

/** 선택지마다 고를 번호를 차례로 준다. 대사·선택·띠 글만 돌려준다. */
async function play(t: ReturnType<typeof setup>, picks: number[]): Promise<string[]> {
  t.r.showChoice = async (lines: string[]) => {
    t.r.calls.push({ method: 'showChoice', args: [lines] });
    return picks.shift() ?? 0;
  };
  await runTutorial(t.state, t.r);
  expect(picks).toEqual([]);
  return t.r.calls.flatMap((c) => (c.method === 'showDialog' ? [String(c.args[2])] : c.method === 'showChoice' ? [(c.args[0] as string[]).join('/')] : c.method === 'showMessage' ? [`띠:${String(c.args[0])}`] : []));
}
const cleared = (...n: number[]): SystemRecord => {
  const rec = new SystemRecord();
  for (const i of n) rec.addEnding(i);
  return rec;
};
const complete = (): SystemRecord => {
  const rec = new SystemRecord();
  rec.addTreasures([0, 1, 2, 3], ITEMS);
  return rec;
};

describe('공용 기록', () => {
  it('저장소에 이어 쓰고, 고유 아이템과 엔딩 0~2 만 적으며, 세이브 슬롯과는 따로다', () => {
    const store = new MemoryStorage();
    const a = new SystemRecord(store);
    a.addTreasures([0, 1, 0xffff], ITEMS);
    a.addEnding(2);
    a.addEnding(3);
    const b = new SystemRecord(store);
    expect([b.hasTreasure(0), b.hasTreasure(1), b.hasEnding(2), b.clears, b.treasuresComplete(ITEMS)]).toEqual([false, true, true, 1, false]);
    b.addTreasures([2, 3], ITEMS);
    expect(new SystemRecord(store).treasuresComplete(ITEMS)).toBe(true);

    const state = new GameState();
    state.record = b;
    const saved = JSON.parse(JSON.stringify(serializeGameState(state))) as Record<string, unknown>;
    expect(saved).not.toHaveProperty('record');
    deserializeGameState(saved, state);
    expect(state.record).toBe(b);
  });

  it('깨진 기록은 빈 기록으로 본다', () => {
    const store = new MemoryStorage();
    store.setItem('ekd5-common-record', '{"endings":[9,"x"],"treasures":3');
    expect(new SystemRecord(store).clears).toBe(0);
  });

  it('PERSON_EQUIP 은 우리 편 장수가 받은 보물만 적는다(`0x408399`)', () => {
    const s = new GameState();
    s.loadItems(ITEMS);
    s.applyPersonEquip(40, 3, 1, 0xffff, 0, 0xffff);
    expect(s.record.hasTreasure(1)).toBe(false);
    s.applyPersonEquip(0, 3, 1, 0xffff, 0, 0xffff); // 무기 번호 = 아이템 번호 + 2
    expect(s.record.hasTreasure(1)).toBe(true);
  });
});

describe('허자장 — 깬 기록이 있을 때(`0x43699f`)', () => {
  it('처음 하는 게임이면 첫출진 대사뿐이고 아무것도 주지 않는다', async () => {
    const t = setup(new SystemRecord());
    const lines = await play(t, [1]);
    expect(lines).toEqual([L(0x496cf0), L(0x496d0c), L(0x496d44), L(0x496d88), menu(0x496e94), L(0x496ee0), L(0x496f30), L(0x496c90)]);
  });

  it('한 번 깼으면 레벨 +1, 두 번이면 +2(띠는 마지막 레벨 한 번)', async () => {
    for (const n of [1, 2]) {
      const t = setup(cleared(...[0, 1].slice(0, n)));
      const cao = t.state.battle!.units[0]!;
      const before = cao.level;
      const lines = await play(t, [1, 0]);
      expect(lines).toContain(L(0x496e18));
      // 횟수마다 글의 주소가 다르다.
      expect(lines).toContain(L(n === 1 ? 0x4980a4 : 0x49821c));
      expect(lines).toContain(menu(n === 1 ? 0x4980fc : 0x498274));
      expect(cao.level).toBe(before + n);
      expect(lines.filter((l) => l.startsWith('띠:'))).toHaveLength(1);
      expect(t.state.gold).toBe(0);
    }
  });

  it('세 번 깼으면 6·3·안 받기에서 고르고, 거절하면 금 10000', async () => {
    for (const [pick, up, gold] of [[0, 6, 0], [1, 3, 0], [2, 0, 10000]] as const) {
      const t = setup(cleared(0, 1, 2));
      const cao = t.state.battle!.units[0]!;
      const before = cao.level;
      const lines = await play(t, [1, pick]);
      expect(lines).toContain(menu(0x4983f0));
      expect([cao.level - before, t.state.gold]).toEqual([up, gold]);
      expect(lines.at(-2)).toBe(L(0x4984f0));
    }
  });
});

describe('허자장 — 보물도감을 완성했을 때(`0x436ed3`)', () => {
  it('받으면 고유 아이템을 하나씩 모두 창고에 넣는다', async () => {
    const t = setup(complete());
    const lines = await play(t, [1, 0]);
    expect([0, 1, 2, 3].map((id) => bagCount(t.state, id))).toEqual([0, 1, 1, 1]);
    expect(lines.slice(-2)).toEqual([`띠:${L(0x4986b4)}`, L(0x496c90)]);
    expect(t.state.gold).toBe(0);
  });

  it('거절하면 금 30000(상한 999999)', async () => {
    const t = setup(complete());
    t.state.gold = 980000;
    const lines = await play(t, [1, 1]);
    expect(lines).toContain(`띠:${L(0x498740)}`);
    expect([t.state.gold, bagCount(t.state, 1)]).toEqual([999999, 0]);
  });
});

describe('허자장 — EKD5.EXE 의 글을 읽지 못할 때', () => {
  it('장면을 건너뛰고 경고 한 줄을 남기며, 게임 상태는 모두 거절한 것과 같다', async () => {
    const all = complete();
    for (const i of [0, 1, 2]) all.addEnding(i);
    const one = cleared(0);
    const two = cleared(0, 1);
    for (const record of [new SystemRecord(), one, two, cleared(0, 1, 2), complete(), all]) {
      const snapshot = (t: ReturnType<typeof setup>) => [t.state.gold, t.state.battle!.units.map((u) => [u.x, u.y, u.dir, u.level, u.exp, u.hp, u.mp]), [0, 1, 2, 3].map((id) => bagCount(t.state, id))];
      const declined = setup(record);
      // 선택지가 뜨는 차례대로 마지막 항목(= 사양)을 고른다.
      declined.r.showChoice = async (lines: string[]) => lines.length - 1;
      await runTutorial(declined.state, declined.r);

      const skipped = setup(record);
      skipped.state.tutorialText = null;
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      await runTutorial(skipped.state, skipped.r);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
      expect(skipped.r.calls.filter((c) => ['showDialog', 'showChoice', 'showMessage'].includes(c.method))).toEqual([]);
      expect(snapshot(skipped)).toEqual(snapshot(declined));
    }
  });
});
