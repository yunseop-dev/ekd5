// 전투 도구 처리기 대조: 능력 열매(`0x41f4b1`), 경험의 열매 Lv50 거절은 battleUiPreview.test.ts.
import { describe, expect, it } from 'vitest';
import { resolveItemUse } from '../../src/battle/battleActions.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { createSaveSlot, deserializeGameState } from '../../src/app/saveData.js';
import { itemUseMeff } from '../../src/vm/itemUseFx.js';
import { GameState } from '../../src/vm/state.js';
import { hasDataDir } from '../helpers.js';
import { itemOfEffect, setup } from './resultSetup.js';

describe.skipIf(!hasDataDir)('능력 열매 0x46~0x4A(`0x41f687`~`0x41f8fd`)', () => {
  const use = (type: number, prep: (b: ReturnType<typeof setup>) => void = () => undefined) => {
    const b = setup();
    prep(b);
    const id = itemOfEffect(b.session, type);
    b.session.itemBag.set(id, 1);
    const stats = () => computeCombatStats({ ...b.sou, buffs: [3, 3, 3, 3, 3, 3] }, b.session.getClasses(), b.session.getItems());
    const before = stats();
    const apt = [...b.sou.aptitudes];
    expect(resolveItemUse(b.session, id, b.sou.slot)).not.toBeNull();
    return { ...b, before, after: stats(), apt };
  };

  it.each([
    [0x46, 0, 'atk'],
    [0x47, 2, 'spi'],
    [0x48, 1, 'def'],
    [0x49, 3, 'agi'],
    [0x4a, 4, 'mor'],
  ] as const)('종류 %i: 자질과 능력치가 1(위력 2 ÷ 2, `0x41f5ef`) 오르고 그 능력 단계가 한 번 오른다', (type, k, stat) => {
    const { sou, before, after, apt } = use(type, ({ sou }) => {
      sou.aptitudes[k] = 40;
    });
    expect(sou.aptitudes[k]).toBe(apt[k]! + 1);
    expect(after[stat]).toBe(before[stat] + 1);
    expect(sou.buffs[k]).toBe(6);
    expect(sou.buffs.filter((b) => b !== 3)).toHaveLength(1);
  });

  it('자질은 50 에서 멈추지만 능력치는 그대로 1 오른다', () => {
    const { sou, before, after } = use(0x46, ({ sou }) => {
      sou.aptitudes[0] = 50;
    });
    expect(sou.aptitudes[0]).toBe(50);
    expect(after.atk).toBe(before.atk + 1);
  });

  it('전투가 끝난 뒤 장수 기록과 세이브에 남고, 다음 전투 기록이 지우지 않는다', () => {
    const { state, session, sou, apt } = use(0x47);
    state.applyPersonProgress(session.progressSnapshot());
    expect(state.persons[0]!.aptitudes[2]).toBe(apt[2]! + 1);
    state.applyPersonProgress([[0, { level: sou.level, exp: 0 }]]);
    expect(state.persons[0]!.aptitudes[2]).toBe(apt[2]! + 1);
    const slot = JSON.parse(JSON.stringify(createSaveSlot(state)));
    const next = new GameState();
    next.loadPersons(state.persons.map((p, i) => (i === 0 ? { ...p, aptitudes: apt as typeof p.aptitudes } : p)));
    deserializeGameState(slot.gameState, next);
    expect(next.persons[0]!.aptitudes[2]).toBe(apt[2]! + 1);
    deserializeGameState(JSON.parse(JSON.stringify(createSaveSlot(new GameState()))).gameState, next);
    expect(next.persons[0]!.aptitudes[2]).toBe(apt[2]);
  });

  it('연출은 능력마다 MEFF 0x22·0x23·0x22·0x24·0x25', () => {
    expect([0, 1, 2, 3, 4].map((k) => itemUseMeff({ statAptitudeIndex: k }))).toEqual([0x22, 0x23, 0x22, 0x24, 0x25]);
  });
});
