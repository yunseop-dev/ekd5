// 유닛 등장·퇴장·필살·아이템 획득 연출(map 노트 11절)이 원작 순서·효과음·틱으로 renderer 에 나오는지(헤드리스, 실제 데이터).
// - S_00: 조조군 등장(0x4c 모드 0 기병1·2 → 모드 1 조조, 각자 SE15 + 4틱 → 걷기), 허자장 튜토리얼 거절 뒤 0x31 퇴장(SE06 앞모습 →
//   SE17 아래부터 사라짐), 장보 격파(행동 유닛 트리거 → 마지막 대사 → 하얗게 사라짐 → 태평청령서 ITEM_GET 연출).
// - S_01: 이각 복병(0x4c ×3 = "착! 착! 착!" SE15 세 번) → 이각 대사 직전 화면 맞춤.
// - HP 0 일괄 퇴장(아군 퇴각 대사 → SE16 → 깜빡 2번), 필살 준비(필살 대사 → SE33 → 준비 그림 하얗게).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { CRIT_LINE_PERSONS, critLineImsgIndex, retreatLineImsgIndex } from '../../src/battle/critLine.js';
import type { StrikeResult } from '../../src/battle/combat.js';
import type { BattleSession } from '../../src/battle/session.js';
import { UnitStatus } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { section, sections, type Trigger } from '../../src/data/eex.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import type { UnitFxStep } from '../../src/scene/renderer.js';
import { presentStrikeWindup, strikeReactionSe } from '../../src/vm/attackFx.js';
import { checkBattleTriggers, runSection } from '../../src/vm/executor.js';
import { setImsg } from '../../src/vm/imsgStore.js';
import { itemGetCaption } from '../../src/vm/josa.js';
import { GameState } from '../../src/vm/state.js';
import { isRiseAppear, withdrawZeroHpWithFx } from '../../src/vm/unitPresence.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

type Call = { method: string; args: unknown[] };
const fx = (c: Call): UnitFxStep | null => (c.method === 'battleUnitFx' ? (c.args[0] as UnitFxStep) : null);
const brief = (c: Call): string => {
  const f = fx(c);
  if (f) return `fx:${f.kind}${'slot' in f ? `@${f.slot}` : ''}${f.kind === 'itemIcon' ? `#${f.itemId}` : ''}`;
  if (c.method === 'playSe') return `se${c.args[0]}`;
  if (c.method === 'wait') return `wait${c.args[0]}`;
  if (c.method === 'battleScrollTo') return `scroll${c.args[0]},${c.args[1]}`;
  if (c.method === 'battleUnitAnim') return `anim${c.args[0]}:${c.args[1]}`;
  if (c.method === 'showDialog') return `talk${c.args[0]}`;
  if (c.method === 'showMessage') return `msg:${c.args[0]}`;
  if (c.method === 'movePerson') return `move${c.args[0]}`;
  return c.method;
};

interface S00Run {
  renderer: FakeRenderer;
  pos: Record<number, { x: number; y: number; slot: number; status: number }>;
}

/** S_00 을 2턴 아군 페이즈까지 돌리고(튜토리얼은 거절), 그때 장보·장량 HP 를 0 으로 해 조조 행동 끝으로 트리거를 돌린다. */
async function runS00(): Promise<S00Run> {
  const state = new GameState();
  state.scenarioN = 1;
  let pos: S00Run['pos'] | null = null;
  const renderer = new FakeRenderer({
    chooseByText: (lines) => (lines[0] === '그건 고맙소.' ? 1 : undefined),
    battleDriver: async (session, controls) => {
      if (session.turn !== 1 || pos) return;
      pos = Object.fromEntries(
        [0, 157, 146, 147, 258, 259].map((id) => {
          const u = session.unitOfPerson(id)!;
          return [id, { x: u.x, y: u.y, slot: u.slot, status: u.status }];
        }),
      );
      for (const id of [146, 147]) session.unitOfPerson(id)!.hp = 0;
      await controls.unitActionDone(session.unitOfPerson(0)!.slot);
    },
  });
  await runGameLoop(new StopAtR01(), renderer, state, {});
  expect(pos).not.toBeNull();
  return { renderer, pos: pos! };
}

async function prepareBattle(name: string, sortieList: number[] = [0]): Promise<{ state: GameState; session: BattleSession; battleTriggers: Trigger[] }> {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  setImsg(state, parseImsg(readFile('IMSG.E5')));
  state.sortieList = sortieList;
  state.sortieListBuilt = true;
  for (const id of sortieList) state.partyMembers.add(id);
  const data = readFile(name);
  const offs = sections(data);
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer() });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { state, session: state.battle, battleTriggers: section(data, offs[1]!, offs[2]!, true) };
}

describe('표(데이터 없이)', () => {
  it('필살·퇴각 대사 IMSG 번호(`0x40c4b2`·`0x40c3fd`)와 반응 효과음(0x23/0x1e + 필살)', () => {
    expect(CRIT_LINE_PERSONS.length).toBe(21);
    expect(critLineImsgIndex(0, 5, 2)).toBe(700); // 조조 = 표 첫 칸, 고르기 없음
    expect(critLineImsgIndex(32, 0, 0)).toBe(720); // 유비 = 표 마지막 칸
    expect(critLineImsgIndex(131, 3, 2)).toBe(700 + 21 + 3 * 3 + 2);
    expect(retreatLineImsgIndex(1)).toBe(651);
    expect(retreatLineImsgIndex(26)).toBeNull();
    const s = (damage: number, critical: boolean) => strikeReactionSe({ damage, mpDamage: 0, critical });
    expect([s(10, false), s(10, true), s(0, false), s(0, true)]).toEqual([35, 36, 30, 31]);
    expect(isRiseAppear({ personId: 0x1a2, classId: 0x31 })).toBe(true); // 나무인형
    expect(isRiseAppear({ personId: 0xa5, classId: 44 })).toBe(true); // 주유99
    expect(isRiseAppear({ personId: 131, classId: 21 })).toBe(false);
    expect(itemGetCaption('태평청령서')).toBe('태평청령서를 손에 넣었습니다!');
    expect(itemGetCaption('무명장갑')).toBe('무명장갑을 손에 넣었습니다!');
  });
});

describe.skipIf(!hasDataDir)('유닛 등장·퇴장 연출(실데이터)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_00 조조군 등장: 기병1·기병2(모드 0)는 화면 맞춤 → SE15 → 4틱, 조조(모드 1)는 SE15 → 화면 맞춤 → 4틱, 그 뒤 걷기', async () => {
    const { renderer, pos } = await runS00();
    const calls = renderer.calls;
    const iTalk = calls.findIndex((c) => c.method === 'showDialog' && String(c.args[2]).startsWith('이곳의 관군은'));
    const iMove = calls.findIndex((c) => c.method === 'movePerson' && c.args[0] === 0);
    expect(iMove).toBeGreaterThan(0);
    expect(iTalk).toBeGreaterThan(iMove);
    // 등장 3번(바로 앞 BGM 뒤 ~ 첫 PERSON_MOVE). 화면 맞춤 칸 = 배치 레코드 칸(기병1 (6,0)·기병2 (5,0)·조조 (7,0)).
    const iBgm = calls.findLastIndex((c, i) => i < iMove && c.method === 'playBgm');
    expect(calls.slice(iBgm + 1, iMove + 3).map(brief)).toEqual([
      'scroll6,0', 'se15', 'wait200',
      'scroll5,0', 'se15', 'wait200',
      'se15', 'scroll7,0', 'wait200',
      'move0', 'move258', 'move259',
    ]);
    // 걷기 뒤 자리(2턴 시작 때) — 등장 칸에서 PERSON_MOVE 로 옮겨 갔다.
    expect([pos[258], pos[259]].map((q) => [q!.x, q!.y])).toEqual([[9, 7], [10, 7]]);
  });

  it('S_00 허자장: 튜토리얼 거절 뒤 0x31 퇴장 = 화면 밖이면 옮김 → SE06 앞모습 4틱 → SE17 아래부터 사라짐, 상태 3', async () => {
    const { renderer, pos } = await runS00();
    const slot = pos[157]!.slot;
    expect(pos[157]!.status).toBe(UnitStatus.Retreated);
    const seq = renderer.calls.map(brief);
    const i = seq.indexOf(`fx:withdrawTurn@${slot}`);
    expect(i).toBeGreaterThan(0);
    expect(seq.slice(i - 2, i + 3)).toEqual(['fx:reveal', 'se6', `fx:withdrawTurn@${slot}`, 'se17', `fx:withdrawSink@${slot}`]);
    // 등장(0x4c 모드 0) 도 SE15 + 4틱이었다.
    const iTalk = renderer.calls.findIndex((c) => c.method === 'showDialog' && c.args[0] === 157 && String(c.args[2]).startsWith('드디어'));
    expect(seq.slice(iTalk - 4, iTalk)).toEqual(['scroll9,0', 'se15', 'wait200', 'scroll9,0']);
  });

  it('S_00 장보 격파: 행동 유닛 트리거가 먼저 돌아 마지막 대사 → 하얗게 사라짐(SE22) → 조조 만세 + SE14 + 태평청령서 아이콘 → 자막 → 되돌림', async () => {
    const { renderer, pos } = await runS00();
    const seq = renderer.calls.map(brief);
    const jang = pos[146]!.slot;
    const ryang = pos[147]!.slot;
    const sou = pos[0]!.slot;
    const i = seq.indexOf(`fx:withdrawFadeBlink@${jang}`);
    expect(i).toBeGreaterThan(0);
    expect(seq.slice(i - 3, i + 9)).toEqual([
      `scroll${pos[146]!.x},${pos[146]!.y}`,
      'talk146',
      `scroll${pos[146]!.x},${pos[146]!.y}`,
      `fx:withdrawFadeBlink@${jang}`,
      'se22',
      `fx:withdrawFadeAway@${jang}`,
      `scroll${pos[0]!.x},${pos[0]!.y}`,
      `anim${sou}:1`,
      'se14',
      `fx:itemIcon@${sou}#76`,
      'msg:태평청령서를 손에 넣었습니다!',
      `anim${sou}:0`,
    ]);
    // 장보·장량이 빠진 뒤 「黄巾賊撤退」의 0x53 사각형(마지막 인자 0)은 남은 적마다 SE16 + 깜빡 2번(`0x4438a5(0, 0)`).
    const iRyang = seq.indexOf(`fx:withdrawFadeAway@${ryang}`);
    expect(seq.slice(iRyang + 1, iRyang + 4)).toEqual(['fx:reveal', 'se16', expect.stringMatching(/^fx:withdrawBlink@3[7-9]$/)]);
    // 장량도 대사 뒤 하얗게 사라지고, 둘 다 HP 0 일괄 퇴장(깜빡임)으로는 다시 나오지 않는다.
    expect(seq).toContain(`fx:withdrawFadeAway@${ryang}`);
    expect(seq).not.toContain(`fx:withdrawBlink@${jang}`);
    expect(seq).not.toContain(`fx:withdrawBlink@${ryang}`);
  });

  it('S_01 이각 복병: 등장 3번이 각자 화면 맞춤 → SE15 → 4틱("착! 착! 착!"), 이각 대사 직전에 이각 칸으로 화면 맞춤', async () => {
    const { state, session, battleTriggers } = await prepareBattle('S_01.EEX');
    const renderer = new FakeRenderer();
    session.turn = 0; // COND_TURN(1, ==): 턴 + 1 == 1
    const ids = [210, 211, 131];
    const at = ids.map((id) => {
      const u = session.unitOfPerson(id)!;
      expect(u.status).toBe(UnitStatus.Waiting);
      return { x: u.x, y: u.y };
    });
    await checkBattleTriggers(battleTriggers, { state, renderer });
    for (const id of ids) expect(session.unitOfPerson(id)!.status).toBe(UnitStatus.OnMap);
    const seq = renderer.calls.map(brief);
    const iTalk = renderer.calls.findIndex((c) => c.method === 'showDialog' && c.args[0] === 131);
    expect(iTalk).toBeGreaterThan(0);
    const li = session.unitOfPerson(131)!;
    expect(seq.slice(iTalk - 10, iTalk + 1)).toEqual([
      `scroll${at[0]!.x},${at[0]!.y}`, 'se15', 'wait200',
      `scroll${at[1]!.x},${at[1]!.y}`, 'se15', 'wait200',
      `scroll${at[2]!.x},${at[2]!.y}`, 'se15', 'wait200',
      `scroll${li.x},${li.y}`,
      'talk131',
    ]);
  });

  it('숨은 유닛에 온 0x31·0x53 은 아무 일도 하지 않는다(`0x4438b6` 상태 2 만) — S_44 상륙 전 장소 격파의 나무인형 5~8', async () => {
    const { state, session, battleTriggers } = await prepareBattle('S_44.EEX');
    session.startPhase(0);
    const dolls = [418, 419, 420, 421].map((id) => session.unitOfPerson(id)!);
    const zhangZhao = session.unitOfPerson(88)!;
    expect(dolls.map((u) => u.status)).toEqual([1, 1, 1, 1]);
    zhangZhao.hp = 0;
    const renderer = new FakeRenderer();
    await checkBattleTriggers(battleTriggers, { state, renderer });
    expect(state.flags[57]).toBe(true); // @0x5684~ 0x31 ×4 를 지난 본문 끝
    expect(zhangZhao.status).toBe(UnitStatus.Retreated);
    expect(dolls.map((u) => u.status)).toEqual([1, 1, 1, 1]);
    expect(renderer.calls.map(brief).filter((c) => c.startsWith('fx:withdrawTurn'))).toEqual([]);
  });

  it('HP 0 일괄 퇴장: 아군 장수는 퇴각 대사(IMSG[650 + 장수]) → 화면 밖이면 옮김 → SE16 → 깜빡 2번, 적 병사는 대사 없이', async () => {
    const { state, session } = await prepareBattle('S_01.EEX');
    const renderer = new FakeRenderer();
    const sou = session.unitOfPerson(0)!;
    const enemy = session.units.find((u) => u.status === UnitStatus.OnMap && u.slot >= 35 && u.personId >= 26)!;
    sou.hp = 0;
    enemy.hp = 0;
    const n = await withdrawZeroHpWithFx(state, renderer);
    expect(n).toBe(2);
    const seq = renderer.calls.map(brief);
    expect(seq).toEqual([
      `scroll${sou.x},${sou.y}`, 'talk0', 'fx:reveal', 'se16', `fx:withdrawBlink@${sou.slot}`,
      'fx:reveal', 'se16', `fx:withdrawBlink@${enemy.slot}`,
    ]);
    expect(renderer.calls[1]!.args[2]).toBe('하늘은 나의 편이 아니었단 말인가…….\n분하다!');
    expect([sou.status, enemy.status]).toEqual([UnitStatus.Retreated, UnitStatus.Retreated]); // `0x4439d1` push 3
  });

  it('UNIT_STORY_EXIT(0x1b, `0x416055`) (장수, 0) 뒤 0x53 퇴장은 퇴각 대사를 건너뛴다 — S_10 전위 전사(`0x3b9c` 대사 → 0x1b → 0x53)', async () => {
    const { state, session } = await prepareBattle('S_01.EEX');
    const sou = session.unitOfPerson(0)!;
    const withdraw: Trigger = { at: 0, label: null, conds: [], body: [[0, 0x53, [[44, 0], [2, 0], [4, 0], [4, 0], [4, 0], [4, 0], [3, 0xffff], [38, 1]]]] };
    // +0x20 을 끈다(둘째 인자 tag39 = 0) → executor 기본 분기가 battleMiscOps 로 보낸다.
    const r1 = new FakeRenderer();
    await runSection([{ at: 0, label: null, conds: [], body: [[0, 0x1b, [[2, 0], [39, 0]]]] }], { state, renderer: r1 });
    expect(state.unimplemented.has(0x1b)).toBe(false);
    expect(sou.retreatLine).toBe(false);
    const r2 = new FakeRenderer();
    await runSection([withdraw], { state, renderer: r2 });
    expect(r2.calls.map(brief)).not.toContain('talk0');
    expect(r2.calls.map(brief)).toContain('se22');
    expect(sou.status).toBe(UnitStatus.Retreated); // 방식 1 도 상태 3(`0x4439d1`)
  });

  it('UNIT_STORY_EXIT 둘째 인자 ≠ 0 이면 +0x20 을 다시 켜 퇴각 대사가 나온다. 퇴각 대사가 없는 장수(≥ 26, 조안민 30)는 원래 나오지 않는다', async () => {
    const { state, session } = await prepareBattle('S_01.EEX');
    const sou = session.unitOfPerson(0)!;
    await runSection([{ at: 0, label: null, conds: [], body: [[0, 0x1b, [[2, 0], [39, 0]]], [1, 0x1b, [[2, 0], [39, 1]]]] }], { state, renderer: new FakeRenderer() });
    expect(sou.retreatLine).toBe(true);
    sou.hp = 0;
    const r = new FakeRenderer();
    await withdrawZeroHpWithFx(state, r);
    expect(r.calls.map(brief)).toContain('talk0');
    expect(retreatLineImsgIndex(30)).toBeNull();
  });

  it('필살: 필살 대사(조조 = IMSG[700]) → 화면 맞춤 → SE33 → 준비 그림 하얗게. 필살이 아니면 준비 그림으로 멈춤', async () => {
    const { state, session } = await prepareBattle('S_01.EEX');
    const sou = session.unitOfPerson(0)!;
    const strike = (critical: boolean, pick: number | null): StrikeResult => ({
      targetSlot: 0, others: [], hit: true, critical, critLinePick: pick, damage: 30, mpDamage: 0, ailmentsApplied: 0, killed: false,
      targetHpBefore: 100, targetMpBefore: 0, targetHpAfter: 70, targetMpAfter: 0, armorExp: 0, armorLevelUp: null, armorItemExp: null, beanHeal: 0,
    });
    const r1 = new FakeRenderer();
    await presentStrikeWindup(state, r1, session, sou.slot, strike(true, -1));
    expect(r1.calls.map(brief)).toEqual([`scroll${sou.x},${sou.y}`, 'talk0', `scroll${sou.x},${sou.y}`, `fx:strikeRaise@${sou.slot}`, 'se33', `fx:critWindup@${sou.slot}`]);
    expect(r1.calls[1]!.args[2]).toBe('받아라!\n이것이 하늘의 검이라는 것이다!');
    // 대사 굴림(25%)이 빗나간 필살: 대사 없이 SE33 + 하얗게.
    const r2 = new FakeRenderer();
    await presentStrikeWindup(state, r2, session, sou.slot, strike(true, null));
    expect(r2.calls.map(brief)).toEqual([`scroll${sou.x},${sou.y}`, `fx:strikeRaise@${sou.slot}`, 'se33', `fx:critWindup@${sou.slot}`]);
    const r3 = new FakeRenderer();
    await presentStrikeWindup(state, r3, session, sou.slot, strike(false, null));
    expect(r3.calls.map(brief)).toEqual([`scroll${sou.x},${sou.y}`, `fx:strikeRaise@${sou.slot}`, `fx:strikeHold@${sou.slot}`]);
  });
});
