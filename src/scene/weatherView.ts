// 전투 날씨 그림(WEATHER.E5). 근거: ekd5-battle-notes-map.md 9장.
// - WEATHER.E5: Ls12 5 엔트리(날씨 종류 0 맑음·1 흐림·2 비·3 큰비·4 눈) × 43,200B = 4 프레임 × 216×50(0x2a30) 8bpp [확인:
//   그리기 `0x44c46d` 가 프레임 = (+0x18) 을 0x2a30 배 해서 blit(0, 0, [0x48f880]=216, [0x48f884]=50), 프레임 = (+0x18 + 1) & 3].
//   팔레트는 전역 0~173번(PMPALET 0)으로 그려도 그림이 바르게 나온다[확인: 렌더 대조].
// - 프레임은 타이머 0x3e7(500 ms, `0x4777bf`·`0x44c31d`)의 WM_TIMER 마다 하나씩(`0x477305` → `0x44be1f` → `0x44c46d`) [확인].
// - 날씨 종류가 바뀌면(`0x44c102`): 타이머 멈춤 → 지금 그림 위에 MEFF.E5[종류+0x34] 를 창 가운데 (108, 25) 로 재생(`0x4021bc`, 새 날씨가
//   투명 → 불투명으로 나타난다) → 새 그림 읽기(`0x44c061`) → 타이머 다시. 프레임 번호는 이어 간다(0 으로 되돌리는 것은 전투 시작 `0x44c567` 뿐).
import { Container, Graphics, Sprite, Text, TextStyle, Texture, BufferImageSource } from 'pixi.js';
import { toRGBA, type RGB } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import { weatherName } from '../battle/weather.js';

export const WEATHER_W = 216;
export const WEATHER_H = 50;
export const WEATHER_FRAMES = 4;
const FRAME_BYTES = WEATHER_W * WEATHER_H; // 0x2a30
/** 프레임 넘김 간격(SetTimer 0x3e7 의 500 ms). */
export const WEATHER_FRAME_MS = 500;

/** WEATHER.E5 엔트리 하나(43,200B)에서 frame 번째 216×50 인덱스 그림. */
export function weatherFrame(entry: Uint8Array, frame: number): Uint8Array {
  const f = ((frame % WEATHER_FRAMES) + WEATHER_FRAMES) % WEATHER_FRAMES;
  return entry.subarray(f * FRAME_BYTES, (f + 1) * FRAME_BYTES);
}

export class WeatherView {
  readonly container = new Container();
  /** 날씨가 바뀔 때의 MEFF 를 그리는 자리(그림 바로 위). */
  readonly fxLayer = new Container();
  private readonly sprite = new Sprite();
  private readonly frameGfx = new Graphics();
  private readonly label = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontSize: 12, stroke: { color: 0x000000, width: 3 } }) });
  private textures: Texture[][] = [];
  private kind = -1;
  private frame = 0;
  private acc = 0;
  private paused = false;

  constructor() {
    this.frameGfx.rect(-1, -1, WEATHER_W + 2, WEATHER_H + 2).stroke({ color: 0xffe08a, width: 1 });
    this.label.position.set(4, 2);
    this.container.addChild(this.sprite, this.fxLayer, this.frameGfx, this.label);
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

  /** 전투를 시작할 때의 날씨(프레임 0부터 — `0x44c567` 이 +0x18 = 0 으로 둔다). */
  start(kind: number): void {
    this.frame = 0;
    this.show(kind);
  }

  /** 전투 중 날씨가 바뀐 뒤의 그림(프레임 번호는 이어 간다). */
  show(kind: number): void {
    this.kind = kind;
    this.acc = 0;
    this.label.text = weatherName(kind);
    this.applyTexture();
  }

  /** 날씨 바뀜 연출(`0x44c102`): 지금 그림을 멈춘 채 play(MEFF 재생)를 기다렸다가 새 그림으로 바꾼다. */
  async change(kind: number, play: (layer: Container) => Promise<void>): Promise<void> {
    this.paused = true;
    try {
      await play(this.fxLayer);
    } finally {
      this.paused = false;
      this.show(kind);
    }
  }

  get state(): { kind: number; frame: number; changing: boolean } {
    return { kind: this.kind, frame: this.frame, changing: this.paused };
  }

  tick(deltaMs: number): void {
    if (this.kind < 0 || this.paused) return;
    this.acc += deltaMs;
    if (this.acc < WEATHER_FRAME_MS) return;
    this.acc %= WEATHER_FRAME_MS;
    this.frame = (this.frame + 1) & 3;
    this.applyTexture();
  }

  private applyTexture(): void {
    const t = this.textures[this.kind]?.[this.frame];
    this.sprite.texture = t ?? Texture.EMPTY;
  }
}
