// 구입/매각/장비 — 파티 공용 창고(src/town/inventory.ts). 실제 DATA.E5로 검증한다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { bagCount, buyItem, effectiveEquip, equipItem, grantItem, sellItem, unequipItem } from '../../src/town/inventory.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe.skipIf(!hasDataDir)('town/inventory (실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function freshState(): GameState {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    const master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const state = new GameState();
    state.loadPersons(master.persons);
    state.loadItems(master.items);
    state.loadBattleData(master.classes, master.moveTable, null);
    return state;
  }

  function withShops(state: GameState): GameState {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    state.loadShops(parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)).shops);
    return state;
  }

  const DAGGER = 0; // 단검, 가격 바이트 5 → 500
  const SWORD = 1; // 대검, 10 → 1000
  const UNIQUE = 21; // 자웅일대검, price 255(비매품)
  const LEATHER_ARMOR = 38; // 가죽갑옷, price 5
  const BOW = 6; // 반궁(궁) — 조조(군주계)는 장비 불가

  it('구입: 가격×100 을 깎고 창고에 넣는다. 금 부족·비매품·이 장 상점에 없는 물건은 실패', () => {
    const state = freshState();
    state.scenarioN = 2; // R_01(사수관 전쟁 전) — 상점 표가 없으면 재고 검사는 건너뛴다
    state.gold = 2000;
    expect(buyItem(state, DAGGER)).toEqual({ ok: true }); // 단검 500
    expect(state.gold).toBe(1500);
    expect(bagCount(state, DAGGER)).toBe(1);
    expect(buyItem(state, SWORD).ok).toBe(true); // 대검 1000(상점 표 미로드라 재고 검사 없음)
    expect(state.gold).toBe(500);
    expect(buyItem(state, SWORD)).toEqual({ ok: false, reason: '금이 부족합니다' }); // 500 < 1000
    expect(buyItem(state, UNIQUE)).toEqual({ ok: false, reason: '비매품' });
  });

  it('구입: 상점 표를 로드하면 R_01 에서는 대검을 살 수 없다(재고 = 단검·단창·반궁·가죽갑옷·회복의 콩)', () => {
    const state = withShops(freshState());
    state.scenarioN = 2;
    state.gold = 5000;
    expect(buyItem(state, SWORD)).toEqual({ ok: false, reason: '이 상점에 없는 물건' });
    expect(buyItem(state, DAGGER).ok).toBe(true);
    expect(buyItem(state, 87, 3).ok).toBe(true); // 회복의 콩 100 × 3
    expect(state.gold).toBe(5000 - 500 - 300);
    expect(bagCount(state, 87)).toBe(3);
  });

  it('소모품이 99개면 매각가만큼 금으로 바뀐다(`0x40deb3`) — 넣는 길이 모두 grantItem 을 지난다', () => {
    const state = freshState();
    const BEAN = 87; // 회복의 콩 100 → 매각 75
    state.gold = 0;
    grantItem(state, BEAN, 98);
    grantItem(state, BEAN);
    expect([bagCount(state, BEAN), state.gold]).toEqual([99, 0]);
    grantItem(state, BEAN);
    expect([bagCount(state, BEAN), state.gold]).toEqual([99, 75]);
    state.gold = 999990;
    grantItem(state, BEAN);
    expect(state.gold).toBe(999999);
    // 매각 덤(`0x46d304`): 무기를 팔고 받은 열매가 99개면 금으로.
    state.gold = 0;
    grantItem(state, SWORD, 1, 3);
    const plain = freshState();
    plain.gold = 0;
    grantItem(plain, SWORD, 1, 3);
    const gift = sellItem(plain, SWORD, 1, 3).gift;
    if (gift !== undefined) {
      grantItem(state, gift, 99 - bagCount(state, gift));
      expect(sellItem(state, SWORD, 1, 3).gift).toBe(gift);
      expect(bagCount(state, gift)).toBe(99);
      expect(state.gold).toBeGreaterThan(plain.gold);
    }
    // 무기·방어구는 99개 제한이 없다.
    grantItem(state, DAGGER, 100);
    expect(bagCount(state, DAGGER)).toBe(100);
  });

  it('매각: 가격×100×3/4, 무기·방어구는 ×(Lv+1)/2. 보유 없으면 실패', () => {
    const state = freshState();
    state.gold = 0;
    grantItem(state, SWORD, 1); // 대검 1000 → 매각 750
    expect(sellItem(state, SWORD)).toEqual({ ok: true });
    expect(state.gold).toBe(750);
    expect(bagCount(state, SWORD)).toBe(0);
    expect(sellItem(state, SWORD)).toEqual({ ok: false, reason: '보유하지 않은 아이템' });
    expect(sellItem(state, UNIQUE)).toEqual({ ok: false, reason: '비매품' });
    grantItem(state, SWORD, 1, 3); // Lv3 대검 → 750 × 4/2 = 1500
    // Lv3 일반 장비의 덤(`0x40d989`): 검 종류 → 경험의 열매(103)
    expect(sellItem(state, SWORD, 1, 3)).toEqual({ ok: true, gift: 103 });
    expect(state.gold).toBe(750 + 1500);
    expect(bagCount(state, 103)).toBe(1);
  });

  it('장비: 창고에서 꺼내 장착하고, 기존 장비는 창고로 돌아간다(조조=0, 군주계1)', () => {
    const state = freshState();
    const caoCao = 0;
    // 조조는 마스터 기본으로 단검(0)을 끼고 있다 — personEquip override가 없어도 effectiveEquip이 이를 보여준다.
    expect(effectiveEquip(state, caoCao).weaponId).toBe(DAGGER);
    grantItem(state, SWORD, 1);
    expect(equipItem(state, caoCao, SWORD)).toEqual({ ok: true });
    expect(effectiveEquip(state, caoCao).weaponId).toBe(SWORD);
    expect(bagCount(state, SWORD)).toBe(0); // 창고에서 빠짐
    expect(bagCount(state, DAGGER)).toBe(1); // 원래 끼고 있던 단검이 창고로 돌아왔다
  });

  it('장비: 병과가 못 쓰는 무기는 거부한다(조조=군주계, 궁 장비 불가)', () => {
    const state = freshState();
    grantItem(state, BOW, 1);
    const r = equipItem(state, 0, BOW);
    expect(r).toEqual({ ok: false, reason: '이 병과는 장비할 수 없습니다' });
    expect(bagCount(state, BOW)).toBe(1); // 창고에 그대로 남는다(소비 안 됨)
  });

  it('장비: 창고에 없는 아이템은 장비할 수 없다', () => {
    const state = freshState();
    expect(equipItem(state, 0, SWORD)).toEqual({ ok: false, reason: '보유하지 않은 아이템' });
  });

  it('해제: 장비를 풀면 창고로 돌아간다. 방어구만 바꿔도 무기는 그대로다(마스터 기본값 보존)', () => {
    const state = freshState();
    // 방어구만 먼저 건드린다(마스터 기본 무기를 잃지 않아야 한다 — effectiveEquip/setEquip의 핵심 동작).
    grantItem(state, LEATHER_ARMOR, 1);
    expect(equipItem(state, 0, LEATHER_ARMOR)).toEqual({ ok: true });
    expect(effectiveEquip(state, 0).weaponId).toBe(DAGGER); // 무기는 여전히 마스터 기본(단검)
    expect(unequipItem(state, 0, 'weapon')).toEqual({ ok: true });
    expect(bagCount(state, DAGGER)).toBe(1);
    expect(effectiveEquip(state, 0).weaponId).toBe(-1); // 단검(id 0)과 "미장착"을 구분하는 내부 sentinel(NONE)
    expect(unequipItem(state, 0, 'weapon')).toEqual({ ok: false, reason: '장비하지 않음' });
  });

  it('장비 레벨 보존: Lv2 창고 장비를 끼었다 풀면 Lv2 그대로 창고로 돌아온다', () => {
    const state = freshState();
    grantItem(state, SWORD, 1, 2);
    expect(equipItem(state, 0, SWORD)).toEqual({ ok: true });
    expect(effectiveEquip(state, 0).weaponLevel).toBe(2);
    expect(unequipItem(state, 0, 'weapon')).toEqual({ ok: true });
    expect(state.itemLevels.get(SWORD)).toEqual([{ level: 2, exp: 0 }]);
  });

  it('장비 경험치 보존(Storage_Add `0x40dc0a` 아이템·레벨·경험치): 풀면 Exp 그대로 창고에, 다시 끼면 그 Exp 로', () => {
    const state = freshState();
    // 곽가 무명옷 Exp 7 상황: 장수가 Exp 7 인 방어구를 낀 채로 해제.
    grantItem(state, LEATHER_ARMOR, 1);
    expect(equipItem(state, 0, LEATHER_ARMOR)).toEqual({ ok: true });
    state.personEquip.set(0, { ...effectiveEquip(state, 0), armorExp: 7 });
    expect(unequipItem(state, 0, 'armor')).toEqual({ ok: true });
    expect(state.itemLevels.get(LEATHER_ARMOR)).toEqual([{ level: 1, exp: 7 }]);
    // 같은 아이템 Exp0 사본이 하나 더 있어도, 고른 줄(레벨·경험치)의 사본을 꺼낸다.
    grantItem(state, LEATHER_ARMOR, 1);
    const before = bagCount(state, LEATHER_ARMOR); // 조조 마스터 기본 방어구도 가죽갑옷일 수 있어 개수는 상대값으로 본다
    expect(equipItem(state, 0, LEATHER_ARMOR, 1, 7)).toEqual({ ok: true });
    expect(effectiveEquip(state, 0).armorExp).toBe(7);
    expect(bagCount(state, LEATHER_ARMOR)).toBe(before - 1);
    expect(state.itemLevels.get(LEATHER_ARMOR)).toBeUndefined();
    // 다른 사본으로 바꿔 끼면 끼던 것(Exp 7)이 창고로 돌아간다.
    expect(equipItem(state, 0, LEATHER_ARMOR, 1, 0)).toEqual({ ok: true });
    expect(effectiveEquip(state, 0).armorExp).toBe(0);
    expect(state.itemLevels.get(LEATHER_ARMOR)).toEqual([{ level: 1, exp: 7 }]);
  });

  it('레벨·경험치를 주지 않고 끼면 가장 높은 레벨·경험치 사본을 꺼낸다', () => {
    const state = freshState();
    grantItem(state, SWORD, 1, 2, 30);
    grantItem(state, SWORD, 1, 2, 50);
    grantItem(state, SWORD, 1);
    expect(equipItem(state, 0, SWORD)).toEqual({ ok: true });
    expect(effectiveEquip(state, 0)).toMatchObject({ weaponId: SWORD, weaponLevel: 2, weaponExp: 50 });
  });

  it('동료 이탈(0x3b 모드 0xFF, `0x40c798`~`0x40c822`): 장비가 레벨·경험치 그대로 창고로', () => {
    const state = freshState();
    state.partyMembers.add(0);
    grantItem(state, SWORD, 1, 3, 40);
    expect(equipItem(state, 0, SWORD)).toEqual({ ok: true });
    state.joinParty(0, 0xff, 0);
    expect(bagCount(state, SWORD)).toBe(1);
    expect(state.itemLevels.get(SWORD)).toEqual([{ level: 3, exp: 40 }]);
  });
});
