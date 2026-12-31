// 구입 창에서 산 장비를 바로 끼우기(`0x46a821` → `0x46a498` → `0x46ad6b`)와 매각 덤·줄 차례·효능 줄. 실제 DATA.E5 로 검증한다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { MAX_EQUIP_SLOTS, bagCount, buyAndEquip, equipSlotsUsed, grantItem, sellItem, sellUnstored, swapStorageFull, unequipItem } from '../../src/town/inventory.js';
import { classUpReady, personSheet, rosterByNumber } from '../../src/town/personSheet.js';
import { itemEfficacyLine, toolFullText } from '../../src/town/shop.js';
import { type ItemRow, equipBagRows, keepRowOrder } from '../../src/town/shopModel.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const DAGGER = 0; // 500
const SWORD = 1; // 1000
const BOW = 6; // 궁 — 조조(군주계)는 못 낀다
const LEATHER = 38;
const UNIQUE = 21;

describe.skipIf(!hasDataDir)('산 장비를 바로 끼운다(D1)', () => {
  const make = (): GameState => {
    const m = parseMaster(new Uint8Array(readFileSync(join(DATA_DIR, 'DATA.E5'))));
    const s = new GameState();
    s.loadPersons(m.persons);
    s.loadItems(m.items);
    s.loadBattleData(m.classes, m.moveTable, null);
    s.gold = 5000;
    return s;
  };
  const wear = (s: GameState, weaponId: number, weaponLevel = 1, weaponExp = 0): void => void s.personEquip.set(0, { ...s.currentEquip(0), weaponId, weaponLevel, weaponExp });

  it('낀 것이 있으면 레벨·경험치 그대로 창고로 가고 새 물건은 레벨 1·경험치 0 이다', () => {
    const s = make();
    wear(s, DAGGER, 2, 37);
    const before = bagCount(s, DAGGER);
    expect(buyAndEquip(s, 0, SWORD)).toEqual({ ok: true });
    expect([s.gold, personSheet(s, 0).weapon]).toEqual([4000, { itemId: SWORD, level: 1, exp: 0 }]);
    expect([bagCount(s, DAGGER) - before, bagCount(s, SWORD)]).toEqual([1, 0]);
    expect(equipBagRows(s, 0).find((r) => r.itemId === DAGGER)).toMatchObject({ level: 2, exp: 37 });
  });

  it('빈 칸이면 창고에 아무것도 들어가지 않는다', () => {
    const s = make();
    unequipItem(s, 0, 'weapon');
    const used = equipSlotsUsed(s);
    expect(buyAndEquip(s, 0, SWORD).ok).toBe(true);
    expect([personSheet(s, 0).weapon?.itemId, equipSlotsUsed(s)]).toEqual([SWORD, used]);
  });

  it('창고 200칸이 찼으면: 낀 것이 있을 때만 막고 금도 그대로다. 빈 칸에는 끼운다', () => {
    const s = make();
    wear(s, DAGGER);
    grantItem(s, LEATHER, MAX_EQUIP_SLOTS - equipSlotsUsed(s));
    expect(swapStorageFull(s, 0, SWORD)).toBe(true);
    expect(buyAndEquip(s, 0, SWORD)).toEqual({ ok: false, reason: '창고가 꽉 차 있습니다.' });
    expect([s.gold, personSheet(s, 0).weapon?.itemId, equipSlotsUsed(s)]).toEqual([5000, DAGGER, 200]);
    wear(s, -1);
    expect(personSheet(s, 0).weapon).toBeNull();
    expect(swapStorageFull(s, 0, SWORD)).toBe(false);
    expect(buyAndEquip(s, 0, SWORD).ok).toBe(true);
    expect([s.gold, personSheet(s, 0).weapon?.itemId, equipSlotsUsed(s)]).toEqual([4000, SWORD, 200]);
  });

  it('못 끼는 병과·금 부족·비매품·상점에 없는 물건·소모품은 아무것도 바꾸지 않는다', () => {
    const s = make();
    const same = (): unknown => [s.gold, personSheet(s, 0).weapon, equipSlotsUsed(s)];
    const before = same();
    expect(buyAndEquip(s, 0, BOW)).toEqual({ ok: false, reason: '이 병과는 장비할 수 없습니다' });
    expect(buyAndEquip(s, 0, UNIQUE)).toEqual({ ok: false, reason: '비매품' });
    expect(buyAndEquip(s, 0, 87).ok).toBe(false);
    expect(same()).toEqual(before);
    s.gold = 999;
    expect(buyAndEquip(s, 0, SWORD)).toEqual({ ok: false, reason: '금이 부족합니다' });
    s.gold = 5000;
    s.loadShops(parseMaster(new Uint8Array(readFileSync(join(DATA_DIR, 'DATA.E5')))).shops);
    s.scenarioN = 2; // 단검·단창·반궁·가죽갑옷만 판다
    expect(buyAndEquip(s, 0, SWORD)).toEqual({ ok: false, reason: '이 상점에 없는 물건' });
    expect(same()).toEqual(before);
  });

  it('금이 값과 딱 같으면 살 수 있고, 보물 기록은 남기지 않는다', () => {
    const s = make();
    s.gold = 1000;
    const record = vi.spyOn(s.record, 'addTreasures');
    expect(buyAndEquip(s, 0, SWORD).ok).toBe(true);
    expect(s.gold).toBe(0);
    expect(record).not.toHaveBeenCalled();
  });

  it('레벨 3 장비를 팔면 열매를 덤으로 받지만, 창고에 넣지 못한 새 장비를 바로 팔면 덤이 없다(`0x46d1f3`)', () => {
    const fruits = (s: GameState): number => [98, 99, 100, 101, 102, 103].reduce((n, id) => n + bagCount(s, id), 0);
    const a = make();
    grantItem(a, SWORD, 1, 3);
    expect(sellItem(a, SWORD, 1, 3).ok).toBe(true);
    const b = make();
    expect(sellUnstored(b, SWORD, 3).ok).toBe(true);
    expect([fruits(a), fruits(b), a.gold - b.gold]).toEqual([1, 0, 0]);
  });

  it('효능 줄(`0x463ed3`): 값 0 은 이름만, 0xFF 는 괄호, 일반 무기·방어구는 빈 글', () => {
    const { items } = make();
    expect([0, 35, 36, 47, 59, 89, 87].map((id) => itemEfficacyLine(items[id]!))).toEqual(['', 'MP절약', '책략 명중 보조 +15%', '책략 손해 경감 -50%', '이동력 보조 +2', 'HP회복 (ALL)', 'HP회복 +30']);
  });

  it('도구 99개 안내(0x48ff08): 받침에 따라 은/는', () => {
    expect(toolFullText('회복의 콩')).toBe('회복의 콩은 창고에 충분히 있습니다.\n구입할 필요는 없습니다.');
    expect(toolFullText('무력의 열매')).toBe('무력의 열매는 창고에 충분히 있습니다.\n구입할 필요는 없습니다.');
  });

  it('장수 콤보는 번호 순(D5)이고 클래스 업 표시는 15·30 레벨부터다(`0x46ac6a`)', () => {
    const s = make();
    for (const id of [9, 3, 1]) s.partyMembers.add(id);
    const ids = rosterByNumber(s);
    expect(ids).toEqual([...ids].sort((a, b) => a - b));
    expect(ids).toEqual(expect.arrayContaining([1, 3, 9]));
    expect([[0, 14], [0, 15], [1, 29], [1, 30], [2, 99], [0x26, 99], [0x27, 99]].map(([c, l]) => classUpReady(c!, l!))).toEqual([false, true, false, true, false, false, false]);
  });
});

describe('다시 만든 줄의 차례(D15 `0x465d59`·`0x465dd0`)', () => {
  const row = (itemId: number, level = 1, exp = 0): ItemRow => ({ itemId, level, exp }) as unknown as ItemRow;
  const ids = (l: ItemRow[]): number[] => l.map((r) => r.itemId);
  it('보이던 차례를 지키고 없어진 줄은 빠지고 새 줄은 맨 끝에 붙는다', () => {
    expect(ids(keepRowOrder([row(3), row(1), row(2)], [row(1), row(2), row(3)]))).toEqual([3, 1, 2]);
    expect(ids(keepRowOrder([row(3), row(1), row(2)], [row(0), row(2), row(3)]))).toEqual([3, 2, 0]);
  });
  it('같은 물건도 레벨·경험치가 다르면 다른 줄이다', () => {
    const out = keepRowOrder([row(1, 2, 5), row(1, 1, 0)], [row(1, 1, 0), row(1, 2, 5), row(1, 2, 6)]);
    expect(out.map((r) => [r.level, r.exp])).toEqual([[2, 5], [1, 0], [2, 6]]);
  });
});
