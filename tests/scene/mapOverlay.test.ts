// 맵 위 큰 글자 위치 계산(순수): mergefix 회귀 — HUD 틀(vid-hud)이 맵 뷰를 아래로 옮기고 줄였는데, 글자 연출(vid-dialog)은
// 고정 CLIENT_W/CLIENT_H(0,0)-(640,440)를 그대로 써서 top:0 글자(「작전 종료」·「승리조건」·턴 배너)가 툴바 뒤에 가려졌다
// (mapOverlay.ts textPosition 없이 shadowText 안에서 직접 CLIENT_* 상수를 썼던 버전). 지금은 MapOverlay.play 가
// hooks.view()(= battleView.ts 의 BATTLE_VIEW_*, 실제 맵 뷰 사각형)를 shadowText 에 넘긴다 — 그 사각형 기준 좌표를 검증한다.
import { describe, expect, it } from 'vitest';
import { textPosition } from '../../src/scene/mapOverlay.js';
import type { OverlayText } from '../../src/scene/turnBanner.js';

const mapView = { x: 0, y: 56, w: 640, h: 400 }; // BATTLE_VIEW_X/Y/W/H (vid-hud 병합 뒤 실제 맵 뷰)

describe('textPosition — 글자 위치는 고정 화면이 아니라 넘겨받은 뷰 사각형 기준', () => {
  it('align left, top:0 은 뷰의 위쪽(y = rect.y)에 온다 — 툴바(0~56) 뒤가 아니다', () => {
    const item: OverlayText = { text: '승리조건', size: 32, align: 'left', top: 0, colors: [0, 0, 0] };
    expect(textPosition(item, mapView, 0)).toEqual({ x: 4, y: 56 });
  });

  it('align center 는 뷰의 가로 가운데 + (top + 뷰 높이)/2 — 뷰 바깥(y<0 이나 y>480)으로 새지 않는다', () => {
    const title: OverlayText = { text: '작전 종료', size: 64, align: 'center', top: 0, colors: [0, 0, 0] };
    const reward: OverlayText = { text: '보상금  1000', size: 64, align: 'center', top: 4 * 64, colors: [0, 0, 0] };
    expect(textPosition(title, mapView, 0)).toEqual({ x: 320, y: 56 + 200 });
    expect(textPosition(reward, mapView, 0)).toEqual({ x: 320, y: 56 + 328 });
    // 둘 다 실제 맵 뷰(56~456) 안에 있다.
    for (const p of [textPosition(title, mapView, 0), textPosition(reward, mapView, 0)]) {
      expect(p.y).toBeGreaterThanOrEqual(mapView.y);
      expect(p.y).toBeLessThanOrEqual(mapView.y + mapView.h);
    }
  });

  it('그림자 오프셋(+2,+1,+0)은 x·y 모두에 더해진다', () => {
    const item: OverlayText = { text: 'x', size: 10, align: 'left', top: 10, colors: [0, 0, 0] };
    expect(textPosition(item, mapView, 2)).toEqual({ x: 6, y: 68 });
  });

  it('rect 가 기본값(화면 전체, 장 화면·전투 타이틀 카드)일 때도 그대로 동작한다', () => {
    const fullScreen = { x: 0, y: 0, w: 640, h: 440 };
    const item: OverlayText = { text: '제1장', size: 64, align: 'center', top: 0, colors: [0, 0, 0] };
    expect(textPosition(item, fullScreen, 0)).toEqual({ x: 320, y: 220 });
  });
});
