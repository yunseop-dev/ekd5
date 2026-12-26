// S_28 적벽 적 능력치·피해·패배 처리 원작 대조(play-bugs22 1~3번). 재구현을 바꾸지 않고 원작 규칙 그대로임을 고정한다.
// 1) 적 레벨은 고정값이 아니라 출진 장수 레벨의 절사 평균에 맞춘다: op 0x46/0x47 핸들러(`0x4149a1`/`0x414d80`)가
//    `0x41adb4`(출진 목록 `0x495498` 의 장수 레벨을 내림차순 정렬, n/4 씩 위아래를 버린 평균) + BATTLE_SETUP 오프셋 바이트
//    `0x4a159b`(movsx, S_28 tag62 = 52 → −2)를 L0(최소 1)으로 두고, 유닛마다 tag62(≤50 → +v)를 더한다.
//    S_28 이름 있는 장수는 v = 6(황개·주태·감영·태사자·여몽·능통·손권·육손·노숙·주유·정보) 또는 4(한당·진무·장흠·동습·반장·서성·정봉), 무명은 0.
// 2) 레벨 0 장비 칸은 자동 장비 `0x4083d7`: 등급 = min(Lv/12, 2)(`0x408459` div 0xc, cmp 2), 아이템 레벨 = Lv ≥ 36 ? 3 : (Lv%12 >> 2)+1.
//    그래서 L0 18 이면 v = 6 장수(Lv24)는 3등급(강창·철갑옷 Lv1), v = 4 장수(Lv22)·무명(Lv18)은 2등급이다.
// 3) 물리 피해 `0x43dd5b`: atk = ATK × 지형효과/10(`0x43dde9`), def = DEF × 지형효과/10(`0x43de09`), d = Lv + 25 ± (차 >> 1).
// 4) 패배(COND_DEFEAT) 본문은 내레이션 → END_BATTLE → GAME_OVER(0x0e) — 다음 시나리오로 넘어가지 않는다(게임 오버).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { physDamage } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { type Instruction, section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

// 플레이 세이브(적벽 5턴) 의 출진 13명과 전투 시작 때 레벨: 조조 21, 장료 23, 정욱 8, 순욱 20, 하후돈 24, 악진 20, 서황 21,
// 하후연 22, 허저 23, 순유 20, 우금 9, 조인 9, 조비 20 → 내림차순에서 위 3·아래 3 을 버린 7명 평균 144/7 = 20, L0 = 20 − 2 = 18.
const SORTIE: [number, number][] = [
  [0, 21], [2, 23], [21, 8], [20, 20], [1, 24], [10, 20], [13, 21], [6, 22], [15, 23], [24, 20], [14, 9], [5, 9], [8, 20],
];

async function prepareS28() {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.sortieList = SORTIE.map(([p]) => p);
  state.sortieListBuilt = true;
  for (const [p, level] of SORTIE) state.personProgress.set(p, { level, exp: 0 });
  const data = readFile('S_28.EEX');
  const offs = sections(data);
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer({ choiceAnswers: [2] }) });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { session: state.battle, master, data, offs };
}

describe.skipIf(!hasDataDir)('S_28 적벽 — 적 레벨·장비·피해·패배 원작 대조', () => {
  it('적 레벨 = 출진 레벨 절사 평균 − 2(L0 18) + 유닛 tag62: 이름 있는 장수 24·22, 무명 18', async () => {
    const { session, master } = await prepareS28();
    expect(session.baseLevel).toBe(18);
    const lv = (name: string): number => {
      const u = session.units.find((x) => x.slot >= 35 && master.persons[x.personId]?.name === name);
      if (!u) throw new Error(name);
      return u.level;
    };
    for (const n of ['황개', '주태', '감영', '능통', '손권', '주유']) expect(lv(n)).toBe(24);
    for (const n of ['한당', '진무', '장흠', '동습', '반장']) expect(lv(n)).toBe(22);
    expect(lv('해적1')).toBe(18);
  });

  it('자동 장비 등급 min(Lv/12, 2): Lv24 능통은 강창·철갑옷 Lv1, Lv22 동습은 대검·구리갑옷 Lv3', async () => {
    const { session, master } = await prepareS28();
    const eq = (name: string) => {
      const u = session.units.find((x) => x.slot >= 35 && master.persons[x.personId]?.name === name)!;
      const itemName = (id: number | null): string | undefined => (id === null ? undefined : master.items[id]?.name);
      return [itemName(u.equip.weaponId), u.equip.weaponLevel, itemName(u.equip.armorId), u.equip.armorLevel];
    };
    expect(eq('능통')).toEqual(['강창', 1, '철갑옷', 1]);
    expect(eq('동습')).toEqual(['대검', 3, '구리갑옷', 3]);
  });

  it('조비(궁기병, 대궁 Lv1) → 능통 피해 1 은 지형 효과 때문: 물가 8 vs 평지 11 이면 atk 108 < def 205', async () => {
    const { session, master } = await prepareS28();
    const ling = session.units.find((x) => x.slot >= 35 && master.persons[x.personId]?.name === '능통')!;
    const pi = session.units.find((x) => x.slot < 15 && x.personId === 8)!;
    // 플레이 세이브 5턴의 조비 장비(대궁 Lv1·구리갑옷 Lv1·맹덕신서)로 맞춘다.
    pi.equip = { weaponId: 7, weaponLevel: 1, weaponExp: 0, armorId: 39, armorLevel: 1, armorExp: 0, accessoryId: 65 };
    const a = computeCombatStats(pi, master.classes, master.items);
    const t = computeCombatStats(ling, master.classes, master.items);
    expect([pi.level, a.atk, ling.level, t.def]).toEqual([20, 135, 24, 187]);
    const noRandom = { percent: () => true, below: () => 0 } as never;
    const hit = (effA: number, effT: number): number =>
      physDamage({ level: pi.level, classId: pi.classId, stats: a, terrainEff: effA }, { hp: 999, classId: ling.classId, stats: t, terrainEff: effT }, noRandom, false, false).value;
    // 45 − ((205 − 108) >> 1) < 0 → 1, 궁기병 → 기병 ×3/2 를 해도 1.
    expect(hit(8, 11)).toBe(1);
    // 같은 지형(10/10)이면 45 − (52 >> 1) = 19, 궁기병 → 기병 ×3/2 = 28.
    expect(hit(10, 10)).toBe(28);
  });

  it('패배 본문은 「조조는 손권군에게 패하고 말았다.」 → END_BATTLE → GAME_OVER(0x0e), 다음 시나리오 지정 없음', async () => {
    const data = readFile('S_28.EEX');
    const offs = sections(data);
    const triggers = section(data, offs[1]!, offs[2]!, true);
    const defeat = triggers.filter((t) => t.conds.some((c: Instruction) => c[1] === 67));
    expect(defeat).toHaveLength(1);
    const ops = defeat[0]!.body.map((i) => i[1]);
    expect(ops.slice(0, 3)).toEqual([22, 73, 14]); // NARRATION_FULL, END_BATTLE, GAME_OVER
    expect(ops).not.toContain(17); // SET_NEXT_SCENARIO
  });
});
