// 「장수 정보」(166): 게임에 하나뿐인 모달이 아닌 창(`0x47bd5f`·`0x47b92e`·`0x47bc07`)과 그 안의 막대·상태·장비 칸.
import { Container, EventBoundary, FederatedPointerEvent, Text, updateRenderGroupTransforms } from 'pixi.js';
import 'pixi.js/events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GeneralInfoData, GeneralInfoWindow, movePowerText, statusText } from '../../src/scene/battleUi/generalInfo.js';
import { rememberGeneralInfoTab, resetGeneralInfoTab } from '../../src/scene/battleUi/generalInfoModel.js';
import { abilityBar, statBarText, statBarWidths } from '../../src/scene/battleUi/statBar.js';
import { confirmBox, dispatchDialogKey, setModelessWindow } from '../../src/scene/town/winKit.js';

beforeEach(() => void vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40));
afterEach(() => {
  vi.restoreAllMocks();
  setModelessWindow(null);
  resetGeneralInfoTab();
});

const all = (c: Container): Container[] => [c, ...c.children.flatMap((k) => all(k as Container))];
const texts = (c: Container): string[] => all(c).flatMap((k) => (k instanceof Text ? [k.text] : []));
const event = (x = 0, y = 0, button = 0) => ({ button, global: { x, y }, stopPropagation: () => undefined }) as unknown as FederatedPointerEvent;

const SIX = { atk: 100, spi: 100, def: 100, agi: 100, mor: 100, move: 5 };
const setup = (hp: Record<number, number> = { 1: 50, 2: 60, 3: 70 }) => {
  const stage = new Container();
  const itemInfo = vi.fn(async () => undefined);
  const equip = (['무기', '방어구', '보조'] as const).map((title, k) => ({ title, itemId: k ? null : 7, name: k ? '없음' : '검', level: 1, exp: 255, effects: k ? [] : ['공격력 +5'] }));
  const dataOf = (id: number): GeneralInfoData =>
    ({
      personId: id, name: `장수${id}`, belong: '【아군】', gold: null, className: '군웅', level: 9, exp: 255, hp: hp[id], maxHp: 80, mp: 1, maxMp: 1, status: '정상', ailments: 0,
      buffs: [3, 3, 3, 3, 3, 3], base: SIX, stats: SIX, equip, tactics: [], biography: null, battleRecord: '', aptitudes: [0, 0, 0, 0, 0], attackPattern: 0, weaponAttr: '', armorAttr: '', grades: [], classDescription: null,
    }) as unknown as GeneralInfoData;
  const src = (order: number[]) => ({ host: { stage, faceTexture: () => undefined, unitTexture: () => null, itemIcon: async () => null, itemInfo }, dataOf, order });
  return { stage, src, hp, itemInfo };
};

describe('장수 정보 창', () => {
  it('두 번째로 열면 새 창이 아니라 내용만 바뀌고, 끌어 옮긴 자리는 닫았다 열어도 남는다', () => {
    const { stage, src } = setup();
    const w = new GeneralInfoWindow();
    w.show(src([1, 2, 3]), 1);
    expect(w.rect).toMatchObject({ x: 358, y: 37 });
    const grip = all(stage).find((c) => c.listenerCount('globalpointermove'))!;
    grip.emit('pointerdown', event(400, 45));
    grip.emit('globalpointermove', event(100, 105));
    grip.emit('pointerup', event());
    grip.emit('globalpointermove', event(300, 300));
    expect(w.rect).toMatchObject({ x: 58, y: 97 });
    w.show(src([1, 2, 3]), 2);
    expect([stage.children.length, w.current, texts(stage).includes('장수2')]).toEqual([1, 2, true]);
    w.close();
    expect([w.visible, stage.children.length]).toEqual([false, 0]);
    w.show(src([1, 2, 3]), 3);
    expect(w.rect).toMatchObject({ x: 58, y: 97 });
  });

  it('값이 바뀌면 다시 채우고, 보던 부대가 전장을 떠나면 앞 차례로, 아무도 없으면 닫힌다(`0x47bc07`)', () => {
    const { stage, src, hp } = setup();
    const w = new GeneralInfoWindow();
    w.show(src([1, 2, 3]), 2);
    hp[2] = 33;
    w.sync([1, 2, 3]);
    expect(texts(stage)).toContain(' 33/ 80 ');
    w.sync([1, 3]);
    expect(w.current).toBe(1);
    w.sync([3]);
    expect(w.current).toBe(3);
    w.sync([]);
    expect(w.visible).toBe(false);
  });

  it('장비 칸: 제목부터 효과 줄까지 어느 단추로 떼도 아이템 정보가 열리고, 올리면 제목이 강조된다(`0x47952c`·`0x4797b6`)', () => {
    rememberGeneralInfoTab(3);
    const { stage, src, itemInfo } = setup();
    new GeneralInfoWindow().show(src([1]), 1);
    const title = all(stage).find((c): c is Text => c instanceof Text && c.text === '무기: 검')!;
    const zone = title.parent!;
    expect([zone.hitArea!.contains(10, 10), zone.hitArea!.contains(130, 68), zone.hitArea!.contains(130, 75)]).toEqual([true, true, false]);
    zone.emit('pointerover', event());
    expect(title.style.fill).toBe(0xffffff);
    zone.emit('pointerout', event());
    expect(title.style.fill).toBe(0x000000);
    zone.emit('pointertap', event());
    zone.emit('pointertap', event(0, 0, 2));
    expect(itemInfo.mock.calls).toEqual([[7, 1, 255], [7, 1, 255]]);
    expect(texts(stage)).toContain('MAX ');
  });

  it('모달 창이 떠 있어도 덮개 밑에 보이는 정보 창은 눌리고, 정보 창이 활성이면 키가 모달로 가지 않는다', async () => {
    vi.spyOn(Text.prototype, 'containsPoint').mockReturnValue(false);
    const { stage, src } = setup();
    const w = new GeneralInfoWindow();
    setModelessWindow({ contains: (x, y) => w.contains(x, y), active: () => w.active, release: () => w.setActive(false) });
    w.show(src([1, 2]), 1);
    w.setActive(true);
    const yes = confirmBox(stage, '확인', '?');
    expect(w.active).toBe(false); // 새 창이 활성
    stage.eventMode = 'static';
    const hit = (x: number, y: number): Container => {
      updateRenderGroupTransforms((stage as unknown as { renderGroup: Parameters<typeof updateRenderGroupTransforms>[0] }).renderGroup);
      return new EventBoundary(stage).hitTest(x, y);
    };
    stage.enableRenderGroup();
    const owner = (c: Container | null): Container | null => (!c || c.parent === stage ? c : owner(c.parent));
    expect(owner(hit(600, 200))).toBe(w.view);
    expect(owner(hit(20, 20))).not.toBe(w.view);
    w.setActive(true);
    expect(dispatchDialogKey('Enter')).toBe(false);
    w.setActive(false);
    dispatchDialogKey('Enter');
    expect(await yes).toBe(true);
  });
});

describe('막대와 상태 글', () => {
  it('막대 폭은 둘째를 먼저 구해 첫째를 나누고(`0x463742`), 오른 능력은 「지금/기본」으로 적는다', () => {
    expect(statBarWidths({ cur: 50, second: 80, max: 80 }, 100)).toEqual({ first: 62, second: 100 });
    expect(statBarWidths({ cur: 100, second: 0, max: 400 }, 124)).toEqual({ first: 31, second: 0 });
    expect([statBarText(abilityBar(100, 120, 4)), statBarText(abilityBar(100, 80, 2)), statBarText(abilityBar(100, 100, 3))]).toEqual(['120/100 ', ' 80/100 ', '100 ']);
    expect([abilityBar(1, 1, 5).style, abilityBar(1, 1, 1).style, abilityBar(1, 1, 3).max]).toEqual([8, 7, 400]);
    expect(statBarText({ cur: 0xff, second: 100, max: 100, style: 5 })).toBe('MAX ');
  });
  it('상태: 혼란·부동·독·금책 → 능력 증감 → 행동 끝났음(`0x47ac15`)', () => {
    expect(statusText(0)).toBe('정상');
    expect(statusText(0x1e, [4, 2, 3, 3, 3, 3], true)).toBe('혼란 부동 독 금책 공격력증가 방어력감소 행동 끝났음');
    expect(statusText(0, undefined, true)).toBe('정상 행동 끝났음');
    expect([movePowerText(5, 4), movePowerText(5, 2)]).toEqual(['7 ( +2 )', '5']);
  });
});
