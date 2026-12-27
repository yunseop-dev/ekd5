// 성문·얼음성 그림(GATE.E5). 원작은 맵 픽셀 버퍼의 3×3 칸을 바로 덮어쓴다(`0x458120`/`0x4587a1`) — 여기서는 맵 그림 바로 위 층에
// session.gateDraws 를 같은 순서로 쌓는다. 엔트리 = 48×48 8bpp 타일 9장(행 우선, 색 0 도 불투명), 맵 밖 칸은 건너뛴다.
import { Container, Sprite, type Texture } from 'pixi.js';
import type { BattleSession } from '../battle/session.js';
import type { GateDraw } from '../battle/types.js';
import { TILE_BYTES, TILE_PX } from '../data/battleMap.js';
import { load } from '../data/ls12.js';

export interface GateImage {
  /** 그림 왼쪽 위 칸(맵 안으로 잘린 뒤). */
  x: number;
  y: number;
  /** 칸 수. */
  w: number;
  h: number;
  /** (w·48)×(h·48) 선형 8bpp. */
  pixels: Uint8Array;
}

/** GATE.E5 엔트리를 칸 (d.x, d.y) 둘레 3×3 에 놓을 그림으로 펼친다(맵 밖 칸 제외). 칸이 하나도 안 남으면 null. */
export function gateImage(entry: Uint8Array, d: GateDraw, gridW: number, gridH: number): GateImage | null {
  const x0 = Math.max(0, d.x - 1);
  const y0 = Math.max(0, d.y - 1);
  const w = Math.min(gridW - 1, d.x + 1) - x0 + 1;
  const h = Math.min(gridH - 1, d.y + 1) - y0 + 1;
  if (w <= 0 || h <= 0 || entry.length < TILE_BYTES * 9) return null;
  const pw = w * TILE_PX;
  const pixels = new Uint8Array(pw * h * TILE_PX);
  for (let ty = 0; ty < h; ty++) {
    for (let tx = 0; tx < w; tx++) {
      const tile = ((y0 + ty - d.y + 1) * 3 + (x0 + tx - d.x + 1)) * TILE_BYTES;
      for (let row = 0; row < TILE_PX; row++) {
        const src = tile + row * TILE_PX;
        pixels.set(entry.subarray(src, src + TILE_PX), (ty * TILE_PX + row) * pw + tx * TILE_PX);
      }
    }
  }
  return { x: x0, y: y0, w, h, pixels };
}

export class GateView {
  readonly layer = new Container();
  private entries: Uint8Array[] | null = null;
  private loading: Promise<void> | null = null;
  private drawn: readonly GateDraw[] = [];
  private readonly read: (name: string) => Promise<Uint8Array>;
  private readonly makeTexture: (pixels: Uint8Array, w: number, h: number) => Texture;
  private readonly log: (message: string) => void;

  constructor(read: (name: string) => Promise<Uint8Array>, makeTexture: (pixels: Uint8Array, w: number, h: number) => Texture, log: (message: string) => void) {
    this.read = read;
    this.makeTexture = makeTexture;
    this.log = log;
  }

  /** GATE.E5 를 한 번 읽는다. 못 읽으면 맵 그림 그대로 둔다. */
  load(): Promise<void> {
    this.loading ??= this.read('GATE.E5').then(
      (b) => {
        this.entries = load(b);
      },
      (err: unknown) => this.log(`GATE.E5 읽기 실패: ${String(err)}`),
    );
    return this.loading;
  }

  reset(): void {
    this.drawn = [];
    for (const c of this.layer.removeChildren()) c.destroy({ texture: true, textureSource: true });
  }

  /** 매 프레임: 목록이 바뀌었을 때만 다시 쌓는다. */
  sync(session: BattleSession): void {
    const draws = session.gateDraws;
    if (!this.entries || !session.grid) return;
    if (draws.length === this.drawn.length && draws.every((d, i) => d === this.drawn[i])) return;
    this.reset();
    this.drawn = [...draws];
    for (const d of draws) {
      const entry = this.entries[d.image];
      const img = entry && gateImage(entry, d, session.grid.w, session.grid.h);
      if (!img) continue;
      const s = new Sprite(this.makeTexture(img.pixels, img.w * TILE_PX, img.h * TILE_PX));
      s.position.set(img.x * TILE_PX, img.y * TILE_PX);
      this.layer.addChild(s);
    }
  }
}
