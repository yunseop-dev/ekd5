// 「전장 지도」 계산(vid-hud D18). SMLMAP = 배경의 1/8(칸 6px).
import { describe, expect, it } from 'vitest';
import { Faction, NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import { MINIMAP_COLORS, minimapDefaultPos, minimapDots, minimapSize, minimapViewport, scrollForMinimapClick } from '../../src/scene/hud/minimap.js';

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
