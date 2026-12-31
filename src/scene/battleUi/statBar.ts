// 장수 정보 창의 막대(`0x46342f(hdc, 칸, 글, 양식)`): MARK.E5 8×8 무늬로 채우고, 글자는 칸 오른쪽에 붙여(정렬 0x26 = 오른쪽·세로 가운데)
// 무늬가 깔린 자리와 빈 자리를 다른 색으로 찍는다. 양식 번호와 무늬·글자색은 갈래 표 `0x463b06`.
import { Container, Graphics, type Text, type Texture } from 'pixi.js';
import { C, label, patternFill, sunken } from '../town/winKit.js';

/** 무늬 = MARK.E5 오프셋: hp 0x80 · mp 0x40 · exp 0x140 · ability 0xc0 · harm 0x0 · heal 0x100. */
export type StatTile = 'hp' | 'mp' | 'exp' | 'ability' | 'harm' | 'heal';

/** 1 HP · 2 HP(독) · 3 MP · 4 MP(금책) · 5 경험치 · 6 능력 · 7 능력(내림) · 8 능력(오름). */
export type StatBarStyle = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

interface Look {
  tile: StatTile;
  text: number;
  /** 둘째 값(뒤에 까는 무늬)과 그 위 글자색. */
  second?: { tile: StatTile; text: number };
}
const BLUE = 0x0000ff;
const YELLOW = 0xffff00;
const LOOKS: Record<StatBarStyle, Look> = {
  1: { tile: 'hp', text: BLUE },
  2: { tile: 'exp', text: BLUE },
  3: { tile: 'mp', text: BLUE },
  4: { tile: 'exp', text: BLUE },
  5: { tile: 'exp', text: BLUE },
  6: { tile: 'ability', text: YELLOW },
  7: { tile: 'ability', text: YELLOW, second: { tile: 'harm', text: YELLOW } },
  8: { tile: 'ability', text: YELLOW, second: { tile: 'heal', text: 0x800000 } },
};
/** 무늬 그림이 없을 때의 단색. */
const FLAT: Record<StatTile, number> = { hp: 0x20c030, mp: 0xd8d020, exp: 0xf070d0, ability: 0x1048d8, harm: 0xc03020, heal: 0x80d0ff };

/** 막대에 넣는 세 값(`0x463408`): 앞 무늬 cur, 뒤 무늬 second(0 이면 없음), 최대 max. */
export interface StatBarValue {
  cur: number;
  second: number;
  max: number;
  style: StatBarStyle;
}

/** 무늬 길이(`0x463742`~`0x4637ff`, 정수 나눗셈): 둘째 = w × second ÷ max, 첫째 = 둘째 × cur ÷ second. 둘째가 없으면 첫째 = w × cur ÷ max. */
export function statBarWidths(v: Pick<StatBarValue, 'cur' | 'second' | 'max'>, w: number): { first: number; second: number } {
  if (v.max <= 0) return { first: 0, second: 0 };
  const cut = (n: number): number => Math.max(0, Math.min(w, Math.trunc(n)));
  if (v.second <= 0) return { first: cut((w * v.cur) / v.max), second: 0 };
  const second = cut((w * v.second) / v.max);
  return { first: cut((second * v.cur) / v.second), second };
}

const d3 = (n: number): string => String(n).padStart(3, ' ');
/** 글(기본 「%3d/%3d 」, 둘째 값이 없으면 「%3d 」). 양식 8 은 두 값을 바꿔 적고(`0x463544`~`0x463557`) 경험치는 255 면 「MAX 」다(`0x463647`). */
export function statBarText(v: StatBarValue): string {
  if (v.style === 5) return v.cur === 0xff ? 'MAX ' : `${d3(v.cur)}/${d3(v.max)} `;
  if (v.style === 8) return `${d3(v.second)}/${d3(v.cur)} `;
  return v.second ? `${d3(v.cur)}/${d3(v.second)} ` : `${d3(v.cur)} `;
}

/** 능력 막대(`0x478f45`~`0x47900b`): 단계 4 이상 = 양식 8(기본, 지금), 2 이하 = 양식 7(지금, 기본), 그 밖 = 양식 6(기본만). 최대는 다섯 능력 모두 400. */
export function abilityBar(base: number, now: number, level: number): StatBarValue {
  if (level >= 4) return { cur: base, second: now, max: 400, style: 8 };
  if (level <= 2) return { cur: now, second: base, max: 400, style: 7 };
  return { cur: base, second: 0, max: 400, style: 6 };
}

/** 움푹한 칸(SS_SUNKEN) + 막대. x, y, w, h 는 테두리를 포함한 px. */
export function drawStatBar(parent: Container, x: number, y: number, w: number, h: number, v: StatBarValue, tile: (t: StatTile) => Texture | null): void {
  const look = LOOKS[v.style];
  parent.addChild(sunken(new Graphics(), x, y, w, h, C.face));
  const iw = w - 2;
  const len = v.style === 5 && v.cur === 0xff ? { first: iw, second: 0 } : statBarWidths(v, iw);
  const fill = (t: StatTile, from: number, to: number): void => {
    if (to <= from) return;
    const tex = tile(t);
    if (tex) patternFill(parent, x + 1 + from, y + 1, to - from, h - 2, tex);
    else parent.addChild(new Graphics().rect(x + 1 + from, y + 1, to - from, h - 2).fill(FLAT[t]));
  };
  if (look.second) fill(look.second.tile, len.first, len.second);
  fill(look.tile, 0, len.first);
  const text = statBarText(v);
  const put = (color: number, from: number, to: number): void => {
    if (to <= from) return;
    const t: Text = label(text, x + 1, y + Math.round((h - 12) / 2), { align: 'right', w: iw, color });
    const clip = new Graphics().rect(x + 1 + from, y, to - from, h).fill(0xffffff);
    t.mask = clip;
    parent.addChild(clip, t);
  };
  const end = look.second ? Math.max(len.first, len.second) : len.first;
  put(look.text, 0, len.first);
  if (look.second) put(look.second.text, len.first, len.second);
  put(C.text, end, iw);
}
