// 행동 뒤 「전부대의 명령을 종료하겠습니까?」 판정(EKD5.EXE `0x450677~0x450701`): 슬롯 0~34 중 행동 안 함·혼란 아님·맵 위·AI 7 을
// 세어 0 이면 확인 상자. 혼란 유닛만 남으면 0 으로 센다. 페이즈 시작 검사(`0x450168~0x4501e3`)는 혼란을 보지 않는다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Ailment, UnitStatus } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { section, sections } from '../../src/data/eex.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import { runSection } from '../../src/vm/executor.js';
import { setImsg } from '../../src/vm/imsgStore.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!hasDataDir)('혼란 유닛만 남은 아군 차례(실데이터 S_07)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('remainingCommandableAllies 는 혼란 유닛을 세지 않고, controllableUnits(페이즈 시작 검사)는 센다', async () => {
    const state = new GameState();
    const master = parseMaster(readFile('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadItems(master.items);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
    setImsg(state, parseImsg(readFile('IMSG.E5')));
    state.sortieList = [0, 1, 2];
    state.sortieListBuilt = true;
    for (const id of state.sortieList) state.partyMembers.add(id);
    const data = readFile('S_07.EEX');
    const offs = sections(data);
    await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer() });
    const s = state.battle!;
    s.startPhase(0);
    const mine = s.units.filter((u) => u.status === UnitStatus.OnMap && u.aiMode === 7);
    for (const u of mine) u.ailments = 0; // S_07 은 戦前処理에서 이미 혼란을 거는 슬롯이 있다 — 깨끗한 상태에서 시작
    expect(mine.length).toBeGreaterThanOrEqual(2);
    expect(s.remainingCommandableAllies().length).toBe(mine.length);
    const [confused, last, ...rest] = mine;
    for (const u of rest) s.markActionDone(u.slot);
    confused!.ailments |= Ailment.Confusion;
    expect(s.remainingCommandableAllies().map((u) => u.slot)).toEqual([last!.slot]);
    s.markActionDone(last!.slot);
    // 남은 건 혼란 유닛 하나 → 확인 상자 조건(0 개).
    expect(s.remainingCommandableAllies()).toEqual([]);
    expect(s.controllableUnits().map((u) => u.slot)).toEqual([confused!.slot]);
  });
});
