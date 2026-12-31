// 환경설정 저장: 시작 메뉴에서 기본값(`0x40cfef`), 세이브에 들어감(`0x40d3d8`), 창 무늬만 공용(`0x40b367`).
import { afterEach, describe, expect, it } from 'vitest';
import { createSaveSlot } from '../../src/app/saveData.js';
import { startMenuFlow } from '../../src/app/gameLoop.js';
import { DEFAULT_SETTINGS, DIALOG_TYPE_NAMES, applySavedSettings, getSettings, resetSettings, saveSettings, savedSettings } from '../../src/scene/hud/gameSettings.js';
import { HudAssets } from '../../src/scene/hud/assets.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

afterEach(() => saveSettings({ ...DEFAULT_SETTINGS }));

const changed = { bgm: false, se: true, autoMaximize: false, autoMinimap: false, keepDialog: false, messageWait: 2, moveSpeed: 0, dialogType: 3 } as const;

describe('환경설정', () => {
  it('기본값: 체크 다섯 개 모두 켬(0xf800), 보통 · 보통', () => {
    expect(DEFAULT_SETTINGS).toEqual({ bgm: true, se: true, autoMaximize: true, autoMinimap: true, keepDialog: true, messageWait: 1, moveSpeed: 1, dialogType: 0 });
    expect(DIALOG_TYPE_NAMES).toEqual(['타이프 1', '타이프 2', '타이프 3', '타이프 4', '무늬 없음']);
  });
  it('세이브에는 창 무늬가 들어가지 않는다', () => {
    saveSettings({ ...changed });
    const saved = savedSettings();
    expect(saved).not.toHaveProperty('dialogType');
    expect(createSaveSlot(new GameState(), { settings: saved }).settings).toEqual(saved);
  });
  it('불러오면 그 세이브의 설정이 돌아오고, 창 무늬는 지금 것을 유지한다', () => {
    saveSettings({ ...changed });
    const saved = savedSettings();
    saveSettings({ ...DEFAULT_SETTINGS, dialogType: 1 });
    applySavedSettings(saved);
    expect(getSettings()).toEqual({ ...changed, dialogType: 1 });
  });
  it('설정이 없는 옛 세이브는 기본값', () => {
    saveSettings({ ...changed });
    applySavedSettings(undefined);
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, dialogType: 3 });
  });
  it('시작 메뉴를 열 때: 창 무늬만 남기고 기본값', () => {
    saveSettings({ ...changed });
    resetSettings();
    expect(getSettings()).toEqual({ ...DEFAULT_SETTINGS, dialogType: 3 });
  });
  it('시작 메뉴에서 불러오기를 고르면 슬롯의 설정을 건다', async () => {
    const state = new GameState();
    const slot = { gameState: createSaveSlot(new GameState()).gameState, settings: { ...savedSettings(), keepDialog: false, messageWait: 2 as const } };
    const r = new FakeRenderer({ startMenuAnswers: [{ kind: 'load', slot: 0 }] });
    expect(await startMenuFlow(r, state, { loadSlot: () => slot })).toBe(true);
    expect(getSettings()).toMatchObject({ keepDialog: false, messageWait: 2 });
  });
});

describe('창 무늬(HudAssets)', () => {
  const make = (): HudAssets => {
    const h = new HudAssets({ read: async () => new Uint8Array() });
    const logo = Array.from({ length: 12 }, (_, i) => new Uint8Array(48 * 48).fill(i));
    Object.assign(h, { logo, exe: null, cmdDll: null, mark: null, sortie: null, loaded: true });
    h.setPalette(Array.from({ length: 256 }, (_, i) => [i, i, i] as [number, number, number]));
    return h;
  };
  const first = (h: HudAssets, t = h.windowPattern()): number => (t!.source.resource as Uint8Array)[0]!;
  it('타이프 1~4 = LOGO.E5[8~11], 무늬 없음 = 단추 표면색', () => {
    const h = make();
    const got = [0, 1, 2, 3, 4].map((n) => (h.setWindowType(n), first(h)));
    expect(got).toEqual([8, 9, 10, 11, 0xc0]);
  });
  it('무늬 없음이면 목록 줄은 단색, 선택지·일기토 바탕은 앞서 고른 무늬가 남는다', () => {
    const h = make();
    h.setWindowType(2);
    h.setWindowType(4);
    expect(first(h, h.rowPattern(0x15))).toBe(0x15);
    expect(h.windowTile()!.data[0]).toBe(10);
  });
});
