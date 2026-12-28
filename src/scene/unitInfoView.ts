// 유닛 정보 창(0x4425ff, 닫기 0x455e12) 데이터 조립. 그리기는 pixiRenderer.ts(showUnitInfoPanel) 몫 —
// 여기는 순수 함수만 둔다(사용자 보고 9: 아군/우군/적군 어느 쪽을 클릭해도 장수열전·능력치·장비·이동 범위가
// 보여야 한다). 근거: ekd5-battle-notes-map.md 10.3(튜토리얼이 이미 보여 준 정보 창·이동 범위 시연),
// ekd5-analysis.md 3.5(IMSG.E5 구간표).
import { displayName } from './displayName.js';
import { computeCombatStats } from '../battle/combatStats.js';
import { Faction, type BattleUnit } from '../battle/types.js';
import type { BattleSession } from '../battle/session.js';
import type { GameState } from '../vm/state.js';

/** IMSG.E5: 450번부터 "Personal History Message Start"(인물 열전), 450 = 조조(personId 0). */
export const PERSON_BIOGRAPHY_BASE = 450;
/** 648번까지(포함) — personId 0~198. 그 밖(병사류 등)은 열전이 없다. */
export const PERSON_BIOGRAPHY_MAX_ID = 198;

/** personId → 장수열전 텍스트. IMSG를 아직 못 읽었거나(imsg=[]) 범위 밖(병사류)이면 null. */
export function personBiography(imsg: readonly string[], personId: number): string | null {
  if (personId < 0 || personId > PERSON_BIOGRAPHY_MAX_ID) return null;
  return imsg[PERSON_BIOGRAPHY_BASE + personId] ?? null;
}

export type UnitInfoSide = '아군' | '우군' | '적군';

export function unitInfoSide(faction: BattleUnit['faction']): UnitInfoSide {
  return faction === Faction.Player ? '아군' : faction === Faction.Ally ? '우군' : '적군';
}

export interface UnitInfoPanel {
  name: string;
  side: UnitInfoSide;
  classId: number;
  level: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  /** combatStats.ts computeCombatStats 그대로(장비·버프 반영된 값). */
  stats: { atk: number; def: number; spi: number; agi: number; mor: number; movePower: number };
  equipment: { weapon: string | null; armor: string | null; accessory: string | null };
  /** null = IMSG 미로딩 또는 열전 없는 personId(병사류). */
  biography: string | null;
}

/** 유닛 정보 창 데이터 조립(0x4425ff). session.getClasses()/getItems()로 장비 보정까지 반영한다. */
export function buildUnitInfo(unit: BattleUnit, session: BattleSession, state: GameState): UnitInfoPanel {
  const stats = computeCombatStats(unit, session.getClasses(), session.getItems());
  return {
    name: displayName(state.personName(unit.personId)), // `0x47a957`
    side: unitInfoSide(unit.faction),
    classId: unit.classId,
    level: unit.level,
    hp: unit.hp,
    maxHp: unit.maxHp,
    mp: unit.mp,
    maxMp: unit.maxMp,
    stats: { atk: stats.atk, def: stats.def, spi: stats.spi, agi: stats.agi, mor: stats.mor, movePower: stats.movePower },
    equipment: {
      weapon: stats.equipment.weapon?.item.name ?? null,
      armor: stats.equipment.armor?.item.name ?? null,
      accessory: stats.equipment.accessory?.name ?? null,
    },
    biography: personBiography(state.imsg, unit.personId),
  };
}

/** 정보 창에 그릴 줄 목록(그리기는 pixiRenderer — 여기는 줄바꿈 전 문자열 배열만). 장수열전은 줄바꿈해 둔다. */
export function formatUnitInfoLines(info: UnitInfoPanel, wrapWidth = 26): string[] {
  const lines: string[] = [];
  lines.push(`${info.name} (${info.side})  Lv${info.level}`);
  lines.push(`HP ${info.hp}/${info.maxHp}  MP ${info.mp}/${info.maxMp}`);
  lines.push(`공${info.stats.atk} 방${info.stats.def} 정${info.stats.spi} 순${info.stats.agi} 사${info.stats.mor} 이동${info.stats.movePower}`);
  const eq = [info.equipment.weapon, info.equipment.armor, info.equipment.accessory].filter((n): n is string => n !== null);
  lines.push(eq.length ? `장비: ${eq.join(', ')}` : '장비 없음');
  if (info.biography) {
    lines.push('');
    for (const para of info.biography.split('\n')) {
      let line = '';
      for (const ch of para) {
        line += ch;
        if (line.length >= wrapWidth) {
          lines.push(line);
          line = '';
        }
      }
      if (line) lines.push(line);
    }
  }
  return lines;
}
