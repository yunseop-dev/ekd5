// 장별 상점 재고·가격·보상금 규칙(src/town/shop.ts, items.ts) — 실제 DATA.E5 블록2/블록1 로 검증한다.
// 근거: `0x468af9`/`0x468c53`(상점 표 0x4b92e0 + (상태+7)/2 × 0x28), `0x40e4c0`(가격×100), `0x40cc2c`(매각가), `0x418c91`(보상금).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Master, parseMaster } from '../../src/data/master.js';
import { buyPrice, sellPrice } from '../../src/town/items.js';
import {
  battleRewardGold,
  battleRewardItemLevel,
  itemGetStoredCopy,
  itemAttrName,
  itemEffectText,
  itemEfficacyName,
  itemSubEffectText,
  shopIndexFor,
  shopStock,
} from '../../src/town/shop.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe.skipIf(!hasDataDir)('town/shop (실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
  const master: Master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const names = (ids: number[]) => ids.map((id) => master.items[id]!.name);

  it('블록2 는 36B × 58 장(章) 상점 표다', () => {
    expect(master.shops.length).toBe(58);
    expect(master.shops[0]!.weapons).toEqual([]); // R_00 은 상점 없음
  });

  it('상점 번호 = 진행 번호 ÷ 2 — R_01(n=2) 과 그 앞 S_00(n=1)', () => {
    expect(shopIndexFor(2)).toBe(1);
    expect(shopIndexFor(3)).toBe(1);
    expect(shopIndexFor(40)).toBe(20);
  });

  it('R_01(사수관 전쟁 전): 무기상 단검·단창·반궁·가죽갑옷, 도구상 회복의 콩뿐이다', () => {
    const s = shopStock(master.shops, 2);
    expect(names(s.weapons)).toEqual(['단검', '단창', '반궁', '가죽갑옷']);
    expect(names(s.tools)).toEqual(['회복의 콩']);
    expect(s.weapons.map((id) => buyPrice(master.items[id]!))).toEqual([500, 500, 500, 500]);
    expect(buyPrice(master.items[s.tools[0]!]!)).toBe(100);
  });

  it('뒤 장(R_32, n=64)은 재고가 다르다: 강검·강창·철궁, 회복의 쌀·만능약 등', () => {
    const s = shopStock(master.shops, 64);
    expect(names(s.weapons)).toEqual(expect.arrayContaining(['강검', '강창', '철궁', '구리갑옷', '구리방패']));
    expect(names(s.weapons)).not.toContain('단검');
    expect(names(s.tools)).toEqual(expect.arrayContaining(['회복의 콩', '회복의 쌀', '신비로운 물', '만능약']));
    const steel = master.items.findIndex((it) => it.name === '강검');
    expect(buyPrice(master.items[steel]!)).toBe(3000);
    expect(sellPrice(master.items[steel]!, 1)).toBe(2250);
  });

  it('비매품(고유·열매)은 어느 장의 상점 표에도 없다', () => {
    for (const shop of master.shops) for (const id of [...shop.weapons, ...shop.tools]) expect(master.items[id]!.price).not.toBe(255);
  });

  it('보상금 = 조조 Lv×100 + tag4 + 700', () => {
    expect(battleRewardGold(1, 0)).toBe(800);
    expect(battleRewardGold(5, 0)).toBe(1200);
    expect(battleRewardGold(10, 50)).toBe(1750);
  });

  it('보상 아이템 레벨: 지정 0 이면 조조 레벨로 자동(고유 min(Lv/4+1,9), 일반 (Lv%12>>2)+1, Lv≥36 → 3)', () => {
    const bow = master.items[29]!; // 이광궁(고유)
    expect(bow.name).toBe('이광궁');
    expect(battleRewardItemLevel(bow, 10, 0xffff)).toBe(3);
    expect(battleRewardItemLevel(bow, 40, 0)).toBe(9);
    const dagger = master.items[0]!;
    expect(battleRewardItemLevel(dagger, 7, 0)).toBe(2);
    expect(battleRewardItemLevel(dagger, 40, 0)).toBe(3);
    expect(battleRewardItemLevel(dagger, 7, 2)).toBe(2);
    expect(battleRewardItemLevel(master.items[87]!, 20, 0)).toBe(1); // 소모품
  });

  it('목록 칸 글자: 속성·효능·효과', () => {
    expect(itemAttrName(master.items[0]!)).toBe('검');
    expect(itemAttrName(master.items[38]!)).toBe('갑옷');
    expect(itemAttrName(master.items[53]!)).toBe('보조');
    expect(itemAttrName(master.items[87]!)).toBe('도구');
    expect(itemEffectText(master.items[0]!, 1)).toBe('+10'); // 단검 위력 10
    expect(itemEfficacyName(master.items[87]!)).toBe('HP회복');
    expect(itemSubEffectText(master.items[87]!)).toBe('+30'); // 회복의 콩 30
    expect(itemSubEffectText(master.items[89]!)).toBe('ALL'); // 회복의 복숭아 255
    expect(itemEfficacyName(master.items[53]!)).toBe('공격 방어 보조');
    expect(itemSubEffectText(master.items[53]!)).toBe('+10%');
  });
  it('ITEM_GET 창고 레벨·경험치(`0x416912`~`0x416ab7`): 태그73=0 이면 동료 기준 레벨로 자동, 상한이면 경험치 0xFF', () => {
    const phoenix = master.items[52]!; // 봉황깃옷(종류 17, 고유 방어구)
    const sword = master.items[1]!; // 대검(종류 0, 일반 무기)
    expect(itemGetStoredCopy(phoenix, 16, 0)).toEqual({ level: 5, exp: 0 });
    expect(itemGetStoredCopy(phoenix, 40, 0)).toEqual({ level: 9, exp: 0xff });
    expect(itemGetStoredCopy(phoenix, 16, 0xffff)).toEqual({ level: 5, exp: 0 });
    expect(itemGetStoredCopy(sword, 16, 0)).toEqual({ level: 2, exp: 0 }); // (16 mod 12) >> 2 + 1
    expect(itemGetStoredCopy(sword, 36, 0)).toEqual({ level: 3, exp: 0xff });
    expect(itemGetStoredCopy(sword, 5, 2)).toEqual({ level: 2, exp: 0 }); // 지정 레벨
    expect(itemGetStoredCopy(sword, 5, 7)).toEqual({ level: 3, exp: 0xff }); // 지정해도 상한으로 자른다
    expect(itemGetStoredCopy(master.items[87]!, 30, 0)).toEqual({ level: 1, exp: 0 }); // 소모품
  });
});
