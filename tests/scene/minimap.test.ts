// 「전장 지도」 계산(vid-hud D18). SMLMAP = 배경의 1/8(칸 6px).
import { describe, expect, it } from 'vitest';
import { Faction, NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import { MinimapView } from '../../src/scene/hud/minimapView.js';
import { MINIMAP_COLORS, MINIMAP_TITLE_H, minimapDefaultPos, minimapDots, minimapSize, minimapViewport, scrollForMinimapClick } from '../../src/scene/hud/minimap.js';

describe('전장 지도', () => {
  it('크기 = 칸 수 × 6', () => {
    expect(minimapSize(20, 30)).toEqual({ w: 120, h: 180 });
  });
  it('흰 사각형 = 스크롤/8, 맵 뷰 640×400 → 80×50', () => {
    expect(minimapViewport({ x: 192, y: 96 })).toEqual({ x: 24, y: 12, w: 80, h: 50 });
  });
  it('유닛 점: 맵 위 유닛만, 아군 빨강·우군 주황·적군 파랑', () => {
    const dots = minimapDots([
      { x: 1, y: 2, faction: Faction.Player, status: UnitStatus.OnMap, personId: 0 },
      { x: 3, y: 4, faction: Faction.Ally, status: UnitStatus.OnMap, personId: 1 },
      { x: 5, y: 6, faction: Faction.Enemy, status: UnitStatus.OnMap, personId: 2 },
      { x: 7, y: 8, faction: Faction.Enemy, status: UnitStatus.Retreated, personId: 3 },
      { x: 9, y: 9, faction: Faction.Enemy, status: UnitStatus.OnMap, personId: NO_PERSON },
    ]);
    expect(dots).toEqual([
      { x: 6, y: 12, size: 6, color: MINIMAP_COLORS.player },
      { x: 18, y: 24, size: 6, color: MINIMAP_COLORS.ally },
      { x: 30, y: 36, size: 6, color: MINIMAP_COLORS.enemy },
    ]);
  });
  it('누른 곳이 맵 뷰 가운데로(맵 밖으로는 안 나감)', () => {
    // 20×20 맵(960²): (60, 60) → 480−320, 480−200 = (160, 280)
    expect(scrollForMinimapClick(60, 60, 20, 20)).toEqual({ x: 160, y: 280 });
    expect(scrollForMinimapClick(0, 0, 20, 20)).toEqual({ x: 0, y: 0 });
    expect(scrollForMinimapClick(200, 200, 20, 20)).toEqual({ x: 960 - 640, y: 960 - 400 });
  });
  it('처음 자리 = 맵 뷰 오른쪽 위', () => {
    const p = minimapDefaultPos(20, 20, 0, 56);
    expect(p.y).toBe(60);
    expect(p.x + 120 + 6).toBeLessThanOrEqual(640);
  });
});

describe('MinimapView 저장·복원', () => {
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

  it('닫아 둔 창은 불러와도 닫힌 채이고, 다시 열면 옮겨 둔 자리에 뜬다', () => {
    const a = make();
    a.show();
    a.pointerDown(a.savedState().pos!.x + 10, a.savedState().pos!.y + 8); // 제목 막대 끌기
    a.pointerMove(110, 208);
    a.pointerUp();
    a.hide();
    const saved = JSON.parse(JSON.stringify(a.savedState()));
    const b = make();
    b.restore(saved, true);
    expect(b.visible).toBe(false);
    b.toggle();
    expect(b.savedState()).toEqual({ open: true, pos: { x: 100, y: 200 } });
  });

  it('열어 둔 창은 자동 표시를 꺼도 열린다', () => {
    const b = make();
    b.restore({ open: true, pos: { x: 5, y: 60 } }, false);
    expect(b.savedState()).toEqual({ open: true, pos: { x: 5, y: 60 } });
  });

  it('상태가 없는 옛 저장은 자동 표시 설정을 따른다', () => {
    const on = make();
    on.restore(undefined, true);
    expect(on.visible).toBe(true);
    const off = make();
    off.restore(undefined, false);
    expect(off.visible).toBe(false);
  });

  it('창 사각형 밖 클릭은 먹지 않는다(맵으로 넘어간다)', () => {
    const m = make();
    m.restore({ open: true, pos: { x: 100, y: 100 } }, true);
    const { w, h } = m.debugState();
    const W = w + 6;
    const H = h + MINIMAP_TITLE_H + 6;
    for (const [x, y] of [[99, 100], [100, 99], [100 + W, 100], [100, 100 + H]] as const) expect(m.pointerDown(x, y)).toBe(false);
    expect(m.contains(100 + W - 1, 100 + H - 1)).toBe(true);
  });
});
