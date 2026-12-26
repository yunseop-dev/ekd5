// PERSON_MOVE(0x32) 선택 인자(tag64) — EKD5.EXE `0x4156d3`(vm/personMove.ts 주석):
//   전투 중 선택 1 = 출진 슬롯(맵 위일 때만 그 슬롯 장수), 선택 0/0xFFFF = 장수 인자, 그 밖 = 대상 없음. 전투 밖은 장수 인자 그대로.
// 실데이터: S_07(복양 전투 II) 선택지 2 「성 밖에 부대 반을 남긴다」 본문 0x29ce~0x2a4e — 조조(장수 0) + 슬롯 1·4·6·8 이 성 안으로.
// 원본 공략 「2.4.6跟著曹操進城」. 예전 구현은 a(1)(= 0xFFFF)을 장수로 써서 조조만 들어갔다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BattleSession } from '../../src/battle/session.js';
import { UnitStatus } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { type Instruction, section, sections, type Trigger } from '../../src/data/eex.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import { runSection } from '../../src/vm/executor.js';
import { setImsg } from '../../src/vm/imsgStore.js';
import { resolvePersonMoveTarget } from '../../src/vm/personMove.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** S_07 의 모든 섹션에서 오프셋 [from, to] 사이 0x32 명령을 순서대로. */
function s07Moves(data: Uint8Array, from: number, to: number): Instruction[] {
  const offs = sections(data);
  const out: Instruction[] = [];
  for (let i = 0; i < offs.length; i++) {
    const end = offs[i + 1] ?? data.length;
    let trigs: Trigger[];
    try {
      trigs = section(data, offs[i]!, end, true);
    } catch {
      continue;
    }
    for (const t of trigs) for (const ins of t.body) if (ins[1] === 0x32 && ins[0] >= from && ins[0] <= to) out.push(ins);
  }
  return out;
}

const SORTIE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

async function prepareS07(): Promise<{ state: GameState; session: BattleSession; data: Uint8Array }> {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  setImsg(state, parseImsg(readFile('IMSG.E5')));
  state.sortieList = SORTIE;
  state.sortieListBuilt = true;
  for (const id of SORTIE) state.partyMembers.add(id);
  const data = readFile('S_07.EEX');
  const offs = sections(data);
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer() });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { state, session: state.battle, data };
}

async function runMoves(state: GameState, moves: Instruction[], renderer = new FakeRenderer()): Promise<FakeRenderer> {
  const trig: Trigger = { at: 0, label: null, conds: [], body: [...moves, [0xfffff, 0x00, []]] };
  await runSection([trig], { state, renderer });
  return renderer;
}

describe.skipIf(!hasDataDir)('PERSON_MOVE 선택 인자(실데이터 S_07)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('선택지 2 본문: 조조 + 출진 슬롯 1·4·6·8 이 스크립트 칸으로, 나머지 슬롯은 그대로', async () => {
    const { state, session, data } = await prepareS07();
    const moves = s07Moves(data, 0x29ce, 0x2a4e);
    expect(moves.map((m) => m[0])).toEqual([0x29ce, 0x29ee, 0x2a0e, 0x2a2e, 0x2a4e]);
    for (const slot of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) expect(session.units[slot]!.status).toBe(UnitStatus.OnMap);
    // 戦前処理 직후 자리에서는 슬롯 5·7·9·10 이 목적지 (22~23, 13~14) 를 차지하고 있다. 원작 `0x45b467` 은 차 있는 목적지면
    // 가장 가까운 빈 칸으로 가므로(실제 플레이에서는 이때쯤 부대가 흩어져 있다), 남는 슬롯을 목적지 밖으로 비켜 둔다.
    [[2, 20, 16], [3, 21, 16], [5, 22, 16], [7, 20, 17], [9, 21, 17], [10, 22, 17]].forEach(([slot, x, y]) => {
      session.units[slot!]!.x = x!;
      session.units[slot!]!.y = y!;
    });
    const before = SORTIE.map((_, i) => ({ x: session.units[i]!.x, y: session.units[i]!.y }));
    const r = await runMoves(state, moves);
    const at = (slot: number) => ({ x: session.units[slot]!.x, y: session.units[slot]!.y });
    expect(at(0)).toEqual({ x: 22, y: 13 });
    expect(at(1)).toEqual({ x: 22, y: 14 });
    expect(at(4)).toEqual({ x: 23, y: 13 });
    expect(at(6)).toEqual({ x: 23, y: 14 });
    // 슬롯 8(이 테스트의 장수 8, 병과 12)은 (24, 14) 지형을 지나갈 수 없다(이동 비용 0xFF). 원작 `0x45b467` 은 빈 목적지를 그대로
    // 목표로 삼고 AI 홍수(`0x43a4a8`)가 닿지 않으면 움직이지 않는다 — 예전 순간이동은 못 들어가는 칸에도 놓았다.
    expect(at(8)).toEqual(before[8]);
    for (const slot of [2, 3, 5, 7, 9, 10]) expect(at(slot)).toEqual(before[slot]);
    // 화면에도 슬롯의 장수 ID 로 걷기를 부른다(0xFFFF 가 아니라). 걷지 않은 유닛은 부르지 않는다.
    const moved = r.calls.filter((c) => c.method === 'movePerson').map((c) => c.args[0]);
    expect(moved).toEqual([0, 1, 4, 6].map((slot) => session.units[slot]!.personId));
    for (const u of session.units) expect(u.dir).toBeGreaterThanOrEqual(0);
    expect(session.units[4]!.dir).toBe(3); // 태그 43 = 3(왼쪽, 런타임 값 그대로)
  });

  it('선택 1 인데 그 슬롯이 맵 위가 아니면(퇴각·사망·대기) 건너뛴다(`0x4157ef~0x415808`)', async () => {
    const { state, session, data } = await prepareS07();
    const moves = s07Moves(data, 0x29ce, 0x2a4e);
    session.units[4]!.status = UnitStatus.Retreated;
    session.units[6]!.status = UnitStatus.Dead;
    session.units[8]!.status = UnitStatus.Waiting;
    const before = [4, 6, 8].map((slot) => ({ x: session.units[slot]!.x, y: session.units[slot]!.y }));
    const r = await runMoves(state, moves);
    expect([4, 6, 8].map((slot) => ({ x: session.units[slot]!.x, y: session.units[slot]!.y }))).toEqual(before);
    expect(r.calls.filter((c) => c.method === 'movePerson').map((c) => c.args[0])).toEqual([0, session.units[1]!.personId]);
  });

  it('resolvePersonMoveTarget: 선택 0/0xFFFF = 장수 인자, 1 = 맵 위 출진 슬롯(< 15), 그 밖 = 없음', async () => {
    const { session } = await prepareS07();
    expect(resolvePersonMoveTarget(session, 0xffff, 0, 0)).toBe(0);
    expect(resolvePersonMoveTarget(session, 0, 18, 5)).toBe(18); // 슬롯 인자는 무시
    expect(resolvePersonMoveTarget(session, 0, 0xffff, 0)).toBeNull();
    expect(resolvePersonMoveTarget(session, 1, 0xffff, 2)).toBe(session.units[2]!.personId);
    expect(resolvePersonMoveTarget(session, 1, 0, 15)).toBeNull(); // 슬롯 ≥ 15 → 장수 인자로 넘어가지 않는다
    expect(resolvePersonMoveTarget(session, 2, 0, 0)).toBeNull();
  });
});

describe('PERSON_MOVE 전투 밖(데이터 없이)', () => {
  it('선택·슬롯을 보지 않고 장수 인자로 걷는다(`0x415877`)', async () => {
    const state = new GameState();
    const r = await runMoves(state, [[1, 0x32, [[64, 1], [2, 7], [4, 3], [4, 5], [4, 6], [43, 2]]]]);
    expect(r.calls.filter((c) => c.method === 'movePerson').map((c) => c.args)).toEqual([[7, 5, 6, 2]]);
  });
});
