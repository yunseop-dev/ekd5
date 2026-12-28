// 유닛 팝업의 내용·줄 배치·자리(순수). 정보·미리보기 창 `0x44261e`, 결과 창 `0x452964`(우군·적)·`0x452016`(아군). 창 바탕은 모두 `0x455bf7`.
// 크기는 48px 칸 단위: 정보·미리보기·우군·적 결과 4×2, 아군 결과 4×3. 자리도 칸 단위라 유닛 칸에 딱 붙는다(`0x451c2b`).
// 영상 대조: S_00 547s 조조, 497s 장보, 277s·949s 공격 미리보기, 948s 장보 결과 창(「장보 Lv 5 도사」, 아래 줄 없음).
import { displayName } from '../displayName.js';
import { MAX_LEVEL } from '../../battle/exp.js';
import { terrainEffect } from '../../battle/combatStats.js';
import type { BattleSession } from '../../battle/session.js';
import { Faction, type BattleUnit } from '../../battle/types.js';
import { TERRAIN_NAMES } from '../../data/battleMap.js';
import { CLASS_NAMES } from '../../town/personSheet.js';
import { type AttackPreview, PREVIEW_COLORS } from './preview.js';

/** 창 크기(칸). 3칸 높이는 아군 결과 창만이다(`0x452222`). */
export const POPUP_CELLS_W = 4;
export const popupCellsH = (kind: PopupKind): number => (kind === 'exp' ? 3 : 2);

/** info 정보, attack 미리보기(공격·책략·도구), exp 아군 결과 창, result 우군·적 결과 창. */
export type PopupKind = 'info' | 'attack' | 'exp' | 'result';

export interface PopupContent {
  kind: PopupKind;
  name: string;
  /** 이름 글자색·테두리색(팔레트 번호). 테두리가 편 색이다. */
  nameInk: number;
  nameEdge: number;
  cls: string;
  level: number;
  /** 「군웅 Lv 3」 또는 결과 창의 「Lv 3 군웅」. */
  headline: string;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  /** 아래 줄 왼쪽: 아군은 「Exp n」, 그 밖은 편 이름. */
  footLeft: string;
  /** 아래 줄 오른쪽: 「평지 100%」. */
  footRight: string;
  terrain: string;
  terrainPct: number;
  faction: Faction;
  /** 인물 경험치(0xff = 최대 레벨). */
  personExp: number;
  /** 공격 미리보기. */
  preview: AttackPreview | null;
  /** 경험치 팝업: 인물·무기·방어구의 지금 경험치(0~100, 0xff = 최대 레벨 「MAX」). 장비가 없으면 null(숫자를 찍지 않는다). */
  exp: { exp: number; weapon: number | null; armor: number | null } | null;
}

/** 이름 테두리(`0x44250b`·`0x4522xx`): 아군 0x2a, 우군 0xad, 적군 0xac. */
export const NAME_EDGES = { player: 0x2a, ally: 0xad, enemy: 0xac } as const;

/** name 은 데이터 이름(「나무인형12」). 원작 팝업은 이름을 `0x445260` → `0x407b47` 로 얻어 숫자를 뺀다(정보 `0x4425ad`, 결과 `0x4522af`·`0x452b84`). */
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
  const isPlayer = unit.faction === Faction.Player;
  return {
    kind,
    name: displayName(name),
    // 행동을 마친 아군은 정보·미리보기 창에서 이름이 회색(0x18)이다(비트 2, `0x44250b`).
    nameInk: isPlayer && unit.actionDone && (kind === 'info' || kind === 'attack') ? 0x18 : 0x12,
    nameEdge: isPlayer ? NAME_EDGES.player : unit.faction === Faction.Ally ? NAME_EDGES.ally : NAME_EDGES.enemy,
    cls,
    level: unit.level,
    headline: kind === 'exp' || kind === 'result' ? `Lv ${unit.level} ${cls}` : `${cls} Lv ${unit.level}`,
    hp: unit.hp,
    maxHp: unit.maxHp,
    mp: unit.mp,
    maxMp: unit.maxMp,
    footLeft: isPlayer ? `Exp ${unit.exp}` : side,
    footRight: `${tname} ${pct}%`,
    terrain: tname,
    terrainPct: pct,
    faction: unit.faction,
    personExp: unit.level >= MAX_LEVEL ? 0xff : unit.exp,
    preview: opts.preview ?? null,
    exp: opts.exp ?? null,
  };
}

export const BAR_W = 128;

/** 막대 길이(`0x4530fc`): 백분율을 먼저 버림하고 다시 128 을 곱해 버림한다. */
export function barLength(cur: number, max: number): number {
  if (max <= 0) return 0;
  return Math.floor((Math.floor((Math.max(0, cur) * 100) / max) * BAR_W) / 100);
}

/** 막대 무늬(MARK.E5 8×8): harm 잃을 만큼 0x00, mp 0x40, hp 0x80, heal 늘 만큼 0x100, exp 0x140. */
export type BarTile = 'harm' | 'mp' | 'hp' | 'heal' | 'exp';

export interface PopupLayout {
  texts: { text: string; x: number; y: number; color: number; edge?: number }[];
  icons: { name: 'heart' | 'feather' | 'scroll' | 'sword' | 'armor'; x: number; y: number }[];
  /** 바탕(0x1f) 128×8 위에 segs 를 차례로 덮어 그린다. */
  bars: { x: number; y: number; segs: { tile: BarTile; len: number }[] }[];
}

const INK = 0x12;
const u3 = (n: number | string): string => String(n).padStart(3, ' ');
const u4 = (n: number): string => String(n).padStart(4, ' ');

/** 창 안 줄 배치(창 왼쪽 위 기준 px). 글자 x 는 원작 8px 글자 칸 그대로다. */
export function popupLayout(c: PopupContent): PopupLayout {
  const out: PopupLayout = { texts: [], icons: [], bars: [] };
  const text = (s: string, x: number, y: number, color: number = INK, edge?: number): void => {
    if (s) out.texts.push({ text: s, x, y, color, ...(edge !== undefined && { edge }) });
  };
  /** 막대 `0x45317f`(after 가 있으면 미리보기 막대 `0x452eb5`): 막대는 y + 8, 글자는 x + 24. */
  const bar = (tile: 'hp' | 'mp' | 'exp', y: number, cur: number, max: number, label: string, after?: number): void => {
    const now = { tile, len: barLength(cur, max) };
    const segs =
      after === undefined || after === cur ? [now]
      : after > cur ? [{ tile: 'heal' as const, len: Math.min(BAR_W, barLength(after, max)) }, now]
      : [{ tile: 'harm' as const, len: now.len }, { tile, len: barLength(after, max) }];
    out.bars.push({ x: 48, y: y + 8, segs });
    text(label, 72, y, INK, 0x1f);
  };
  const lv = `Lv${String(c.level).padStart(2, ' ')}`;
  const result = c.kind === 'exp' || c.kind === 'result';
  const top = result ? 40 : 24;
  if (result) {
    text(c.name, 8, 8, c.nameInk, c.nameEdge);
    text(lv, 80, 8);
    text(c.cls, 120, 8);
  } else {
    text(c.name, 8, 4, c.nameInk, c.nameEdge);
    text(`${c.cls} ${lv}`, 80, 4);
  }
  out.icons.push({ name: 'heart', x: 16, y: top }, { name: 'feather', x: 16, y: top + 24 });
  bar('hp', top, c.hp, c.maxHp, `${u4(c.hp)} /${u4(c.maxHp)}`, c.preview?.hpAfter);
  bar('mp', top + 24, c.mp, c.maxMp, `${u4(c.mp)} /${u4(c.maxMp)}`, c.preview?.mpAfter);
  if (c.kind === 'exp' && c.exp) {
    const e = c.exp;
    out.icons.push({ name: 'scroll', x: 16, y: 88 });
    bar('exp', 88, e.exp === 0xff ? 100 : e.exp, 100, e.exp === 0xff ? '    MAX   ' : `${u4(e.exp)} /${u4(100)}`);
    const put = (name: 'sword' | 'armor', x: number, v: number | null): void => {
      if (v === null) return;
      out.icons.push({ name, x, y: 120 });
      text(v === 0xff ? 'MAX' : u3(v), x + 24, 120);
    };
    put('sword', 24, e.weapon);
    put('armor', 112, e.armor);
  }
  if (result) return out;
  const y = 75;
  if (c.preview) {
    // 아래 줄 `0x442fea`: 이름 L+16, 값 L+56(아군 책략·도구는 이름 끝 + 한 칸), 「명중」·「효과」 L+104, 확률 L+144.
    const f = c.preview.foot ?? { left: '손해', leftColor: PREVIEW_COLORS.harm, value: String(c.preview.damage), right: '명중', rate: `${c.preview.hitRate}%` };
    text(f.left, 16, y, f.leftColor);
    const after = 16 + [...f.left].reduce((n, ch) => n + (ch.charCodeAt(0) < 0x80 ? 8 : 16), 0) + 8;
    if (f.value !== null) text(u3(f.value), f.right === '명중' ? 56 : after, y);
    if (f.right !== null) text(f.right, 104, y, PREVIEW_COLORS.rate);
    if (f.rate !== null) text(f.rate.padStart(4, ' '), 144, y);
    return out;
  }
  if (c.faction === Faction.Player) {
    text('Exp', 16, y);
    text(c.personExp === 0xff ? 'MAX' : u3(c.personExp), 56, y);
  } else if (c.faction === Faction.Ally) text(c.footLeft, 16, y, 0x24);
  else text(c.footLeft, 16, y, 0x35);
  text(c.terrain, 96, y, 0x53);
  text(`${u4(c.terrainPct)}%`, 96 + c.terrain.length * 16, y);
  return out;
}

/**
 * 창 자리(`0x451c2b`), 화면 안 칸 번호로. 유닛이 왼쪽 절반(6칸 앞)이면 오른쪽 칸에, 아니면 왼쪽에 붙이고, 위쪽 절반(4칸 앞)이면 위 끝을, 아니면
 * 아래 끝을 맞춘다. other(맞은편 유닛) 칸을 덮으면 반대쪽으로 옮기고, 그래도 덮으면 한 칸씩 내리거나 올린다. 내리는 한도는 원작 그대로
 * 세로가 아니라 가로 칸 수(13)와 견준다(`0x451f57`).
 */
export function popupCell(unit: { x: number; y: number }, h: number, other: { x: number; y: number } | null, view = { cols: 13, rows: 8 }, w = POPUP_CELLS_W): { x: number; y: number } {
  const left = unit.x < view.cols >> 1;
  const upper = unit.y < view.rows >> 1;
  let x = unit.x + (left ? 1 : -w);
  let y = unit.y + (upper ? 0 : 1 - h);
  const covers = (): boolean => !!other && other.x >= x && other.x < x + w && other.y >= y && other.y < y + h;
  if (!covers()) return { x, y };
  if (left && unit.x >= w) x -= w + 1;
  else if (!left && view.cols - unit.x > w) x += w + 1;
  while (covers()) {
    y += upper ? 1 : -1;
    if (upper ? y + h >= view.cols : y <= 0) break;
  }
  return { x, y };
}

/**
 * 결과 창 `0x452016` 의 경험치 세 값. 얻은 양은 지금 값과 더해 100 을 넘지 않게 자르고(`0x452137`~`0x45221a`), 최대 레벨(0xff)이면 0 이다.
 * 인물 경험치는 expStep(4..0)마다 얻은 양/4, 무기·방어구는 equipStep(3..0)마다 얻은 양/3 씩 덜 찬 값. 단계가 null 이면 아직 옛 값.
 */
export function resultExpValues(
  u: Pick<BattleUnit, 'level' | 'exp' | 'equip'>,
  gains: { exp: number; weaponExp: number; armorExp: number },
  expStep: number | null,
  equipStep: number | null,
): NonNullable<PopupContent['exp']> {
  const at = (cur: number, gain: number, parts: number, step: number): number => {
    if (cur === 0xff) return cur;
    const g = Math.min(gain, 100 - cur);
    return cur + g - Math.trunc(g / parts) * step;
  };
  const item = (id: number | null, cur: number, gain: number): number | null => (id === null ? null : equipStep === null ? cur : at(cur, gain, 3, equipStep));
  const now = u.level >= MAX_LEVEL ? 0xff : u.exp;
  return {
    exp: expStep === null ? now : at(now, gains.exp, 4, expStep),
    weapon: item(u.equip.weaponId, u.equip.weaponExp, gains.weaponExp),
    armor: item(u.equip.armorId, u.equip.armorExp, gains.armorExp),
  };
}

/** 결과 창의 한 장면. hpStep = HP·MP·인물 경험치가 덜 찬 단계(4..0, null = 옛 값), equipStep = 장비 경험치 단계(3..0, null = 옛 값). */
export interface ResultFrame {
  hpStep: number | null;
  equipStep: number | null;
  ticks: number;
}

/**
 * 결과 창의 시간표. 창은 옛 값으로 뜨고, 1틱 기다린 뒤 한 단계씩 바뀐다. 아군 창(`0x452613`~`0x452946`)은 HP·MP·인물 경험치가 바뀌었을 때만
 * 다섯 단계와 4틱, 장비 경험치가 바뀌었을 때만 네 단계. 우군·적 창(`0x452d74`~`0x452e79`)은 다섯 단계뿐. 끝에 8틱(hold = false 면 4틱).
 */
export function resultFrames(player: boolean, changed: { bars: boolean; equip: boolean }, hold: boolean): ResultFrame[] {
  const out: ResultFrame[] = [{ hpStep: null, equipStep: null, ticks: 0 }];
  const last = (): ResultFrame => out[out.length - 1]!;
  if (changed.bars) {
    for (let i = 4; i >= 0; i--) {
      last().ticks += 1;
      out.push({ hpStep: i, equipStep: null, ticks: 0 });
    }
    if (player) last().ticks += 4;
  }
  if (player && changed.equip) {
    const hpStep = changed.bars ? 0 : null;
    for (let i = 3; i >= 0; i--) {
      last().ticks += 1;
      out.push({ hpStep, equipStep: i, ticks: 0 });
    }
  }
  last().ticks += hold ? 8 : 4;
  return out;
}
