// 승패·전투 조건 통합: state.battle(BattleSession)을 채운 뒤 유닛 상태를 바꿔 戦中処理 트리거가 올바로 선택·실행되는지.
// - 실제 S_18(적 총대장 원소=101, 승리 트리거 TEST_FLAGS 꺼짐 0 만): 총대장 Dead → COND_VICTORY 본문(END_BATTLE·flag618).
// - 같은 파일에서 조조 Dead → COND_DEFEAT 본문(GAME_OVER → battleOverPending+flag1, 트리거 검사 자체는 정상 반환 —
//   10.4/10.6: 원작처럼 본문 끝(FLAG_SET·RETURN_TO_GAME)까지 실행된 뒤 runFile 이 섹션이 끝난 직후 BattleDefeatSignal 을 던진다).
// - 합성 세션(데이터 없이): COND_TURN/PHASE/PERSON_STAT/UNIT_AT/UNIT_IN_AREA/UNIT_COUNT/ADJACENT, 전투 밖이면 거짓,
//   runBattleSection 의 자연 승리·강제 결과·제한 턴 패배.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BattleResult, BattleSession, UNIT_REF_ANY_ALLY } from '../../src/battle/session.js';
import { type BattleSetup, type DeployRecord, Faction, UnitStatus, emptyDeployRecord } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { type Instruction, type Trigger, section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { BattleDefeatSignal, checkBattleTriggers, runBattleSection, runFile, runSection } from '../../src/vm/executor.js';
import { evalCond } from '../../src/vm/cond.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** S 파일 섹션 0(戦前処理)만 돌려 세션을 만들고, 섹션 1(戦中処理) 트리거를 돌려준다. */
async function prepareBattle(name: string): Promise<{ state: GameState; renderer: FakeRenderer; session: BattleSession; battleTriggers: Trigger[] }> {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.sortieList = [0]; // R 파일의 출진 패널 대신 조조 혼자 출진
  const data = readFile(name);
  const offs = sections(data);
  const renderer = new FakeRenderer();
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { state, renderer, session: state.battle, battleTriggers: section(data, offs[1]!, offs[2]!, true) };
}

describe.skipIf(!hasDataDir)('S_18 승패 트리거(실제 데이터)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('배치 직후엔 승리 트리거가 돌지 않고, 적 총대장(원소)을 Dead 로 바꾸면 COND_VICTORY 본문이 실행된다', async () => {
    const { state, renderer, session, battleTriggers } = await prepareBattle('S_18.EEX');
    expect(session.setup.enemyLeader).toBe(101);
    const ctx = { state, renderer };
    await checkBattleTriggers(battleTriggers, ctx);
    expect(session.result).toBe(BattleResult.Running);
    expect(state.flags[618]).not.toBe(true);

    const leader = session.unitOfPerson(101)!;
    expect(leader.slot).toBeGreaterThanOrEqual(35);
    leader.status = UnitStatus.Dead;
    expect(session.isVictory()).toBe(true);
    await checkBattleTriggers(battleTriggers, ctx);
    expect(renderer.dialogTexts.some((t) => t.includes('적을 전멸시켰다'))).toBe(true);
    expect(session.result).toBe(BattleResult.Win); // END_BATTLE
    expect(state.flags[0]).toBe(true);
    expect(state.flags[618]).toBe(true);
  });

  it('조조(아군 총대장)를 Dead 로 바꾸면 COND_DEFEAT 본문이 끝까지 실행되고 battleOverPending·flag1 이 선다(10.4)', async () => {
    const { state, renderer, session, battleTriggers } = await prepareBattle('S_18.EEX');
    session.unitOfPerson(0)!.status = UnitStatus.Dead;
    // checkBattleTriggers 자체는 BattleDefeatSignal 을 던지지 않고 정상 반환한다 — 원작처럼 GAME_OVER
    // 뒤의 FLAG_SET(1,1)/RETURN_TO_GAME 까지 같은 본문 안에서 실행된다(10.4 [확인]).
    await checkBattleTriggers(battleTriggers, { state, renderer });
    expect(state.battleOverPending).toBe(true);
    expect(state.flags[1]).toBe(true);
    expect(session.result).toBe(BattleResult.Lose);
    expect(renderer.dialogTexts.some((t) => t.includes('패하고 말았다'))).toBe(true);
  });

  it('runFile: 조조가 패배 트리거로 쓰러지면 섹션이 끝난 직후 BattleDefeatSignal 을 던진다(戦後処理·다음 섹션은 실행 안 됨)', async () => {
    const state = new GameState();
    const master = parseMaster(readFile('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
    state.sortieList = [0];
    const renderer = new FakeRenderer();
    let killed = false;
    await expect(
      runFile(readFile('S_18.EEX'), {
        state,
        renderer,
        debug: {
          onBattle(session) {
            // 戦前処理 직후, 첫 트리거 검사 전(executor.ts DebugHooks.onBattle 계약) — 여기서 조조를 죽여
            // 첫 COND_DEFEAT 검사가 바로 참이 되게 한다.
            if (session && !killed) {
              killed = true;
              session.unitOfPerson(0)!.status = UnitStatus.Dead;
            }
          },
        },
      }, 'S_18.EEX'),
    ).rejects.toBeInstanceOf(BattleDefeatSignal);
    expect(killed).toBe(true);
    expect(state.battle?.result).toBe(BattleResult.Lose);
    expect(state.battleOverPending).toBe(false); // runFile 이 던지기 전에 비웠다
  });

  it('runBattleSection: 플레이어가 적 총대장을 쓰러뜨리면(드라이버) 자연 승리로 끝난다 — 승패를 미리 정하지 않음', async () => {
    const { state, session, battleTriggers } = await prepareBattle('S_18.EEX');
    const renderer = new FakeRenderer({
      battleDriver: async (s, controls) => {
        const leader = s.unitOfPerson(101)!;
        leader.hp = 0;
        s.markActionDone(s.unitOfPerson(0)!.slot);
        await controls.unitActionDone(); // HP 0 퇴장 → 트리거 검사 → COND_VICTORY
      },
    });
    const outcome = await runBattleSection(battleTriggers, { state, renderer }, session);
    expect(outcome).toBe('win');
    expect(state.battleOutcome).toBe('win');
    expect(state.flags[618]).toBe(true);
    expect(session.unitOfPerson(101)!.status).toBe(UnitStatus.Retreated); // 퇴장은 늘 상태 3(`0x4439d1`)
    expect(session.turn).toBe(0); // 첫 턴 안에 끝남
    expect(renderer.calls.some((c) => c.method === 'endBattle' && c.args[0] === 'win')).toBe(true);
  });
});

// ---- 합성 세션(데이터 없이) ----

function rec(personId: number, x: number, y: number, faction: Faction, hidden = false): DeployRecord {
  return { ...emptyDeployRecord(), personId, x, y, faction, hidden };
}

function synthSession(setup: Partial<BattleSetup> = {}): BattleSession {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 2, 2, Faction.Player); // 조조
  records[1] = rec(5, 3, 2, Faction.Player, true); // 숨김 아군
  records[15] = rec(32, 6, 6, Faction.Ally);
  records[35] = rec(146, 4, 2, Faction.Enemy); // 조조 오른쪽 옆 칸 + 1
  records[36] = rec(147, 9, 9, Faction.Enemy);
  return BattleSession.create({
    records,
    setup: { turnLimit: 3, levelOffsetTag: 52, enemyLeader: 147, allyLeader: 0, climate: 0, weatherStage: 1, ...setup },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain: new Uint8Array(144) },
    persons: [],
    classes: [],
    moveTable: [],
  });
}

const I = (op: number, args: Instruction[2]): Instruction => [0, op, args];
const caption = (text: string): Instruction[] => [I(0x17, [[5, text]]), [1, 0, []]];
const trig = (label: string, conds: Instruction[]): Trigger => ({ at: 0, label, conds, body: caption(label) });

describe('전투 조건(합성 세션)', () => {
  it('전투 밖(state.battle = null)이면 전투 조건은 전부 거짓', async () => {
    const state = new GameState();
    const r = new FakeRenderer();
    for (const c of [I(0x3f, [[4, 1], [36, 0]]), I(0x40, [[72, 0]]), I(0x41, [[3, 6], [4, 0], [36, 0], [63, 0], [4, 0], [4, 0], [4, 0], [4, 0]]), I(0x42, []), I(0x43, [])]) {
      expect(await evalCond(c, state, r)).toBe(false);
    }
    expect(state.unimplemented.size).toBe(0);
  });

  it('COND_TURN(턴+1 비교)·COND_PHASE·COND_PERSON_STAT(k=7 HP)·COND_UNIT_AT(0x401)·IN_AREA·UNIT_COUNT·ADJACENT', async () => {
    const state = new GameState();
    const r = new FakeRenderer();
    const s = synthSession();
    state.battle = s;
    s.turn = 1; // 화면 2턴
    s.phase = 2;
    const ev = (c: Instruction) => evalCond(c, state, r);
    expect(await ev(I(0x3f, [[4, 2], [36, 2]]))).toBe(true);
    expect(await ev(I(0x3f, [[4, 1], [36, 2]]))).toBe(false);
    expect(await ev(I(0x3f, [[4, 2], [36, 0]]))).toBe(true); // ≥
    expect(await ev(I(0x3f, [[4, 2], [36, 1]]))).toBe(false); // <
    expect(await ev(I(0x40, [[72, 2]]))).toBe(true);
    expect(await ev(I(0x40, [[72, 0]]))).toBe(false);

    const hp0 = I(0x36, [[2, 146], [35, 7], [4, 0], [36, 2]]);
    expect(await ev(hp0)).toBe(false);
    s.unitOfPerson(146)!.hp = 0;
    expect(await ev(hp0)).toBe(true);

    expect(await ev(I(0x25, [[2, UNIT_REF_ANY_ALLY], [4, 2], [4, 2]]))).toBe(true); // 조조 칸
    expect(await ev(I(0x25, [[2, UNIT_REF_ANY_ALLY], [4, 4], [4, 2]]))).toBe(false); // 적 칸
    expect(await ev(I(0x25, [[2, UNIT_REF_ANY_ALLY], [4, 3], [4, 2]]))).toBe(false); // 숨김 아군은 맵에 없음
    // 0x401 은 `0x45d36a` 에서 `0x406a90`(슬롯 < 35)만 본다 → 우군(슬롯 15~34, 예 S_09 헌제)도 숨은 아이템 칸 조건을 연다.
    expect(await ev(I(0x25, [[2, UNIT_REF_ANY_ALLY], [4, 6], [4, 6]]))).toBe(true); // 우군 유비(슬롯 15) 칸
    expect(await ev(I(0x26, [[2, 32], [4, 5], [4, 5], [4, 7], [4, 7]]))).toBe(true);
    expect(await ev(I(0x26, [[2, 32], [4, 0], [4, 0], [4, 3], [4, 3]]))).toBe(false);

    // 진영 5(적+제3) 맵 위 2명, 영역 (0,0)-(5,5) 안에는 1명.
    expect(await ev(I(0x41, [[3, 5], [4, 2], [36, 2], [63, 0], [4, 0], [4, 0], [4, 0], [4, 0]]))).toBe(true);
    expect(await ev(I(0x41, [[3, 5], [4, 1], [36, 2], [63, 1], [4, 0], [4, 0], [4, 5], [4, 5]]))).toBe(true);

    expect(await ev(I(0x2e, [[2, 0], [2, 146], [38, 1]]))).toBe(false); // (2,2)-(4,2) 거리 2
    s.applyMove(s.unitOfPerson(0)!.slot, [{ x: 2, y: 2 }, { x: 3, y: 2 }]);
    // 0x45cfc3 은 두 유닛 모두 HP > 0 이어야 참(`0x4069d0`) — 위에서 146 의 HP 를 0 으로 만들었으니 거짓.
    expect(await ev(I(0x2e, [[2, 0], [2, 146], [38, 1]]))).toBe(false);
    s.unitOfPerson(146)!.hp = 10;
    expect(await ev(I(0x2e, [[2, 0], [2, 146], [38, 1]]))).toBe(true);
    expect(s.unitOfPerson(0)!.dir).toBe(1); // 오른쪽으로 걸었다
  });

  it('COND_VICTORY/DEFEAT: 강제 결과가 없으면 세션 판정, 있으면 강제 결과', async () => {
    const state = new GameState();
    const r = new FakeRenderer();
    const s = synthSession();
    state.battle = s;
    expect(await evalCond(I(0x42, []), state, r)).toBe(false);
    s.unitOfPerson(147)!.status = UnitStatus.Dead; // 적 총대장
    expect(await evalCond(I(0x42, []), state, r)).toBe(true);
    state.battleOutcome = 'lose';
    expect(await evalCond(I(0x42, []), state, r)).toBe(false);
    expect(await evalCond(I(0x43, []), state, r)).toBe(true);
  });

  it('전투 중 트리거 검사는 참인 트리거를 순서대로 전부 실행한다(장면 파일의 "마지막 참 하나"와 다름)', async () => {
    const state = new GameState();
    const renderer = new FakeRenderer();
    state.battle = synthSession();
    await checkBattleTriggers([trig('A', [I(0x40, [[72, 0]])]), trig('B', [I(0x40, [[72, 1]])]), trig('C', [I(0x3f, [[4, 1], [36, 2]])])], { state, renderer });
    expect(renderer.calls.filter((c) => c.method === 'placeCaption').map((c) => c.args[0])).toEqual(['A', 'C']);
  });

  it('runBattleSection: 강제 결과(기존 스텁)면 "마지막 참 트리거 하나"만, 전투 조건은 거짓으로 보고 실행한다', async () => {
    const state = new GameState();
    const s = synthSession();
    state.battle = s;
    state.battleOutcome = 'win';
    const renderer = new FakeRenderer();
    const triggers = [trig('턴1', [I(0x3f, [[4, 1], [36, 2]])]), trig('승리', [I(0x42, [])]), trig('패배', [I(0x43, [])])];
    expect(await runBattleSection(triggers, { state, renderer }, s)).toBe('win');
    expect(renderer.calls.filter((c) => c.method === 'placeCaption').map((c) => c.args[0])).toEqual(['승리']);
    expect(state.battle).toBe(s); // 떼어 뒀던 세션은 되돌려 놓는다
    expect(s.result).toBe(BattleResult.Win);
  });

  it('runBattleSection: 기본 FakeRenderer(battleDriver 없음)는 아군 페이즈에서 즉시 승리를 건다', async () => {
    const state = new GameState();
    const s = synthSession();
    state.battle = s;
    const renderer = new FakeRenderer({ battleResults: ['lose'] });
    const triggers = [trig('승리', [I(0x42, [])]), trig('패배', [I(0x43, [])])];
    expect(await runBattleSection(triggers, { state, renderer }, s)).toBe('lose');
    expect(renderer.calls.filter((c) => c.method === 'placeCaption').map((c) => c.args[0])).toEqual(['패배']);
  });

  it('runBattleSection: 아무도 안 움직이면 제한 턴(3) 뒤 조조 퇴각 → 패배 본문 없이 BattleDefeatSignal(`0x450f0b`·`0x42e8fe`)', async () => {
    const state = new GameState();
    const s = synthSession();
    state.battle = s;
    const phases: string[] = [];
    const renderer = new FakeRenderer({ battleDriver: async (sess) => void phases.push(`T${sess.turn + 1}`) });
    const triggers: Trigger[] = [
      trig('패배', [I(0x43, [])]),
    ];
    triggers[0]!.body = [I(0x16, [[5, '패배했다']]), I(0x0e, []), [2, 0, []]];
    await expect(runBattleSection(triggers, { state, renderer }, s)).rejects.toBeInstanceOf(BattleDefeatSignal);
    expect(phases).toEqual(['T1', 'T2', 'T3']);
    expect(renderer.dialogTexts).not.toContain('패배했다');
    expect(s.unitOfPerson(0)!.status).toBe(UnitStatus.Retreated);
    expect(s.unitOfPerson(32)!.status).toBe(UnitStatus.OnMap);
    expect(s.result).toBe(BattleResult.Lose);
    // 턴 번호는 올랐지만(`0x450f16`) 띠는 다시 쓰지 않아(`0x450de5` 에 이르지 않음) 「4/3」이 아니라 「3/3」으로 남는다.
    expect([s.turn, s.shownTurn]).toEqual([3, 2]);
    expect(renderer.calls.filter((c) => c.method === 'runBattleAiPhase').map((c) => c.args[0])).toEqual(['ally', 'enemy', 'ally', 'enemy', 'ally', 'enemy']);
  });

  it('UNIT_APPEAR(0x4c)·UNIT_WITHDRAW(0x53)·WITHDRAW_ZERO_HP(0x54)·END_BATTLE(0x49) op 가 세션을 바꾼다', async () => {
    const state = new GameState();
    const renderer = new FakeRenderer();
    const s = synthSession();
    state.battle = s;
    const body: Instruction[] = [
      I(0x4c, [[64, 1], [2, 0xffff], [4, 1]]), // 슬롯 1(숨김 아군) 등장
      I(0x53, [[44, 0], [2, 32], [4, 0], [4, 0], [4, 0], [4, 0], [3, 0xffff], [38, 0]]), // 유비 퇴각
      I(0x53, [[44, 1], [2, 0xffff], [4, 8], [4, 8], [4, 11], [4, 11], [3, 5], [38, 1]]), // 사각형 안 적 퇴장(방식 1 = 하얗게 사라짐, 상태는 3)
      [0, 0, []],
    ];
    await checkBattleTriggers([{ at: 0, label: 'x', conds: [], body }], { state, renderer });
    expect(s.units[1]!.status).toBe(UnitStatus.OnMap);
    expect(s.unitOfPerson(32)!.status).toBe(UnitStatus.Retreated);
    expect(s.unitOfPerson(147)!.status).toBe(UnitStatus.Retreated);
    expect(s.unitOfPerson(146)!.status).toBe(UnitStatus.OnMap);
    s.unitOfPerson(146)!.hp = 0;
    await checkBattleTriggers([{ at: 0, label: 'y', conds: [], body: [I(0x54, []), I(0x49, []), [0, 0, []]] }], { state, renderer });
    expect(s.unitOfPerson(146)!.status).toBe(UnitStatus.Retreated); // HP 0 일괄 퇴장도 상태 3(`0x44ec5a` → `0x4439d1`)
    expect(s.result).toBe(BattleResult.Win);
    expect(renderer.unimplementedOps).toEqual([]);
  });
});
