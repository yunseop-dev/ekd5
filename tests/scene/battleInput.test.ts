// 전투 입력 상태 바뀜: 효과 범위 테두리 지우기(`0x4576d4`)·빈 칸 오른쪽 단추(`0x450561`)·메뉴 창 키. PixiRenderer 는 띄우지 않고
// 메서드만 가짜 this 로 부른다.
import { Container, Graphics } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';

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
  it('행동 메뉴·목록 창: Enter 는 처음 초점인 「취소」, 확인 상자: Enter = 예', () => {
    const r = setup('menu');
    r.battleMenu.visible = true;
    proto.handleBattleKey.call(r, key('Enter'), true);
    expect(r.battleCancel).toHaveBeenCalledTimes(1);
    proto.handleBattleKey.call(r, key('Enter', true), true);
    expect(r.battleCancel).toHaveBeenCalledTimes(1);
    r.battleConfirm.visible = true;
    proto.handleBattleKey.call(r, key('Enter'), true);
    expect(r.onBattleConfirm).toHaveBeenCalledWith(true);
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
      battlePointer: { x: 639, y: 300 },
      battleGrid: () => ({ w: 20, h: 20 }),
      minimap: { contains: () => false },
      app: { canvas: { style: { cursor: '' } } },
      edgeCursorCss: new Map(),
      edgeCursorOn: null,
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
  it('빈 칸 왼쪽 단추: SE00 → 지형 창 → 다음 누름이 창만 닫고 SE01', async () => {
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
    proto.handleBattlePointerDown.call(r, { button: 0, x: 300, y: 300 });
    await done;
    expect(se).toEqual([1]);
    expect(r.bp.mode).toBe('idle');
    expect(r.trySelectBattleUnit).not.toHaveBeenCalled();
  });
});
