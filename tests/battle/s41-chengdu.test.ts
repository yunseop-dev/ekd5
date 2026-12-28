// S_41 성도 침공전 원작 대조(play-bugs35 A). 원작보다 어렵게 되어 있지 않음을 고정한다(값은 원작 규칙·대본에서 나온 것).
// - 적 레벨: 출진 레벨의 절사 평균(`0x41adb4`) − 2(BATTLE_SETUP tag62 = 52) = L0, 유닛 tag62 를 더한다.
// - 이야기 단계 병과(`0x444a93`~), 자동 장비(`0x4083d7`), 배치 장비(op 0x48 `0x4151a6`).
// - 갈래: 플래그 740 → 제한 30턴(없으면 40턴), 선택 1 이 플래그 2 를 세워 「조조·유선 인접」 승리를 끈다.
// - 포병 HP 14 → 198: 제갈양의 수송(43, `0x43e658` 정신/2 + 70, 사정 = 맵 전체, AI 점수 `0x43b74e`·`0x43c2e4`).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runAiPhase } from '../../src/battle/battleActions.js';
import type { BattleSession } from '../../src/battle/session.js';
import { runTurnStart } from '../../src/battle/turnStart.js';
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

// 출진 15명과 레벨: 위 3·아래 3 을 버린 9명 평균 30, L0 = 30 − 2 = 28.
const SORTIE: [number, number][] = [
  [0, 31], [1, 36], [4, 30], [5, 11], [12, 10], [8, 27], [15, 34], [9, 35], [19, 36], [2, 30], [6, 31], [24, 34], [7, 28], [10, 29], [20, 29],
];
const YUSEON = 67;
const ZHUGE_SLOT = 36;

async function prepare(opts: { deadline30?: boolean; choice?: 0 | 1; seed?: number } = {}) {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.loadTactics(master.tactics);
  state.sortieList = SORTIE.map(([p]) => p);
  state.sortieListBuilt = true;
  for (const [p, level] of SORTIE) state.personProgress.set(p, { level, exp: 0 });
  state.flags[740] = opts.deadline30 ?? true;
  state.ageStage = 3;
  state.nextBattleSeed = opts.seed ?? 1;
  const data = readFile('S_41.EEX');
  const offs = sections(data);
  const renderer = new FakeRenderer({ choiceAnswers: [opts.choice ?? 0] });
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer });
  const s = state.battle;
  if (!s) throw new Error('세션이 만들어지지 않았다');
  const wartime = section(data, offs[1]!, offs[2]!, true);
  /** 戦中処理 를 한 번 훑어 마지막으로 참인 트리거를 실행한다. */
  const scan = () => selectAndRun(wartime, { state, renderer });
  return { state, s, master, scan };
}

const place = (s: BattleSession, slot: number, x: number, y: number) => Object.assign(s.units[slot]!, { x, y });
const onMap = (s: BattleSession, from: number, to: number) => s.units.slice(from, to + 1).filter((u) => u.status === UnitStatus.OnMap).length;

describe.skipIf(!hasDataDir)('S_41 성도 — 적 배치·레벨·병과·장비', () => {
  it('적 80명(보이는 36·숨은 44), 레벨 L0 28 + tag62', async () => {
    const { s } = await prepare();
    expect(s.baseLevel).toBe(28);
    const foes = s.units.slice(35).filter((u) => u.status !== UnitStatus.Empty);
    expect(foes).toHaveLength(80);
    expect(onMap(s, 35, 114)).toBe(36);
    expect(foes.every((u) => u.aiMode === (u.status === UnitStatus.OnMap ? 2 : 1))).toBe(true);
    const count = new Map<number, number>();
    for (const u of foes) count.set(u.level, (count.get(u.level) ?? 0) + 1);
    expect(Object.fromEntries(count)).toEqual({ 28: 54, 30: 1, 32: 13, 34: 12 });
  });

  it('표본: [슬롯] 장수·병과·레벨·최대 HP/MP·장비', async () => {
    const { s } = await prepare();
    const row = (slot: number) => {
      const u = s.units[slot]!;
      const e = u.equip;
      return [u.personId, u.classId, u.level, u.maxHp, u.maxMp, e.weaponId, e.weaponLevel, e.armorId, e.armorLevel, e.accessoryId];
    };
    expect(row(35)).toEqual([YUSEON, 5, 30, 290, 40, 2, 2, 40, 2, null]);
    expect(row(ZHUGE_SLOT)).toEqual([35, 45, 34, 179, 204, 35, 9, 50, 9, 69]);
    expect(row(41)).toEqual([210, 4, 28, 272, 37, 2, 2, 40, 2, null]);
    expect(row(56)).toEqual([299, 16, 28, 198, 37, 14, 2, 43, 2, null]);
    expect(row(87)).toEqual([57, 39, 34, 308, 38, 5, 3, 40, 3, null]);
    expect(row(93)).toEqual([34, 11, 34, 265, 43, 5, 3, 47, 9, null]);
  });
});

describe.skipIf(!hasDataDir)('S_41 성도 — 승리 갈래와 복병', () => {
  it('플래그 740 → 30턴, 없으면 40턴. 둘째 선택만 플래그 2', async () => {
    for (const deadline30 of [true, false]) {
      for (const choice of [0, 1] as const) {
        const { state, s } = await prepare({ deadline30, choice });
        expect(s.setup.turnLimit).toBe(deadline30 ? 30 : 40);
        expect(!!state.flags[2]).toBe(choice === 1);
      }
    }
  });

  it('조조가 유선 옆에 서면 이긴다 — 항복 권고를 고른 쪽만', async () => {
    for (const choice of [0, 1] as const) {
      const { s, scan } = await prepare({ choice });
      s.startPhase(0);
      place(s, 36, 0, 0); // 제갈양 자리를 비운다
      place(s, 0, 20, 23);
      await scan();
      expect(s.result, `선택 ${choice} 두 칸`).toBe(0);
      place(s, 0, 20, 24);
      await scan();
      expect(s.result, `선택 ${choice} 인접`).toBe(choice === 0 ? 2 : 0);
    }
  });

  it('성문 앞 두 구역에 들어가도 적군 페이즈가 되어야 앞 복병 16명이 나온다', async () => {
    const { s, scan } = await prepare();
    s.startPhase(0);
    await scan();
    expect(onMap(s, 71, 114)).toBe(0);
    place(s, 0, 15, 14);
    await scan();
    expect(onMap(s, 71, 114)).toBe(0);
    s.startPhase(2);
    await scan();
    expect(onMap(s, 71, 86)).toBe(16);
    expect(onMap(s, 87, 114)).toBe(0);
  });

  it('왼쪽 복병 8명은 문지기 둘 중 하나가 쓰러지고 아군이 그 구역에 있을 때만', async () => {
    const { s, scan } = await prepare();
    s.startPhase(0);
    place(s, 0, 6, 15);
    await scan();
    expect(onMap(s, 99, 106)).toBe(0);
    s.units[67]!.status = UnitStatus.Retreated;
    await scan();
    expect(onMap(s, 99, 106)).toBe(8);
    expect(onMap(s, 87, 98) + onMap(s, 107, 114)).toBe(0);
  });

  it('성 안에 들어가면(플래그 3, 우군 페이즈) 중앙·좌·우 복병 26명이 나오고, 성 안 적은 움직이기 시작한다. 유선·제갈양은 제자리', async () => {
    const { state, s, scan } = await prepare();
    state.flags[3] = true;
    place(s, 0, 15, 22);
    s.startPhase(0);
    await scan();
    expect(onMap(s, 71, 114)).toBe(0);
    s.startPhase(1);
    await scan();
    expect(onMap(s, 71, 86)).toBe(0); // 앞 복병은 이 트리거가 부르지 않는다
    expect(onMap(s, 87, 114)).toBe(26); // 28명 중 포병4·포병7 은 대본(@0x4068)의 등장 목록에 없다
    expect(s.units[35]!.aiMode).toBe(2);
    expect(s.units[ZHUGE_SLOT]!.aiMode).toBe(2);
    expect(s.units[41]!.aiMode).not.toBe(2);
  });
});

describe.skipIf(!hasDataDir)('S_41 성도 — 적 포병 HP 14 → 198', () => {
  it('턴 시작 회복이 아니라 제갈양의 수송이다', async () => {
    const { s } = await prepare();
    const gunner = s.units[56]!; // 포병2 (19, 25), 회복 지형 아님
    gunner.hp = 14;
    runTurnStart(s, 'enemy');
    expect(gunner.hp).toBe(14);
    s.startPhase(2);
    const heals: [number, number][] = [];
    await runAiPhase(s, 'enemy', {
      onTactic: (r) => {
        if (r.targets.some((t) => t.slot === 56)) heals.push([r.casterSlot, r.tacticId]);
      },
    });
    expect(heals).toEqual([[ZHUGE_SLOT, 43]]);
    expect(gunner.hp).toBe(198);
    expect(s.units[ZHUGE_SLOT]!.mp).toBe(195); // 소비 18, 백우선(절약 /2) → 9
  });
});
