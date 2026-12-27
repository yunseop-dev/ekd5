// 아이템 장비 보정·자동 장비·아이템 경험치·소모품. 근거: formula-notes 0.8/0.6/0.10.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Class, Item } from '../../src/data/master.js';
import { parseMaster } from '../../src/data/master.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import {
  addItemExp,
  autoEquipArmor,
  autoEquipItemLevel,
  autoEquipTier,
  autoEquipWeapon,
  buildEquipment,
  EQUIP_REMOVE,
  equipBonus,
  equipEffectValue,
  hasEquipEffect,
  isBattleUsableItem,
  isUniqueType,
  itemCategory,
  ItemCategory,
  itemPowerAtLevel,
  resolveConsumable,
  resolveEquip,
  statOf,
} from '../../src/battle/items.js';

function item(p: Partial<Item>): Item {
  return {
    name: p.name ?? '',
    type: p.type ?? 0,
    specialEffectCode: p.specialEffectCode ?? 255,
    price: p.price ?? 0,
    icon: p.icon ?? 0,
    power: p.power ?? 0,
    specialEffectValue: p.specialEffectValue ?? 0,
    powerGrowth: p.powerGrowth ?? 0,
    uniqueFlag: p.uniqueFlag ?? 0,
    raw: new Uint8Array(25),
  };
}

describe('itemCategory/isUniqueType', () => {
  it('<14 무기, <18 방어구, <63 보조구, >=63 소모품', () => {
    expect(itemCategory(0)).toBe(ItemCategory.Weapon);
    expect(itemCategory(13)).toBe(ItemCategory.Weapon);
    expect(itemCategory(14)).toBe(ItemCategory.Armor);
    expect(itemCategory(17)).toBe(ItemCategory.Armor);
    expect(itemCategory(18)).toBe(ItemCategory.Accessory);
    expect(itemCategory(62)).toBe(ItemCategory.Accessory);
    expect(itemCategory(63)).toBe(ItemCategory.Consumable);
  });
  it('종류가 홀수면 고유', () => {
    expect(isUniqueType(0)).toBe(false);
    expect(isUniqueType(1)).toBe(true);
  });
});

describe('statOf(StatOf/StatOfEff)', () => {
  it('노트 0.8 표 그대로', () => {
    expect(statOf(0)).toBe(0);
    expect(statOf(9)).toBe(0);
    expect(statOf(0x18)).toBe(0);
    expect(statOf(10)).toBe(2);
    expect(statOf(13)).toBe(2);
    expect(statOf(0x19)).toBe(2);
    expect(statOf(14)).toBe(1);
    expect(statOf(0x1a)).toBe(1);
    expect(statOf(0x1b)).toBe(3);
    expect(statOf(0x1c)).toBe(4);
    expect(statOf(0x1d)).toBe(5);
    expect(statOf(0x1e)).toBe(6);
    expect(statOf(0x20)).toBe(7);
    expect(statOf(0x1f)).toBe(8);
    expect(statOf(99)).toBe(-1);
  });
});

describe('itemPowerAtLevel/equipBonus', () => {
  it('Item_GetPowerAtLevel: min(power + (lvl-1)*growth, 255)', () => {
    const dagger = item({ type: 0, power: 10, powerGrowth: 10 });
    expect(itemPowerAtLevel(dagger, 1)).toBe(10);
    expect(itemPowerAtLevel(dagger, 3)).toBe(30);
    expect(itemPowerAtLevel(item({ power: 200, powerGrowth: 50 }), 5)).toBe(255); // 상한
  });

  it('무기+방어구+보조구 보정 합(k=0 공격)', () => {
    const weapon = item({ type: 0, power: 10, powerGrowth: 10 }); // 공격+10(lv1)
    const armor = item({ type: 14, power: 10, powerGrowth: 10 }); // 방어, k=0 에는 기여 없음
    const accessory = item({ type: 0x18, power: 5 }); // 능력 보조(공격+5)
    const equip = buildEquipment(
      { weaponId: 0, weaponLevel: 1, weaponExp: 0, armorId: 1, armorLevel: 1, armorExp: 0, accessoryId: 2 },
      [weapon, armor, accessory],
    );
    expect(equipBonus(0, equip)).toBe(15); // 10(무기) + 5(보조구)
    expect(equipBonus(1, equip)).toBe(10); // 방어 보정은 방어구만
  });

  it('고유 무기(종류 홀수)의 특수 효과값도 더한다', () => {
    const uniqueSword = item({ type: 1, power: 16, powerGrowth: 9, specialEffectCode: 0x1b, specialEffectValue: 50 }); // 청공검류: 순발+50
    const equip = buildEquipment({ weaponId: 0, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: null }, [uniqueSword]);
    expect(equipBonus(0, equip)).toBe(16); // 공격 보정(종류 자체)
    expect(equipBonus(3, equip)).toBe(50); // 순발 보정(특수 효과)
  });

  it('보정 합은 1바이트(0x407ffe 의 byte 누적): 255 초과 시 mod 256', () => {
    const weapon = item({ type: 0, power: 200, powerGrowth: 0 }); // 공격+200
    const accessory = item({ type: 0x18, power: 100 }); // 공격+100
    const equip = buildEquipment(
      { weaponId: 0, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: 1 },
      [weapon, accessory],
    );
    expect(equipBonus(0, equip)).toBe(44); // 300 & 0xff
  });

  it('hasEquipEffect/equipEffectValue: 고유 무기·방어구 또는 보조구 종류==코드', () => {
    const cavalryBonusWeapon = item({ type: 1, specialEffectCode: 0x2d, specialEffectValue: 50 });
    const equip = buildEquipment({ weaponId: 0, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: null }, [cavalryBonusWeapon]);
    expect(hasEquipEffect(0x2d, equip)).toBe(true);
    expect(equipEffectValue(0x2d, equip)).toBe(50);
    expect(hasEquipEffect(0x28, equip)).toBe(false);
  });
});

describe('자동 장비(0x4083d7, 호출 조건은 추정)', () => {
  const swordClass: Class = { move: 4, attackRange: 1, growth: [], equip: [1, 1, ...new Array(16).fill(0)] };
  const spearClass: Class = { move: 4, attackRange: 1, growth: [], equip: [0, 0, 1, 1, ...new Array(14).fill(0)] };
  const items: Item[] = new Array(21).fill(null).map(() => item({}));
  items[0] = item({ name: '단검', type: 0, power: 10, powerGrowth: 10 });
  items[1] = item({ name: '대검', type: 0, power: 45, powerGrowth: 10 });
  items[2] = item({ name: '강검', type: 0, power: 80, powerGrowth: 10 });
  items[3] = item({ name: '단창', type: 2, power: 12, powerGrowth: 10 });

  it('등급(tier) = min(Lv/12, 2), 아이템 레벨 = Lv>=36?3:(Lv%12>>2)+1', () => {
    expect(autoEquipTier(1)).toBe(0);
    expect(autoEquipTier(13)).toBe(1);
    expect(autoEquipTier(30)).toBe(2);
    expect(autoEquipTier(100)).toBe(2);
    expect(autoEquipItemLevel(1)).toBe(1);
    expect(autoEquipItemLevel(5)).toBe(2);
    expect(autoEquipItemLevel(36)).toBe(3);
  });

  it('검 계열만 허용하는 병과는 단검(Lv1)을 자동 장비', () => {
    const r = autoEquipWeapon(swordClass, 1, items);
    expect(r).toEqual({ id: 0, level: 1 });
  });

  it('창 계열만 허용하는 병과는 단창을 자동 장비(검 계열 건너뜀)', () => {
    const r = autoEquipWeapon(spearClass, 1, items);
    expect(r).toEqual({ id: 3, level: 1 });
  });

  it('Lv13(등급1)이면 대검을 고른다', () => {
    const r = autoEquipWeapon(swordClass, 13, items);
    expect(r?.id).toBe(1);
  });

  it('어느 계열도 허용하지 않으면 null(물자대 등)', () => {
    const noWeaponClass: Class = { move: 4, attackRange: 11, growth: [], equip: new Array(18).fill(0) };
    expect(autoEquipWeapon(noWeaponClass, 10, items)).toBeNull();
    expect(autoEquipArmor(noWeaponClass, 10, items)).toBeNull();
  });

  it('resolveEquip: 지정이 없으면 마스터 장비가 있어도 자동 장비로 덮는다. 쓸 계열이 없으면 마스터 유지(`0x444bb2`·`0x4083d7`)', () => {
    const none: Class = { move: 4, attackRange: 11, growth: [], equip: new Array(18).fill(0) };
    const classes = [swordClass, none];
    expect(resolveEquip(5, 6, 0, 1, null, null, classes, items).weaponId).toBe(0);
    expect(resolveEquip(255, 255, 0, 1, null, null, classes, items).weaponId).toBe(0); // 단검
    expect(resolveEquip(5, 6, 1, 1, null, null, classes, items)).toMatchObject({ weaponId: 5, armorId: 6 });
  });

  it('resolveEquip: 해제(1) = 비움, 병과가 못 쓰는 무기 지정은 무시, 최대 레벨 장비는 경험치 0xFF(`0x4081dc`)', () => {
    const NONE = 0xffff;
    expect(resolveEquip(5, 255, 0, 1, [EQUIP_REMOVE, NONE, NONE], null, [swordClass], items).weaponId).toBeNull();
    expect(resolveEquip(0, 255, 0, 1, [3, NONE, NONE], null, [swordClass], items).weaponId).toBe(0); // 단창은 못 쓴다
    expect(resolveEquip(255, 255, 0, 36, null, null, [swordClass], items)).toMatchObject({ weaponLevel: 3, weaponExp: 0xff });
    expect(resolveEquip(255, 255, 0, 1, null, null, [swordClass], items)).toMatchObject({ weaponLevel: 1, weaponExp: 0 });
  });
});

describe('아이템 경험치(0x4086c6)', () => {
  it('일반 장비 최대 레벨 3, 고유 장비 최대 레벨 9', () => {
    expect(addItemExp(item({ type: 0 }), 1, 90, 20).level).toBe(2); // 90+20=110 -> lv2, exp10
    expect(addItemExp(item({ type: 0 }), 1, 90, 20).exp).toBe(10);
    expect(addItemExp(item({ type: 0 }), 2, 90, 20).level).toBe(3); // 레벨3 도달 -> exp=0xFF(최대)
    expect(addItemExp(item({ type: 0 }), 2, 90, 20).exp).toBe(0xff);
    expect(addItemExp(item({ type: 1 }), 2, 90, 20).level).toBe(3); // 고유는 상한9라 계속 오를 수 있음
    expect(addItemExp(item({ type: 1 }), 2, 90, 20).exp).toBe(10);
  });
});

describe('소모품(0x4201f7)', () => {
  it('0x3F/0x40 HP·MP 회복(255=전부)', () => {
    expect(resolveConsumable(item({ type: 0x3f, power: 30 }))).toEqual({ healHp: 30 });
    expect(resolveConsumable(item({ type: 0x3f, power: 255 }))).toEqual({ healAllHp: true });
    expect(resolveConsumable(item({ type: 0x40, power: 80 }))).toEqual({ healMp: 80 });
  });
  it('0x41~0x45 상태 회복', () => {
    expect(resolveConsumable(item({ type: 0x41 })).clearAilments).toBe(0x08);
    expect(resolveConsumable(item({ type: 0x45 })).clearAilments).toBe(0x1e);
  });
  it('0x4B 레벨 상승(경험치 +100), 0x4C 클래스 업', () => {
    expect(resolveConsumable(item({ type: 0x4b }))).toEqual({ grantExp: 100 });
    expect(resolveConsumable(item({ type: 0x4c }))).toEqual({ classUp: true });
  });
});

// 사용자 보고 13: 태평청령서(보조구)가 "도구" 메뉴에 나오고, 쓰면 턴이 없어진다 — `0x41ea39 Item_CanUse` 는
// type−0x3f 가 0~13(소모품 0x3f~0x4c) 범위 밖이면 그 즉시 범위 밖으로 처리한다. isBattleUsableItem 은 그
// 범위(itemCategory Consumable)만 "도구"로 인정한다.
describe('isBattleUsableItem(0x41ea39 범위 — 전투 중 "도구" 목록에 올릴 수 있는 아이템)', () => {
  it('소모품(type>=63)만 쓸 수 있다', () => {
    expect(isBattleUsableItem(item({ type: 0x3f }))).toBe(true); // 회복의 콩
    expect(isBattleUsableItem(item({ type: 0x4c }))).toBe(true); // 인수
  });
  it('무기·방어구·보조구는 쓸 수 없다(UNIT_EQUIP 전용)', () => {
    expect(isBattleUsableItem(item({ type: 0 }))).toBe(false); // 무기
    expect(isBattleUsableItem(item({ type: 14 }))).toBe(false); // 방어구
    expect(isBattleUsableItem(item({ type: 20 }))).toBe(false); // 태평청령서와 같은 보조구 종류
  });
});

describe.skipIf(!hasDataDir)('isBattleUsableItem (실제 DATA.E5 — 사용자 보고 13)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function loadItems() {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    return parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)).items;
  }

  it('태평청령서(보조구, type=20)는 "도구"로 못 쓴다', () => {
    const items = loadItems();
    const scroll = items.find((it) => it.name === '태평청령서');
    expect(scroll).toBeDefined();
    expect(scroll!.type).toBe(20);
    expect(isBattleUsableItem(scroll!)).toBe(false);
  });

  it('회복의 콩·해독약 같은 소모품은 "도구"로 쓸 수 있다', () => {
    const items = loadItems();
    const bean = items.find((it) => it.name === '회복의 콩');
    const antidote = items.find((it) => it.name === '해독약');
    expect(bean && isBattleUsableItem(bean)).toBe(true);
    expect(antidote && isBattleUsableItem(antidote)).toBe(true);
  });
});
