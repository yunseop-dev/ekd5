// 전투 중 파생 능력치(장비 보정 + 증감 버프 + 상한). 근거: formula-notes 0.3.
// stats.ts 의 cumulativeGrowth() 를 그대로 재사용해 "자질 + 누적 성장"(= 원작 person+0x15~+0x19 현재값)을
// 구하고, 여기에 장비 보정(items.ts)·버프 배율·상한을 씌운다. BattleUnit.level/classId 가 전투 중 바뀌어도
// (레벨업·클래스업) 다시 부르기만 하면 되므로 캐시하지 않는다.
import type { Class, Item, MoveRow } from '../data/master.js';
import { INVALID_FAMILY, familyOf } from './family.js';
import { type Equipment, buildEquipment, equipBonus } from './items.js';
import { cumulativeGrowth } from './stats.js';
import type { BattleUnit } from './types.js';

/** Stat_ApplyBuff(0x4416ad): lvl>=4 → v*12/10, lvl<=2 → v*7/10(모두 버림), 3 → v. */
export function applyBuff(v: number, lvl: number): number {
  if (lvl >= 4) return Math.floor((v * 12) / 10);
  if (lvl <= 2) return Math.floor((v * 7) / 10);
  return v;
}

export interface CombatStats {
  atk: number;
  def: number;
  spi: number;
  agi: number;
  mor: number;
  /** 이동력(0x40761b/0x4418b0 전부 반영: 장비 + 부동 + 이동 버프). */
  movePower: number;
  maxHp: number;
  maxMp: number;
  /** 획득 경험치 배율×10(0x40765d, 10 = ×1.0). */
  expMult: number;
  equipment: Equipment;
}

/**
 * 유닛의 전투용 파생 능력치. ATK/DEF/SPI/AGI/MOR = min(Buff(min(자질+누적성장+장비보정, cap), 버프단계), cap)
 * (cap 400, 사기만 300). maxHp/maxMp 는 버프 영향을 받지 않는다(0.3 에 Buff() 적용 언급 없음).
 */
export function computeCombatStats(unit: BattleUnit, classes: readonly Class[], items: readonly Item[]): CombatStats {
  const equipment = buildEquipment(unit.equip, items);
  const g = (k: number): number => cumulativeGrowth(classes, unit.classId, unit.aptitudes, unit.level, k);
  const base = (k: number, cap: number): number => Math.min(unit.aptitudes[k]! + g(k) + equipBonus(k, equipment), cap);
  const atkBase = base(0, 400);
  const defBase = base(1, 400);
  const spiBase = base(2, 400);
  const agiBase = base(3, 400);
  const morBase = Math.min(unit.aptitudes[4]! + g(4) + equipBonus(4, equipment), 300);
  const cls = classes[unit.classId];
  const immobile = (unit.ailments & 0x02) !== 0;
  let movePower = Math.min((cls?.move ?? 0) + equipBonus(7, equipment), 255);
  if (immobile) movePower = 0;
  else if (unit.buffs[5] >= 4) movePower = Math.min(movePower + 2, 255);
  else if (unit.buffs[5] <= 2) movePower = Math.max(movePower - 1, 0);
  return {
    atk: Math.min(applyBuff(atkBase, unit.buffs[0]), 400),
    def: Math.min(applyBuff(defBase, unit.buffs[1]), 400),
    spi: Math.min(applyBuff(spiBase, unit.buffs[2]), 400),
    agi: Math.min(applyBuff(agiBase, unit.buffs[3]), 400),
    mor: Math.min(applyBuff(morBase, unit.buffs[4]), 300),
    movePower,
    maxHp: unit.maxHp,
    maxMp: unit.maxMp,
    expMult: Math.max(equipBonus(8, equipment), 10),
    equipment,
  };
}

/** Unit_GetTerrainEffect(0x4419ae): 계열 ≥27 이면 0, 아니면 moveTable[계열][지형](255 → 0). 10 = 100%. */
export function terrainEffect(classId: number, terrain: number, moveTable: readonly MoveRow[]): number {
  const f = familyOf(classId);
  if (f >= INVALID_FAMILY) return 0;
  const v = moveTable[f]?.terrainEffect[terrain];
  if (v === undefined || v === 255) return 0;
  return v;
}
