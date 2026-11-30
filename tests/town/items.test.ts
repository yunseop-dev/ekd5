// 아이템 분류·가격·장비 가능 규칙(src/town/items.ts). 실제 DATA.E5로 검증한다.
// 근거: ekd5-battle-notes-formula.md 0.8(아이템 표) + town-shop M2 실측(2026-11-17, scan_items.ts 등).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { buyPrice, canPersonClassEquip, canClassEquip, equipFamily, equipSlotOf, isTradable, itemKind, maxEquipLevel, sellPrice } from '../../src/town/items.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe.skipIf(!hasDataDir)('town/items (실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function loadMaster() {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    return parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  }

  it('구입 목록(isTradable)은 비매품(price=255)인 고유 장비·능력치 열매를 전부 뺀다', () => {
    const { items } = loadMaster();
    const tradable = items.filter((it) => isTradable(it));
    const notTradable = items.filter((it) => !isTradable(it));
    // 일반 장비·소모품(단검·가죽갑옷·회복의 콩 등)은 구입 가능.
    expect(tradable.map((it) => it.name)).toEqual(
      expect.arrayContaining(['단검', '대검', '강검', '가죽갑옷', '무명옷', '회복의 콩', '해독약']),
    );
    // 고유 장비(uniqueFlag=1)·능력치 열매는 전부 비매품이다.
    expect(notTradable.map((it) => it.name)).toEqual(
      expect.arrayContaining(['자웅일대검', '청룡언월도', '적토마', '옥새', '무력의 열매']),
    );
    expect(notTradable.every((it) => it.uniqueFlag === 1 || it.name.endsWith('열매'))).toBe(true);
    // 25B 레코드를 전부 쓰는 아이템 종류 규칙과 어긋나지 않는지: 비매품 수가 전체의 상당수(고유 37종 + 열매 6종)와 맞는다.
    expect(notTradable.length).toBeGreaterThanOrEqual(37);
  });

  it('구입가 = 가격×100(0x40e4c0), 매각가 = 가격×75 · 무기/방어구는 ×(Lv+1)/2(0x40cc2c), 비매품은 null', () => {
    const { items } = loadMaster();
    const dagger = items[0]!; // 단검, 가격 바이트 5
    expect(dagger.name).toBe('단검');
    expect(buyPrice(dagger)).toBe(500);
    expect(sellPrice(dagger)).toBe(375);
    expect(sellPrice(dagger, 2)).toBe(562); // 375 × 3 / 2 버림
    expect(sellPrice(dagger, 3)).toBe(750);
    const bean = items[87]!; // 회복의 콩, 1
    expect(bean.name).toBe('회복의 콩');
    expect(buyPrice(bean)).toBe(100);
    expect(sellPrice(bean, 0)).toBe(75); // 소모품은 레벨을 보지 않는다
    const shield = items[53]!; // 가죽방패(보조구), 10
    expect(sellPrice(shield, 3)).toBe(750);
    const unique = items[21]!; // 자웅일대검, 255(비매품)
    expect(unique.name).toBe('자웅일대검');
    expect(isTradable(unique)).toBe(false);
    expect(buyPrice(unique)).toBeNull();
    expect(sellPrice(unique)).toBeNull();
  });

  it('보조구 계열 제한(0x407cf7): 가죽투구는 보병계만, 가죽방패는 누구나', () => {
    const { items, classes } = loadMaster();
    expect(items[64]!.name).toBe('가죽투구');
    expect(canPersonClassEquip(classes, 3, items[64]!)).toBe(true); // 경보병(계열 1)
    expect(canPersonClassEquip(classes, 0, items[64]!)).toBe(false); // 군웅(계열 0)
    expect(canPersonClassEquip(classes, 0, items[53]!)).toBe(true);
  });

  it('아이템 종류(itemKind): 단검=무기, 가죽갑옷=방어구, 가죽방패=보조구, 회복의 콩=소모품', () => {
    const { items } = loadMaster();
    expect(itemKind(items[0]!)).toBe('weapon'); // 단검
    expect(itemKind(items[38]!)).toBe('armor'); // 가죽갑옷
    expect(itemKind(items[53]!)).toBe('aux'); // 가죽방패
    expect(itemKind(items[87]!)).toBe('consumable'); // 회복의 콩
    expect(equipSlotOf(items[87]!)).toBeNull();
  });

  it('무기 계열(equipFamily): 단검/대검/강검은 모두 검 계열(0), 반궁/대궁/철궁은 궁 계열(2)', () => {
    const { items } = loadMaster();
    expect(equipFamily(items[0]!)).toBe(0); // 단검
    expect(equipFamily(items[1]!)).toBe(0); // 대검
    expect(equipFamily(items[2]!)).toBe(0); // 강검
    expect(equipFamily(items[6]!)).toBe(2); // 반궁
    expect(equipFamily(items[7]!)).toBe(2); // 대궁
    expect(equipFamily(items[38]!)).toBe(0); // 가죽갑옷(방어구 계열 0)
    expect(equipFamily(items[41]!)).toBe(1); // 무명옷(방어구 계열 1)
  });

  it('병과 장비 가능(canClassEquip): 군주계1(class 0)은 검+갑옷만, 궁병1(class 6)은 궁+갑옷만', () => {
    const { items, classes } = loadMaster();
    const lord = classes[0]!; // 군주계1(조조)
    const archer = classes[6]!; // 궁병1
    const dagger = items[0]!; // 단검(검)
    const bow = items[6]!; // 반궁(궁)
    const leatherArmor = items[38]!; // 가죽갑옷
    const shield = items[53]!; // 가죽방패(보조구)
    expect(canClassEquip(lord, dagger)).toBe(true);
    expect(canClassEquip(lord, bow)).toBe(false); // 군주는 궁을 못 쓴다
    expect(canClassEquip(lord, leatherArmor)).toBe(true);
    expect(canClassEquip(archer, bow)).toBe(true);
    expect(canClassEquip(archer, dagger)).toBe(false); // 궁병은 검을 못 쓴다
    // 보조구는 병과 제한이 없다(장비 레코드 27B에 보조구용 플래그 자리가 없음).
    expect(canClassEquip(lord, shield)).toBe(true);
    expect(canClassEquip(archer, shield)).toBe(true);
  });

  it('실제 장수 초기 장비(마스터 weaponId/armorId)가 자기 병과로 장비 가능한지(조조·하후돈·하후연)', () => {
    const { items, classes, persons } = loadMaster();
    for (const name of ['조조', '하후돈', '하후연', '방덕']) {
      const pid = persons.findIndex((p) => p.name === name);
      expect(pid).toBeGreaterThanOrEqual(0);
      const p = persons[pid]!;
      const cls = classes[p.classId]!;
      if (p.weaponId !== 255) expect(canClassEquip(cls, items[p.weaponId]!)).toBe(true);
      if (p.armorId !== 255) expect(canClassEquip(cls, items[p.armorId]!)).toBe(true);
    }
  });

  it('최대 레벨(maxEquipLevel): 고유 장비 9, 일반 장비 3, 보조구/소모품 0', () => {
    const { items } = loadMaster();
    expect(maxEquipLevel(items[21]!)).toBe(9); // 자웅일대검(고유)
    expect(maxEquipLevel(items[0]!)).toBe(3); // 단검(일반)
    expect(maxEquipLevel(items[53]!)).toBe(0); // 가죽방패(보조구)
    expect(maxEquipLevel(items[87]!)).toBe(0); // 회복의 콩(소모품)
  });
});
