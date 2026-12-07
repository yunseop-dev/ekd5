// 메뉴 창 데이터(vid-hud D20)·장비 효과 줄(D36)·EXE 리소스(툴바 비트맵·CMDICON·대화상자 바탕) 실데이터 확인.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../../src/data/master.js';
import { load } from '../../src/data/ls12.js';
import { extractBitmapResource } from '../../src/data/peResources.js';
import { toolbarIconRgba } from '../../src/scene/hud/assets.js';
import { foundTreasures, ownedToolRows, ownedWeaponRows, treasureCellText, treasureList } from '../../src/scene/hud/windows.js';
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
    const ids = treasureList(master!.items);
    expect(ids).toHaveLength(50);
    expect(master!.items[ids[2]!]!.name).toBe('의천검');
    const t = treasureCellText(3, master!.items[ids[2]!], true);
    expect(t).toEqual({ title: 'No. 3: 의천검', sub: '공격 방어 보조' });
    expect(treasureCellText(1, master!.items[ids[0]!], false)).toEqual({ title: 'No. 1: 미발견', sub: '' });
  });

  it('찾은 보물 = 파티 장비 + 창고', () => {
    const s = state();
    s.personEquip.set(0, { weaponId: 23, weaponLevel: 1, armorId: 38, armorLevel: 1, accessoryId: -1 });
    s.itemBag.set(76, 1);
    const f = foundTreasures(s);
    expect(f.has(23)).toBe(true);
    expect(f.has(76)).toBe(true);
  });

  it('소유 아이템 일람 무기 줄: 「의천검 조조 검 +16 1 0 있음」(영상 705s)', () => {
    const s = state();
    s.personEquip.set(0, { weaponId: 23, weaponLevel: 1, armorId: 38, armorLevel: 1, accessoryId: -1 });
    const rows = ownedWeaponRows(s);
    expect(rows[0]).toMatchObject({ name: '의천검', owner: '조조', attr: '검', effect: '+16', level: 1, exp: 0, special: '있음' });
    expect(rows[1]).toMatchObject({ name: '가죽갑옷', owner: '조조', attr: '갑옷', effect: '+10', special: '없음' });
  });

  it('도구 일람은 소모품만', () => {
    const s = state();
    s.itemBag.set(87, 3);
    s.itemBag.set(76, 1);
    const rows = ownedToolRows(s);
    expect(rows.map((r) => r.itemId)).toEqual([87]);
    expect(rows[0]!.count).toBe(3);
  });

  it('장비 효과 줄: 의천검 「공격력 +16」 + 「공격 방어 보조」, 태평청령서 「매턴 상태 회복」(영상 2409s)', () => {
    expect(equipEffectLines(master!.items[23]!, 1)).toEqual(['공격력 +16', '공격 방어 보조']);
    expect(equipEffectLines(master!.items[38]!, 1)).toEqual(['방어력 +10']);
    expect(equipEffectLines(master!.items[76]!, 1)[0]).toContain('매턴 상태 회복');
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
