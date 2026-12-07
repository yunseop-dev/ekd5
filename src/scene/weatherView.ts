// 전투 날씨 그림(WEATHER.E5)과 목표 지역(0x5b) 표시. 근거: ekd5-battle-notes-map.md 9장.
// - WEATHER.E5: Ls12 5 엔트리(날씨 종류 0 맑음·1 흐림·2 비·3 큰비·4 눈) × 43,200B = 4 프레임 × 216×50(0x2a30) 8bpp [확인:
//   그리기 `0x44c46d` 가 프레임 = (+0x18) 을 0x2a30 배 해서 blit(0, 0, [0x48f880]=216, [0x48f884]=50), 프레임 = (+0x18 + 1) & 3].
//   팔레트는 전역 0~173번(PMPALET 0)으로 그려도 그림이 바르게 나온다[확인: 렌더 대조].
// - 원작 그림 위치는 날씨 창(창 원점 (0,0))이다. 창이 화면 어디에 붙는지는 미확인 — 여기서는 위 띠 오른쪽(턴 종료 버튼 왼쪽)에 둔다.
import { Container, Graphics, Sprite, Text, TextStyle, Texture, BufferImageSource } from 'pixi.js';
import { toRGBA, type RGB } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import { weatherName } from '../battle/weather.js';
import type { TargetArea } from '../vm/battleMiscOps.js';

export const WEATHER_W = 216;
export const WEATHER_H = 50;
export const WEATHER_FRAMES = 4;
const FRAME_BYTES = WEATHER_W * WEATHER_H; // 0x2a30
/** 프레임 넘김 간격. 원작 주기(0x44c46d 호출 빈도)는 미확인 — 4틱(200 ms)으로 둔다[추정]. */
const FRAME_MS = 200;

/** WEATHER.E5 엔트리 하나(43,200B)에서 frame 번째 216×50 인덱스 그림. */
export function weatherFrame(entry: Uint8Array, frame: number): Uint8Array {
  const f = ((frame % WEATHER_FRAMES) + WEATHER_FRAMES) % WEATHER_FRAMES;
  return entry.subarray(f * FRAME_BYTES, (f + 1) * FRAME_BYTES);
}

export class WeatherView {
  readonly container = new Container();
  /** 목표 지역(맵 좌표 레이어에 붙인다). */
  readonly areaGfx = new Graphics();
  private readonly sprite = new Sprite();
  private readonly frameGfx = new Graphics();
  private readonly label = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontSize: 12, stroke: { color: 0x000000, width: 3 } }) });
  private textures: Texture[][] = [];
  private kind = -1;
  private frame = 0;
  private acc = 0;

  constructor() {
    this.frameGfx.rect(-1, -1, WEATHER_W + 2, WEATHER_H + 2).stroke({ color: 0xffe08a, width: 1 });
    this.label.position.set(4, 2);
    this.container.addChild(this.sprite, this.frameGfx, this.label);
  }

  /** WEATHER.E5 원본 바이트와 팔레트로 20장(5종류 × 4프레임) 텍스처를 만든다. */
  loadFromBytes(weatherE5: Uint8Array, pal: RGB[]): void {
    const entries = load(weatherE5);
    this.textures = entries.slice(0, 5).map((e) =>
      Array.from({ length: WEATHER_FRAMES }, (_, f) => {
        const rgba = toRGBA(weatherFrame(e, f), pal);
        const source = new BufferImageSource({
          resource: new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
          width: WEATHER_W,
          height: WEATHER_H,
          scaleMode: 'nearest',
        });
        return new Texture({ source });
      }),
    );
    this.kind = -1;
  }

  /**
   * 원작 날씨 창은 툴바 오른쪽의 테두리 없는 자식 창이고 글자가 없다(영상 267s) — false 면 금색 테두리·이름 글자를 숨기고
   * 오목 테두리만 그린다.
   */
  setChrome(on: boolean): void {
    this.label.visible = on;
    this.frameGfx.clear();
    if (on) this.frameGfx.rect(-1, -1, WEATHER_W + 2, WEATHER_H + 2).stroke({ color: 0xffe08a, width: 1 });
    else {
      this.frameGfx.moveTo(-1, WEATHER_H).lineTo(-1, -1).lineTo(WEATHER_W, -1).stroke({ color: 0x808080, width: 1, alignment: 0 });
      this.frameGfx.moveTo(WEATHER_W, -1).lineTo(WEATHER_W, WEATHER_H).lineTo(-1, WEATHER_H).stroke({ color: 0xffffff, width: 1, alignment: 0 });
    }
  }

  get loaded(): boolean {
    return this.textures.length > 0;
  }

  /** 날씨 종류를 정한다(바뀌면 프레임 0부터 — `0x44c567` 이 +0x18 = 0 으로 둔다). */
  setKind(kind: number): void {
    if (kind === this.kind) return;
    this.kind = kind;
    this.frame = 0;
    this.acc = 0;
    this.label.text = weatherName(kind);
    this.applyTexture();
  }

  tick(deltaMs: number): void {
    if (this.kind < 0) return;
    this.acc += deltaMs;
    if (this.acc < FRAME_MS) return;
    this.acc %= FRAME_MS;
    this.frame = (this.frame + 1) & 3;
    this.applyTexture();
  }

  private applyTexture(): void {
    const t = this.textures[this.kind]?.[this.frame];
    this.sprite.texture = t ?? Texture.EMPTY;
  }

  /** 목표 지역을 칸 단위로 그린다(깜빡임은 호출부의 tick 으로). area = null 이면 지운다. */
  drawArea(area: TargetArea | null, cellPx: number, tick: number): void {
    this.areaGfx.clear();
    if (!area) return;
    // 추정: 원작 `0x45c0c7` 는 사각형 테두리 칸을 깜빡이며 칠한다 — 여기서는 노란 반투명 칸 + 테두리로 근사.
    const on = (tick & 1) === 0;
    const x = area.x1 * cellPx;
    const y = area.y1 * cellPx;
    const w = (area.x2 - area.x1 + 1) * cellPx;
    const h = (area.y2 - area.y1 + 1) * cellPx;
    this.areaGfx.rect(x, y, w, h).fill({ color: 0xffe08a, alpha: on ? 0.28 : 0.12 }).stroke({ color: 0xffe08a, width: 2, alpha: 0.9 });
  }
}
