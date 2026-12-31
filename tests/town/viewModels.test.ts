// 마을 대화상자 뷰 모델(순수): 출진 후보(sortieModel)·구입/매각/장비 목록 줄(shopModel)·장수 정보(personSheet).
// 실제 DATA.E5 와 R_01 의 SORTIE_DLG 인자(46=1, 최대 7, 강제 [1,0,0,0,0], 제외 전부 0xFFFF)로 확인한다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { grantItem } from '../../src/town/inventory.js';
import { personSheet, previewItem, previewSheet } from '../../src/town/personSheet.js';
import { COLUMNS, LIST_COLUMNS, buyRows, equipBagRows, equippedCount, sellRows } from '../../src/town/shopModel.js';
import { SORTIE_CELL_HIT, SORTIE_SLOT_HIT, buildSortieRoster, initialSortieSelection, sortieCellAt, sortieCellPos, sortieCountText, sortieSlotAt, sortieSlotPos, toggleSortie } from '../../src/town/sortieModel.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

function r01State(): GameState {
  const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
  const m = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const s = new GameState();
  s.loadPersons(m.persons);
  s.loadItems(m.items);
  s.loadShops(m.shops);
  s.loadBattleData(m.classes, m.moveTable, null);
  s.scenarioN = 2; // R_01
  s.sortieMaxCount = 7;
  s.sortieForced = [1, 0, 0, 0, 0];
  s.sortieExcluded = [0xffff, 0xffff, 0xffff, 0xffff, 0xffff];
  for (const id of [1, 2, 3, 6]) s.partyMembers.add(id); // 하후돈·하후연·조인·조홍 등(번호만 의미 있음)
  return s;
}

describe('출진 후보·선택 규칙(0x41aac4)', () => {
  it('조조가 제외 명단에 없으면 강제 맨 앞, 강제 tag56 의 0 은 빈칸, 나머지 동료는 번호 순', () => {
    const s = new GameState();
    s.sortieMaxCount = 7;
    s.sortieForced = [1, 0, 0, 0, 0];
    s.sortieExcluded = [0xffff, 0xffff, 0xffff, 0xffff, 0xffff];
    for (const id of [6, 1, 3]) s.partyMembers.add(id);
    const r = buildSortieRoster(s);
    expect(r.candidates).toEqual([0, 1, 3, 6]);
    expect(r.forcedCount).toBe(2);
    expect(r.max).toBe(7);
    expect(r.skipDialog).toBe(false);
    expect(initialSortieSelection(r)).toEqual([0, 1]);
  });

  it('제외 명단(tag57)의 장수는 후보에 아예 없고, 0 이 들어 있으면 조조도 빠진다(R_31 실제 인자)', () => {
    const s = new GameState();
    s.sortieMaxCount = 13;
    s.sortieForced = [12, 13, 23, 15, 0];
    s.sortieExcluded = [2, 10, 11, 0xffff, 0xffff];
    for (const id of [12, 13, 23, 15, 2, 10, 11, 99]) s.partyMembers.add(id);
    const r = buildSortieRoster(s);
    expect(r.candidates).toEqual([0, 12, 13, 23, 15, 99]);
    expect(r.forcedCount).toBe(5);
    s.sortieExcluded = [0, 0xffff, 0xffff, 0xffff, 0xffff];
    expect(buildSortieRoster(s).candidates[0]).toBe(12);
  });

  it('최대 수 = 강제 수면 대화상자를 건너뛴다(최대 < 강제면 강제 수로 올림)', () => {
    const s = new GameState();
    s.sortieMaxCount = 1;
    s.sortieForced = [5, 0xffff, 0xffff, 0xffff, 0xffff];
    s.sortieExcluded = [0xffff, 0xffff, 0xffff, 0xffff, 0xffff];
    s.partyMembers.add(5);
    const r = buildSortieRoster(s);
    expect(r.max).toBe(2);
    expect(r.skipDialog).toBe(true);
  });

  it('선택 토글: 강제는 해제 불가, 최대 수 상한', () => {
    const s = new GameState();
    s.sortieMaxCount = 3;
    s.sortieForced = [0xffff, 0xffff, 0xffff, 0xffff, 0xffff];
    s.sortieExcluded = [0xffff, 0xffff, 0xffff, 0xffff, 0xffff];
    for (const id of [1, 2, 3, 4]) s.partyMembers.add(id);
    const r = buildSortieRoster(s);
    let sel = initialSortieSelection(r);
    expect(sel).toEqual([0]);
    sel = toggleSortie(r, sel, 0);
    expect(sel).toEqual([0]); // 조조(강제) 해제 불가
    sel = toggleSortie(r, toggleSortie(r, sel, 1), 2);
    expect(sel).toEqual([0, 1, 2]);
    expect(toggleSortie(r, sel, 3)).toEqual([0, 1, 2]); // 최대 3
    expect(toggleSortie(r, sel, 1)).toEqual([0, 2]);
    expect(sortieCountText(3, 7)).toBe('출진장수  -  3/ 7');
  });

  it('칸 위치: 격자 7열 56×72 + 여백 8, 선택 패널 8열 50×64 + 1', () => {
    expect(sortieCellPos(0)).toEqual({ x: 8, y: 8 });
    expect(sortieCellPos(8)).toEqual({ x: 64, y: 80 });
    expect(sortieSlotPos(9)).toEqual({ x: 51, y: 65 });
  });

  it('출진 창 판정 칸은 틈도 겹침도 없다: 격자 (8,8)~(400,296), 아래 패널 (0,0)~(400,128)', () => {
    const cover = (n: number, pos: (i: number) => { x: number; y: number }, r: { x: number; y: number; w: number; h: number }, w: number, h: number): Int16Array => {
      const at = new Int16Array(w * h).fill(-1);
      for (let i = 0; i < n; i++) {
        const p = pos(i);
        for (let y = p.y + r.y; y < p.y + r.y + r.h; y++)
          for (let x = p.x + r.x; x < p.x + r.x + r.w; x++) {
            expect(x >= 0 && x < w && y >= 0 && y < h && at[y * w + x] === -1).toBe(true);
            at[y * w + x] = i;
          }
      }
      return at;
    };
    const grid = cover(28, sortieCellPos, SORTIE_CELL_HIT, 400, 296);
    grid.forEach((i, k) => i === sortieCellAt(k % 400, Math.floor(k / 400)) || expect.fail(`격자 ${k % 400},${Math.floor(k / 400)}`));
    expect([sortieCellAt(7, 8), sortieCellAt(8, 7), sortieCellAt(8, 8), sortieCellAt(63, 79), sortieCellAt(64, 80), sortieCellAt(399, 295), sortieCellAt(400, 295), sortieCellAt(399, 296)]).toEqual([-1, -1, 0, 0, 8, 27, -1, -1]);
    expect([sortieSlotAt(49, 63), sortieSlotAt(50, 0), sortieSlotAt(0, 64), sortieSlotAt(399, 127), sortieSlotAt(400, 0), sortieSlotAt(0, 128), sortieSlotAt(-1, 0)]).toEqual([0, 1, 8, 15, -1, -1, -1]);
    const lower = cover(16, sortieSlotPos, SORTIE_SLOT_HIT, 400, 128);
    lower.forEach((i, k) => i === Math.floor(k / 400 / 64) * 8 + Math.floor((k % 400) / 50) || expect.fail(`아래 ${k}`));
  });
});

describe.skipIf(!hasDataDir)('구입/매각/장비 목록 줄·장수 정보(실제 DATA.E5, R_01)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('구입 무기상 열: 이름·속성·장비·효과·재고·총수·가격, 열 너비는 표본 문자열 폭 + 여백', () => {
    expect(LIST_COLUMNS.buyWeapons.map((k) => COLUMNS[k].title)).toEqual(['이름', '속성', '장비', '효과', '재고', '총수', '가격']);
    expect(COLUMNS.name.width).toBe(101);
    expect(COLUMNS.efficacy.width).toBe(120);
  });

  it('R_01 구입 목록(조조 기준): 단검 ○ · 단창 × · 반궁 × · 가죽갑옷 ○, 가격 500, 금 300 이면 회색', () => {
    const s = r01State();
    s.gold = 300;
    const rows = buyRows(s, 0, 0);
    expect(rows.map((r) => r.cells)).toEqual([
      ['단검', '검', '○', '+10', '0', String(equippedCount(s, 0)), '500'],
      ['단창', '창', '×', '+12', '0', String(equippedCount(s, 3)), '500'],
      ['반궁', '활', '×', `+${s.items[6]!.power}`, '0', String(equippedCount(s, 6)), '500'],
      ['가죽갑옷', '갑옷', '○', `+${s.items[38]!.power}`, '0', String(equippedCount(s, 38)), '500'],
    ]);
    expect(equippedCount(s, 0)).toBeGreaterThanOrEqual(1); // 조조가 단검을 끼고 있다 → 「총수」= 창고 0 + 장비 중
    expect(rows.every((r) => !r.enabled && r.priceShort)).toBe(true); // 금 300 < 500
    const tools = buyRows(s, 1, 0);
    expect(tools.map((r) => r.cells)).toEqual([['회복의 콩', 'HP회복', '+30', '0', '100']]);
    expect(tools[0]!.enabled).toBe(true);
  });

  it('매각 목록: 무기 사본마다 한 줄(Lv 별 매각가), 도구는 종류별 재고', () => {
    const s = r01State();
    grantItem(s, 1, 1, 3); // 대검 Lv3
    grantItem(s, 1, 1); // 대검 Lv1
    grantItem(s, 87, 4);
    const w = sellRows(s, 0);
    expect(w.map((r) => [r.cells[0], r.cells[2], r.cells[3], r.cells[5]])).toEqual([
      ['대검', '3', 'MAX', '1500'],
      ['대검', '1', '0', '750'],
    ]);
    const t = sellRows(s, 1);
    expect(t.map((r) => r.cells)).toEqual([['회복의 콩', 'HP회복', '+30', '4', '75']]);
  });

  it('장비 창고 일람: 이 장수가 못 쓰는 것은 ×', () => {
    const s = r01State();
    grantItem(s, 6, 1); // 반궁
    grantItem(s, 1, 1); // 대검
    const rows = equipBagRows(s, 0);
    expect(rows.map((r) => [r.cells[0], r.cells[5], r.enabled])).toEqual([
      ['대검', '○', true],
      ['반궁', '×', false],
    ]);
  });

  it('장수 정보: 조조 Lv·병과·자질·능력치, 장비 미리보기는 능력치 차이를 만든다', () => {
    const s = r01State();
    const sheet = personSheet(s, 0);
    expect(sheet.name).toBe('조조');
    expect(sheet.className).toBe('군웅');
    expect(sheet.level).toBe(s.persons[0]!.level);
    expect(sheet.might).toBe(s.persons[0]!.aptitudes[0] * 2); // 화면은 저장값 × 2(0x40743a 둘째 인자 1)
    expect(sheet.weapon?.itemId).toBe(0); // 단검
    expect(sheet.maxHp).toBeGreaterThan(0);
    const withSword = previewItem(s, sheet, 1, 1)!;
    expect(withSword.atk - sheet.atk).toBe(s.items[1]!.power - s.items[0]!.power);
    // 능력치를 다시 계산하지 않고 보정 차이만 더한다: 상한(400)에 걸려 있어도 그대로 오르내린다(`0x46aeab`).
    expect(previewItem(s, { ...sheet, atk: 400 }, 1, 1)!.atk).toBe(400 + withSword.atk - sheet.atk);
    expect(previewSheet(s, { ...sheet, atk: 400 }, 'weapon', null).atk).toBe(400 - s.items[0]!.power);
    expect(previewItem(s, sheet, s.items.findIndex((it) => it?.name === '반궁'), 1)).toBeNull(); // 군웅은 못 낀다
  });
});
