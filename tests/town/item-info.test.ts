// 아이템 정보 창(대화상자 167, `0x40ccc6`)과 매각 말풍선.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { CLASS_FAMILY_LABELS, itemInfoData } from '../../src/scene/itemInfo.js';
import { sellConfirmText, sellGift, sellGiftText, sellQuantityText } from '../../src/town/shop.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

describe.skipIf(!hasDataDir)('아이템 정보', () => {
  const m = hasDataDir ? parseMaster(new Uint8Array(readFileSync(join(DATA_DIR, 'DATA.E5')))) : null!;
  const info = (id: number, lv = 1, exp = 0) => itemInfoData(m.items, m.classes, ['설명'], id, lv, exp)!;
  const on = (id: number) => CLASS_FAMILY_LABELS.filter((_l, i) => info(id).families[i]);

  it('무기는 Lv·Exp 가 있고, 보조구·도구는 없다. 비매품 가격은 ---', () => {
    expect(info(0, 2, 30)).toMatchObject({ name: '단검', level: 2, exp: 30, price: '500', attr: '검', effects: ['공격력 +20'], description: '설명' });
    expect(info(64)).toMatchObject({ level: null, exp: null });
    expect(info(62).price).toBe('---');
  });
  it('장비 가능 부대: 가죽투구 = 보병계만, 도구 = 모두 켜짐', () => {
    expect(on(64)).toEqual(['보병계']);
    expect(on(87)).toHaveLength(13);
    expect(on(0)).toContain('군주계');
    expect(on(0)).not.toContain('궁병계');
  });
  it('매각 말풍선과 덤(`0x40d989`): Lv3 일반 무기·방어구만', () => {
    expect(sellConfirmText(m.items[0]!, 3, 750)).toBe('단검 Lv. 3은 금 750 입니다.\n매각해도 좋습니까?');
    expect(sellConfirmText(m.items[64]!, 1, 750)).toBe('가죽투구는 금 750 입니다.\n매각해도 좋습니까?');
    expect(sellQuantityText('회복의 콩', 75, 0)).toContain('1개당 금 75');
    expect([sellGift(m.items[0]!, 3), sellGift(m.items[0]!, 2), sellGift(m.items[64]!, 3)]).toEqual([103, null, null]);
    expect(m.items.filter((it) => it.uniqueFlag === 1).every((it) => sellGift(it, 3) === null)).toBe(true);
    expect(sellGiftText('단검', 3, '경험의 열매')).toBe('상인은 Lv. 3의 단검이\n몹시 마음에 들었는지\n경험의 열매를 주었습니다.');
  });
});
