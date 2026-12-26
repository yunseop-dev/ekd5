// S_05 서주 전투: ENEMY_UNITS80(0x47) 둘째 인자 1 인 유비·관우·장비·조운은 우군이 아니라 제3세력이다.
// 핸들러 `0x414d74` 플래그 = (둘째 인자 ? 2 : 0) | 1 → `0x44bcfb` 가 3(제3세력)으로 바꾸고, `0x44ecdc` 는 bit0 이
// 서 있는 레코드를 적 쪽 슬롯(35~)에 둔다. 예전에는 우군(주황)으로 우리 편 슬롯 15~ 에 들어갔다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type BattleUnit, Faction, isAllySide, UnitStatus } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { parseMaster } from '../../src/data/master.js';
import { runFile } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!hasDataDir)('S_05 배치: 0x47 둘째 인자 1 = 제3세력', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  it('유비(32)·관우(3)·장비(33)·조운(34)은 제3세력, 적 쪽 슬롯(35~), 숨김', async () => {
    const state = new GameState();
    const master = parseMaster(readFile('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
    let snap: BattleUnit[] | null = null;
    await runFile(readFile('S_05.EEX'), {
      state,
      renderer: new FakeRenderer(),
      debug: {
        onBattle(s) {
          if (s && !snap) snap = s.units.map((u) => ({ ...u, buffs: [...u.buffs] as BattleUnit['buffs'] }));
        },
      },
    }, 'S_05.EEX');
    expect(snap).not.toBeNull();
    for (const id of [32, 3, 33, 34]) {
      const u = snap!.find((v) => v.personId === id)!;
      expect(u, `장수 ${id}`).toBeDefined();
      expect(u.faction).toBe(Faction.Third);
      expect(u.slot).toBeGreaterThanOrEqual(35);
      expect(isAllySide(u.slot)).toBe(false);
      expect(u.status).toBe(UnitStatus.Waiting);
    }
    // 도겸(145)은 그대로 적군.
    expect(snap!.find((v) => v.personId === 145)!.faction).toBe(Faction.Enemy);
  });
});
