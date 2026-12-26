// S_28 적벽(곽가 없는 판) 맵 규칙 원작 대조(play-bugs21).
// - 맵 오브젝트(불·배)는 원작에서 대본 op 0x21 MAP_OBJECT·0x58 MAP_OBJECT2 만 놓고 치운다. 표 `0x4be499` 를 쓰는 루틴은 놓기
//   `0x458120`·치우기 `0x4587a1`(호출처 `0x41642c`/`0x41644c` = op 0x21, `0x418c61`/`0x418c83` = op 0x58)과 불러오기 뒤 다시 깔기
//   `0x458dc6`(호출처 `0x44e219`) 셋뿐이고, 턴 시작(`0x43eeed` 등)에는 불이 번지거나 꺼지거나 피해를 주는 처리가 없다.
//   S_28 의 불은 戦前処理에서 한 번 깔리고(火炎配置２~４, 됌뎷봹뭫) 戦中処理에는 오브젝트 op 가 없다 — 그래서 전투 내내 그대로다.
// - 불(26)·배(27)·울타리(14)는 DATA.E5 이동 비용표(블록 4)에서 27 계열 모두 255(통과 불가). `0x441930` 은 표 값을 그대로 쓰고
//   험로 이동(0x22)만 255 가 아닌 칸을 1로 바꾼다.
// - 그래도 조조 자리에서 승리 구역 (0~2, 0~2) 까지 지형상 길은 열려 있다(배 사이 물길로 남쪽 → 서쪽 → 북쪽 육지). 막는 것은 적 유닛뿐.
// - 출진: R_27 SORTIE_DLG 최대 15 → 최소 ⌊15×2/3⌋ = 10(`0x45e0ee`), 자리는 S_28 ＨＥＸ自軍設定 SORTIE_POS 그대로(4·5번 = (25,22)·(25,23)).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { familyOf } from '../../src/battle/family.js';
import { IMPASSABLE, moveCostRow } from '../../src/battle/move.js';
import { runTurnStart } from '../../src/battle/turnStart.js';
import { TERRAIN_FIRE, TERRAIN_SHIP } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { sortieMinCount } from '../../src/town/sortieModel.js';
import { runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

const TERRAIN_FENCE = 14;
// 조조·장료·정욱·하후돈·하후연·허저·서황·순욱·순유·장합(플레이 세이브 no60 의 출진 순서).
const SORTIE = [0, 2, 21, 1, 6, 15, 13, 20, 24, 7];

async function prepareS28(choice: number) {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.sortieList = [...SORTIE];
  state.sortieListBuilt = true;
  const data = readFile('S_28.EEX');
  const offs = sections(data);
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer({ choiceAnswers: [choice] }) });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { session: state.battle, master };
}

describe.skipIf(!hasDataDir)('S_28 적벽 — 맵 오브젝트·이동 비용·출진 자리 원작 대조', () => {
  it('불·배·울타리는 모든 병과 계열에서 이동 비용 255(DATA.E5 블록 4 그대로)', () => {
    const { moveTable } = parseMaster(readFile('DATA.E5'));
    expect(moveTable).toHaveLength(27);
    for (const row of moveTable) {
      expect(row.moveCost[TERRAIN_FENCE]).toBe(IMPASSABLE);
      expect(row.moveCost[TERRAIN_FIRE]).toBe(IMPASSABLE);
      expect(row.moveCost[TERRAIN_SHIP]).toBe(IMPASSABLE);
    }
  });

  it('「항복한다」 뒤 조조 자리에서 승리 구역(0~2, 0~2)까지 지형상 길이 열려 있다(적 유닛만 막는다)', async () => {
    const { session, master } = await prepareS28(0);
    const cc = session.unitOfPerson(0)!;
    expect([cc.x, cc.y]).toEqual([16, 24]);
    // 火炎配置３ 이 조조 북쪽을 둘러싼다.
    expect(session.terrainAt(16, 14)).toBe(TERRAIN_FIRE);
    expect(session.terrainAt(19, 17)).toBe(TERRAIN_FIRE);
    const g = session.grid!;
    const costs = moveCostRow(master.moveTable, cc.classId);
    expect(familyOf(cc.classId)).toBe(0);
    const seen = new Uint8Array(g.w * g.h);
    const queue: [number, number][] = [[cc.x, cc.y]];
    seen[cc.y * g.w + cc.x] = 1;
    let reached = false;
    while (queue.length > 0 && !reached) {
      const [x, y] = queue.shift()!;
      if (x <= 2 && y <= 2) reached = true;
      for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h || seen[ny * g.w + nx]) continue;
        if ((costs[g.terrain[ny * g.w + nx]!] ?? IMPASSABLE) === IMPASSABLE) continue;
        seen[ny * g.w + nx] = 1;
        queue.push([nx, ny]);
      }
    }
    expect(reached).toBe(true);
  });

  it('불·배 오브젝트는 턴이 지나도 번지거나 꺼지지 않는다(턴 시작 처리에 오브젝트 갱신이 없다)', async () => {
    const { session } = await prepareS28(0);
    const before = JSON.stringify(session.mapObjects);
    const terrain = Array.from(session.grid!.terrain);
    expect(session.mapObjects.filter((o) => o.kind === 0).length).toBeGreaterThan(50);
    for (let t = 0; t < 4; t++) {
      runTurnStart(session, 'ally');
      runTurnStart(session, 'enemy');
    }
    expect(JSON.stringify(session.mapObjects)).toBe(before);
    expect(Array.from(session.grid!.terrain)).toEqual(terrain);
  });

  it('출진 최소 10명(최대 15), 4·5번 자리는 대본 SORTIE_POS 그대로 (25,22)·(25,23)', async () => {
    expect(sortieMinCount({ candidates: Array.from({ length: 20 }, (_, i) => i), forcedCount: 3, max: 15, skipDialog: false })).toBe(10);
    const { session } = await prepareS28(2);
    expect([session.deployRecords[4]!.x, session.deployRecords[4]!.y]).toEqual([25, 22]);
    expect([session.deployRecords[5]!.x, session.deployRecords[5]!.y]).toEqual([25, 23]);
  });
});
