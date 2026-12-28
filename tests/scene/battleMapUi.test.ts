// 전투 맵 UI(S_01 영상 대조 D-B3·D-B6·D-B8·D-B9) 순수 로직.
import { describe, expect, it } from 'vitest';
import { RANGE_COLOR, checkerRgba, rangeColorIndex } from '../../src/scene/battleUi/rangeTint.js';
import { TERRAIN_POPUP_H, TERRAIN_POPUP_W, terrainPopupContent, terrainPopupPosition } from '../../src/scene/battleUi/terrainPopup.js';
import { MSG_OCCUPIED, MSG_OUT_OF_RANGE, moveClickOutcome, reachedCells, rejectStripAnchor, unitRefuseMessage } from '../../src/scene/battleUi/moveClick.js';
import { BATTLE_ITEM_COLUMNS, BATTLE_ITEM_WIN_W, battleItemRows } from '../../src/scene/battleUi/itemList.js';
import { popupCell } from '../../src/scene/battleUi/unitPopup.js';
import type { Item } from '../../src/data/master.js';

const view = { x: 0, y: 56, w: 624, h: 384 };

describe('rangeTint (0x453d9d 체크 무늬)', () => {
  it('(x%2 == y%2) 점만 색, 나머지 투명', () => {
    const px = checkerRgba([0, 0, 195], 4);
    const alpha = (x: number, y: number): number => px[(y * 4 + x) * 4 + 3]!;
    expect([alpha(0, 0), alpha(1, 0), alpha(0, 1), alpha(1, 1)]).toEqual([255, 0, 0, 255]);
    expect(Array.from(px.subarray(0, 3))).toEqual([0, 0, 195]);
  });
  it('색 번호: 조작 부대 이동 0x3c, AI·다른 부대 0x5a, 공격·책략 0x28', () => {
    expect(rangeColorIndex('move')).toBe(0x3c);
    expect(rangeColorIndex('aiMove')).toBe(0x5a);
    expect(rangeColorIndex('attack')).toBe(RANGE_COLOR.attack);
    expect(rangeColorIndex('tactic')).toBe(0x28);
  });
});

describe('terrainPopup (지형 창 0x45774d)', () => {
  it('평지: 불·바람만 쓸 수 있고 물·땅은 회색(영상 S_01 154s)', () => {
    const c = terrainPopupContent(0);
    expect(c.name).toBe('평지');
    expect(c.icons.map((i) => [i.element, i.allowed])).toEqual([
      ['fire', true],
      ['water', false],
      ['earth', false],
      ['wind', true],
    ]);
    expect(c.icons.map((i) => i.markOff)).toEqual([0x1a2c0, 0x1a3c0, 0x1a4c0, 0x1a5c0]);
    expect(c.icons.map((i) => [i.x, i.y])).toEqual([
      [0x10, 0x44],
      [0x30, 0x44],
      [0x50, 0x44],
      [0x70, 0x44],
    ]);
  });
  it('산지(4): 땅·바람 가능, 여울(9): 물·바람 가능', () => {
    expect(terrainPopupContent(4).icons.filter((i) => i.allowed).map((i) => i.element)).toEqual(['earth', 'wind']);
    expect(terrainPopupContent(9).icons.filter((i) => i.allowed).map((i) => i.element)).toEqual(['water', 'wind']);
  });
  it('자리(0x45788e~0x457901): 6째 칸부터 왼쪽 3칸, 6째 줄부터 한 칸 위', () => {
    const at = (cx: number, cy: number) => terrainPopupPosition({ x: cx * 48, y: 56 + cy * 48 }, view);
    expect(at(5, 5)).toEqual({ x: 6 * 48, y: 56 + 5 * 48 });
    expect(at(6, 6)).toEqual({ x: 3 * 48, y: 56 + 5 * 48 });
    expect([TERRAIN_POPUP_W, TERRAIN_POPUP_H]).toEqual([144, 96]);
  });
  it('둘째 줄: 18~22 회복있음, 0x457c1a 표의 지형 이동 불가', () => {
    const note = (t: number): string => terrainPopupContent(t).note;
    expect([18, 19, 20, 21, 22].map(note)).toEqual(Array(5).fill('회복있음'));
    expect([5, 6, 11, 12, 14, 15, 17, 25, 29].map(note)).toEqual(Array(9).fill('이동 불가'));
    expect([0, 4, 7, 10, 13, 16, 23, 24].map(note)).toEqual(Array(8).fill(''));
  });
});

describe('유닛 팝업 자리(`0x451c2b`)', () => {
  it('6칸 앞이면 오른쪽, 아니면 왼쪽에 딱 붙고 4줄 앞이면 위 끝, 아니면 아래 끝을 맞춘다', () => {
    expect(popupCell({ x: 4, y: 3 }, 2, null)).toEqual({ x: 5, y: 3 });
    expect(popupCell({ x: 5, y: 4 }, 2, null)).toEqual({ x: 6, y: 3 });
    expect(popupCell({ x: 6, y: 6 }, 2, null)).toEqual({ x: 2, y: 5 });
    expect(popupCell({ x: 12, y: 7 }, 3, null)).toEqual({ x: 8, y: 5 });
  });
  it('맞은편 유닛을 덮으면 반대쪽으로, 자리가 없으면 한 칸씩 내리거나 올린다', () => {
    expect(popupCell({ x: 7, y: 5 }, 2, { x: 6, y: 5 })).toEqual({ x: 8, y: 4 }); // 13 − 7 > 4
    expect(popupCell({ x: 5, y: 5 }, 2, { x: 6, y: 5 })).toEqual({ x: 1, y: 4 }); // 5 ≥ 4
    expect(popupCell({ x: 2, y: 2 }, 2, { x: 3, y: 2 })).toEqual({ x: 3, y: 3 });
    expect(popupCell({ x: 10, y: 5 }, 2, { x: 9, y: 5 })).toEqual({ x: 6, y: 3 });
    expect(popupCell({ x: 7, y: 5 }, 2, { x: 7, y: 6 })).toEqual({ x: 3, y: 4 }); // 덮지 않으면 그대로
  });
});

describe('조작할 수 없는 유닛(0x43f677~0x43f6ee)', () => {
  const u = (o: object) => ({ slot: 0, aiMode: 7, ailments: 0, actionDone: false, ...o });
  it('적 → 사람 조작 아님 → 혼란 → 행동 끝 순서로 한 가지만 알린다', () => {
    expect(unitRefuseMessage(u({ slot: 40, aiMode: 1, ailments: 8 }))).toBe('적군 부대입니다.');
    expect(unitRefuseMessage(u({ aiMode: 1, ailments: 8 }))).toBe('우군 부대입니다.');
    expect(unitRefuseMessage(u({ ailments: 8, actionDone: true }))).toBe('혼란 상태입니다.');
    expect(unitRefuseMessage(u({ actionDone: true }))).toBe('행동이 이미 끝났습니다.');
    expect(unitRefuseMessage(u({ ailments: 2 | 4 }))).toBeNull(); // 부동·금책은 고를 수 있다
  });
});

describe('moveClick (0x43f886)', () => {
  // 3×1 격자: 출발 (0,0), (1,0) 도달·같은 편 유닛, (2,0) 도달 못 함.
  const range = {
    dist: Uint16Array.from([0, 1, 0xffff]),
    canStop: (x: number, y: number) => y === 0 && x === 0,
  };
  it('제자리 = stay', () => {
    expect(moveClickOutcome(range, 3, { x: 0, y: 0 }, { x: 0, y: 0 }, true)).toEqual({ kind: 'stay' });
  });
  it('도달했지만 유닛이 있으면 「다른 부대가 있으므로…」', () => {
    expect(moveClickOutcome(range, 3, { x: 0, y: 0 }, { x: 1, y: 0 }, true)).toEqual({ kind: 'reject', message: MSG_OCCUPIED });
  });
  it('범위 밖은 유닛이 있어도 「이동 범위가 아닙니다.」 — 선택을 풀지 않는다', () => {
    expect(moveClickOutcome(range, 3, { x: 0, y: 0 }, { x: 2, y: 0 }, false)).toEqual({ kind: 'reject', message: MSG_OUT_OF_RANGE });
    expect(moveClickOutcome(range, 3, { x: 0, y: 0 }, { x: 2, y: 0 }, true)).toEqual({ kind: 'reject', message: MSG_OUT_OF_RANGE });
    expect(MSG_OUT_OF_RANGE).toBe('이동 범위가 아닙니다.');
  });
  it('멈출 수 있는 칸 = move', () => {
    const r2 = { dist: Uint16Array.from([0, 1]), canStop: () => true };
    expect(moveClickOutcome(r2, 2, { x: 0, y: 0 }, { x: 1, y: 0 }, false)).toEqual({ kind: 'move' });
  });
  it('칠할 칸 = 도달한 칸 전부, 띠 자리 = 칸 가운데·칸 위 + 40', () => {
    expect(reachedCells(range, 3)).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
    ]);
    expect(rejectStripAnchor({ x: 192, y: 104 })).toEqual({ x: 216, y: 144 });
  });
});

describe('도구 목록(영상 S_01 377s)', () => {
  it('「이름/효능/재고」 3칸, 창 폭 270', () => {
    expect(BATTLE_ITEM_COLUMNS.map((c) => c.title)).toEqual(['이름', '효능', '재고']);
    expect(BATTLE_ITEM_WIN_W).toBe(270);
    const bean = { name: '회복의 콩', type: 63, specialEffectCode: 255, price: 0, icon: 87, power: 0, specialEffectValue: 0, powerGrowth: 0, uniqueFlag: 0 } as unknown as Item;
    const items: Item[] = [];
    items[87] = bean;
    const rows = battleItemRows([{ itemId: 87, count: 7 }], items, [null], () => () => {});
    expect(rows[0]!.cells).toEqual(['회복의 콩', 'HP회복', '7']);
  });
});
