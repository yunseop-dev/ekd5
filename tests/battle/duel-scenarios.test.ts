// 일기토 실데이터(헤드리스): S_01 관우↔화웅, S_35 황충↔하후연, 전 S 파일 일기토 블록 훑기(미구현 로그 없음).
// S 파일 戦前処理(섹션 0)를 그대로 돌려 세션을 만들고, 두 장수를 붙여 戦中処理 트리거(COND_ADJACENT)가 스스로 일기토를 열게 한다
// (scenario-branches.test.ts 와 같은 방식). 근거: ekd5-battle-notes-map.md 「8. 일기토 op」.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { DuelCommand } from '../../src/battle/duel.js';
import { BattleSession } from '../../src/battle/session.js';
import { type DeployRecord, Faction, UnitStatus, emptyDeployRecord } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { type Instruction, type Trigger, section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { checkBattleTriggers, runSection } from '../../src/vm/executor.js';
import { DUEL_OPS } from '../../src/vm/duelOps.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

async function prepareBattle(name: string, sortieList: number[] = [0]): Promise<{ state: GameState; session: BattleSession; battleTriggers: Trigger[] }> {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.sortieList = sortieList;
  state.sortieListBuilt = true;
  for (const id of sortieList) state.partyMembers.add(id);
  const data = readFile(name);
  const offs = sections(data);
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer() });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { state, session: state.battle, battleTriggers: section(data, offs[1]!, offs[2]!, true) };
}

const duelCmds = (r: FakeRenderer): DuelCommand[] => r.calls.filter((c) => c.method === 'duel').map((c) => c.args[0] as DuelCommand);
const DUEL_OP_LIST = [...DUEL_OPS];

describe.skipIf(!hasDataDir)('일기토 실데이터', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_01 관우↔화웅: 일기토 화면 명령 순서 → 화웅 퇴장(사망)·플래그 40·관우 아이템', async () => {
    const { state, session, battleTriggers } = await prepareBattle('S_01.EEX');
    const renderer = new FakeRenderer();
    const guan = session.unitOfPerson(3)!;
    const hua = session.unitOfPerson(134)!;
    expect(guan.faction).toBe(Faction.Ally);
    expect(state.flags[40]).not.toBe(true);
    guan.x = hua.x - 1;
    guan.y = hua.y;
    await checkBattleTriggers(battleTriggers, { state, renderer });

    const cmds = duelCmds(renderer);
    expect(cmds.map((c) => (c.kind === 'act' ? `act${c.side}:${c.act}` : c.kind === 'clash' ? `clash${c.side}:${c.family}.${c.k}.${c.s}` : c.kind === 'result' ? `result${c.winner}` : c.kind))).toEqual([
      'start',
      'talk',
      'talk',
      'banner',
      'act1:0',
      'say',
      'act0:6',
      'say',
      'act1:2',
      'clash1:3.1.0',
      'say',
      'act0:11',
      'result1',
      'act1:1',
      'act1:6',
      'say',
      'end',
    ]);
    const start = cmds[0] as Extract<DuelCommand, { kind: 'start' }>;
    expect(start.sides.map((s) => s.personId)).toEqual([134, 3]); // 왼쪽 화웅, 오른쪽 관우(우군 슬롯)
    expect(cmds[1]).toMatchObject({ kind: 'talk', side: 1, act: 9, text: '내 이름은 관우, 자는 운장.\n화웅, 네 목을 내놓아라.' });
    expect(cmds[7]).toMatchObject({ kind: 'say', side: 0, auto: false });
    expect(cmds.at(-1)).toEqual({ kind: 'end', exp: null }); // 관우는 우군 — 경험치 없음
    // 일기토 블록 앞뒤: 서로 돌아보기(0x4f) → TALK → 일기토 → UNIT_WITHDRAW(사망) → ITEM_GET → 이숙 허둥지둥(0x50 8).
    const methods = renderer.calls.map((c) => c.method);
    const iDuel = methods.indexOf('duel');
    expect(methods.slice(0, iDuel)).toContain('showDialog');
    expect(methods.slice(methods.lastIndexOf('duel'))).toContain('battleUnitAnim');
    expect(hua.status).toBe(UnitStatus.Retreated); // 원작 퇴장은 늘 상태 3(`0x4439d1`)
    expect(state.flags[40]).toBe(true);
    expect(renderer.unimplementedOps.filter((u) => DUEL_OP_LIST.includes(u.op))).toEqual([]);
  });

  it('S_35 황충↔하후연: 왼쪽 황충 승리 → 하후연 회색·경험치 없음 → 하후연 사망·835', async () => {
    const { state, session, battleTriggers } = await prepareBattle('S_35.EEX', [0, 6, 7, 12, 29]);
    const renderer = new FakeRenderer();
    const hxy = session.unitOfPerson(6)!;
    const hc = session.unitOfPerson(36)!;
    const expBefore = hxy.exp;
    hxy.x = hc.x;
    hxy.y = hc.y - 1;
    await checkBattleTriggers(battleTriggers, { state, renderer });

    const cmds = duelCmds(renderer);
    const start = cmds[0] as Extract<DuelCommand, { kind: 'start' }>;
    expect(start.kind).toBe('start');
    expect(start.sides.map((s) => s.personId)).toEqual([36, 6]); // 하후연 = 조조군 → 오른쪽
    expect(cmds.filter((c) => c.kind === 'result')).toEqual([{ kind: 'result', winner: 0 }]);
    expect(cmds.at(-1)).toEqual({ kind: 'end', exp: null });
    expect(cmds.some((c) => c.kind === 'say' && c.text === '')).toBe(true); // 0x63 빈 대사 = 말풍선 지우기
    // 일기토 안 PLAY_SE(136 = SE_M_36 신호, 37 활, 38 쓰러짐)는 그대로 효과음.
    expect(renderer.calls.filter((c) => c.method === 'playSe').map((c) => c.args[0])).toEqual(expect.arrayContaining([136, 37, 36, 38]));
    expect(hxy.exp).toBe(expBefore);
    expect(hxy.status).toBe(UnitStatus.Retreated); // 원작 퇴장은 늘 상태 3(`0x4439d1`)
    expect(state.flags[835]).toBe(true);
    expect(state.flags[40]).toBe(true);
    expect(renderer.unimplementedOps.filter((u) => DUEL_OP_LIST.includes(u.op))).toEqual([]);
  });

  it('전 S 파일 일기토 블록(0x68 … 0x5f)을 실행기로 돌리면 미구현 로그가 없고 op 마다 화면 명령이 하나씩 나간다', async () => {
    const files = readdirSync(DATA_DIR).filter((f) => /^S_\d\d\.EEX$/i.test(f)).sort();
    let blocks = 0;
    let duelOps = 0;
    const perFile: Record<string, number> = {};
    for (const f of files) {
      const data = readFile(f);
      const offs = sections(data);
      for (let si = 0; si < offs.length; si++) {
        for (const trig of section(data, offs[si]!, offs[si + 1] ?? data.length, true)) {
          let cur: Instruction[] | null = null;
          for (const ins of trig.body) {
            if (ins[1] === 0x68) cur = [];
            if (cur) cur.push(ins);
            if (ins[1] === 0x5f && cur) {
              const body = cur;
              cur = null;
              blocks++;
              perFile[f] = (perFile[f] ?? 0) + 1;
              const a = Number((body[0]![2][0] as [number, number])[1]);
              const b = Number((body[0]![2][1] as [number, number])[1]);
              // 합성 세션: A = 아군 슬롯 0, B = 적 슬롯 35(좌우는 소속·슬롯 규칙대로 정해진다).
              const records: DeployRecord[] = Array.from({ length: 115 }, emptyDeployRecord);
              records[0] = { ...emptyDeployRecord(), personId: a, x: 1, y: 1, faction: Faction.Player };
              records[35] = { ...emptyDeployRecord(), personId: b, x: 2, y: 1, faction: Faction.Enemy };
              const state = new GameState();
              state.battle = BattleSession.create({
                records,
                setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
                mapIndex: 0,
                grid: { w: 8, h: 8, terrain: new Uint8Array(64) },
                persons: [],
                classes: [],
                moveTable: [],
              });
              const renderer = new FakeRenderer();
              await runSection([{ at: 0, label: null, conds: [], body }], { state, renderer });
              const n = body.filter((x) => DUEL_OPS.has(x[1])).length;
              duelOps += n;
              expect(renderer.unimplementedOps, `${f} @${body[0]![0]}`).toEqual([]);
              expect(duelCmds(renderer).length, `${f} @${body[0]![0]}`).toBe(n);
            }
          }
        }
      }
    }
    expect(blocks).toBe(52);
    expect(duelOps).toBe(52 + 104 + 50 + 30 + 353 + 585 + 144 + 246 + 52);
    expect(Object.keys(perFile).length).toBe(31);
  });
});
