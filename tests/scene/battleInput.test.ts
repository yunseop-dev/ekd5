// 전투 입력 상태 바뀜: 효과 범위 테두리 지우기(`0x4576d4`)·빈 칸 오른쪽 단추(`0x450561`)·메뉴 창 키. PixiRenderer 는 띄우지 않고
// 메서드만 가짜 this 로 부른다.
import { Container, Graphics, Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attackCells } from '../../src/battle/attackRange.js';
import { UnitStatus } from '../../src/battle/types.js';
import { buildActionMenu, buildTableWindow } from '../../src/scene/battleUi/menus.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import { makeInfoWindow, setDialogSound, setWindowClientWidth } from '../../src/scene/town/winKit.js';

// 글자 폭 재기는 캔버스가 필요하다.
beforeEach(() => void vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40));
afterEach(() => void vi.restoreAllMocks());

type Any = Record<string, any>;
const proto = PixiRenderer.prototype as unknown as Any;

function fake(mode: string): Any {
  const r = Object.create(proto) as Any;
  const drawn: number[] = [];
  Object.assign(r, {
    bp: { mode, slot: 0, tacticId: 5, itemId: null, actionCells: [], origin: null, endRequested: false },
    battleSession: { units: [{ slot: 0, x: 3, y: 3, classId: 0 }], grid: { w: 20, h: 20 }, getTactics: () => ({ 5: { areaPattern: 2 } }) },
    battleHover: { x: 5, y: 5 },
    battleCursorGfx: new Graphics(),
    battleRangeGfx: new Graphics(),
    battleArt: { areaFrame: () => null },
    battleConfirm: new Container(),
    battleMenu: new Container(),
    drawn,
  });
  r.battleConfirm.visible = false;
  r.battleMenu.visible = false;
  r.generalInfo = { visible: false, active: false, contains: () => false, setActive: (on: boolean) => void (r.generalInfo.active = on) };
  return r;
}
/** 커서에 그려진 획 수: 흰·회색 테두리 2개 + 효과 범위 칸마다 1개. */
const strokes = (r: Any): number => (r.battleCursorGfx as Graphics).context.instructions.filter((i) => i.action === 'stroke').length;

describe('책략 효과 범위 테두리(초록)', () => {
  it('대상 고르기를 그만두면 커서를 움직이지 않아도 지워진다', () => {
    const r = fake('tactic-target');
    proto.drawBattleCursor.call(r);
    expect(strokes(r)).toBeGreaterThan(2);
    for (const mode of ['tactic-pick', 'busy', 'idle', 'menu']) {
      r.bp.mode = 'tactic-target';
      proto.drawBattleCursor.call(r);
      r.bp.mode = mode;
      r.syncBattleCursor();
      expect(strokes(r), mode).toBe(2);
    }
    r.bp.mode = 'tactic-target';
    r.syncBattleCursor();
    r.bp = null; // 페이즈 종료
    r.syncBattleCursor();
    expect(strokes(r)).toBe(2);
  });

  it('잘못 고른 문구가 떠 있는 동안에는 고르기가 이어져 남는다', async () => {
    const r = fake('tactic-target');
    let during = 0;
    r.showStripBanner = async () => {
      r.syncBattleCursor();
      during = strokes(r);
    };
    proto.drawBattleCursor.call(r);
    await proto.showTargetPickMessage.call(r, '범위 밖', 'tactic-target');
    expect(during).toBeGreaterThan(2);
    expect(r.bp.mode).toBe('tactic-target');
  });
});

describe('전투 키', () => {
  const key = (k: string, repeat = false) => ({ key: k, repeat, target: null, preventDefault: () => undefined }) as unknown as KeyboardEvent;
  const setup = (mode: string): Any => {
    const r = fake(mode);
    Object.assign(r, { battleViewVisible: true, modalDepth: 0, battleKeys: new Set(), battleTable: null });
    r.battleCancel = vi.fn();
    r.onBattleConfirm = vi.fn();
    return r;
  };
  const art = { stone: null, marble: null, cmdIcon: () => null };
  it('행동 메뉴: 처음 초점은 「취소」, Tab·화살표로 켜진 단추를 돌고 Enter 가 누른다', () => {
    const r = setup('menu');
    const wait = vi.fn();
    const attack = vi.fn();
    proto.fillBattleMenu.call(r, buildActionMenu(art, { attack, tactic: null, item: null, wait, cancel: r.battleCancel }), 83, 116);
    const press = (...ks: KeyboardEvent[]): void => ks.forEach((k) => proto.handleBattleKey.call(r, k, true));
    press(key('Enter'), key('Enter', true));
    expect(r.battleCancel).toHaveBeenCalledTimes(1);
    press(key('Tab'), key('Enter'));
    expect(attack).toHaveBeenCalledTimes(1);
    press(key('ArrowDown'), key(' ')); // 꺼진 책략·도구는 건너뛴다
    expect(wait).toHaveBeenCalledTimes(1);
  });

  it('책략 창: Tab 으로 목록에 가면 화살표가 고른 줄을 옮기고, Enter 는 실행하지 않는다', () => {
    const r = setup('tactic-list');
    r.rebuildBattleHits = () => undefined;
    const onClick = vi.fn();
    const rows = Array.from({ length: 30 }, (_, i) => ({ cells: [String(i)], onClick }));
    const t = buildTableWindow(art, 100, [{ title: '책략', width: 80 }], rows, r.battleCancel, { name: 'a', mp: 1, maxMp: 2 });
    proto.fillBattleMenu.call(r, t.children, t.w, t.h, t);
    for (const k of ['ArrowDown', 'Tab', 'ArrowDown', 'ArrowDown', 'Enter']) proto.handleBattleKey.call(r, key(k), true);
    expect(t.rows.indexOf(r.menuHover)).toBe(1);
    proto.handleBattleKey.call(r, key('End'), true);
    expect([t.rows.indexOf(r.menuHover), t.top()]).toEqual([29, 30 - t.visibleRows]);
    expect(onClick).not.toHaveBeenCalled();
    proto.handleBattleKey.call(r, key('Tab'), true);
    expect(r.menuHover).toBeNull();
  });
});

describe('맵 입력 루프(0x450130·0x456189) 밖의 커서·스크롤', () => {
  const setup = (mode: string): Any => {
    const r = fake(mode);
    Object.assign(r, {
      battleViewVisible: true,
      modalDepth: 0,
      cursorMode: null,
      battleScroll: { x: 0, y: 0 },
      battlePointer: { x: 623, y: 300 },
      battleGrid: () => ({ w: 20, h: 20 }),
      minimap: { contains: () => false },
      edgeScrollAt: -1e9,
      battleLeftHeld: false,
      hudWindowCount: 0,
      refreshBattleInfo: vi.fn(),
      hideUnitPopup: vi.fn(),
    });
    Object.defineProperty(r, 'hudWindowOpen', { value: false, writable: true });
    return r;
  };
  it('평상시에는 스크롤하고 대사·메뉴·적 차례에는 하지 않는다', () => {
    const run = (change: (r: Any) => void): number => {
      const r = setup('idle');
      change(r);
      r.tickBattleScroll();
      return r.battleScroll.x;
    };
    expect(run(() => undefined)).toBe(48);
    expect(run((r) => (r.modalDepth = 1))).toBe(0);
    expect(run((r) => (r.bp = null))).toBe(0);
    expect(run((r) => (r.bp.mode = 'busy'))).toBe(0);
    expect(run((r) => (r.bp.mode = 'terrain'))).toBe(0);
    expect(run((r) => (r.battleMenu.visible = true))).toBe(0);
    expect(run((r) => (r.battleConfirm.visible = true))).toBe(0);
  });
  it('대사 중에는 커서가 마우스를 따라오지 않는다', () => {
    const r = setup('idle');
    r.modalDepth = 1;
    r.battlePointer = { x: 300, y: 300 };
    r.syncHover();
    expect(r.battleHover).toEqual({ x: 5, y: 5 });
    r.modalDepth = 0;
    r.syncHover();
    expect(r.battleHover).toEqual({ x: 6, y: 5 });
  });
  it('대상 고르기·아군 차례가 끝나면 지우고, 이동할 칸을 고른 뒤에는 남긴다', () => {
    const after = (mode: string, next: (r: Any) => void): unknown => {
      const r = setup(mode);
      r.battlePointer = { x: 5 * 48 + 5, y: 56 + 5 * 48 + 5 };
      r.syncBattleCursor();
      next(r);
      r.syncBattleCursor();
      return r.battleHover;
    };
    expect(after('tactic-target', (r) => (r.bp.mode = 'busy'))).toBeNull();
    expect(after('idle', (r) => (r.bp = null))).toBeNull();
    expect(after('selected', (r) => (r.bp.mode = 'moving'))).toEqual({ x: 5, y: 5 });
  });
  it('「장수 정보」 창이 활성이면 네모 커서와 가장자리 스크롤이 멈추고(`0x4567a2`), 창 위에서도 스크롤하지 않는다', () => {
    const r = setup('idle');
    r.generalInfo.active = true;
    r.tickBattleScroll();
    expect(r.battleScroll.x).toBe(0);
    r.battlePointer = { x: 300, y: 300 };
    r.syncHover();
    expect(r.battleHover).toEqual({ x: 5, y: 5 });
    r.generalInfo.active = false;
    r.syncHover();
    expect(r.battleHover).toEqual({ x: 6, y: 5 });
    r.battlePointer = { x: 623, y: 300 };
    r.generalInfo.contains = () => true;
    r.tickBattleScroll();
    expect(r.battleScroll.x).toBe(0);
  });
  it('빈 칸 왼쪽 단추: SE00 → 지형 창 → 다음 클릭이 뗄 때 창만 닫고 SE01(`0x457bf6`)', async () => {
    const r = setup('idle');
    const se: number[] = [];
    Object.assign(r, {
      battleViewSession: { grid: { terrain: new Array(400).fill(0) } },
      showTerrainPopup: vi.fn(),
      startWaitCursor: () => () => undefined,
      terrainPopup: { hide: vi.fn() },
      playSe: (n: number) => se.push(n),
      canvasToStage: (e: Any) => ({ x: e.x, y: e.y }),
      closeTerrain: null,
    });
    const done = proto.inspectTerrain.call(r, 6, 5);
    expect(r.showTerrainPopup).toHaveBeenCalledWith(6, 5, 0);
    expect(r.bp.mode).toBe('terrain');
    r.trySelectBattleUnit = vi.fn();
    const e = { button: 0, x: 300, y: 300 };
    proto.handleBattlePointerUp.call(r, e); // 창을 연 누름의 뗌
    proto.handleBattlePointerDown.call(r, e);
    await Promise.resolve();
    expect([se, r.bp.mode]).toEqual([[], 'terrain']);
    proto.handleBattlePointerUp.call(r, e);
    await done;
    expect(se).toEqual([1]);
    expect(r.bp.mode).toBe('idle');
    expect(r.trySelectBattleUnit).not.toHaveBeenCalled();
  });
});

describe('아군 선택(`0x43f772` → `0x4559bc`)', () => {
  it('이동 범위와 함께 지금 자리에서 닿는 공격 칸을 테두리로 넘긴다', () => {
    const r = fake('idle');
    const u = { slot: 0, personId: 0, x: 3, y: 3, classId: 0, moveDone: false, aiMode: 7, ailments: 0, actionDone: false };
    const painted: Any[] = [];
    Object.assign(r, {
      state: { personName: () => '조조' },
      renderUnitInfoPanel: () => undefined,
      updateBattleHud: () => undefined,
      attackPatternOf: () => 0,
      paintBattleRange: (fill: Any[], kind: string, frames: Any[]) => painted.push({ fill, kind, frames }),
    });
    Object.assign(r.battleSession, { unitAt: () => u, moveRangeOf: () => null });
    proto.trySelectBattleUnit.call(r, 3, 3);
    expect(r.bp.mode).toBe('selected');
    expect(painted).toHaveLength(1);
    expect(painted[0].kind).toBe('move');
    expect(painted[0].frames).toEqual(attackCells(0, 3, 3, 20, 20));
    expect(painted[0].frames.length).toBeGreaterThan(0);
  });
});

describe('오른쪽 단추 취소 소리', () => {
  /** 유닛 위(onUnit)나 빈 칸에서 오른쪽 단추를 누른다. */
  const press = (mode: string, onUnit = false, confirm = false): Any => {
    const r = fake(mode);
    r.battleConfirm.visible = confirm;
    const u = { slot: 0 };
    Object.assign(r, { battleViewVisible: true, modalDepth: 0, closeTerrain: null, battleInfoPanelSlot: null, battleScroll: { x: 0, y: 0 } });
    r.battleViewSession = { unitAt: () => (onUnit ? u : null) };
    r.canvasToStage = () => ({ x: 100, y: 100 });
    r.battleGrid = () => ({ w: 20, h: 20 });
    r.playSe = vi.fn();
    r.battleCancel = vi.fn();
    r.onBattleTurnEnd = vi.fn();
    r.openGeneralInfoFor = vi.fn();
    proto.handleBattlePointerDown.call(r, { button: 2 } as PointerEvent);
    return r;
  };

  it('대상 고르기(`0x4576c7`)와 이동할 칸 고르기(`0x43f9e6`)는 유닛 위든 빈 칸이든 SE01 을 한 번 내고 취소한다', () => {
    for (const mode of ['selected', 'attack', 'tactic-target', 'item-target']) {
      for (const onUnit of [false, true]) {
        const r = press(mode, onUnit);
        expect(r.playSe.mock.calls, mode).toEqual([[1, 1]]);
        expect(r.battleCancel, mode).toHaveBeenCalledTimes(1);
        expect(r.openGeneralInfoFor, mode).not.toHaveBeenCalled();
      }
    }
  });

  it('턴 종료 확인 상자(340)가 떠 있으면 유닛 위든 빈 칸이든 아무 일도 없다(`0x41e970`)', () => {
    for (const onUnit of [false, true]) {
      const r = press('idle', onUnit, true);
      for (const f of [r.playSe, r.battleCancel, r.onBattleTurnEnd, r.openGeneralInfoFor]) expect(f).not.toHaveBeenCalled();
    }
  });

  it('평상시 유닛 위에서는 장수 정보를 열고, 빈 칸에서는 소리 없이 턴 종료를 묻는다(`0x450561`)', () => {
    const on = press('idle', true);
    expect(on.openGeneralInfoFor).toHaveBeenCalledWith(0);
    expect(on.battleCancel).not.toHaveBeenCalled();
    const empty = press('idle');
    expect(empty.onBattleTurnEnd).toHaveBeenCalledTimes(1);
    expect(empty.playSe).not.toHaveBeenCalled();
  });
});

describe('왼쪽 단추 소리(SE00)', () => {
  const art = { stone: null, marble: null, cmdIcon: () => null };
  /** to = 뗀 자리(없으면 누른 자리). */
  const click = (r: Any, x: number, y: number, to?: [number, number]): void => {
    r.canvasToStage = () => ({ x, y });
    proto.handleBattlePointerDown.call(r, { button: 0 } as PointerEvent);
    if (to) r.canvasToStage = () => ({ x: to[0], y: to[1] });
    proto.handleBattlePointerUp.call(r, { button: 0 } as PointerEvent);
  };
  const setup = (mode: string): Any => {
    const r = fake(mode);
    const order: string[] = [];
    Object.assign(r, { battleViewVisible: true, modalDepth: 0, closeTerrain: null, order, playSe: (id: number) => order.push(`SE${id}`) });
    return r;
  };

  it('행동 메뉴 단추는 소리를 먼저 내고 실행하며, 꺼진 단추는 조용하다(`0x473da7`)', () => {
    const r = setup('menu');
    const act = (k: string) => () => void r.order.push(k);
    proto.fillBattleMenu.call(r, buildActionMenu(art, { attack: null, tactic: act('tactic'), item: null, wait: act('wait'), cancel: act('cancel') }), 83, 116);
    proto.rebuildBattleHits.call(r);
    for (const y of [10, 30, 80, 100]) click(r, 20, y);
    expect(r.order).toEqual(['SE0', 'tactic', 'SE0', 'wait', 'SE0', 'cancel']);
    // 누르면 소리와 눌린 그림뿐이고, 다른 단추 위에서 떼면 취소된다.
    r.order.length = 0;
    click(r, 20, 30, [20, 80]);
    expect(r.order).toEqual(['SE0']);
  });

  it('꺼진 단추·바탕을 끌면 창이 움직인다(`0x4709b8`)', () => {
    const r = setup('menu');
    proto.fillBattleMenu.call(r, buildActionMenu(art, { attack: null, tactic: null, item: null, wait: vi.fn(), cancel: vi.fn() }), 83, 116);
    proto.rebuildBattleHits.call(r);
    r.canvasToStage = () => ({ x: 20, y: 10 });
    proto.handleBattlePointerDown.call(r, { button: 0 } as PointerEvent);
    r.canvasToStage = () => ({ x: 70, y: 45 });
    proto.handleBattlePointerMove.call(r, {} as PointerEvent);
    proto.handleBattlePointerUp.call(r, { button: 0 } as PointerEvent);
    expect([r.battleMenu.x, r.battleMenu.y, r.battleHits[0].y - r.battleMenu.children.find((c: Any) => c.onClick).y]).toEqual([50, 35, 35]);
    r.canvasToStage = () => ({ x: 200, y: 200 });
    proto.handleBattlePointerMove.call(r, {} as PointerEvent);
    expect(r.battleMenu.x).toBe(50);
    expect(r.order).toEqual([]);
  });

  it('오른쪽 단추: 창에서 누른 것을 뗄 때 줄이면 정보 창, 아니면 SE01 과 취소(`0x46728d`·`0x470931`)', () => {
    const r = setup('tactic-pick');
    const onInfo = vi.fn();
    r.battleCancel = vi.fn();
    const t = buildTableWindow(art, 100, [{ title: '책략', width: 80 }], [{ cells: ['a'], onClick: null, onInfo }], vi.fn(), null);
    proto.fillBattleMenu.call(r, t.children, t.w, t.h, t);
    proto.rebuildBattleHits.call(r);
    const right = (x: number, y: number): void => {
      r.canvasToStage = () => ({ x, y });
      proto.handleBattlePointerDown.call(r, { button: 2 } as PointerEvent);
      expect([onInfo.mock.calls.length, r.battleCancel.mock.calls.length]).toEqual(before);
      proto.handleBattlePointerUp.call(r, { button: 2 } as PointerEvent);
    };
    let before = [0, 0];
    right(t.rows[0]!.x + 5, t.rows[0]!.y + 5);
    before = [1, 0];
    right(300, 300);
    expect([onInfo.mock.calls.length, r.battleCancel.mock.calls.length, r.order]).toEqual([1, 1, ['SE1']]);
  });

  it('목록 줄과 「취소」도 낸다(`0x468337`·`0x473da7`), 못 고르는 줄은 조용하다', () => {
    const r = setup('tactic-pick');
    const t = buildTableWindow(art, 100, [{ title: '책략', width: 80 }], [{ cells: ['a'], onClick: () => void r.order.push('row') }, { cells: ['b'], onClick: null }], () => void r.order.push('cancel'), null);
    proto.fillBattleMenu.call(r, t.children, t.w, t.h, t);
    proto.rebuildBattleHits.call(r);
    for (const v of [t.rows[0]!, t.rows[1]!, t.cancel]) click(r, v.x + 5, v.y + 5);
    expect(r.order).toEqual(['SE0', 'row', 'SE0', 'cancel']);
  });

  it('턴 종료 확인: 본 창 바깥 테두리의 가운데(312, 201)에 놓이고(`0x464386`) 답을 넘긴다', async () => {
    const r = setup('idle');
    const stage = new Container();
    const onBattleConfirm = vi.fn();
    Object.assign(r, { app: { stage }, messageIcon: async () => null, hideUnitPopup: vi.fn(), onBattleConfirm });
    setWindowClientWidth(624);
    proto.openBattleConfirm.call(r);
    expect(r.battleConfirm.visible).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    setWindowClientWidth(640);
    const frame = r.battleConfirmBox.root.children[1] as Container;
    const { x, y, width, height } = frame.children[0]!.getLocalBounds();
    expect([Math.abs(frame.x + x + width / 2 - 312) <= 1, Math.abs(frame.y + y + height / 2 - 201) <= 1]).toEqual([true, true]);
    r.battleConfirmBox.choose(0);
    await Promise.resolve();
    expect(onBattleConfirm).toHaveBeenCalledWith(true);
    proto.closeBattleConfirm.call(r);
    expect([r.battleConfirm.visible, stage.children.length]).toEqual([false, 0]);
  });

  it('이동할 칸 고르기에서 제자리를 누르면 SE00 뒤 행동 메뉴(`0x43fae4`)', () => {
    const r = setup('selected');
    const u = { slot: 0, x: 3, y: 3, dir: 2, moveDone: false };
    Object.assign(r, { battleHits: [], battleScroll: { x: 0, y: 0 }, battleGrid: () => ({ w: 20, h: 20 }), edgeDir: () => ({ dx: 0, dy: 0 }), mapLoopActive: () => false, openBattleMenu: () => r.order.push('menu'), updateBattleHud: () => undefined });
    Object.assign(r.battleSession, { units: [u], unitAt: () => u });
    click(r, 3 * 48 + 20, 56 + 3 * 48 + 20);
    expect(r.order).toEqual(['SE0', 'menu']);
    expect(r.bp.mode).toBe('menu');
  });

  it('장수 정보: 안 떠 있을 때만 SE00 을 내고(`0x47b955`), 같은 편의 맵 위 부대를 장수 번호 순으로 넘긴다', () => {
    const r = setup('idle');
    const unit = (slot: number, personId: number, status: number = UnitStatus.OnMap) => ({ slot, personId, status });
    const show = vi.fn(() => (r.generalInfo.visible = true));
    Object.assign(r.generalInfo, { show, view: null });
    Object.assign(r, { battleViewSession: { units: [unit(0, 9), unit(1, 3), unit(2, 5, UnitStatus.Waiting)] }, hideUnitPopup: () => undefined, generalInfoHost: () => ({}) });
    proto.openGeneralInfoFor.call(r, 0);
    proto.openGeneralInfoFor.call(r, 1);
    expect(r.order).toEqual(['SE0']);
    expect((show.mock.calls as unknown as [{ order: number[] }, number][]).map(([s, id]) => [s.order, id])).toEqual([[[1, 0], 0], [[1, 0], 1]]);
    expect(r.generalInfo.active).toBe(true);
  });
});

describe('전장 지도 위 입력', () => {
  const setup = (mode: string | null, change: Any = {}): Any => {
    const r = fake(mode ?? 'idle');
    Object.assign(r, { battleViewVisible: true, modalDepth: 0, hudWindowOpen: false, victoryWindowOpen: false, freeRoamSession: null, playSe: vi.fn(), battleCancel: vi.fn() }, change);
    if (mode === null) r.bp = null;
    return r;
  };
  const rightClick = (r: Any): unknown[] => {
    proto.handleMinimapRightClick.call(r);
    return [r.playSe.mock.calls, r.battleCancel.mock.calls.length];
  };

  it('오른쪽 단추: 행동 메뉴·책략·도구 목록이 떠 있으면 SE01 과 함께 한 단계 취소(`0x470635`·`0x47059a`)', () => {
    for (const mode of ['menu', 'tactic-pick', 'item-pick']) {
      const r = setup(mode);
      r.battleMenu.visible = true;
      expect(rightClick(r), mode).toEqual([[[1, 'idle']], 1]);
    }
  });

  it('오른쪽 단추: 창이 없는 상태(평상시·이동할 칸·대상 고르기)와 차례 밖에서는 아무 일도 없다(`0x462381`)', () => {
    for (const mode of ['idle', 'selected', 'inspect', 'terrain', 'attack', 'tactic-target', 'item-target', 'busy', null]) expect(rightClick(setup(mode)), String(mode)).toEqual([[], 0]);
  });

  it('오른쪽 단추: 확인 상자나 다른 대화상자가 떠 있으면 아무 일도 없다(필터를 걸지 않는 창)', () => {
    const confirm = setup('idle');
    confirm.battleConfirm.visible = true;
    expect(rightClick(confirm)).toEqual([[], 0]);
    const modal = setup('menu', { modalDepth: 1 });
    modal.battleMenu.visible = true;
    expect(rightClick(modal)).toEqual([[], 0]);
  });

  it('오른쪽 단추: 정보 창이 떠 있으면 그 창만 닫고 뒤의 목록은 남긴다', () => {
    const se: number[] = [];
    const win = makeInfoWindow(new Container(), 100, 100, () => win.destroy());
    setDialogSound((n) => se.push(n));
    const r = setup('tactic-pick', { modalDepth: 1 });
    r.battleMenu.visible = true;
    expect(rightClick(r)).toEqual([[], 0]);
    expect(win.root.destroyed).toBe(true);
    expect(se).toEqual([1]);
    r.modalDepth = 0;
    expect(rightClick(r)).toEqual([[[1, 'idle']], 1]); // 다음 오른쪽 단추가 목록을 취소한다
  });

  it('왼쪽 끌기: 부대를 고르기 전에만 받는다(`0x44bf57`)', () => {
    const accepts = (mode: string | null, change?: Any): boolean => proto.minimapAcceptsInput.call(setup(mode, change)) as boolean;
    expect(accepts('idle')).toBe(true);
    expect(accepts('idle', { modalDepth: 1, hudWindowOpen: true })).toBe(true); // 환경 설정·장수 정보 등은 끄지 않는다
    expect(accepts('idle', { modalDepth: 1, hudWindowOpen: true, victoryWindowOpen: true })).toBe(false); // 승리조건(`0x44be81`)
    for (const mode of ['terrain', 'inspect', 'selected', 'moving', 'menu', 'attack', 'tactic-pick', 'tactic-target', 'item-pick', 'item-target', 'busy', null]) expect(accepts(mode), String(mode)).toBe(false);
    const confirm = setup('idle');
    confirm.battleConfirm.visible = true;
    expect(proto.minimapAcceptsInput.call(confirm)).toBe(false);
  });
});
