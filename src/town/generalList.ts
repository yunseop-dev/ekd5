// 장수 일람(대화상자 186)의 데이터(순수). 목록 클래스 표 vtable `0x490818`: 열 = `0x47be4b`, 채우기 = `0x47bf18`, 비교 = `0x47c197`, 칸 그리기 = `0x47c855`.
import { displayName } from '../scene/displayName.js';
import { computeCombatStats } from '../battle/combatStats.js';
import type { BattleSession } from '../battle/session.js';
import { Ailment, UnitStatus, isAllySide } from '../battle/types.js';
import type { GameState } from '../vm/state.js';
import { type SortedColumn, sortByColumn } from './listSort.js';
import { CLASS_NAMES, personSheet, rosterIds } from './personSheet.js';
import { sortieClassKey } from './sortieModel.js';

/** 열 11개. 너비 = 표본 글자 폭 + 여백(`0x47bfa7`: 「최대장수명」+12, 「부대속성」+12, 「Lv」+12, 「MAX」+10, 「999/999」+10, 두 글자 제목+12). */
export const GENERAL_COLUMNS: { title: string; width: number; align: 'left' | 'right' | 'center' }[] = [
  { title: '장수명', width: 72, align: 'left' },
  { title: '부대속성', width: 60, align: 'center' },
  { title: 'Lv', width: 24, align: 'right' },
  { title: 'Exp', width: 28, align: 'right' },
  { title: 'HP', width: 52, align: 'center' },
  { title: 'MP', width: 52, align: 'center' },
  { title: '공격', width: 36, align: 'right' },
  { title: '정신', width: 36, align: 'right' },
  { title: '방어', width: 36, align: 'right' },
  { title: '순발', width: 36, align: 'right' },
  { title: '사기', width: 36, align: 'right' },
];

export interface GeneralRow {
  id: number;
  /** 전투 중이면 부대 슬롯(장수 정보를 열 때). */
  slot?: number;
  name: string;
  classId: number;
  level: number;
  exp: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  /** 공격·정신·방어·순발·사기. */
  stats: [number, number, number, number, number];
  /** 전투 중 능력 단계(3 = 그대로). */
  buffs?: [number, number, number, number, number];
  poisoned?: boolean;
  sealed?: boolean;
}

/** 전투 밖: 조조와 동료(장수 번호 순). HP·MP 는 최대값. */
export function partyGeneralRows(state: GameState): GeneralRow[] {
  return rosterIds(state)
    .sort((a, b) => a - b)
    .map((id) => {
      const s = personSheet(state, id);
      return { id, name: s.name, classId: s.classId, level: s.level, exp: s.exp, hp: s.maxHp, maxHp: s.maxHp, mp: s.maxMp, maxMp: s.maxMp, stats: [s.atk, s.spi, s.def, s.agi, s.mor] };
    });
}

/** 전투 중(`0x47ba13`): 맵 위 부대 가운데 고른 편(아군·우군 또는 적군)만, 장수 번호 순. */
export function battleGeneralRows(session: BattleSession, state: GameState, allies: boolean): GeneralRow[] {
  return session.units
    .filter((u) => u.status === UnitStatus.OnMap && isAllySide(u.slot) === allies)
    .sort((a, b) => a.personId - b.personId)
    .map((u) => {
      const s = computeCombatStats(u, session.getClasses(), session.getItems());
      return {
        id: u.personId,
        slot: u.slot,
        name: displayName(state.personName(u.personId)), // `0x47c9b0`
        classId: u.classId,
        level: u.level,
        exp: u.exp,
        hp: u.hp,
        maxHp: u.maxHp,
        mp: u.mp,
        maxMp: u.maxMp,
        stats: [s.atk, s.spi, s.def, s.agi, s.mor],
        buffs: [u.buffs[0], u.buffs[2], u.buffs[1], u.buffs[3], u.buffs[4]],
        poisoned: (u.ailments & Ailment.Poison) !== 0,
        sealed: (u.ailments & Ailment.Silence) !== 0,
      };
    });
}

/** 비교(`0x47c197`): 장수명 = 번호 작은 것부터, 부대속성 = 병과 순위(`0x407c62`)와 나머지 열은 큰 값부터. HP·MP 는 지금 값. */
export function compareGenerals(column: number, a: GeneralRow, b: GeneralRow): number {
  const v = (r: GeneralRow): number => (column === 1 ? sortieClassKey(r.classId) : column === 2 ? r.level : column === 3 ? r.exp : column === 4 ? r.hp : column === 5 ? r.mp : r.stats[column - 6]!);
  return column === 0 ? a.id - b.id : v(b) - v(a);
}

/** 다시 채울 때(`0x47bf84`): 직전에 바로 정렬한 열이 있으면 그 열로, 거꾸로였으면(−1) 장수 번호 순 그대로. */
export function sortGenerals(rows: readonly GeneralRow[], sorted: SortedColumn): GeneralRow[] {
  return sorted === null ? [...rows] : sortByColumn(rows, null, sorted, (a, b) => compareGenerals(sorted, a, b)).rows;
}

export function generalCells(r: GeneralRow): string[] {
  const pair = (n: number, m: number): string => `${String(n).padStart(3, ' ')}/${String(m).padStart(3, ' ')}`;
  return [r.name, CLASS_NAMES[r.classId] ?? '', String(r.level), r.level >= 50 ? 'MAX' : String(r.exp), pair(r.hp, r.maxHp), pair(r.mp, r.maxMp), ...r.stats.map(String)];
}

/** 칸 글자색(`0x47c9c7`~`0x47ce60`): 인수를 쓸 수 있는 병과·독 걸린 HP·금책 MP·내려간 능력 = 짙은 빨강, 올라간 능력 = 파랑. */
export function generalColors(r: GeneralRow): (number | undefined)[] {
  const red = 0x800000;
  const canUp = r.id < 0xae && r.classId <= 0x26 && r.classId % 3 < 2 && r.level >= ((r.classId % 3) + 1) * 15;
  const stat = (r.buffs ?? [3, 3, 3, 3, 3]).map((b) => (b <= 2 ? red : b >= 4 ? 0x0000ff : undefined));
  return [undefined, canUp ? red : undefined, undefined, undefined, r.poisoned ? red : undefined, r.sealed ? red : undefined, ...stat];
}
