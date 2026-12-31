// 마을 대화상자(출진 236·구입 327·장비 328)의 「장수 정보」 칸에 들어갈 값 묶음. 순수 함수 — 화면은 scene/town/*.ts.
// 능력치 계산은 전투와 같은 규칙(battle/stats.ts 누적 성장 + battle/items.ts 장비 보정)을 쓴다.
import { buildEquipment, equipBonus } from '../battle/items.js';
import { partyGrowth, statsFromGrowth } from '../battle/stats.js';
import type { EquipState } from '../battle/types.js';
import type { PersonEquip } from '../vm/state.js';
import type { GameState } from '../vm/state.js';
import { effectiveEquip, personClassId } from './inventory.js';
import { type EquipSlotKind, canPersonClassEquip, equipSlotOf } from './items.js';

/** 병과 이름 53개(EXE 문자열 표 0x496200 → 0x4968f0~) [확인]. */
export const CLASS_NAMES = [
  '군웅', '영웅', '패왕', '경보병', '중보병', '근위병', '궁병', '노병', '연노병', '경기병', '중기병', '친위대', '궁기병', '노기병',
  '연노기병', '경포차', '중포차', '벽력차', '무도가', '권사', '권성', '적병', '의적', '호걸', '책사', '참모', '군사', '풍수사', '방술사',
  '선술사', '도사', '환술사', '요술사', '기마책사', '기마참모', '기마군사', '무용수', '무희', '무녀', '서량기병', '황건적', '해적',
  '곰부대', '맹호대', '제독', '주술사', '선인', '물자대', '식량대', '나무인형', '흙인형', '황제', '민중',
] as const;

export interface EquipSlotView {
  itemId: number;
  level: number;
  exp: number;
}

export interface PersonSheet {
  id: number;
  name: string;
  classId: number;
  className: string;
  level: number;
  exp: number;
  /**
   * 자질 5종(화면 값 = 저장값 × 2). 마스터 +0x12~+0x16 순서가 무력·통솔·지력·민첩·운이다 — 공격(0)·방어(1)·정신(2)·
   * 순발(3)·사기(4) 성장의 바탕이 되는 순서(formula-notes 0.3, battle/items.ts 열매 대응) [추정: 이름 대응].
   * 원작은 저장값(조조 41/49/46/40/42)을 계산·등급에 그대로 쓰고, 대화상자에 그릴 때만 Person_GetAptitude(k, 1)
   * (`0x40743a`, 둘째 인자 ≠ 0 → 값 << 1)로 두 배 해서 보여 준다(`0x45e7ba`·`0x47a60a` 가 push 1) [확인].
   * 원작 영상 R_01 출진 창: 조조 무력 82·지력 92·통솔력 98·민첩성 80·운 84.
   */
  might: number;
  intellect: number;
  command: number;
  agility: number;
  luck: number;
  maxHp: number;
  maxMp: number;
  atk: number;
  spi: number;
  def: number;
  agi: number;
  mor: number;
  move: number;
  weapon: EquipSlotView | null;
  armor: EquipSlotView | null;
  aux: EquipSlotView | null;
}

export function toEquipState(e: PersonEquip): EquipState {
  return {
    weaponId: e.weaponId >= 0 ? e.weaponId : null,
    weaponLevel: Math.max(1, e.weaponLevel),
    weaponExp: e.weaponExp ?? 0,
    armorId: e.armorId >= 0 ? e.armorId : null,
    armorLevel: Math.max(1, e.armorLevel),
    armorExp: e.armorExp ?? 0,
    accessoryId: e.accessoryId >= 0 ? e.accessoryId : null,
  };
}

/** 장수 정보 값(지금 장비 기준). */
export function personSheet(state: GameState, personId: number): PersonSheet {
  const person = state.persons[personId];
  const classId = personClassId(state, personId);
  const level = state.personLevel(personId);
  const exp = state.personProgress.get(personId)?.exp ?? person?.exp ?? 0;
  const eq = state.currentEquip(personId);
  const equipment = buildEquipment(toEquipState(eq), state.items);
  const a = person?.aptitudes ?? [0, 0, 0, 0, 0];
  // 능력치 = 자질 + 동료 누적 성장(합류 L × g + 이후 레벨업, PersonProgress.growth) — 전투 출진 유닛과 같은 값
  // (battle/stats.ts initUnit 의 아군 슬롯 growthAnchor).
  const growth = person && state.classes.length > 0 ? partyGrowth(person, state.classes, level, state.personProgress.get(personId)?.growth) : null;
  const lv = person && growth ? statsFromGrowth(person, growth) : { stats5: [0, 0, 0, 0, 0], maxHp: 0, maxMp: 0 };
  const shown = (v: number): number => v * 2;
  const stat = (k: number, cap: number): number => Math.min(lv.stats5[k]! + equipBonus(k, equipment), cap);
  const cls = state.classes[classId];
  const slot = (id: number, level: number, exp: number | undefined): EquipSlotView | null => (id >= 0 ? { itemId: id, level: Math.max(1, level), exp: exp ?? 0 } : null);
  return {
    id: personId,
    name: state.personName(personId),
    classId,
    className: CLASS_NAMES[classId] ?? '',
    level,
    exp,
    might: shown(a[0]),
    command: shown(a[1]),
    intellect: shown(a[2]),
    agility: shown(a[3]),
    luck: shown(a[4]),
    maxHp: Math.min(lv.maxHp + equipBonus(5, equipment), 500),
    maxMp: Math.min(lv.maxMp + equipBonus(6, equipment), 250),
    atk: stat(0, 400),
    def: stat(1, 400),
    spi: stat(2, 400),
    agi: stat(3, 400),
    mor: stat(4, 300),
    move: Math.min((cls?.move ?? 0) + equipBonus(7, equipment), 255),
    weapon: slot(eq.weaponId, eq.weaponLevel, eq.weaponExp),
    armor: slot(eq.armorId, eq.armorLevel, eq.armorExp),
    aux: slot(eq.accessoryId, 1, 0),
  };
}

const bonusOf = (state: GameState, k: number, slot: EquipSlotKind, worn: { itemId: number; level: number } | null): number => {
  const item = worn ? state.items[worn.itemId] : undefined;
  if (!worn || !item) return 0;
  return equipBonus(k, { weapon: null, armor: null, accessory: null, ...(slot === 'aux' ? { accessory: item } : { [slot]: { item, level: worn.level } }) });
};

/**
 * 장비 미리보기 값: 화면 값에 그 칸 장비의 보정 차이만 더한다(`0x46aeab`, 보정 = `0x463dfb`). next 가 null 이면 그 칸을 비웠을 때다.
 * 능력치를 다시 계산하지 않으므로 상한(400 등)도 다시 적용하지 않는다. 장비 창·구입 창이 함께 쓴다(`0x46a3bb`).
 */
export function previewSheet(state: GameState, sheet: PersonSheet, slot: EquipSlotKind, next: { itemId: number; level: number } | null): PersonSheet {
  const moved = (key: 'maxHp' | 'maxMp' | 'atk' | 'def' | 'spi' | 'agi' | 'mor' | 'move', k: number): number =>
    sheet[key] + bonusOf(state, k, slot, next) - bonusOf(state, k, slot, sheet[slot]);
  return {
    ...sheet,
    atk: moved('atk', 0),
    def: moved('def', 1),
    spi: moved('spi', 2),
    agi: moved('agi', 3),
    mor: moved('mor', 4),
    maxHp: moved('maxHp', 5),
    maxMp: moved('maxMp', 6),
    move: moved('move', 7),
  };
}

/** 목록 줄의 아이템을 끼웠을 때의 값. 끼울 수 없으면 null — 원작은 차이를 0 으로 둔다(`0x46af7c`). */
export function previewItem(state: GameState, sheet: PersonSheet, itemId: number, level: number): PersonSheet | null {
  const item = state.items[itemId];
  const slot = item ? equipSlotOf(item) : null;
  if (!item || !slot) return null;
  if (state.classes.length > 0 && !canPersonClassEquip(state.classes, sheet.classId, item)) return null;
  return previewSheet(state, sheet, slot, { itemId, level });
}

/** 장비 패널·미리보기에 쓰는 「능력치 8종」 순서(대화상자 327/328 의 HP·MP·공격력·정신력·방어력·순발력·사기·이동력). */
export const SHEET_STATS: { key: keyof PersonSheet; label: string }[] = [
  { key: 'maxHp', label: 'HP' },
  { key: 'maxMp', label: 'MP' },
  { key: 'atk', label: '공격력' },
  { key: 'spi', label: '정신력' },
  { key: 'def', label: '방어력' },
  { key: 'agi', label: '순발력' },
  { key: 'mor', label: '사기' },
  { key: 'move', label: '이동력' },
];

/** 장수 roster(조조 + 동료, 합류 순서). 구입·장비 화면의 장수 콤보 상자 목록. */
export function rosterIds(state: GameState): number[] {
  const out = [0];
  for (const id of state.partyMembers) if (!out.includes(id)) out.push(id);
  return out;
}

/** 지금 파티가 가진 아이템 번호(장수들의 장비 + 창고). */
export function heldItemIds(state: GameState): Set<number> {
  const s = new Set<number>();
  for (const pid of rosterIds(state)) {
    const e = effectiveEquip(state, pid);
    for (const id of [e.weaponId, e.armorId, e.accessoryId]) if (id >= 0) s.add(id);
  }
  for (const [id, n] of state.itemBag) if (n > 0) s.add(id);
  return s;
}

/**
 * 불러온 게임이 가진 보물을 공용 기록에 채운다. 원작은 얻을 때 이미 적어 두므로 이 일이 없다 — 웹이 기록을 남기기 전에 만든 세이브와
 * 다른 브라우저에서 가져온 세이브를 위한 것이다.
 */
export function recordHeldTreasures(state: GameState): void {
  state.record.addTreasures(heldItemIds(state), state.items);
}

/** 마을 창의 장수 콤보·일람 차례: 장수 번호 순. */
export function rosterByNumber(state: GameState): number[] {
  return rosterIds(state).sort((a, b) => a - b);
}

/** 인수로 클래스 업할 수 있는가(`0x46ac6a`). 콤보와 장수 일람이 병과 글자를 짙은 빨강으로 쓴다. */
export function classUpReady(classId: number, level: number): boolean {
  return classId <= 0x26 && classId % 3 < 2 && level >= ((classId % 3) + 1) * 15;
}
