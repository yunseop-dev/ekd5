// 「전장 지도」 계산(vid-hud D18). SMLMAP = 배경의 1/8(칸 6px).
import { describe, expect, it, vi } from 'vitest';
import { Faction, NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import { MinimapView, minimapCloseRect } from '../../src/scene/hud/minimapView.js';
import { clipHoles, MinimapWindow, screenInStage } from '../../src/scene/hud/minimapWindow.js';
import { DEFAULT_SETTINGS, saveSettings } from '../../src/scene/hud/gameSettings.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import type { BattleViewState } from '../../src/scene/renderer.js';
import { MINIMAP_COLORS, MINIMAP_TITLE_H, minimapDefaultPos, minimapDots, minimapFrameSize, minimapSize, minimapViewport } from '../../src/scene/hud/minimap.js';

describe('전장 지도', () => {
  it('크기 = 칸 수 × 6', () => {
    expect(minimapSize(20, 30)).toEqual({ w: 120, h: 180 });
  });
  it('흰 사각형 = 스크롤/8, 맵 뷰 624×384 → 78×48', () => {
    expect(minimapViewport({ x: 192, y: 96 })).toEqual({ x: 24, y: 12, w: 78, h: 48 });
  });
  it('유닛 점: 맵 위 유닛만, 아군 빨강·우군 주황·적군 파랑, 5×5(`0x44c67b`)', () => {
    const dots = minimapDots([
      { x: 1, y: 2, faction: Faction.Player, status: UnitStatus.OnMap, personId: 0 },
      { x: 3, y: 4, faction: Faction.Ally, status: UnitStatus.OnMap, personId: 1 },
      { x: 5, y: 6, faction: Faction.Enemy, status: UnitStatus.OnMap, personId: 2 },
      { x: 7, y: 8, faction: Faction.Enemy, status: UnitStatus.Retreated, personId: 3 },
      { x: 9, y: 9, faction: Faction.Enemy, status: UnitStatus.OnMap, personId: NO_PERSON },
    ]);
    expect(dots).toEqual([
      { x: 6, y: 12, size: 5, color: MINIMAP_COLORS.player },
      { x: 18, y: 24, size: 5, color: MINIMAP_COLORS.ally },
      { x: 30, y: 36, size: 5, color: MINIMAP_COLORS.enemy },
    ]);
  });
  it('처음 자리 = 본 창 오른쪽 바로 옆·클라이언트 맨 위(0x44c9cf), 화면 오른쪽을 넘을 때만 넘는 만큼 당긴다(0x44cad3)', () => {
    // 지도 120 + 테두리 6 = 126
    expect(minimapDefaultPos(20, 20, 900)).toEqual({ x: 624, y: 0 });
    expect(minimapDefaultPos(20, 20, 750)).toEqual({ x: 624, y: 0 }); // 꼭 맞으면 당기지 않는다
    expect(minimapDefaultPos(20, 20, 749)).toEqual({ x: 623, y: 0 });
    expect(minimapDefaultPos(20, 20, 640)).toEqual({ x: 514, y: 0 });
  });
  it('창 바깥 크기 = 지도 + 고정 테두리 3 px + 제목 막대 18 + 1 px(창 스타일 0x80c80000)', () => {
    expect(minimapFrameSize(20, 20)).toEqual({ w: 126, h: 145 });
  });
});

describe('minimapWindow 순수 계산', () => {
  it('브라우저에 보이는 영역을 캔버스 좌표로(1.5배, 캔버스가 (1, 28) 에서 시작)', () => {
    const s = screenInStage({ left: 1, top: 28 }, 1.5, 1201, 928);
    expect(s.right).toBe(800);
    expect(s.bottom).toBe(600);
    expect(s.left).toBeCloseTo(-1 / 1.5);
    expect(s.top).toBeCloseTo(-28 / 1.5);
  });
  it('위에 뜬 창과 겹치는 자리만 뚫는다', () => {
    const f = { x: 500, y: 0, w: 100, h: 100 };
    expect(clipHoles(f, [], 1.5)).toBe('');
    expect(clipHoles(f, [{ x: 100, y: 0, w: 400, h: 50 }], 1.5)).toBe(''); // 맞닿기만 함
    expect(clipHoles(f, [{ x: 480, y: 50, w: 40, h: 100 }], 1)).toBe('path(evenodd, "M0 0h100v100h-100zM0 50h20v50h-20z")');
  });
  it('뚫는 창끼리 겹쳐도 겹친 자리가 도로 메워지지 않는다(조각끼리 겹치지 않음)', () => {
    const p = clipHoles({ x: 0, y: 0, w: 100, h: 100 }, [{ x: 10, y: 10, w: 50, h: 50 }, { x: 30, y: 30, w: 50, h: 50 }], 1);
    const rects = [...p.matchAll(/M([\d.]+) ([\d.]+)h([\d.]+)v([\d.]+)/g)].slice(1).map((m) => m.slice(1).map(Number) as [number, number, number, number]);
    const cover = (x: number, y: number): number => rects.filter(([rx, ry, w, h]) => x >= rx && x < rx + w && y >= ry && y < ry + h).length;
    expect(cover(40, 40)).toBe(1);
    expect(cover(15, 15)).toBe(1);
    expect(cover(75, 75)).toBe(1);
    expect(cover(75, 15)).toBe(0);
    expect(rects.reduce((n, [, , w, h]) => n + w * h, 0)).toBe(50 * 50 * 2 - 30 * 30);
  });
});

describe('minimapWindow 오른쪽 단추', () => {
  it('창 위에서 누르고 뗀 오른쪽 단추만 알린다(가운데 단추·누름만으로는 아니다)', () => {
    const els: EventTarget[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const el = Object.assign(new EventTarget(), { style: {}, setAttribute: () => undefined, appendChild: () => undefined, getContext: () => ({}) });
        els.push(el);
        return el;
      },
    });
    vi.stubGlobal('window', new EventTarget());
    try {
      const right = vi.fn();
      new MinimapWindow({} as HTMLCanvasElement, {} as MinimapView, { scroll: () => ({ x: 0, y: 0 }), units: () => [] }, () => undefined, right);
      const send = (type: string, button: number): boolean => els[0]!.dispatchEvent(Object.assign(new Event(type), { button }));
      send('pointerdown', 2);
      send('auxclick', 1);
      expect(right).not.toHaveBeenCalled();
      send('auxclick', 2);
      expect(right).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('MinimapView 열기·불러오기', () => {
  const WIDE = { left: 0, top: -20, right: 1000, bottom: 600 };
  const make = (screen = () => WIDE): MinimapView =>
    new MinimapView({ grid: () => ({ w: 24, h: 20 }), scroll: () => ({ x: 0, y: 0 }), units: () => [], setScroll: () => {}, screen });

  it('메뉴 「전장 지도」(0x44bf07)는 열기만 한다 — 이미 열려 있으면 닫지 않는다', () => {
    const m = make();
    m.openFromMenu();
    expect(m.visible).toBe(true);
    m.openFromMenu();
    expect(m.visible).toBe(true);
  });

  it('전투 중 선택지(0x4142e2~0x41436c): 고르는 동안 열고, 원래 닫혀 있었으면 고른 뒤 닫는다', async () => {
    const closed = make();
    let seen = false;
    const r = await closed.duringChoice(async () => {
      seen = closed.visible;
      return 2;
    });
    expect(r).toBe(2);
    expect(seen).toBe(true);
    expect(closed.visible).toBe(false);
    const open = make();
    open.show();
    await open.duringChoice(async () => 1);
    expect(open.visible).toBe(true);
  });

  /** 전투 중 저장 → 불러오기를 PixiRenderer 의 capture/restore 그대로 태운다(Pixi Application 없이 필요한 필드만). */
  const saveAndLoad = (minimap: MinimapView, loaded: MinimapView, autoMinimap: boolean, legacy?: object): BattleViewState => {
    const fake = (m: MinimapView) => ({
      minimap: m, battleScroll: { x: 48, y: 96 }, personGfxOverride: new Map(), bgmTrackNo: -1, conditionsText: '',
      townLabelLeft: '', townLabelRight: '', sceneLabels: () => ({ left: '', right: '' }), updateBattleHud: () => {},
    });
    const captured = PixiRenderer.prototype.captureBattleView.call(fake(minimap) as unknown as PixiRenderer);
    const view = JSON.parse(JSON.stringify({ ...captured, ...legacy })) as BattleViewState;
    saveSettings({ ...DEFAULT_SETTINGS, autoMinimap });
    try {
      PixiRenderer.prototype.restoreBattleView.call(fake(loaded) as unknown as PixiRenderer, view);
    } finally {
      saveSettings(DEFAULT_SETTINGS);
    }
    return captured;
  };
  const defaultPos = minimapDefaultPos(24, 20, WIDE.right);
  /** 옮긴 뒤 닫아 둔 창. */
  const movedAndClosed = (): MinimapView => {
    const m = make();
    m.show();
    m.pointerDown(defaultPos.x + 10, defaultPos.y + 8); // 제목 막대 끌기
    m.pointerMove(110, 208);
    m.pointerUp(0, 0);
    expect(m.debugState()).toMatchObject({ x: 100, y: 200 });
    m.hide();
    return m;
  };

  it('닫아 두고 저장해도 자동 표시가 켜져 있으면 불러올 때 기본 자리에 연다(0x451145~0x451168)', () => {
    const a = movedAndClosed();
    const b = movedAndClosed(); // 불러오기 직전 화면의 창 상태도 남지 않는다
    const captured = saveAndLoad(a, b, true);
    expect(captured).not.toHaveProperty('minimap');
    expect(b.debugState()).toMatchObject({ visible: true, ...defaultPos });
  });

  it('열어 두고 저장해도 자동 표시가 꺼져 있으면 닫힌 채이고, 메뉴로 열면 기본 자리', () => {
    const a = make();
    a.show();
    const b = make();
    b.show();
    saveAndLoad(a, b, false);
    expect(b.visible).toBe(false);
    b.openFromMenu();
    expect(b.debugState()).toMatchObject({ visible: true, ...defaultPos });
  });

  it('창 상태 필드가 있는 옛 저장도 불러오고 그 값은 무시한다', () => {
    const b = make();
    saveAndLoad(make(), b, true, { minimap: { open: false, pos: { x: 7, y: 90 } } });
    expect(b.debugState()).toMatchObject({ visible: true, ...defaultPos });
    const off = make();
    saveAndLoad(make(), off, false, { minimap: { open: true, pos: { x: 7, y: 90 } } });
    expect(off.visible).toBe(false);
  });

  /** 24×20 맵(지도 144×120), 창 (0,0), 스크롤은 host 가 들고 있다. */
  const dragHost = (accepts = true) => {
    const st = { scroll: { x: 96, y: 48 }, sets: [] as { x: number; y: number }[] };
    const m = new MinimapView({
      grid: () => ({ w: 24, h: 20 }), scroll: () => st.scroll, units: () => [], screen: () => ({ left: 0, top: 0, right: 150, bottom: 480 }), // 폭이 모자라 창이 (0,0) 으로 당겨진다
      setScroll: (x, y) => {
        st.sets.push({ x, y });
        st.scroll = { x, y };
      },
      acceptsInput: () => accepts,
    });
    m.show();
    expect(m.debugState()).toMatchObject({ x: 0, y: 0, map: { x: 3, y: 3 + MINIMAP_TITLE_H } });
    // 지도 안 (mx, my) → 창 좌표(테두리 3 + 제목 19)
    const at = (mx: number, my: number): [number, number] => [3 + mx, 3 + MINIMAP_TITLE_H + my];
    return { m, st, at };
  };

  it('흰 사각형 밖을 누르면 아무 일도 없다 — 누른 곳으로 화면이 가지 않는다(0x462c71)', () => {
    const { m, st, at } = dragHost();
    // 흰 사각형 = (12, 6)~(90, 54)
    expect(m.pointerDown(...at(120, 100))).toBe(true); // 창이 클릭을 먹어 맵으로 새지 않는다
    m.pointerMove(...at(130, 110));
    m.pointerUp(0, 0);
    expect(st.sets).toEqual([]);
  });

  it('흰 사각형을 끌면 6 px 단위로 따라오고, 놓을 때 그 자리 × 8 로 맵을 옮긴다(0x462e82·0x463117)', () => {
    const { m, st, at } = dragHost();
    m.pointerDown(...at(20, 10));
    m.pointerMove(...at(33, 21)); // +13, +11 → +12, +6
    expect(st.sets).toEqual([]); // 끄는 동안은 맵이 움직이지 않는다
    m.pointerUp(0, 0);
    expect(st.sets).toEqual([{ x: (12 + 12) * 8, y: (6 + 6) * 8 }]);
  });

  it('끌어도 지도 밖으로는 안 나가고, 포인터가 지도 밖으로 나가면 끌기를 그만둔다', () => {
    const { m, st, at } = dragHost();
    m.pointerDown(...at(20, 10));
    m.pointerMove(...at(143, 119)); // 오른쪽 아래 끝까지 — 사각형은 (144−78, 120−48) 에서 멈춘다
    m.pointerUp(0, 0);
    expect(st.sets).toEqual([{ x: 66 * 8, y: 72 * 8 }]);
    const b = dragHost();
    b.m.pointerDown(...b.at(20, 10));
    b.m.pointerMove(...b.at(40, 20));
    b.m.pointerMove(...b.at(150, 20)); // 지도 밖
    b.m.pointerUp(0, 0);
    expect(b.st.sets).toEqual([]);
  });

  it('사각형 오른쪽·아래 끝은 x + w − 1 까지(0x462c71), 지도 오른쪽 끝(크기 − 1)을 넘으면 끌기를 그만둔다(0x463060)', () => {
    const a = dragHost();
    a.m.pointerDown(...a.at(90, 30)); // 사각형 = 12..89 — 90 은 밖
    a.m.pointerMove(...a.at(110, 40));
    a.m.pointerUp(0, 0);
    expect(a.st.sets).toEqual([]);
    const b = dragHost();
    b.m.pointerDown(...b.at(89, 53)); // 오른쪽 아래 끝 칸(포함)
    b.m.pointerMove(...b.at(103, 61));
    b.m.pointerMove(...b.at(144, 61)); // 지도 너비 144 = 밖(0..143)
    b.m.pointerUp(0, 0);
    expect(b.st.sets).toEqual([]);
  });

  it('끌어서 갈 수 있는 스크롤 상한 = (맵 px − 624, 맵 px − 384) = 화면 맞춤 상한(W − 13, H − 8 칸)(0x462e82)', () => {
    const { m, st, at } = dragHost();
    m.pointerDown(...at(20, 10));
    m.pointerMove(...at(143, 119));
    m.pointerUp(0, 0);
    expect(st.sets).toEqual([{ x: 24 * 48 - 624, y: 20 * 48 - 384 }]);
    expect(24 * 48 - 624).toBe((24 - 13) * 48);
  });

  it('흰 사각형 왼쪽 위 = 스크롤 × 6 / 48 버림(0x44c7ab)', () => {
    expect(minimapViewport({ x: 15, y: 7 })).toEqual({ x: 1, y: 0, w: 78, h: 48 });
  });

  it('아군 차례 입력 중이 아니면(전투 상태 +0x520 = 0) 지도를 끌 수 없다', () => {
    const { m, st, at } = dragHost(false);
    expect(m.pointerDown(...at(20, 10))).toBe(true);
    m.pointerMove(...at(50, 30));
    m.pointerUp(0, 0);
    expect(st.sets).toEqual([]);
  });

  it('창 사각형 밖 클릭은 먹지 않는다(맵으로 넘어간다)', () => {
    const m = make();
    m.show();
    m.pointerDown(defaultPos.x + 10, 8);
    m.pointerMove(110, 108);
    m.pointerUp(110, 108);
    const { w, h } = m.debugState();
    const W = w + 6;
    const H = h + MINIMAP_TITLE_H + 6;
    for (const [x, y] of [[99, 100], [100, 99], [100 + W, 100], [100, 100 + H]] as const) expect(m.pointerDown(x, y)).toBe(false);
    expect(m.contains(100 + W - 1, 100 + H - 1)).toBe(true);
  });

  const at = (m: MinimapView): { x: number; y: number } => {
    const { x, y } = m.debugState();
    return { x, y };
  };
  /** 제목 막대를 잡아 (dx, dy) 만큼 끈다. */
  const dragBy = (m: MinimapView, dx: number, dy: number): void => {
    const p = at(m);
    m.pointerDown(p.x + 30, p.y + 8);
    m.pointerMove(p.x + 30 + dx, p.y + 8 + dy);
    m.pointerUp(p.x + 30 + dx, p.y + 8 + dy);
  };

  it('제목 막대로 게임 화면 밖 어디로든 옮기고, 닫았다 열어도 그 자리(MoveWindow 는 전투 시작 0x44c9cf 뿐)', () => {
    const m = make();
    m.show();
    dragBy(m, 100, 300);
    expect(at(m)).toEqual({ x: 724, y: 300 });
    m.hide();
    m.openFromMenu();
    expect(at(m)).toEqual({ x: 724, y: 300 });
    m.reset(); // 다음 전투·불러오기
    m.show();
    expect(at(m)).toEqual(defaultPos);
  });

  it('끄는 포인터는 브라우저에 보이는 영역 안에 묶인다', () => {
    const m = make();
    m.show();
    dragBy(m, 5000, 5000);
    expect(at(m)).toEqual({ x: 1000 - 1 - 30, y: 600 - 1 - 8 });
  });

  it('브라우저 폭이 바뀌면 기본 자리는 다시 붙고, 옮긴 창은 화면 밖으로 사라지지 않다가 넓어지면 제자리', () => {
    let right = 1000;
    const screen = () => ({ ...WIDE, right });
    const m = make(screen);
    m.show();
    right = 700;
    m.layout();
    expect(at(m)).toEqual({ x: 550, y: 0 });
    right = 1000;
    m.layout();
    expect(at(m)).toEqual({ x: 624, y: 0 });
    dragBy(m, 200, 10);
    right = 700;
    m.layout();
    expect(at(m)).toEqual({ x: 660, y: 10 });
    right = 1000;
    m.layout();
    expect(at(m)).toEqual({ x: 824, y: 10 });
  });

  it('닫기는 × 위에서 누르고 × 위에서 놓을 때만', () => {
    const m = make();
    m.show();
    const c = minimapCloseRect(150);
    const x = defaultPos.x + c.x + 8;
    const y = c.y + 7;
    m.pointerDown(x, y);
    m.pointerMove(x - 60, y);
    m.pointerUp(x - 60, y);
    expect(m.debugState()).toMatchObject({ visible: true, ...defaultPos });
    m.pointerDown(x, y);
    expect(m.visible).toBe(true);
    m.pointerUp(x, y);
    expect(m.visible).toBe(false);
  });

  it('자동 표시(SW_SHOWNA)·선택지에서는 비활성 제목 막대, 메뉴로 열거나 누르면 활성', async () => {
    const m = make();
    m.show();
    expect(m.active).toBe(false);
    await m.duringChoice(async () => expect(m.active).toBe(false));
    m.openFromMenu();
    expect(m.active).toBe(true);
    m.hide();
    m.show();
    expect(m.active).toBe(false);
  });

  it('가려진 동안(일기토·페이드)은 클릭을 받지 않고 끌던 것도 그만둔다', () => {
    const m = make();
    m.show();
    m.pointerDown(defaultPos.x + 30, 8);
    m.setSuppressed(true);
    expect(m.pointerMove(300, 300)).toBe(false);
    expect(m.contains(defaultPos.x + 30, 8)).toBe(false);
    m.setSuppressed(false);
    expect(m.debugState()).toMatchObject({ visible: true, ...defaultPos });
  });
});
