// S_45 건업 전투(역사 루트 최종) 원작 대조(play-bugs42). 값은 DATA.E5·HEXZMAP.E5·대본에서 웹 코드를 쓰지 않고 따로 셈한 것과 맞춘 것이다.
// - 적 레벨: 출진 레벨의 절사 평균(`0x41adb4`) − 2(BATTLE_SETUP tag62 = 52) = L0, 유닛 tag62 를 더한다. 총대장 칸은 비어 있다(슬롯 35 = 제갈양).
// - 적 70명 가운데 60명이 처음부터 맵 위(나무인형 5~16 은 戦前処理 의 0x4c 로 나온다). 나무인형 1~4 는 가운데 구역(13~26, 13~23)에 들어가면
//   나오고, 보병 7~12(슬롯 99~104)는 배치만 있고 대본이 부르지 않아 끝까지 나오지 않는다.
// - 6·9·…·39턴에 퇴각한 나무인형만 0x55 로 되살아난다. 넷씩 제갈양(플래그 50)·강유(51)·장소(57)·노숙(58)이 쓰러지면 그친다.
// - 승리: 제갈양(35)과 손권(76)의 HP 가 모두 0. 어느 쪽이 먼저든 뒤에 쓰러진 쪽 트리거가 보상 → 플래그 100·0·645 를 켠다. 보상 아이템은 없다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { moveCostRow } from '../../src/battle/move.js';
import { UnitStatus } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { runSection, selectAndRun } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

// 위 3·아래 3 을 버린 6명의 평균 38, L0 = 38 − 2 = 36.
const SORTIE: [number, number][] = [
  [0, 36], [19, 41], [9, 40], [1, 40], [10, 34], [15, 41], [24, 42], [20, 39], [6, 40], [7, 37], [13, 31], [25, 33],
];
const ZHUGE = 35;
const SUN_QUAN = 36;
const JIANG_WEI = 39;
const ZHANG_ZHAO = 41;
const LU_SU = 43;
const DOLLS = 83; // 나무인형1~16 = 슬롯 83~98

async function prepare() {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.loadTactics(master.tactics);
  state.sortieList = SORTIE.map(([p]) => p);
  state.sortieListBuilt = true;
  for (const [p, level] of SORTIE) state.personProgress.set(p, { level, exp: 0 });
  state.ageStage = 3;
  const data = readFile('S_45.EEX');
  const offs = sections(data);
  const renderer = new FakeRenderer();
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer });
  const s = state.battle;
  if (!s) throw new Error('세션이 만들어지지 않았다');
  const wartime = section(data, offs[1]!, offs[2]!, true);
  const scan = () => selectAndRun(wartime, { state, renderer });
  const flags = (...ids: number[]) => ids.map((i) => !!state.flags[i]);
  return { state, s, master, renderer, scan, flags };
}
type Field = Awaited<ReturnType<typeof prepare>>;
const dolls = (s: Field['s']) => s.units.slice(DOLLS, DOLLS + 16).map((u) => (u.status === UnitStatus.OnMap ? 1 : 0)).join('');

describe.skipIf(!hasDataDir)('S_45 건업 전투 — 적 배치·레벨·병과·장비', () => {
  it('적 70명(맵 위 60 · 숨김 10), 레벨 L0 36 + tag62, 40턴, 총대장 지정 없음, AI 모드', async () => {
    const { s } = await prepare();
    expect(s.baseLevel).toBe(36);
    expect([s.setup.turnLimit, s.setup.enemyLeader, s.setup.allyLeader]).toEqual([40, null, 0]);
    const foes = s.units.slice(35).filter((u) => u.status !== UnitStatus.Empty);
    expect(foes).toHaveLength(70);
    expect(foes.filter((u) => u.status !== UnitStatus.OnMap).map((u) => u.slot)).toEqual([83, 84, 85, 86, 99, 100, 101, 102, 103, 104]);
    const count = new Map<number, number>();
    for (const u of foes) count.set(u.level, (count.get(u.level) ?? 0) + 1);
    expect(Object.fromEntries(count)).toEqual({ 36: 54, 40: 8, 42: 8 });
    // 대본 모드 2 → 2(제자리), 0 → 3(다가오면), 1 → 1(적극), 4 → 0(정한 칸으로)
    const ai = (from: number, to: number) => [...new Set(s.units.slice(from, to + 1).map((u) => u.aiMode))];
    expect([ai(35, 62), ai(63, 82), ai(83, 90), ai(91, 98), ai(99, 104)]).toEqual([[2], [3], [1], [0], [2]]);
    expect(s.units.slice(91, 99).map((u) => [u.aiTargetX, u.aiTargetY])).toEqual([...Array(4).fill([11, 12]), ...Array(4).fill([28, 12])]);
  });

  it('표본: 장수·병과·레벨·최대 HP/MP·장비·자리', async () => {
    const { s } = await prepare();
    const row = (slot: number) => {
      const u = s.units[slot]!;
      const e = u.equip;
      return [u.personId, u.classId, u.level, u.maxHp, u.maxMp, e.weaponId, e.weaponLevel, e.armorId, e.armorLevel, e.accessoryId, u.x, u.y];
    };
    expect(row(ZHUGE)).toEqual([35, 45, 42, 203, 228, 35, 9, 50, 9, 69, 19, 20]);
    expect(row(SUN_QUAN).slice(0, 5)).toEqual([76, 2, 42, 305, 71]);
    expect(row(SUN_QUAN).slice(10)).toEqual([20, 20]);
    expect(row(54).slice(0, 5)).toEqual([82, 5, 40, 389, 49]); // 반장 — 철투구 HP
    expect(row(58).slice(0, 5)).toEqual([71, 42, 40, 344, 44]); // 맹획
    expect(row(63).slice(0, 5)).toEqual([298, 17, 36, 230, 45]); // 포병
    expect(row(DOLLS).slice(0, 5)).toEqual([414, 49, 36, 230, 55]);
  });

  it('닫힌 성문 여덟 칸(지형 17)은 아무도 지나가지 못한다', async () => {
    const { s, master } = await prepare();
    const gates = [[9, 19], [9, 20], [12, 9], [13, 9], [26, 9], [27, 9], [30, 19], [30, 20]] as const;
    expect(gates.map(([x, y]) => s.terrainAt(x, y))).toEqual(Array(8).fill(17));
    for (const cls of [0, 11, 41, 49]) expect(moveCostRow(master.moveTable, cls)[17]).toBe(255);
  });
});

describe.skipIf(!hasDataDir)('S_45 건업 전투 — 구역 진입과 나무인형', () => {
  const enter = async (f: Field, x: number, y: number) => {
    Object.assign(f.s.units[0]!, { x, y });
    await f.scan();
  };

  it('세 관문 구역(플래그 30·31·32)은 그 앞의 적만 적극 공격으로 바뀐다', async () => {
    const changed = async (x: number, y: number) => {
      const f = await prepare();
      f.s.startPhase(0);
      await f.scan();
      const before = f.s.units.map((u) => u.aiMode);
      await enter(f, x, y);
      return [f.flags(30, 31, 32, 33).map(Number).join(''), f.s.units.filter((u) => u.status === UnitStatus.OnMap && u.aiMode !== before[u.slot]).map((u) => u.slot)];
    };
    expect(await changed(32, 11)).toEqual(['1000', [57, 58, 59, 60, 61, 62]]);
    expect(await changed(20, 10)).toEqual(['0100', [45, 46, 47, 48, 49, 50]]);
    expect(await changed(7, 11)).toEqual(['0010', [51, 52, 53, 54, 55, 56]]);
  });

  it('가운데 구역에 들어가면 나무인형 1~4 가 나오고 y ≤ 23 의 적이 모두 적극 공격, 제갈양만 제자리', async () => {
    const f = await prepare();
    f.s.startPhase(0);
    expect(dolls(f.s)).toBe('0000111111111111');
    await enter(f, 14, 14);
    expect(f.flags(33)).toEqual([true]);
    expect(dolls(f.s)).toBe('1111111111111111');
    const foes = f.s.units.slice(35).filter((u) => u.status === UnitStatus.OnMap);
    expect(foes.filter((u) => u.aiMode !== 1).map((u) => [u.slot, u.aiMode])).toEqual([[ZHUGE, 2]]);
  });

  it('6·9·…·39턴에 퇴각한 나무인형만 되살아난다. 1~4 는 가운데 구역에 들어간 뒤부터', async () => {
    const f = await prepare();
    f.s.startPhase(0);
    const revived: number[] = [];
    for (let turn = 1; turn <= 40; turn++) {
      f.s.withdraw(DOLLS + 4, false);
      f.s.turn = turn - 1;
      await f.scan();
      if (dolls(f.s)[4] === '1') revived.push(turn);
    }
    expect(revived).toEqual([6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39]);
    expect(dolls(f.s).slice(0, 4)).toBe('0000');
  });

  it('제갈양·강유·장소·노숙이 쓰러지면 맡은 나무인형 넷이 물러나고 되살아나지 않는다', async () => {
    const f = await prepare();
    f.s.startPhase(0);
    await enter(f, 14, 14);
    const after: string[] = [];
    for (const slot of [JIANG_WEI, ZHANG_ZHAO, LU_SU, ZHUGE]) {
      f.s.units[slot]!.hp = 0;
      await f.scan();
      after.push(dolls(f.s));
    }
    expect(after).toEqual(['1111000011111111', '1111000000001111', '1111000000000000', '0000000000000000']);
    f.s.turn = 5;
    await f.scan();
    expect(dolls(f.s)).toBe('0000000000000000');
  });
});

describe.skipIf(!hasDataDir)('S_45 건업 전투 — 승리 조건', () => {
  it('한 명만 쓰러지면 싸움이 이어지고, 둘 다 쓰러지면 어느 순서든 보상 뒤 플래그 100·0·645', async () => {
    for (const [first, second] of [[ZHUGE, SUN_QUAN], [SUN_QUAN, ZHUGE]] as const) {
      const f = await prepare();
      f.s.startPhase(0);
      f.s.units[first]!.hp = 0;
      await f.scan();
      expect(f.s.units[first]!.status).not.toBe(UnitStatus.OnMap);
      expect(f.flags(0, 100, 645)).toEqual([false, false, false]);
      expect(f.renderer.dialogTexts.at(-1)).toMatch(/나머지는 (손권|공명)을 쓰러뜨리는 것뿐이다/);
      f.s.units[second]!.hp = 0;
      await f.scan();
      expect(f.flags(0, 100, 645)).toEqual([true, true, true]);
    }
  });

  it('보물(아이템 89)은 성 네 칸(19~20, 19~20)에 아군이 닿을 때 칸마다 한 번', async () => {
    const f = await prepare();
    f.s.startPhase(0);
    for (const slot of [ZHUGE, SUN_QUAN, 37, 38]) f.s.withdraw(slot, false);
    const cells = [[19, 19], [19, 20], [20, 19], [20, 20]] as const;
    for (const [x, y] of [...cells, ...cells]) {
      Object.assign(f.s.units[0]!, { x, y });
      await f.scan();
    }
    expect(f.flags(20, 21, 22, 23)).toEqual([true, true, true, true]);
    expect([...f.state.itemBag]).toEqual([[89, 4]]);
  });
});
