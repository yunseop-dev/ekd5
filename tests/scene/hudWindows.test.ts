// 메뉴 창 데이터(vid-hud D20)·장비 효과 줄(D36)·EXE 리소스(툴바 비트맵·CMDICON·대화상자 바탕) 실데이터 확인.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { load } from '../../src/data/ls12.js';
import { extractBitmapResource } from '../../src/data/peResources.js';
import { toolbarIconRgba } from '../../src/scene/hud/assets.js';
import { treasureCellText } from '../../src/scene/hud/windows.js';
import { heldItemIds, recordHeldTreasures } from '../../src/town/personSheet.js';
import { treasureIds } from '../../src/vm/systemRecord.js';
import { type ItemRow, LIST_COLUMNS, itemRowCompare, ownedEquipRows, ownedToolRows } from '../../src/town/shopModel.js';
import { stretchColumns } from '../../src/town/listSort.js';
import { battleGeneralRows, compareGenerals, generalCells, generalColors, partyGeneralRows, sortGenerals } from '../../src/town/generalList.js';
import { setup } from '../battle/resultSetup.js';
import { tabEffectLine } from '../../src/scene/battleUi/generalInfo.js';
import { staticLine } from '../../src/scene/town/winKit.js';
import { equipEffectLines } from '../../src/scene/town/personPanel.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const read = (n: string): Uint8Array => new Uint8Array(readFileSync(`${DATA_DIR}/${n}`));

describe.skipIf(!hasDataDir)('메뉴 창 데이터(실데이터 DATA.E5)', () => {
  const master = hasDataDir ? parseMaster(read('DATA.E5')) : null;
  const state = (): GameState => {
    const s = new GameState();
    s.loadPersons(master!.persons);
    s.loadItems(master!.items);
    return s;
  };

  it('보물 = 고유 아이템 50개, 의천검이 3번째(영상 725s 「No. 3: 의천검」)', () => {
    const ids = treasureIds(master!.items);
    expect(ids).toHaveLength(50);
    expect(master!.items[ids[2]!]!.name).toBe('의천검');
    const t = treasureCellText(3, master!.items[ids[2]!], true);
    expect(t).toEqual({ title: 'No. 3: 의천검', sub: '공격 방어 보조 +15%' });
    expect(staticLine(t.sub, 108)).toBe('공격 방어 보조'); // 칸 72 DLU 에서는 값이 다음 줄로 밀려 안 보인다
    expect(treasureCellText(9, master!.items[24]!, true).sub).toBe('순발력 보조 +10');
    expect(treasureCellText(1, master!.items[ids[0]!], false)).toEqual({ title: 'No. 1: 미발견', sub: '' });
  });

  it('불러온 게임이 가진 보물을 공용 기록에 채운다(파티 장비 + 창고, 고유 아이템만)', () => {
    const s = state();
    s.personEquip.set(0, { weaponId: 23, weaponLevel: 1, armorId: 38, armorLevel: 1, accessoryId: -1 });
    s.itemBag.set(76, 1);
    const f = heldItemIds(s);
    expect(f.has(23)).toBe(true);
    expect(f.has(76)).toBe(true);
    recordHeldTreasures(s);
    s.itemBag.clear(); // 팔거나 써도 기록은 남는다
    expect([23, 38, 76].map((id) => s.record.hasTreasure(id))).toEqual([23, 38, 76].map((id) => master!.items[id]!.uniqueFlag === 1));
    expect(s.record.hasTreasure(23)).toBe(true);
  });

  it('소유 아이템 일람 무기 줄: 「의천검 조조 검 +16 1 0 있음」(영상 705s)', () => {
    const s = state();
    s.personEquip.set(0, { weaponId: 23, weaponLevel: 1, armorId: 38, armorLevel: 1, accessoryId: -1 });
    const rows = ownedEquipRows(s);
    expect(rows[0]!.cells).toEqual(['의천검', '조조', '검', '+16', '1', '0', '있음']);
    expect(rows[1]!.cells).toEqual(['가죽갑옷', '조조', '갑옷', '+10', '1', '0', '없음']);
  });

  it('소유 아이템 일람 처음 순서(`0x469efa`): 창고를 아이템 번호 순으로, 그 뒤에 장수 번호 순 무기들 → 방어구들 → 보조구들', () => {
    const s = state();
    s.partyMembers.add(5).add(2);
    const equip = (weaponId: number, armorId: number, accessoryId: number) => ({ weaponId, weaponLevel: 1, armorId, armorLevel: 1, accessoryId });
    s.personEquip.set(0, equip(23, 38, -1));
    s.personEquip.set(5, equip(1, 39, 76));
    s.personEquip.set(2, equip(4, 40, -1));
    s.itemBag.set(77, 1);
    s.itemBag.set(3, 1);
    s.itemBag.set(87, 9);
    const rows = ownedEquipRows(s);
    expect(rows.map((r) => [r.itemId, r.owner])).toEqual([
      [3, -1],
      [77, -1],
      [23, 0],
      [4, 2],
      [1, 5],
      [38, 0],
      [40, 2],
      [39, 5],
      [76, 5],
    ]);
    expect(rows[0]!.cells[1]).toBe('창고');
  });

  it('소유 아이템 일람 머리 정렬: 소유자는 창고부터 장수 번호 순, 특수효과는 있는 것부터', () => {
    const s = state();
    s.personEquip.set(0, { weaponId: 23, weaponLevel: 1, armorId: 38, armorLevel: 1, accessoryId: -1 });
    s.itemBag.set(3, 1);
    const cmp = itemRowCompare(s, LIST_COLUMNS.ownedWeapons);
    const sorted = (col: number): number[] => [...ownedEquipRows(s)].sort((a: ItemRow, b: ItemRow) => cmp(col, a, b)).map((r) => r.itemId);
    expect(sorted(1)).toEqual([3, 23, 38]);
    expect(sorted(6)).toEqual([23, 3, 38]);
    expect(sorted(0)).toEqual([3, 23, 38]);
  });

  it('장수 일람: 장수명·부대속성·Lv·Exp·HP·MP·능력 5종, 번호 순. 이름 말고는 큰 값부터', () => {
    const s = state();
    s.classes = master!.classes;
    s.partyMembers.add(5).add(2);
    const rows = partyGeneralRows(s);
    expect(rows.map((r) => r.id)).toEqual([0, 2, 5]);
    expect(generalCells(rows[0]!)).toHaveLength(11);
    const lv = sortGenerals(rows, 2).map((r) => r.level);
    expect(lv).toEqual([...lv].sort((a, b) => b - a));
    const base = rows[0]!;
    expect(compareGenerals(1, { ...base, classId: 0 }, { ...base, classId: 1 })).toBeGreaterThan(0);
    expect(generalColors({ ...base, classId: 3, level: 15 })[1]).toBe(0x800000);
    expect(generalColors({ ...base, classId: 3, level: 14 })[1]).toBeUndefined();
    expect(generalCells({ ...base, level: 50, exp: 0 })[3]).toBe('MAX');
  });

  it('전투 중 장수 일람: 맵 위 부대를 편별로, 지금 HP 와 능력 단계 색', () => {
    const { session, sou, foe } = setup();
    const s = state();
    foe.hp = 7;
    foe.ailments = 0x10;
    foe.buffs[0] = 2;
    foe.buffs[2] = 4;
    const [r] = battleGeneralRows(session, s, false);
    expect(r!.id).toBe(foe.personId);
    expect(generalCells(r!)[4]).toBe(`  7/${foe.maxHp}`);
    expect(generalColors(r!).slice(4, 9)).toEqual([0x800000, undefined, 0x800000, 0x0000ff, undefined]);
    expect(battleGeneralRows(session, s, true).map((x) => x.id)).toContain(sou.personId);
    s.personName = () => '보병12';
    expect(battleGeneralRows(session, s, false)[0]!.name).toBe('보병'); // 이름의 숫자는 지운다(`0x47c9b0` → `0x407b47`)
  });

  it('열 너비 맞추기(`0x4660a3`): 비례해서 나누고 나머지는 첫 열', () => {
    expect(stretchColumns([{ width: 101 }, { width: 48 }, { width: 24 }], 346).map((c) => c.width)).toEqual([202, 96, 48]);
    // 넓을 때도 줄인다(`0x466129`·`0x466151` 은 같을 때만 건너뜀) — 장수 정보 책략 탭 142px 에 스크롤 막대가 생기면 122px.
    expect(stretchColumns([{ width: 48 }, { width: 62 }, { width: 24 }], 122).map((c) => c.width)).toEqual([44, 56, 22]);
  });

  it('도구 일람은 소모품만', () => {
    const s = state();
    s.itemBag.set(87, 3);
    s.itemBag.set(76, 1);
    const rows = ownedToolRows(s);
    expect(rows.map((r) => r.itemId)).toEqual([87]);
    expect(rows[0]!.cells).toEqual([master!.items[87]!.name, '3', 'HP회복', expect.any(String)]);
  });

  it('장비 효과 줄: 의천검 「공격력 +16」 + 「공격 방어 보조」, 태평청령서 「매턴 상태 회복」(영상 2409s)', () => {
    expect(equipEffectLines(master!.items[23]!, 1)).toEqual(['공격력 +16', '공격 방어 보조 +15%']);
    expect(equipEffectLines(master!.items[38]!, 1)).toEqual(['방어력 +10']);
    expect(equipEffectLines(master!.items[76]!, 1)[0]).toContain('매턴 상태 회복');
  });

  it('장수 정보의 장비 탭은 효과 칸이 한 줄: 특수 효과 이름을 붙이지 않는다(`0x463fe5`)', () => {
    expect(tabEffectLine(master!.items[23]!, 1)).toEqual(['공격력 +16']);
    expect(tabEffectLine(master!.items[76]!, 1)).toEqual(equipEffectLines(master!.items[76]!, 1));
  });
});

describe.skipIf(!hasDataDir)('창 틀 그림 리소스(실데이터 EKD5.EXE·CMDICON.DLL·LOGO.E5)', () => {
  it('툴바 비트맵 106 = 288×28(마을), 302 = 288×24(전투), 12장', () => {
    const exe = read('EKD5.EXE');
    expect(extractBitmapResource(exe, 106)).toMatchObject({ width: 288, height: 28 });
    expect(extractBitmapResource(exe, 302)).toMatchObject({ width: 288, height: 24 });
  });
  it('회색(사용 불가) 아이콘은 회색·흰색 점만 남는다', () => {
    const bmp = extractBitmapResource(read('EKD5.EXE'), 302)!;
    const r = toolbarIconRgba(bmp, 4, true);
    const colors = new Set<number>();
    for (let i = 0; i < r.rgba.length; i += 4) if (r.rgba[i + 3]) colors.add(r.rgba[i]!);
    expect([...colors].every((v) => v === 128 || v === 255)).toBe(true);
    expect(colors.size).toBeGreaterThan(0);
  });
  it('CMDICON.DLL 100~103 = 16×16 행동 메뉴 아이콘 4장', () => {
    const dll = read('CMDICON.DLL');
    for (const id of [100, 101, 102, 103]) expect(extractBitmapResource(dll, id, 1041)).toMatchObject({ width: 16, height: 16 });
  });
  it('LOGO.E5[8] = 48×48 대화상자 바탕 무늬, [5] = 624×384 돌 문양', () => {
    const logo = load(read('LOGO.E5'));
    expect(logo[8]!.length).toBe(48 * 48);
    expect(logo[5]!.length).toBe(624 * 384);
  });
});
