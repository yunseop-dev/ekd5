// 전투 행동 메뉴(대화상자 279)·책략 목록(282)·도구 목록(242) 그리기(D25/D26). 클릭은 PixiRenderer 의 battleHits 가
// 자식 컨테이너의 onClick/menuW/menuH 를 읽어 처리한다(기존 행동 메뉴와 같은 방식).
// 근거 [확인]:
//  - 279: 55×77 DLU, 단추 공격(0,1)·책략(0,15)·도구(0,29)·대기(0,46)·취소(0,63), 각 55×14 DLU(1 DLU = 1.5 px). 영상 595s·752s:
//    회색 돌 무늬 단추, 줄마다 양쪽에 CMDICON.DLL 아이콘(칼·부채·콩·신발), 못 고르는 줄은 연한 글씨, 맨 아래 「취소」(아이콘 없음).
//  - 282: 131×191 DLU, 위에 이름(1002)·「MP」(1485)·MP 막대(1380), 리스트 뷰(1313) 열 「책략명/효과/MP」, 「취소」(80,176,50,14).
//    영상 753.5s: 「조조 MP [33/33]」, 「선풍 | 공격 (바람) | 6」. 실제 창 높이는 줄 수에 맞춰 줄어든다(영상 창이 191 DLU 보다 낮다) [추정].
//  - 효과 글자: 효과 이름 표(0x93d1c~ 문자열 열, 효능 59개 뒤) 59+효과 종류(0~27) [확인: 문자열 덤프 — 「공격 (불)」…「이동 상승」 28개].
import { Container, Graphics, Sprite, type Text, type Texture } from 'pixi.js';
import { C, ROW_HOVER, label, patternFill, raised, sunken } from '../town/winKit.js';

export const TACTIC_EFFECT_NAMES = [
  '공격 (불)', '공격 (물)', '공격 (땅)', '공격 (바람)', '공격', 'HP흡수', 'MP흡수', '능력 하강', '방어 하강', '민첩 하강', '사기 하강',
  '능력 상승', '방어 상승', '민첩 상승', '사기 상승', '혼란', '독', '부동', '금책', 'HP회복', 'MP회복', '상태 회복', '재행동', '날씨 변화',
  '수수께끼', '사신', '전상승', '이동 상승',
] as const;

export function tacticEffectName(effectType: number): string {
  return TACTIC_EFFECT_NAMES[effectType] ?? '';
}

export type MenuChild = Container & { onClick?: () => void; onHover?: (on: boolean) => void; menuW?: number; menuH?: number; labelText?: string };

/** 행동 메뉴 단추 줄(px, 대화상자 279 좌표 × 1.5). */
export const ACTION_MENU_ROWS: readonly { key: 'attack' | 'tactic' | 'item' | 'wait' | 'cancel'; label: string; y: number; icon: number | null }[] = [
  { key: 'attack', label: '공격', y: 2, icon: 0 },
  { key: 'tactic', label: '책략', y: 23, icon: 1 },
  { key: 'item', label: '도구', y: 44, icon: 2 },
  { key: 'wait', label: '대기', y: 69, icon: 3 },
  { key: 'cancel', label: '취소', y: 95, icon: null },
];
export const ACTION_MENU_W = 83;
export const ACTION_MENU_H = 116;
export const ACTION_ROW_H = 21;

export interface MenuArt {
  stone: Texture | null;
  marble: Texture | null;
  cmdIcon(index: number, disabled: boolean): Texture | null;
  /** MP 막대 무늬(책략 창). */
  barTile?(kind: 'spent' | 'left'): Texture | null;
}

function stoneBase(stone: Texture | null, w: number, h: number): Container {
  const base = new Container();
  patternFill(base, 0, 0, w, h, stone);
  const g = new Graphics();
  g.moveTo(0, h - 1).lineTo(0, 0).lineTo(w - 1, 0).stroke({ color: C.light, width: 1, alignment: 0 });
  g.moveTo(w - 1, 0).lineTo(w - 1, h - 1).lineTo(0, h - 1).stroke({ color: C.dark, width: 1, alignment: 0 });
  g.moveTo(w - 2, 1).lineTo(w - 2, h - 2).lineTo(1, h - 2).stroke({ color: C.shadow, width: 1, alignment: 0 });
  base.addChild(g);
  return base;
}

function stoneButton(art: MenuArt, w: number, h: number, text: string, enabled: boolean, icon: number | null): MenuChild {
  const c: MenuChild = new Container();
  c.addChild(stoneBase(art.stone, w, h));
  // label 은 늘 children[1] (debugBattleMenuButtons 가 읽는다).
  c.addChild(label(text, 0, Math.round((h - 13) / 2), { align: 'center', w, color: enabled ? C.text : 0x9a9a9a }));
  if (icon !== null) {
    const tex = art.cmdIcon(icon, !enabled);
    if (tex) {
      const l = new Sprite(tex);
      l.position.set(4, Math.round((h - 16) / 2));
      const r = new Sprite(tex);
      r.position.set(w - 20, Math.round((h - 16) / 2));
      c.addChild(l, r);
    }
  }
  c.menuW = w;
  c.menuH = h;
  c.labelText = text;
  return c;
}

/** 행동 메뉴(279) 단추 5개. handlers[key] 가 null 이면 못 고르는 줄. */
export function buildActionMenu(art: MenuArt, handlers: Record<'attack' | 'tactic' | 'item' | 'wait' | 'cancel', (() => void) | null>): MenuChild[] {
  return ACTION_MENU_ROWS.map((row) => {
    const h = handlers[row.key];
    const b = stoneButton(art, ACTION_MENU_W, ACTION_ROW_H, row.label, h !== null, row.icon);
    b.position.set(0, row.y);
    if (h) b.onClick = h;
    return b;
  });
}

/** MP 막대의 안쪽 너비(`0x463742`~`0x4637ff`, 정수 나눗셈): now = 지금 MP, left = 쓴 뒤 남을 MP. */
export function mpBarWidths(mp: number, maxMp: number, cost: number, w: number): { now: number; left: number } {
  if (maxMp <= 0 || mp <= 0) return { now: 0, left: 0 };
  const now = Math.trunc((w * Math.min(mp, maxMp)) / maxMp);
  return { now, left: Math.trunc((now * Math.max(0, mp - cost)) / mp) };
}

export interface TableRow {
  cells: string[];
  icon?: Texture | null;
  onClick: (() => void) | null;
  /** 이 줄에 마우스를 올린 동안 위쪽 MP 막대에 미리 뺄 양(고를 수 있는 줄만, `0x46835c`). */
  previewCost?: number;
  /** 못 고르는 줄에서 열마다 다른 글자색(없으면 회색). */
  disabledColors?: Readonly<Record<number, number>>;
}

export interface TableColumn {
  title: string;
  width: number;
  align?: 'left' | 'right' | 'center';
}

/**
 * 책략·도구 목록 창(282/242 근사): 무늬 바탕 + (머리 줄) + 리스트 뷰 + 취소. 첫 자식은 바탕(클릭 없음), 나머지 줄·취소는 onClick.
 * header 가 있으면 맨 위에 「이름 MP [막대 n/m]」. onColumn 이 있으면 머리 줄을 눌러 정렬한다(town/listSort.ts).
 */
export function buildTableWindow(
  art: MenuArt,
  w: number,
  columns: TableColumn[],
  rows: TableRow[],
  onCancel: () => void,
  header: { name: string; mp: number; maxMp: number } | null,
  onColumn?: (column: number) => void,
): { children: MenuChild[]; w: number; h: number } {
  const ROW = 17;
  const top = header ? 20 : 3;
  const listH = 17 + Math.max(4, rows.length) * ROW + 4;
  const h = top + listH + 4 + 21 + 4;
  const bg: MenuChild = new Container();
  bg.addChild(raised(new Graphics(), 0, 0, w, h));
  // raised() 가 바탕을 단색으로 칠하므로 테두리 안쪽에 무늬를 다시 깐다.
  patternFill(bg, 2, 2, w - 4, h - 4, art.marble);
  let showCost: (cost: number) => void = () => undefined;
  if (header) {
    bg.addChild(label(header.name, 6, 4));
    bg.addChild(label('MP', w - 112, 4));
    const bx = w - 92;
    bg.addChild(sunken(new Graphics(), bx, 4, 86, 13, 0x404040));
    const fill = new Container();
    const clip = new Graphics();
    bg.addChild(fill);
    // 막대(`0x46342f` 종류 9): 지금 MP 만큼 빨간 무늬를 깔고 그 위에 「지금 − 올린 줄의 소비 MP」 만큼 노란 무늬를 덮는다. 글자는 지금/최대 그대로.
    showCost = (cost) => {
      for (const c of fill.removeChildren()) c.destroy({ children: true });
      const bar = mpBarWidths(header.mp, header.maxMp, cost, 84);
      const put = (x: number, bw: number, kind: 'spent' | 'left'): void => {
        const t = art.barTile?.(kind);
        if (t) patternFill(fill, x, 5, bw, 11, t);
        else fill.addChild(new Graphics().rect(x, 5, bw, 11).fill(kind === 'left' ? 0xe0d020 : 0xc03020));
      };
      if (bar.now > bar.left) put(bx + 1, bar.now, 'spent');
      if (bar.left > 0) put(bx + 1, bar.left, 'left');
      clip.clear().rect(bx + 1, 4, bar.left, 13).fill(0xffffff);
    };
    // 글자는 남는 막대 위에서 파랑, 그 밖에서 노랑(`0x4635d0` 0x02ff0000·`0x4635e1` 0x0200ffff 를 영역별로 잘라 찍는다).
    const text = `${String(header.mp).padStart(3, ' ')}/${String(header.maxMp).padStart(3, ' ')}`;
    const mpText = (color: number): Text => label(text, bx, 4, { align: 'center', w: 86, size: 11, color });
    const onFill = mpText(0x0000ff);
    onFill.mask = clip;
    bg.addChild(mpText(0xffff00), clip, onFill);
    showCost(0);
  }
  const lx = 3;
  const lw = w - 6;
  const frame = new Graphics();
  sunken(frame, lx, top, lw, listH);
  frame.rect(lx + 1, top + 1, lw - 2, listH - 2).stroke({ color: C.dark, width: 1, alignment: 0 });
  bg.addChild(frame);
  const out: MenuChild[] = [bg];
  let cx = lx + 2;
  for (const [ci, col] of columns.entries()) {
    bg.addChild(raised(new Graphics(), cx, top + 2, col.width, 17));
    bg.addChild(label(col.title, cx + 3, top + 4, { align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left', w: col.width - 6 }));
    if (onColumn) {
      const head: MenuChild = new Container();
      head.position.set(cx, top + 2);
      head.menuW = col.width;
      head.menuH = 17;
      head.labelText = `[${col.title}]`;
      head.onClick = () => onColumn(ci);
      out.push(head);
    }
    cx += col.width;
  }
  if (cx < lx + lw - 2) bg.addChild(raised(new Graphics(), cx, top + 2, lx + lw - 2 - cx, 17));
  rows.forEach((r, i) => {
    const row: MenuChild = new Container();
    row.position.set(lx + 2, top + 2 + 17 + i * ROW);
    const enabled = r.onClick !== null;
    // label 이 children[1] 이 되게 바탕 Graphics 를 먼저.
    row.addChild(new Graphics().rect(0, 0, lw - 4, ROW).fill({ color: 0xffffff, alpha: 0.001 }));
    const mark = new Graphics().rect(0, 0, lw - 4, ROW).fill(enabled ? ROW_HOVER.fill : ROW_HOVER.disabledFill);
    mark.visible = false;
    row.addChild(mark);
    const texts: { t: Text; color: number }[] = [];
    let x = 0;
    columns.forEach((col, k) => {
      const color = enabled ? C.text : (r.disabledColors?.[k] ?? 0x8a8a8a);
      const t = label(r.cells[k] ?? '', x + (k === 0 && r.icon ? 18 : 3), 2, { align: col.align ?? 'left', w: col.width - 6, color });
      texts.push({ t, color });
      if (col.align === 'right') t.position.x = x + col.width - 3;
      row.addChild(t);
      x += col.width;
    });
    if (r.icon) {
      const s = new Sprite(r.icon);
      s.position.set(1, 0);
      s.width = 16;
      s.height = 16;
      row.addChild(s);
    }
    row.menuW = lw - 4;
    row.menuH = ROW;
    row.labelText = r.cells[0] ?? '';
    if (r.onClick) row.onClick = r.onClick;
    const cost = r.onClick ? (r.previewCost ?? 0) : 0;
    row.onHover = (on) => {
      mark.visible = on;
      for (const { t, color } of texts) t.style.fill = on ? (enabled ? ROW_HOVER.text : ROW_HOVER.disabledText) : color;
      if (header) showCost(on ? cost : 0);
    };
    out.push(row);
  });
  // 취소는 Win32 누름 단추 모양.
  const cancel: MenuChild = new Container();
  cancel.addChild(raised(new Graphics(), 0, 0, 75, 21));
  cancel.addChild(label('취소', 0, 4, { align: 'center', w: 75 }));
  cancel.menuW = 75;
  cancel.menuH = 21;
  cancel.labelText = '취소';
  cancel.position.set(w - 75 - 4, h - 21 - 4);
  cancel.onClick = onCancel;
  out.push(cancel);
  return { children: out, w, h };
}
