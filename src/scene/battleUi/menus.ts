// 전투 행동 메뉴(대화상자 279)·책략 목록(282)·도구 목록(242) 그리기(D25/D26). 클릭은 PixiRenderer 의 battleHits 가
// 자식 컨테이너의 onClick/menuW/menuH 를 읽어 처리한다(기존 행동 메뉴와 같은 방식).
// 근거 [확인]:
//  - 279: 55×77 DLU, 단추 공격(0,1)·책략(0,15)·도구(0,29)·대기(0,46)·취소(0,63), 각 55×14 DLU(1 DLU = 1.5 px). 영상 595s·752s:
//    회색 돌 무늬 단추, 줄마다 양쪽에 CMDICON.DLL 아이콘(칼·부채·콩·신발), 못 고르는 줄은 연한 글씨, 맨 아래 「취소」(아이콘 없음).
//  - 282: 131×191 DLU, 위에 이름(1002)·「MP」(1485)·MP 막대(1380), 리스트 뷰(1313) 열 「책략명/효과/MP」, 「취소」(80,176,50,14).
//    영상 753.5s: 「조조 MP [33/33]」, 「선풍 | 공격 (바람) | 6」. 실제 창 높이는 줄 수에 맞춰 줄어든다(영상 창이 191 DLU 보다 낮다) [추정].
//  - 효과 글자: 효과 이름 표(0x93d1c~ 문자열 열, 효능 59개 뒤) 59+효과 종류(0~27) [확인: 문자열 덤프 — 「공격 (불)」…「이동 상승」 28개].
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import { C, label, patternFill, raised, sunken } from '../town/winKit.js';

export const TACTIC_EFFECT_NAMES = [
  '공격 (불)', '공격 (물)', '공격 (땅)', '공격 (바람)', '공격', 'HP흡수', 'MP흡수', '능력 하강', '방어 하강', '민첩 하강', '사기 하강',
  '능력 상승', '방어 상승', '민첩 상승', '사기 상승', '혼란', '독', '부동', '금책', 'HP회복', 'MP회복', '상태 회복', '재행동', '날씨 변화',
  '수수께끼', '사신', '전상승', '이동 상승',
] as const;

export function tacticEffectName(effectType: number): string {
  return TACTIC_EFFECT_NAMES[effectType] ?? '';
}

export type MenuChild = Container & { onClick?: () => void; menuW?: number; menuH?: number; labelText?: string };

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

export interface TableRow {
  cells: string[];
  icon?: Texture | null;
  onClick: (() => void) | null;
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
 * header 가 있으면 맨 위에 「이름 MP [막대 n/m]」.
 */
export function buildTableWindow(
  art: MenuArt,
  w: number,
  columns: TableColumn[],
  rows: TableRow[],
  onCancel: () => void,
  header: { name: string; mp: number; maxMp: number } | null,
): { children: MenuChild[]; w: number; h: number } {
  const ROW = 17;
  const top = header ? 20 : 3;
  const listH = 17 + Math.max(4, rows.length) * ROW + 4;
  const h = top + listH + 4 + 21 + 4;
  const bg: MenuChild = new Container();
  bg.addChild(raised(new Graphics(), 0, 0, w, h));
  // raised() 가 바탕을 단색으로 칠하므로 테두리 안쪽에 무늬를 다시 깐다.
  patternFill(bg, 2, 2, w - 4, h - 4, art.marble);
  if (header) {
    bg.addChild(label(header.name, 6, 4));
    bg.addChild(label('MP', w - 112, 4));
    const bx = w - 92;
    const g = new Graphics();
    sunken(g, bx, 4, 86, 13, 0x404040);
    const ratio = header.maxMp > 0 ? Math.max(0, Math.min(1, header.mp / header.maxMp)) : 0;
    if (ratio > 0) g.rect(bx + 1, 5, Math.round(84 * ratio), 11).fill(0xe0d020);
    bg.addChild(g, label(`${String(header.mp).padStart(3, ' ')}/${String(header.maxMp).padStart(3, ' ')}`, bx, 4, { align: 'center', w: 86, size: 11 }));
  }
  const lx = 3;
  const lw = w - 6;
  const frame = new Graphics();
  sunken(frame, lx, top, lw, listH);
  frame.rect(lx + 1, top + 1, lw - 2, listH - 2).stroke({ color: C.dark, width: 1, alignment: 0 });
  bg.addChild(frame);
  let cx = lx + 2;
  for (const col of columns) {
    bg.addChild(raised(new Graphics(), cx, top + 2, col.width, 17));
    bg.addChild(label(col.title, cx + 3, top + 4, { align: col.align === 'right' ? 'right' : col.align === 'center' ? 'center' : 'left', w: col.width - 6 }));
    cx += col.width;
  }
  if (cx < lx + lw - 2) bg.addChild(raised(new Graphics(), cx, top + 2, lx + lw - 2 - cx, 17));
  const out: MenuChild[] = [bg];
  rows.forEach((r, i) => {
    const row: MenuChild = new Container();
    row.position.set(lx + 2, top + 2 + 17 + i * ROW);
    const enabled = r.onClick !== null;
    // label 이 children[1] 이 되게 바탕 Graphics 를 먼저.
    row.addChild(new Graphics().rect(0, 0, lw - 4, ROW).fill({ color: 0xffffff, alpha: 0.001 }));
    let x = 0;
    columns.forEach((col, k) => {
      const t = label(r.cells[k] ?? '', x + (k === 0 && r.icon ? 18 : 3), 2, { align: col.align ?? 'left', w: col.width - 6, color: enabled ? C.text : (r.disabledColors?.[k] ?? 0x8a8a8a) });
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
