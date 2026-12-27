// 커서 옆 짙은 녹색 유닛 정보 팝업(D21)·공격 미리보기(D23)·경험치 팝업(D24)·UNIT_BLINK 팝업(D29)의 내용 조립(순수).
// 영상 근거 [확인]:
//  547s 조조(아군): 「조조」(빨강) 「군웅 Lv 3」 / 하트 + 초록 HP 막대 「117 / 117」 / 깃털 + 노랑 MP 막대 「33 / 33」 / 「Exp 0  평지 100%」
//  497s 장보(적군, UNIT_BLINK): 「장보 도사 Lv 5」 / 92/92 / 48/48 / 「적군  요새 120%」
//  277s 황건적(공격 대상): HP 막대 끝이 빨강(예상 피해) / 「손해 27  명중 90%」
//  761s 공격 뒤 조조: 「Lv 3 군웅」 / HP / MP / 두루마리 + 분홍 Exp 막대 「6 / 100」 / 칼 「2」 갑옷 「0」(무기·방어구 경험치)
// 배치: 유닛이 맵 뷰 오른쪽 절반이면 왼쪽, 왼쪽 절반이면 오른쪽·아래 끝 맞춤(S_01 156s·172s 로 고침 — 예전 「기본 왼쪽」은 S_00 547s 하나뿐). 공격 미리보기는 공격자 반대쪽·위 끝 맞춤 [근사: 영상 4장면].
import { MAX_LEVEL } from '../../battle/exp.js';
import { terrainEffect } from '../../battle/combatStats.js';
import type { BattleSession } from '../../battle/session.js';
import { Faction, type BattleUnit } from '../../battle/types.js';
import { TERRAIN_NAMES } from '../../data/battleMap.js';
import { CLASS_NAMES } from '../../town/personSheet.js';
import type { AttackPreview } from './preview.js';

export const POPUP_W = 190;
export const POPUP_H = 95;
export const POPUP_EXP_H = 140;

export type PopupKind = 'info' | 'attack' | 'exp';

export interface PopupContent {
  kind: PopupKind;
  name: string;
  nameColor: number;
  /** 「군웅 Lv 3」 또는 경험치 팝업의 「Lv 3 군웅」. */
  headline: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  /** 아래 줄 왼쪽: 아군은 「Exp n」, 그 밖은 편 이름. */
  footLeft: string;
  footLeftColor: number;
  /** 아래 줄 오른쪽: 「평지 100%」. */
  footRight: string;
  /** 공격 미리보기. */
  preview: AttackPreview | null;
  /** 경험치 팝업: 인물·무기·방어구의 지금 경험치(0~100, 0xff = 최대 레벨 「MAX」). 장비가 없으면 null(숫자를 찍지 않는다). */
  exp: { exp: number; weapon: number | null; armor: number | null } | null;
  /** 적이 아군을 칠 때 팝업 바탕이 붉다(영상 949s). */
  hostileTint: boolean;
}

export const NAME_COLORS = { player: 0xff4a3a, ally: 0xffb040, enemy: 0x9cc8ff } as const;

/** 장수 이름 끝 숫자 지우기는 vid-dialog 쪽 일(D08) — 여기서는 받은 이름 그대로. */
export function popupContent(
  session: BattleSession,
  unit: BattleUnit,
  name: string,
  opts: { kind?: PopupKind; preview?: AttackPreview | null; exp?: PopupContent['exp']; attacker?: BattleUnit | null } = {},
): PopupContent {
  const kind = opts.kind ?? (opts.preview ? 'attack' : opts.exp ? 'exp' : 'info');
  const cls = CLASS_NAMES[unit.classId] ?? '';
  const t = session.terrainAt(unit.x, unit.y);
  const tname = t === null ? '' : (TERRAIN_NAMES[t] ?? '');
  const pct = t === null ? 100 : terrainEffect(unit.classId, t, session.getMoveTable()) * 10;
  const side = unit.faction === Faction.Player ? '아군' : unit.faction === Faction.Ally ? '우군' : '적군';
  const nameColor = unit.faction === Faction.Player ? NAME_COLORS.player : unit.faction === Faction.Ally ? NAME_COLORS.ally : NAME_COLORS.enemy;
  const isPlayer = unit.faction === Faction.Player;
  const hostile = !!opts.attacker && opts.attacker.faction !== Faction.Player && unit.faction !== Faction.Enemy && kind === 'attack';
  return {
    kind,
    name,
    nameColor,
    headline: kind === 'exp' ? `Lv ${unit.level} ${cls}` : `${cls} Lv ${unit.level}`,
    hp: unit.hp,
    maxHp: unit.maxHp,
    mp: unit.mp,
    maxMp: unit.maxMp,
    footLeft: isPlayer ? `Exp ${unit.exp}` : side,
    footLeftColor: isPlayer ? 0xffffff : 0x40e0e0,
    footRight: `${tname} ${pct}%`,
    preview: opts.preview ?? null,
    exp: opts.exp ?? null,
    hostileTint: hostile,
  };
}

/** 막대 칸 길이(px). 빨간 부분 = 예상 피해, 하늘색 부분 = 예상 회복(after > cur). */
export function barSegments(cur: number, max: number, width: number, after?: number): { fill: number; damage: number; heal: number } {
  if (max <= 0) return { fill: 0, damage: 0, heal: 0 };
  const f = Math.round((Math.max(0, Math.min(cur, max)) / max) * width);
  if (after === undefined) return { fill: f, damage: 0, heal: 0 };
  const a = Math.round((Math.max(0, Math.min(after, max)) / max) * width);
  return a >= f ? { fill: f, damage: 0, heal: a - f } : { fill: a, damage: f - a, heal: 0 };
}

/**
 * 팝업 왼쪽 위(화면 좌표). cell = 유닛 칸의 화면 왼쪽 위, view = 맵 뷰 사각형.
 * awayFromX 를 주면(공격자 칸 x) 그 반대쪽에 둔다.
 */
export function popupPosition(
  cell: { x: number; y: number },
  h: number,
  view: { x: number; y: number; w: number; h: number },
  opts: { awayFromX?: number; topAlign?: boolean } = {},
  cellPx = 48,
): { x: number; y: number } {
  const leftX = cell.x - POPUP_W - 2;
  const rightX = cell.x + cellPx + 2;
  let x: number;
  if (opts.awayFromX !== undefined) x = opts.awayFromX <= cell.x ? rightX : leftX;
  // 칸이 맵 뷰 왼쪽 절반이면 오른쪽, 아니면 왼쪽(영상 S_01 156s·172s·154s 지형 팝업, S_00 547s) [근사: 4장면].
  else x = cell.x + cellPx / 2 < view.x + view.w / 2 ? rightX : leftX;
  if (x + POPUP_W > view.x + view.w) x = leftX;
  if (x < view.x) x = rightX;
  x = Math.max(view.x, Math.min(view.x + view.w - POPUP_W, x));
  let y = opts.topAlign ? cell.y : cell.y + cellPx - h;
  y = Math.max(view.y, Math.min(view.y + view.h - h, y));
  return { x, y };
}

/**
 * 결과 창 `0x452016` 의 경험치 세 값. 얻은 양은 지금 값과 더해 100 을 넘지 않게 자르고(`0x452137`~`0x45221a`), 최대 레벨(0xff)이면 0 이다.
 * 인물 경험치는 expStep(4..0)마다 얻은 양/4, 무기·방어구는 equipStep(3..0)마다 얻은 양/3 씩 덜 찬 값. equipStep = null 이면 아직 옛 값.
 */
export function resultExpValues(
  u: Pick<BattleUnit, 'level' | 'exp' | 'equip'>,
  gains: { exp: number; weaponExp: number; armorExp: number },
  expStep: number,
  equipStep: number | null,
): NonNullable<PopupContent['exp']> {
  const at = (cur: number, gain: number, parts: number, step: number): number => {
    if (cur === 0xff) return cur;
    const g = Math.min(gain, 100 - cur);
    return cur + g - Math.trunc(g / parts) * step;
  };
  const item = (id: number | null, cur: number, gain: number): number | null => (id === null ? null : equipStep === null ? cur : at(cur, gain, 3, equipStep));
  return {
    exp: at(u.level >= MAX_LEVEL ? 0xff : u.exp, gains.exp, 4, expStep),
    weapon: item(u.equip.weaponId, u.equip.weaponExp, gains.weaponExp),
    armor: item(u.equip.armorId, u.equip.armorExp, gains.armorExp),
  };
}
