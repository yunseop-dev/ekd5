// vid-hud 테스트 공용 합성 S_00 데이터(tests/battle/combat.test.ts 와 같은 조조 Lv1 vs 황건적 Lv1, formula-notes 0.12).
import type { Class, Item } from '../../src/data/master.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';

// ---- 노트 0.12 의 조조/황건적1 자질·장비를 그대로 쓴 합성 마스터 데이터 ----

function cls(move: number, attackRange: number, growth: number[], equip: number[] = new Array(18).fill(0)): Class {
  return { move, attackRange, growth, equip };
}

// class.equip(18B, 9쌍 = 무기7계열+방어구2계열): 실측 DATA.E5 값 그대로(조조=검+갑옷, 황건적=검+옷만 허용).
const CAOCAO_EQUIP = [1, 1, ...new Array(12).fill(0), 1, 1, 0, 0];
const HB_EQUIP = [1, 1, ...new Array(12).fill(0), 0, 0, 1, 1];

const CLASSES: Class[] = new Array(53).fill(null).map(() => cls(4, 1, [3, 3, 3, 3, 3, 5, 1]));
CLASSES[0] = cls(6, 0, [3, 3, 3, 3, 3, 5, 1], CAOCAO_EQUIP); // 조조: 군주계1
CLASSES[40] = cls(4, 1, [2, 2, 1, 2, 1, 4, 1], HB_EQUIP); // 황건적1

function item(partial: Partial<Item>): Item {
  return {
    name: partial.name ?? '',
    type: partial.type ?? 0,
    specialEffectCode: partial.specialEffectCode ?? 255,
    price: partial.price ?? 0,
    icon: partial.icon ?? 0,
    power: partial.power ?? 0,
    specialEffectValue: partial.specialEffectValue ?? 0,
    powerGrowth: partial.powerGrowth ?? 0,
    uniqueFlag: partial.uniqueFlag ?? 0,
    raw: new Uint8Array(25),
  };
}

export const ITEMS: Item[] = new Array(104).fill(null).map(() => item({}));
ITEMS[0] = item({ name: '단검', type: 0, power: 10, powerGrowth: 10 }); // 공격+10
ITEMS[38] = item({ name: '가죽갑옷', type: 14, power: 10, powerGrowth: 10 }); // 방어+10
ITEMS[41] = item({ name: '무명옷', type: 16, power: 8, powerGrowth: 10 }); // 방어+8(실측 DATA.E5 값)

export function session00(): BattleSession {
  // 20x20 평지(지형 0) 맵. moveTable 은 공격 공식에 영향이 없도록(전부 지형 효과 10=100%) 채운다.
  const moveTable = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));
  const grid = { w: 20, h: 20, terrain: new Uint8Array(20 * 20).fill(0) };

  const caocao = {
    name: '조조',
    faceBase: 0,
    gfxByte: 0,
    criticalLineType: 0,
    aptitudes: [41, 49, 46, 40, 42] as [number, number, number, number, number],
    hpBase: 102,
    mpBase: 30,
    classId: 0,
    level: 1,
    exp: 0,
    weaponId: 0,
    armorId: 38,
  };
  const hb = {
    name: '황건적1',
    faceBase: 171,
    gfxByte: 180,
    criticalLineType: 3,
    aptitudes: [30, 30, 20, 30, 20] as [number, number, number, number, number],
    hpBase: 90,
    mpBase: 5,
    classId: 40,
    level: 1,
    exp: 0,
    weaponId: 255, // 자동 장비(단검) 대상
    armorId: 255, // 자동 장비(무명옷) 대상
  };
  const persons = [caocao, hb];

  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 5, faction: Faction.Player };
  records[35] = { ...emptyDeployRecord(), personId: 1, x: 6, y: 5, faction: Faction.Enemy };

  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid,
    persons,
    classes: CLASSES,
    moveTable,
    items: ITEMS,
  });
}

