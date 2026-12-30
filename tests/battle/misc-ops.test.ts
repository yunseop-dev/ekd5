// 기타 전투 op(0x51·0x55·0x58·0x5a·0x5b·0x5d·0x6a, src/vm/battleMiscOps.ts): 전 S 파일 쓰임 전수 처리 + 실제 인자 문맥의 모델 효과.
// 근거: ekd5-battle-notes-map.md 9장.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BattleSession } from '../../src/battle/session.js';
import { Ailment, type DeployRecord, Faction, UnitStatus, emptyDeployRecord } from '../../src/battle/types.js';
import { type Arg, type Instruction, section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { canPersonClassEquip } from '../../src/town/items.js';
import { changePersonClass, execBattleMiscOp, targetAreaCenter, targetAreaOf } from '../../src/vm/battleMiscOps.js';
import { personEquipToEquipState } from '../../src/vm/battleOps.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

const OPS = [0x51, 0x55, 0x58, 0x5a, 0x5b, 0x5d, 0x6a] as const;

function rec(personId: number, x: number, y: number, faction: Faction, scriptDir = 0): DeployRecord {
  return { ...emptyDeployRecord(), personId, x, y, faction, scriptDir };
}

function setup(w = 24, h = 40): { state: GameState; s: BattleSession; r: FakeRenderer } {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 5, 5, Faction.Player);
  records[1] = rec(2, 14, 13, Faction.Player); // 장료(S_33 재등장 대상)
  records[2] = rec(11, 17, 14, Faction.Player); // 이전
  records[35] = rec(174, 20, 3, Faction.Enemy); // 부호01
  const s = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w, h, terrain: new Uint8Array(w * h).fill(3) },
    persons: [],
    classes: [],
    moveTable: [],
  });
  for (const u of s.units) if (u.personId !== 0xffff && u.status !== UnitStatus.Empty) { u.maxHp = 100; u.maxMp = 30; }
  const state = new GameState();
  state.battle = s;
  return { state, s, r: new FakeRenderer() };
}

const t = (tag: number, v: number): Arg => [tag, v];

/** 전 S 파일에서 대상 op 명령을 모은다(파일 이름·명령). */
function scanAll(): { file: string; ins: Instruction }[] {
  const out: { file: string; ins: Instruction }[] = [];
  for (let n = 0; n <= 57; n++) {
    const file = `S_${String(n).padStart(2, '0')}.EEX`;
    const buf = readFileSync(`${DATA_DIR}/${file}`);
    const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const offs = sections(d);
    for (let i = 0; i < offs.length; i++) {
      const end = i + 1 < offs.length ? offs[i + 1]! : d.length;
      for (const trig of section(d, offs[i]!, end, true)) {
        for (const ins of [...trig.conds, ...trig.body]) if ((OPS as readonly number[]).includes(ins[1])) out.push({ file, ins });
      }
    }
  }
  return out;
}

describe.skipIf(!hasDataDir)('전 S 파일 쓰임 전수(헤드리스)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_00~S_57 의 대상 op 2,048개가 모두 처리된다(세션 없음·합성 세션 둘 다, 미구현 로그 없음)', async () => {
    const all = scanAll();
    const counts = Object.fromEntries(OPS.map((op) => [op, all.filter((x) => x.ins[1] === op).length]));
    // eex_decode.py 로 센 값과 같다(0x55 1114, 0x58 698, 0x51 130, 0x5a 57, 0x5b 41, 0x5d 5, 0x6a 3).
    expect(counts).toEqual({ [0x51]: 130, [0x55]: 1114, [0x58]: 698, [0x5a]: 57, [0x5b]: 41, [0x5d]: 5, [0x6a]: 3 });
    const noBattle = new GameState();
    const r = new FakeRenderer();
    const { state } = setup();
    for (const { file, ins } of all) {
      expect(await execBattleMiscOp(ins[1], ins[2], noBattle, r), `${file}@${ins[0]}`).toBe(true);
      expect(await execBattleMiscOp(ins[1], ins[2], state, r), `${file}@${ins[0]}`).toBe(true);
    }
    expect(r.unimplementedOps).toEqual([]);
  });
});

describe('0x5b SHOW_TARGET_AREA / 0x6a CLEAR_TARGET_AREA', () => {
  it('S_03 (0,4)-(0,9) 플래그 생략 → 계속 표시, 맵 밖 좌표는 폭−1/높이−1 로 자른다(정렬 안 함), 0x6a 로 지운다', async () => {
    const { state, s, r } = setup(20, 20);
    await execBattleMiscOp(0x5b, [t(4, 0), t(4, 4), t(4, 0), t(4, 9), t(38, 0xffff)], state, r);
    expect(targetAreaOf(s)).toEqual({ x1: 0, y1: 4, x2: 0, y2: 9, persistent: true });
    await execBattleMiscOp(0x5b, [t(4, 30), t(4, 9), t(4, 2), t(4, 1), t(38, 1)], state, r);
    expect(targetAreaOf(s)).toEqual({ x1: 19, y1: 9, x2: 2, y2: 1, persistent: false });
    await execBattleMiscOp(0x6a, [], state, r);
    expect(targetAreaOf(s)).toBeNull();
  });

  it('대본은 깜빡임이 끝날 때까지 기다린다(`0x45c0c7`) — 플래그가 1 이어도 깜빡인다, 0x6a 는 화면을 건드리지 않는다', async () => {
    const { state, r } = setup(24, 20);
    const log: string[] = [];
    Object.assign(r, {
      battleTargetArea: async (a: { x1: number }) => {
        log.push(`start ${a.x1}`);
        await new Promise((done) => setTimeout(done, 5));
        log.push('end');
      },
    });
    await execBattleMiscOp(0x5b, [t(4, 11), t(4, 3), t(4, 12), t(4, 7), t(38, 1)], state, r);
    log.push('next');
    await execBattleMiscOp(0x6a, [], state, r);
    expect(log).toEqual(['start 11', 'end', 'next']);
  });

  it('화면 가운데 칸: 폭·높이가 2 이하면 왼쪽 위, 넘으면 가운데(올림). 뒤집힌 좌표는 아무것도 하지 않는다', () => {
    const area = (x1: number, y1: number, x2: number, y2: number) => ({ x1, y1, x2, y2, persistent: true });
    expect(targetAreaCenter(area(5, 6, 7, 8))).toEqual({ x: 5, y: 6 });
    expect(targetAreaCenter(area(5, 6, 8, 10))).toEqual({ x: 7, y: 8 });
    expect(targetAreaCenter(area(9, 1, 2, 5))).toBeNull();
    expect(targetAreaCenter(area(1, 9, 2, 5))).toBeNull();
  });
});

describe('0x5d SET_TURN_LIMIT(NAME: SHOW_TURNS)', () => {
  it('S_11 (0, 12): 모드 0 은 turn+1 < n 일 때만 제한 턴 = n, 모드 1 은 더하기, 모드 2·생략은 무시', async () => {
    const { state, s, r } = setup();
    await execBattleMiscOp(0x5d, [t(52, 0), t(4, 12)], state, r);
    expect(s.setup.turnLimit).toBe(12);
    s.turn = 11; // 화면 12턴째 — 12 이상이 아니므로 그대로
    await execBattleMiscOp(0x5d, [t(52, 0), t(4, 12)], state, r);
    expect(s.setup.turnLimit).toBe(12);
    await execBattleMiscOp(0x5d, [t(52, 1), t(4, 5)], state, r);
    expect(s.setup.turnLimit).toBe(17);
    await execBattleMiscOp(0x5d, [t(52, 2), t(4, 99)], state, r);
    await execBattleMiscOp(0x5d, [t(52, 0xffff), t(4, 99)], state, r);
    expect(s.setup.turnLimit).toBe(17);
  });
});

describe('0x51 UNITS_AFTER_BATTLE', () => {
  it('맵 위 유닛만: 행동·이동 끝 해제, 상태이상 0x1e 해제, HP 최대. MP·퇴각 유닛은 그대로', async () => {
    const { state, s, r } = setup();
    const cao = s.unitOfPerson(0)!;
    cao.hp = 10; cao.mp = 3; cao.actionDone = true; cao.moveDone = true; cao.ailments = Ailment.Poison | Ailment.Confusion | 0x01;
    const zhang = s.unitOfPerson(2)!;
    s.withdraw(zhang.slot, false);
    zhang.hp = 0;
    await execBattleMiscOp(0x51, [], state, r);
    expect({ hp: cao.hp, mp: cao.mp, act: cao.actionDone, mv: cao.moveDone, ail: cao.ailments }).toEqual({ hp: 100, mp: 3, act: false, mv: false, ail: 0x01 });
    expect(zhang.hp).toBe(0);
    expect(zhang.status).toBe(UnitStatus.Retreated);
  });
});

describe('0x55 퇴각 유닛 재등장(BATTLE_UNIT_55)', () => {
  it('S_33 장료(14,13 방향1)·이전(17,14 방향3): 퇴각 상태만 다시 맵 위로, HP·MP 최대·능력 3·상태 0, 인형이 아니라 SE15 → 화면맞춤', async () => {
    const { state, s, r } = setup();
    const zhang = s.unitOfPerson(2)!;
    zhang.hp = 0; zhang.mp = 0; zhang.buffs[0] = 1; zhang.ailments = Ailment.Poison;
    s.withdraw(zhang.slot, false);
    await execBattleMiscOp(0x55, [t(64, 0xffff), t(2, 2), t(4, 0), t(4, 14), t(4, 13), t(43, 1)], state, r);
    expect({ st: zhang.status, x: zhang.x, y: zhang.y, dir: zhang.dir, hp: zhang.hp, mp: zhang.mp, b0: zhang.buffs[0], ail: zhang.ailments }).toEqual({
      st: UnitStatus.OnMap, x: 14, y: 13, dir: 1, hp: 100, mp: 30, b0: 3, ail: 0,
    });
    // `0x45b181`: 인형 조건 `0x4593a1`(장수 0xa2~0xa9·병과 0x31/0x32)이 거짓이면 Unit_Init → SE15 → 화면 맞춤(솟음 연출 없음).
    expect(r.calls.filter((c) => c.method === 'battleScrollTo' || c.method === 'playSe' || c.method === 'battleUnitFx').map((c) => [c.method, ...c.args])).toEqual([
      ['playSe', 15, 1],
      ['battleScrollTo', 14, 13],
    ]);
    // 맵 위(퇴각 아님)인 이전은 그대로.
    const li = s.unitOfPerson(11)!;
    await execBattleMiscOp(0x55, [t(64, 0xffff), t(2, 11), t(4, 0), t(4, 1), t(4, 1), t(43, 3)], state, r);
    expect([li.x, li.y]).toEqual([17, 14]);
  });

  it('모드 1(S_39): 출진 슬롯으로 찾는다 — 차 있는 칸이면 가장 가까운 빈칸', async () => {
    const { state, s, r } = setup();
    const u = s.units[1]!;
    s.withdraw(1, false);
    await execBattleMiscOp(0x55, [t(64, 1), t(2, 0xffff), t(4, 1), t(4, 5), t(4, 5), t(43, 0)], state, r); // (5,5)엔 조조
    expect(u.status).toBe(UnitStatus.OnMap);
    expect([u.x, u.y]).not.toEqual([5, 5]);
    expect(Math.abs(u.x - 5) + Math.abs(u.y - 5)).toBe(1);
  });
});

describe('0x58 MAP_OBJECT2', () => {
  it('S_08 성문(종류 4, 지형 17) 놓기 → 인자 지형을 적고, 치우기 → 되돌린다. 배(1, 27)·조용히', async () => {
    const { state, s, r } = setup();
    await execBattleMiscOp(0x58, [t(66, 4), t(67, 0), t(68, 17), t(4, 8), t(4, 2), t(38, 1), t(38, 0)], state, r);
    expect(s.mapObjectAt(8, 2)?.kind).toBe(4);
    expect(s.terrainAt(8, 2)).toBe(17);
    expect(r.calls.some((c) => c.method === 'battleScrollTo')).toBe(true);
    await execBattleMiscOp(0x58, [t(66, 4), t(67, 1), t(68, 16), t(4, 8), t(4, 2), t(38, 0), t(38, 0)], state, r);
    expect(s.mapObjectAt(8, 2)).toBeNull();
    expect(s.terrainAt(8, 2)).toBe(3);
    r.calls.length = 0;
    await execBattleMiscOp(0x58, [t(66, 1), t(67, 0), t(68, 27), t(4, 3), t(4, 3), t(38, 0), t(38, 1)], state, r);
    expect(s.terrainAt(3, 3)).toBe(27);
    expect(r.calls).toEqual([]); // 조용히: 화면맞춤·SE 없음
    await execBattleMiscOp(0x58, [t(66, 2), t(67, 0), t(68, 27), t(4, 4), t(4, 4), t(38, 0), t(38, 0)], state, r);
    expect(r.calls.map((c) => [c.method, ...c.args])).toContainEqual(['playSe', 19, 'keep']);
  });
});

describe.skipIf(!hasDataDir)('0x52 병과 바꾸기(`0x41712c`) — 못 쓰게 된 장비는 사라진다', () => {
  const load = () => {
    const buf = readFileSync(`${DATA_DIR}/DATA.E5`);
    const m = parseMaster(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
    const state = new GameState();
    state.loadPersons(m.persons);
    state.loadItems(m.items);
    state.loadBattleData(m.classes, m.moveTable, []);
    // 하후돈(1): 기병 → 궁병(6). 창(5)은 못 쓰고 갑옷(40)은 쓴다. 보조구 71 은 계열 제한에 따른다.
    state.partyMembers.add(1);
    state.personProgress.set(1, { level: 20, exp: 5, classId: 10 });
    state.personEquip.set(1, { weaponId: 5, weaponLevel: 2, weaponExp: 7, armorId: 40, armorLevel: 2, armorExp: 3, accessoryId: 71 });
    return { state, r: new FakeRenderer(), m };
  };

  it('마을: 창은 벗겨지고 갑옷은 남는다. 창고에 들어가지 않고 성장은 고정된다', async () => {
    const { state, r, m } = load();
    expect(canPersonClassEquip(m.classes, 6, m.items[5]!)).toBe(false);
    const keepAcc = canPersonClassEquip(m.classes, 6, m.items[71]!);
    await execBattleMiscOp(0x52, [t(2, 1), t(3, 6)], state, r);
    const e = state.currentEquip(1);
    expect([e.weaponId, e.armorId, e.armorLevel, e.accessoryId]).toEqual([-1, 40, 2, keepAcc ? 71 : -1]);
    expect(state.itemBag.size).toBe(0);
    const p = state.personProgress.get(1)!;
    expect([p.classId, p.level, p.exp]).toEqual([6, 20, 5]);
    expect(p.growth).toHaveLength(7);
  });

  it('쓸 수 있는 장비는 그대로, 장수 번호 0x200 이상은 무시', async () => {
    const { state, r } = load();
    const before = state.currentEquip(1);
    await execBattleMiscOp(0x52, [t(2, 1), t(3, 11)], state, r);
    expect(state.currentEquip(1)).toEqual(before);
    expect(changePersonClass(state, 0x200, 6)).toBe(false);
  });

  it('전투 중: 유닛 병과·장비도 바뀌고 현재 HP 는 그대로', async () => {
    const { state, r, m } = load();
    const records = Array.from({ length: 115 }, emptyDeployRecord);
    records[0] = rec(1, 5, 5, Faction.Player);
    const s = BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
      mapIndex: 0,
      grid: { w: 24, h: 40, terrain: new Uint8Array(24 * 40).fill(3) },
      persons: m.persons,
      classes: m.classes,
      moveTable: m.moveTable,
      items: m.items,
      progress: state.personProgress,
      playerEquip: new Map([[1, personEquipToEquipState(state.currentEquip(1))]]),
      partyMembers: state.partyMembers,
    });
    state.battle = s;
    const u = s.units[0]!;
    u.hp = 50;
    expect(u.equip.weaponId).toBe(5);
    await execBattleMiscOp(0x52, [t(2, 1), t(3, 6)], state, r);
    expect([u.classId, u.equip.weaponId, u.equip.armorId, u.hp]).toEqual([6, null, 40, 50]);
    expect(state.currentEquip(1).weaponId).toBe(-1);
  });
});
