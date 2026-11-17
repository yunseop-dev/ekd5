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

  const DAGGER = 0; // 단검, price 5
  const SWORD = 1; // 대검, price 10
  const UNIQUE = 21; // 자웅일대검, price 255(비매품)
  const LEATHER_ARMOR = 38; // 가죽갑옷, price 5
  const BOW = 6; // 반궁(궁) — 조조(군주계)는 장비 불가

  it('구입: 금을 깎고 창고에 넣는다. 금 부족·비매품이면 실패', () => {
    const state = freshState();
    state.gold = 20;
    expect(buyItem(state, DAGGER)).toEqual({ ok: true });
    expect(state.gold).toBe(15);
    expect(bagCount(state, DAGGER)).toBe(1);
    expect(buyItem(state, SWORD).ok).toBe(true);
    expect(state.gold).toBe(5);
    expect(buyItem(state, SWORD)).toEqual({ ok: false, reason: '금이 부족합니다' }); // 5 < 10
    expect(buyItem(state, UNIQUE)).toEqual({ ok: false, reason: '비매품' });
  });

  it('매각: 보유한 만큼만, 절반 가격으로(내림). 보유 없으면 실패', () => {
    const state = freshState();
    state.gold = 0;
    grantItem(state, SWORD, 1); // price 10 -> 매각가 5
    expect(sellItem(state, SWORD)).toEqual({ ok: true });
    expect(state.gold).toBe(5);
    expect(bagCount(state, SWORD)).toBe(0);
    expect(sellItem(state, SWORD)).toEqual({ ok: false, reason: '보유하지 않은 아이템' });
    expect(sellItem(state, UNIQUE)).toEqual({ ok: false, reason: '비매품' });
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
});
