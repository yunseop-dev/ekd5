// 화면·HUD 보정(compare-s01 C03·C09·C11·B05·B12·D-T4)의 순수 로직.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BATTLE_TITLE_MS } from '../../src/scene/battleTitleCard.js';
import { DUEL_PATTERN_OFFSET } from '../../src/scene/duelView.js';
import { applyCanvasClip, visibleCanvasSize } from '../../src/scene/hud/canvasClip.js';
import { battleEmptyCells } from '../../src/scene/hud/frameView.js';
import { LOOT_TILE_OFFSET } from '../../src/scene/hud/lootStrip.js';
import { SETTINGS_WINDOW_POS } from '../../src/scene/hud/windows.js';
import { LOOT_STRIP_H, LOOT_STRIP_W, LOOT_TITLE, lootPlan, lootStripPos, victoryPlan } from '../../src/scene/victoryScreen.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

describe('C11 전리품 화면(`0x44d09c`)', () => {
  it('보상금 클릭 대기 뒤 글자를 걷고 「전리품」 제목 → 띠 → 대기 → 체크 걷기', () => {
    const p = victoryPlan(1100, ['가죽투구'], false, 624, 440);
    const kinds = p.map((s) => s.kind);
    const iClear = kinds.indexOf('clearText');
    expect(iClear).toBeGreaterThan(kinds.indexOf('waitClick'));
    const title = p[iClear + 1];
    expect(title?.kind === 'text' && title.item.text).toBe(LOOT_TITLE);
    const strips = p.filter((s) => s.kind === 'lootStrip');
    expect(strips).toHaveLength(1);
    expect(kinds[kinds.length - 1]).toBe('restore');
    // 예전의 작은 「전리품 가죽투구」 한 줄 글자는 없다.
    expect(p.some((s) => s.kind === 'text' && s.item.text.startsWith('전리품 '))).toBe(false);
  });

  it('전리품이 없으면 전리품 화면도 없다', () => {
    const p = victoryPlan(800, [], false, 624, 440);
    expect(p.some((s) => s.kind === 'clearText' || s.kind === 'lootStrip')).toBe(false);
    expect(lootPlan([], 624, 440)).toEqual([]);
  });

  it('띠: 256×48, 가로 가운데, 0x60 간격, 3개 미만이면 0x60 아래에서 시작', () => {
    expect([LOOT_STRIP_W, LOOT_STRIP_H]).toEqual([256, 48]);
    const one = lootStripPos(0, 1, 624, 440);
    expect(one).toEqual({ x: 184, y: 268 }); // 검각 영상(2개)의 첫 띠 위 ≈ 268
    const three = [0, 1, 2].map((i) => lootStripPos(i, 3, 624, 440));
    expect(three[0]!.y).toBe(one.y - 0x60);
    expect(three[2]!.y - three[1]!.y).toBe(0x60);
    expect(three[2]!.y + LOOT_STRIP_H).toBeLessThanOrEqual(440);
  });
});

describe('C03 전투 전 빈 띠 칸', () => {
  it('전투 이름·턴 라벨 자리 + 날씨 자리(216×50)', () => {
    const cells = battleEmptyCells();
    expect(cells).toHaveLength(3);
    expect(cells[2]).toEqual({ x: 406, y: 2, w: 216, h: 50 });
  });
});

describe('B12 전투 타이틀 길이', () => {
  it('영상 1680~1683.75 s ≈ 3.75 s', () => {
    expect(BATTLE_TITLE_MS).toBe(3750);
  });
});

describe('B05 환경설정 창 위치', () => {
  it('왼쪽 ≈ 게임 x 286, 창 전체가 캔버스 안', () => {
    expect(SETTINGS_WINDOW_POS.x).toBeGreaterThan(280);
    expect(SETTINGS_WINDOW_POS.x + 290).toBeLessThanOrEqual(640);
    expect(SETTINGS_WINDOW_POS.y + 353).toBeLessThanOrEqual(480);
  });
});

describe('D-T4 창 아래 자르기', () => {
  it('마을 640×440, 타이틀 640×456, 전투 624×440(`0x47dce7`), 밖으로 넘치는 창이 있으면 그 끝까지', () => {
    expect(visibleCanvasSize('town', [])).toEqual({ w: 640, h: 440 });
    expect(visibleCanvasSize('title', [])).toEqual({ w: 640, h: 456 });
    expect(visibleCanvasSize('battle', [])).toEqual({ w: 624, h: 440 });
    expect(visibleCanvasSize('battle', [{ right: 300, bottom: 470 }])).toEqual({ w: 624, h: 470 }); // 행동 메뉴가 창 밖으로 넘친 때
    expect(visibleCanvasSize('battle', [{ right: 631.5, bottom: 300 }])).toEqual({ w: 632, h: 440 });
    expect(visibleCanvasSize('town', [{ right: 700, bottom: 600 }])).toEqual({ w: 640, h: 480 });
  });

  it('바깥 틀 폭은 본 창 폭(전투 624 → 936 px)이고, 넘친 창이 떠도 틀은 그대로, 마을로 가면 원래대로', () => {
    const frame = { style: { width: '' } };
    const canvas = { style: { clipPath: '', marginBottom: '' }, parentElement: frame } as unknown as HTMLCanvasElement;
    applyCanvasClip(canvas, { w: 624, h: 440 }, 624);
    expect(canvas.style).toMatchObject({ clipPath: 'inset(0px 24px 60px 0px)', marginBottom: '-60px' });
    expect(frame.style.width).toBe('936px');
    applyCanvasClip(canvas, { w: 640, h: 480 }, 624);
    expect(canvas.style).toMatchObject({ clipPath: '', marginBottom: '' });
    expect(frame.style.width).toBe('936px');
    applyCanvasClip(canvas, { w: 640, h: 440 }, 640);
    expect(canvas.style).toMatchObject({ clipPath: 'inset(0px 0px 60px 0px)', marginBottom: '-60px' });
    expect(frame.style.width).toBe('960px');
  });
});

const markPath = `${DATA_DIR}/MARK.E5`;
describe.skipIf(!hasDataDir || !existsSync(markPath))('MARK.E5 조각 오프셋(실데이터)', () => {
  it('일기토 바탕 48×48(0x1a8c0)·전리품 양피지 32×48(0x18dc0)이 파일 안에 있고 비어 있지 않다', () => {
    const m = new Uint8Array(readFileSync(markPath));
    const duel = m.subarray(DUEL_PATTERN_OFFSET, DUEL_PATTERN_OFFSET + 48 * 48);
    const loot = m.subarray(LOOT_TILE_OFFSET, LOOT_TILE_OFFSET + 32 * 48);
    expect(duel.length).toBe(48 * 48);
    expect(loot.length).toBe(32 * 48);
    expect(new Set(duel).size).toBeGreaterThan(2);
    expect(new Set(loot).size).toBeGreaterThan(2);
  });
});
