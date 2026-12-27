// 「전장 지도」 계산(vid-hud D18). SMLMAP = 배경의 1/8(칸 6px).
import { describe, expect, it } from 'vitest';
import { Faction, NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import { MinimapView } from '../../src/scene/hud/minimapView.js';
import { DEFAULT_SETTINGS, saveSettings } from '../../src/scene/hud/gameSettings.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import type { BattleViewState } from '../../src/scene/renderer.js';
import { MINIMAP_COLORS, MINIMAP_TITLE_H, minimapDefaultPos, minimapDots, minimapSize, minimapViewport } from '../../src/scene/hud/minimap.js';

describe('전장 지도', () => {
  it('크기 = 칸 수 × 6', () => {
    expect(minimapSize(20, 30)).toEqual({ w: 120, h: 180 });
  });
  it('흰 사각형 = 스크롤/8, 맵 뷰 640×400 → 80×50', () => {
    expect(minimapViewport({ x: 192, y: 96 })).toEqual({ x: 24, y: 12, w: 80, h: 50 });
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
  it('처음 자리 = 클라이언트 맨 위·오른쪽 끝(0x44c9cf: (뷰 너비, 0) 을 작업 영역 안으로 당김)', () => {
    const p = minimapDefaultPos(20, 20, 0, 56);
    expect(p.y).toBe(0);
    expect(p.x + 120 + 6).toBe(640);
  });
});

describe('MinimapView 열기·불러오기', () => {
  const make = (): MinimapView =>
    new MinimapView({ grid: () => ({ w: 24, h: 20 }), scroll: () => ({ x: 0, y: 0 }), units: () => [], setScroll: () => {}, viewOrigin: () => ({ x: 0, y: 40 }) });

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
  const defaultPos = minimapDefaultPos(24, 20, 0, 40);
  /** 옮긴 뒤 닫아 둔 창. */
  const movedAndClosed = (): MinimapView => {
    const m = make();
    m.show();
    m.pointerDown(defaultPos.x + 10, defaultPos.y + 8); // 제목 막대 끌기
    m.pointerMove(110, 208);
    m.pointerUp();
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
      grid: () => ({ w: 24, h: 20 }), scroll: () => st.scroll, units: () => [], viewOrigin: () => ({ x: 0, y: 40 }),
      setScroll: (x, y) => {
        st.sets.push({ x, y });
        st.scroll = { x, y };
      },
      acceptsInput: () => accepts,
    });
    m.show();
    m.container.position.set(0, 0);
    // 지도 안 (mx, my) → 창 좌표(테두리 3 + 제목 16)
    const at = (mx: number, my: number): [number, number] => [3 + mx, 3 + MINIMAP_TITLE_H + my];
    return { m, st, at };
  };

  it('흰 사각형 밖을 누르면 아무 일도 없다 — 누른 곳으로 화면이 가지 않는다(0x462c71)', () => {
    const { m, st, at } = dragHost();
    // 흰 사각형 = (12, 6)~(92, 56)
    expect(m.pointerDown(...at(120, 100))).toBe(true); // 창이 클릭을 먹어 맵으로 새지 않는다
    m.pointerMove(...at(130, 110));
    m.pointerUp();
    expect(st.sets).toEqual([]);
  });

  it('흰 사각형을 끌면 6 px 단위로 따라오고, 놓을 때 그 자리 × 8 로 맵을 옮긴다(0x462e82·0x463117)', () => {
    const { m, st, at } = dragHost();
    m.pointerDown(...at(20, 10));
    m.pointerMove(...at(33, 21)); // +13, +11 → +12, +6
    expect(st.sets).toEqual([]); // 끄는 동안은 맵이 움직이지 않는다
    m.pointerUp();
    expect(st.sets).toEqual([{ x: (12 + 12) * 8, y: (6 + 6) * 8 }]);
  });

  it('끌어도 지도 밖으로는 안 나가고, 포인터가 지도 밖으로 나가면 끌기를 그만둔다', () => {
    const { m, st, at } = dragHost();
    m.pointerDown(...at(20, 10));
    m.pointerMove(...at(143, 119)); // 오른쪽 아래 끝까지 — 사각형은 (144−80, 120−50) 에서 멈춘다
    m.pointerUp();
    expect(st.sets).toEqual([{ x: 64 * 8, y: 70 * 8 }]);
    const b = dragHost();
    b.m.pointerDown(...b.at(20, 10));
    b.m.pointerMove(...b.at(40, 20));
    b.m.pointerMove(...b.at(150, 20)); // 지도 밖
    b.m.pointerUp();
    expect(b.st.sets).toEqual([]);
  });

  it('사각형 오른쪽·아래 끝은 x + w − 1 까지(0x462c71), 지도 오른쪽 끝(크기 − 1)을 넘으면 끌기를 그만둔다(0x463060)', () => {
    const a = dragHost();
    a.m.pointerDown(...a.at(92, 30)); // 사각형 = 12..91 — 92 는 밖
    a.m.pointerMove(...a.at(110, 40));
    a.m.pointerUp();
    expect(a.st.sets).toEqual([]);
    const b = dragHost();
    b.m.pointerDown(...b.at(91, 55)); // 오른쪽 아래 끝 칸(포함)
    b.m.pointerMove(...b.at(103, 61));
    b.m.pointerMove(...b.at(144, 61)); // 지도 너비 144 = 밖(0..143)
    b.m.pointerUp();
    expect(b.st.sets).toEqual([]);
  });

  it('끌어서 갈 수 있는 스크롤 상한 = (맵 px − 640, 맵 px − 400) — 화면 맞춤 상한(W − 13, H − 8 칸)보다 16 px 작다(0x462e82)', () => {
    const { m, st, at } = dragHost();
    m.pointerDown(...at(20, 10));
    m.pointerMove(...at(143, 119));
    m.pointerUp();
    expect(st.sets).toEqual([{ x: 24 * 48 - 640, y: 20 * 48 - 400 }]);
    expect(24 * 48 - 640).toBe((24 - 13) * 48 - 16);
  });

  it('흰 사각형 왼쪽 위 = 스크롤 × 6 / 48 버림(0x44c7ab)', () => {
    expect(minimapViewport({ x: 15, y: 7 })).toEqual({ x: 1, y: 0, w: 80, h: 50 });
  });

  it('아군 차례 입력 중이 아니면(전투 상태 +0x520 = 0) 지도를 끌 수 없다', () => {
    const { m, st, at } = dragHost(false);
    expect(m.pointerDown(...at(20, 10))).toBe(true);
    m.pointerMove(...at(50, 30));
    m.pointerUp();
    expect(st.sets).toEqual([]);
  });

  it('창 사각형 밖 클릭은 먹지 않는다(맵으로 넘어간다)', () => {
    const m = make();
    m.show();
    m.container.position.set(100, 100);
    const { w, h } = m.debugState();
    const W = w + 6;
    const H = h + MINIMAP_TITLE_H + 6;
    for (const [x, y] of [[99, 100], [100, 99], [100 + W, 100], [100, 100 + H]] as const) expect(m.pointerDown(x, y)).toBe(false);
    expect(m.contains(100 + W - 1, 100 + H - 1)).toBe(true);
  });
});
