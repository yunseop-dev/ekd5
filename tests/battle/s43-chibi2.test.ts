// S_43 적벽 전투 Ⅱ 원작 대조(play-bugs39). 값은 DATA.E5·HEXZMAP.E5·대본에서 웹 코드를 쓰지 않고 따로 셈한 것과 맞춘 것이다.
// - 적 레벨: 출진 레벨의 절사 평균(`0x41adb4`) − 2(BATTLE_SETUP tag62 = 52) = L0, 유닛 tag62 를 더한다.
// - 숨은 16명(육손대 8·나무인형 8)은 戦前処理 의 0x4c 로 모두 나온다. 육손대는 0x32 로 (25~26, 8~11)까지 옮긴다.
// - 나무인형: 4·7·…·40턴에 퇴각한 것만 0x55 로 되살아난다. 1~4 는 노숙(플래그 58), 5~8 은 장소(플래그 57)가 쓰러지면 끝.
// - 대하(13): 해적·육손 110% 비용 1, 기병 80% 비용 2(블록 4, `0x4419ae`·`0x441930`).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { terrainEffect } from '../../src/battle/combatStats.js';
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

// 위 3·아래 3 을 버린 9명의 평균 33, L0 = 33 − 2 = 31.
const SORTIE: [number, number][] = [
  [0, 33], [1, 38], [4, 32], [2, 33], [6, 33], [7, 33], [8, 28], [9, 37], [10, 31], [13, 27], [15, 37], [18, 33], [19, 38], [20, 32], [24, 39],
];
const ZHANG_ZHAO = 48;
const LU_SU = 47;
const DOLLS = 75; // 나무인형1~8 = 슬롯 75~82

async function prepare(choice: 0 | 1 = 0) {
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
  const data = readFile('S_43.EEX');
  const offs = sections(data);
  const renderer = new FakeRenderer({ choiceAnswers: [choice] });
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer });
  const s = state.battle;
  if (!s) throw new Error('세션이 만들어지지 않았다');
  const wartime = section(data, offs[1]!, offs[2]!, true);
  const scan = () => selectAndRun(wartime, { state, renderer });
  return { state, s, master, scan };
}

describe.skipIf(!hasDataDir)('S_43 적벽 전투 Ⅱ — 적 배치·레벨·병과·장비', () => {
  it('적 48명이 처음부터 모두 맵 위, 레벨 L0 31 + tag62, AI 모드', async () => {
    const { s } = await prepare();
    expect(s.baseLevel).toBe(31);
    expect([s.setup.turnLimit, s.setup.enemyLeader, s.setup.allyLeader]).toEqual([30, 35, 0]);
    const foes = s.units.slice(35).filter((u) => u.status !== UnitStatus.Empty);
    expect(foes).toHaveLength(48);
    expect(foes.every((u) => u.status === UnitStatus.OnMap)).toBe(true);
    const count = new Map<number, number>();
    for (const u of foes) count.set(u.level, (count.get(u.level) ?? 0) + 1);
    expect(Object.fromEntries(count)).toEqual({ 31: 35, 35: 7, 37: 6 });
    // 대본 모드 2 → 2(제자리), 1 → 1, 0 → 3(다가오면), 3 → 0(조조를 노림)
    const ai = (from: number, to: number) => [...new Set(s.units.slice(from, to + 1).map((u) => u.aiMode))];
    expect([ai(35, 48), ai(49, 52), ai(53, 55), ai(56, 62), ai(63, 66), ai(67, 74), ai(75, 82)]).toEqual([[2], [1], [3], [0], [3], [1], [0]]);
    expect(s.units.slice(DOLLS, DOLLS + 8).every((u) => u.aiTargetPerson === 0)).toBe(true);
  });

  it('표본: 장수·병과·레벨·최대 HP/MP·장비, 두 선택 모두 육손대가 옮겨 간 자리', async () => {
    for (const choice of [0, 1] as const) {
      const { s } = await prepare(choice);
      const row = (slot: number) => {
        const u = s.units[slot]!;
        const e = u.equip;
        return [u.personId, u.classId, u.level, u.maxHp, u.maxMp, e.weaponId, e.weaponLevel, e.armorId, e.armorLevel, e.accessoryId];
      };
      expect(row(35)).toEqual([35, 45, 37, 188, 213, 35, 9, 50, 9, 69]);
      expect(row(49).slice(0, 5)).toEqual([358, 41, 31, 210, 50]);
      expect(row(63).slice(0, 5)).toEqual([82, 5, 35, 359, 44]); // 반장 — 철투구 HP
      expect(row(DOLLS).slice(0, 5)).toEqual([414, 49, 31, 210, 50]);
      expect(s.units.slice(67, 75).map((u) => [u.personId, u.x, u.y])).toEqual([
        [81, 26, 10], [86, 25, 9], [87, 25, 10], [362, 25, 8], [363, 25, 11], [364, 26, 8], [365, 26, 9], [366, 26, 11],
      ]);
    }
  });

  it('대하: 지형 효과와 이동 비용(해적 110%·1, 육손 110%·1, 기병 80%·2, 보병 100%·1, 나무인형 100%·2)', async () => {
    const { master } = await prepare();
    const at = (cls: number) => [terrainEffect(cls, 13, master.moveTable), moveCostRow(master.moveTable, cls)[13]];
    expect([41, 44, 11, 5, 49].map(at)).toEqual([[11, 1], [11, 1], [8, 2], [10, 1], [10, 2]]);
  });
});

describe.skipIf(!hasDataDir)('S_43 적벽 전투 Ⅱ — 나무인형 되살리기', () => {
  const alive = (s: Awaited<ReturnType<typeof prepare>>['s']) => s.units.slice(DOLLS, DOLLS + 8).map((u) => (u.status === UnitStatus.OnMap ? 1 : 0));

  it('4턴에 퇴각한 나무인형만 HP 를 채워 정한 자리로, 2·3·5·6턴에는 되살아나지 않는다', async () => {
    const { s, scan } = await prepare();
    s.startPhase(0);
    for (const i of [0, 5]) s.withdraw(DOLLS + i, false);
    s.units[DOLLS + 5]!.hp = 0;
    for (const turn of [2, 3]) {
      s.turn = turn - 1;
      await scan();
      expect(alive(s), `${turn}턴`).toEqual([0, 1, 1, 1, 1, 0, 1, 1]);
    }
    s.turn = 3;
    await scan();
    expect(alive(s)).toEqual([1, 1, 1, 1, 1, 1, 1, 1]);
    const u = s.units[DOLLS + 5]!;
    expect([u.x, u.y, u.hp]).toEqual([13, 28, 210]);
    s.withdraw(DOLLS + 5, false);
    for (const turn of [4, 5, 6]) {
      s.turn = turn - 1;
      await scan();
      expect(alive(s)[5], `${turn}턴`).toBe(0);
    }
    s.turn = 6;
    await scan();
    expect(alive(s)[5]).toBe(1);
  });

  it('노숙이 쓰러지면 1~4, 장소가 쓰러지면 5~8 이 물러나고 다시 나오지 않는다', async () => {
    const { state, s, scan } = await prepare();
    s.startPhase(0);
    s.units[LU_SU]!.hp = 0;
    await scan();
    expect(alive(s)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect([!!state.flags[57], !!state.flags[58]]).toEqual([false, true]);
    s.withdraw(DOLLS + 4, false);
    s.turn = 3;
    await scan();
    expect(alive(s)).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    s.units[ZHANG_ZHAO]!.hp = 0;
    await scan();
    expect(alive(s)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
    s.turn = 6;
    await scan();
    expect(alive(s)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
