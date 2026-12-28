// 전투 화면 연출: 목표 지역 깜빡임(`0x45c0c7`), 날씨 바뀜(`0x44c102`), 책략 이름 띠(`0x431a4d`), 선택지 누름 색(`0x430998`).
// PixiRenderer 는 띄우지 않고 메서드만 가짜 this 로 부른다.
import { Container, Graphics, Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import { WEATHER_FRAME_MS, WeatherView } from '../../src/scene/weatherView.js';

type Any = Record<string, any>;
const proto = PixiRenderer.prototype as unknown as Any;

beforeEach(() => {
  vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('목표 지역(0x5b)', () => {
  const make = (): Any => {
    const r = Object.create(proto) as Any;
    const g = new Graphics();
    Object.assign(r, {
      battleViewVisible: true,
      battleArt: { checker: vi.fn(() => null) },
      targetAreaGfx: g,
      scrolls: [],
      battleScrollTo: async (x: number, y: number) => void r.scrolls.push([x, y]),
    });
    return r;
  };
  const drawn = (r: Any): boolean => r.targetAreaGfx.context.instructions.length > 0;

  it('화면을 옮기고 0.5초 켜고 0.5초 끄기를 세 번 — 3초 뒤 아무것도 남지 않는다', async () => {
    const r = make();
    let ended = false;
    void r.battleTargetArea({ x1: 11, y1: 3, x2: 12, y2: 7, persistent: true }).then(() => (ended = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(r.scrolls).toEqual([[11, 5]]);
    expect(r.battleArt.checker).toHaveBeenCalledWith(0x28);
    const seen: boolean[] = [];
    await vi.advanceTimersByTimeAsync(250);
    for (let i = 0; i < 6; i++) {
      seen.push(drawn(r));
      expect(ended).toBe(false);
      await vi.advanceTimersByTimeAsync(500);
    }
    expect(seen).toEqual([true, false, true, false, true, false]);
    expect(ended).toBe(true);
    expect(drawn(r)).toBe(false);
  });

  it('뒤집힌 좌표면 화면도 옮기지 않는다', async () => {
    const r = make();
    await r.battleTargetArea({ x1: 9, y1: 1, x2: 2, y2: 5, persistent: true });
    expect(r.scrolls).toEqual([]);
  });
});

describe('날씨 그림', () => {
  it('500 ms 마다 한 장, 바뀌는 동안에는 이전 그림에서 멈췄다가 프레임을 이어 새 그림으로', async () => {
    const v = new WeatherView();
    v.start(0);
    v.tick(WEATHER_FRAME_MS - 1);
    expect(v.state.frame).toBe(0);
    v.tick(1);
    expect(v.state).toEqual({ kind: 0, frame: 1, changing: false });
    let finish!: () => void;
    const done = v.change(2, () => new Promise<void>((ok) => (finish = ok)));
    v.tick(5000);
    expect(v.state).toEqual({ kind: 0, frame: 1, changing: true });
    finish();
    await done;
    expect(v.state).toEqual({ kind: 2, frame: 1, changing: false });
    v.tick(WEATHER_FRAME_MS);
    expect(v.state.frame).toBe(2);
    expect(WEATHER_FRAME_MS).toBe(500);
  });

  it('바뀌는 연출은 날씨 창 가운데 (108, 25) 의 MEFF[종류 + 0x34]', async () => {
    const r = Object.create(proto) as Any;
    const played: unknown[] = [];
    const weatherView = new WeatherView();
    Object.assign(r, { battleViewVisible: true, weatherView, battleFx: { playMeffIn: async (_l: Container, ...a: unknown[]) => void played.push(a) } });
    await r.battleWeatherChanged({ fromStage: 1, toStage: 2, fromKind: 0, toKind: 1, kindChanged: true });
    expect(played).toEqual([[0x35, 108, 25]]);
    expect(weatherView.state.kind).toBe(1);
  });
});

describe('책략 이름 자막', () => {
  const make = (stripMs: number): Any => {
    const r = Object.create(proto) as Any;
    Object.assign(r, { battleViewVisible: true, strips: [], showStripBanner: (text: string) => (r.strips.push(text), new Promise<void>((ok) => setTimeout(ok, stripMs))) });
    return r;
  };
  const time = async (r: Any): Promise<number> => {
    const from = performance.now();
    let end = -1;
    void r.battleTacticStep({ kind: 'caption', text: '작열', minMs: 1000 }).then(() => (end = performance.now() - from));
    await vi.advanceTimersByTimeAsync(3000);
    return end;
  };
  it('아이템 획득·레벨업과 같은 양피지 띠로 보인다. 클릭으로 0.2초 만에 닫아도 1초는 채운다', async () => {
    const quick = make(200);
    expect(Math.round(await time(quick))).toBe(1000);
    expect(quick.strips).toEqual(['작열']);
    expect(Math.round(await time(make(1000)))).toBe(1000);
  });
});
