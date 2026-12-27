// 구입 흐름(원작 영상 0~44s R_01, 1627~1633s R_02 — compare-s01 D-S1~S8, B07~B09) 순수 부분:
// 담당 장수(상점 표 머리), 첫 클릭 대사, 확인 말풍선 문구, 장비 불가 줄 회색.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Master, parseMaster } from '../../src/data/master.js';
import { TownOrderFlags, buyConfirmText, buyUnitPriceText, quantityEditValue, shopKeepers, topicParticle } from '../../src/town/shop.js';
import { DARK_RED, LIST_COLUMNS, buyRows, itemRowColors } from '../../src/town/shopModel.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe('구입 확인 문구(0x48fde0 / 0x48fdb8)', () => {
  it('보조사 은/는: 받침 있으면 은, 없으면 는', () => {
    expect(topicParticle('회복의 콩')).toBe('은');
    expect(topicParticle('단검')).toBe('은');
    expect(topicParticle('가죽갑옷')).toBe('은');
    expect(topicParticle('반궁')).toBe('은');
    expect(topicParticle('만능약')).toBe('은');
    expect(topicParticle('회복의 쌀')).toBe('은');
    expect(topicParticle('신비로운 물')).toBe('은');
    expect(topicParticle('대검')).toBe('은');
    expect(topicParticle('의천검')).toBe('은');
    expect(topicParticle('화살 바구니')).toBe('는');
    expect(topicParticle('ABC')).toBe('은(는)');
  });

  it('도구: 「회복의 콩은 N개로 금 M 입니다.\\n구입해도 좋습니까?」 — 영상 27~30s 의 1·2·3·5개 문구와 같다', () => {
    expect(buyConfirmText('회복의 콩', 100, 1)).toBe('회복의 콩은 1개로 금 100 입니다.\n구입해도 좋습니까?');
    expect(buyConfirmText('회복의 콩', 100, 2)).toBe('회복의 콩은 2개로 금 200 입니다.\n구입해도 좋습니까?');
    expect(buyConfirmText('회복의 콩', 100, 3)).toBe('회복의 콩은 3개로 금 300 입니다.\n구입해도 좋습니까?');
    expect(buyConfirmText('회복의 콩', 100, 5)).toBe('회복의 콩은 5개로 금 500 입니다.\n구입해도 좋습니까?');
  });

  it('장비: 「단검은 금 500 입니다.\\n구입해도 좋습니까?」', () => {
    expect(buyConfirmText('단검', 500, null)).toBe('단검은 금 500 입니다.\n구입해도 좋습니까?');
  });
});

describe.skipIf(!hasDataDir)('담당 장수·첫 클릭 대사(실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
  const master: Master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const nameOf = (id: number): string => master.persons[id]!.name;

  it('상점 표 머리 +2 = 구입·매각 담당(R_01 이전 — 영상 27s 얼굴, R_02 악진 — 영상 1627s 대답), +0 = 장비 담당', () => {
    const r01 = shopKeepers(master.shops, 2)!;
    expect(nameOf(r01.merchant)).toBe('이전');
    expect(nameOf(r01.storekeeper)).toBe('악진');
    const r02 = shopKeepers(master.shops, 4)!;
    expect(nameOf(r02.merchant)).toBe('악진');
    expect(shopKeepers([], 2)).toBeNull();
  });

  it('구입 첫 클릭: 조조 「악진, 물자를 조달하라!」 → 악진 「예!」(R_02), 두 번째부터는 없음, 버튼판을 다시 띄우면 다시', () => {
    const f = new TownOrderFlags();
    expect(f.take('buy', master.shops, 4, nameOf)).toEqual([]); // 버튼판 전
    f.reset();
    const lines = f.take('buy', master.shops, 4, nameOf);
    expect(lines).toEqual([
      { speakerId: 0, text: '악진, 물자를 조달하라!' },
      { speakerId: 10, text: '예!' },
    ]);
    expect(f.take('buy', master.shops, 4, nameOf)).toEqual([]);
    // 버튼마다 따로
    expect(f.take('sell', master.shops, 4, nameOf)[0]!.text).toBe('악진, 물자를 매각하라!');
    const eq = f.take('equip', master.shops, 4, nameOf);
    expect(eq[0]!.text).toBe(`${nameOf(shopKeepers(master.shops, 4)!.storekeeper)}, 창고를 열어라!`);
    expect(eq[1]!.speakerId).toBe(shopKeepers(master.shops, 4)!.storekeeper);
    f.reset();
    expect(f.take('buy', master.shops, 4, nameOf)).toHaveLength(2);
  });

  it('R_01 무기상(조조): 장비 못 하는 단창·반궁 줄은 칸 전체가 회색, 도구상은 장수와 무관', () => {
    const s = new GameState();
    s.loadPersons(master.persons);
    s.loadItems(master.items);
    s.loadShops(master.shops);
    s.loadBattleData(master.classes, master.moveTable, null);
    s.scenarioN = 2;
    s.gold = 1000;
    const rows = buyRows(s, 0, 0);
    expect(rows.map((r) => r.equipOk)).toEqual([true, false, false, true]);
    // 장비할 수 없는 줄은 못 고른다(`0x46a864` → `0x469112`): 회색이고 눌러도 살 수 없다. × 만 짙은 빨강.
    expect(rows.map((r) => r.enabled)).toEqual([true, false, false, true]);
    expect(itemRowColors(LIST_COLUMNS.buyWeapons, rows[1]!)).toEqual([undefined, undefined, DARK_RED, undefined, undefined, undefined, undefined]);
    const tools = buyRows(s, 1, 0);
    expect(tools[0]!.enabled).toBe(true);
  });
});

describe('수치 입력 편집칸(대화상자 320, ES_NUMBER — EN_CHANGE 처리 0x47027e)', () => {
  it('범위 안 값은 그대로, 넘으면 10의 거듭제곱 자리로 접고 pow/10 씩 뺀다', () => {
    expect(quantityEditValue(7, 25)).toBe(7);
    expect(quantityEditValue(35, 25)).toBe(25);
    expect(quantityEditValue(257, 25)).toBe(17); // 257 mod 100 = 57 → 47 → 37 → 27 → 17
    expect(quantityEditValue(15, 10)).toBe(5); // pow 100, 15 > 10 → 5
    expect(quantityEditValue(12, 9)).toBe(2); // pow 10: 12 mod 10 = 2
    expect(quantityEditValue(9, 5)).toBe(5); // 9 → 8 → 7 → 6 → 5
  });
  it('0·빈 칸은 0(편집칸 비움, 확인 단추 끔)', () => {
    expect(quantityEditValue(0, 25)).toBe(0);
    expect(quantityEditValue(100, 25)).toBe(0);
  });
  it('빈 칸일 때 말풍선(0x48fe40)', () => {
    expect(buyUnitPriceText('콩', 10)).toBe('콩은 1개당 금 10 입니다.\n구입할 양을 입력해 주십시오.');
  });
});
