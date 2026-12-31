// 원작 대사창·말풍선·선택지 창 그림(MARK.E5 조각). 배치 계산은 dialogLayout.ts, 근거 주소도 거기.
// 창 = 종류별 바탕 조각을 깐 사각형 + 오른쪽·아래 3px 그림자 + 왼쪽·위 1px 밝은 줄. 그 위에 흰 글상자(색 0x12 사각형 +
// 16×64 둥근 모서리 두 개)와 얼굴 쪽을 가리키는 16×16 안쪽 꼬리. 전투 말풍선은 여기에 유닛을 가리키는 바깥 꼬리가 붙는다.
import { BufferImageSource, Container, Graphics, Sprite, Texture, TilingSprite } from 'pixi.js';
import { type RGB, SCREEN_WHITE } from '../data/gfx.js';
import { type BalloonTailKind, DIALOG_COLORS, MARK_WINDOW, windowEdgeColors } from './dialogLayout.js';

const hex = (c: RGB | undefined): number => (c ? (c[0] << 16) | (c[1] << 8) | c[2] : 0);

export class DialogSkin {
  private mark: Uint8Array | null = null;
  private loading: Promise<void> | null = null;
  /** 회색 무늬 창(종류 1)에 깔 48×48 조각. 원작은 환경설정에서 고른 무늬를 MARK 버퍼의 그 자리에 덮어쓴다(`0x40b367`). null 이면 MARK 그림 그대로. */
  marbleTile: { key: string; data: Uint8Array } | null = null;
  private cache = new WeakMap<RGB[], Map<string, Texture>>();
  private readonly read: (name: string) => Promise<Uint8Array>;

  constructor(read: (name: string) => Promise<Uint8Array>) {
    this.read = read;
  }

  /** MARK.E5 를 한 번 읽는다. 못 읽으면 조각 없이(단색 사각형으로) 그린다. */
  load(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        try {
          this.mark = await this.read('MARK.E5');
        } catch {
          this.mark = null;
        }
      })();
    }
    return this.loading;
  }

  get ready(): boolean {
    return this.mark !== null;
  }

  /** MARK 조각 → 텍스처(색 0 = 투명). flipX/flipY 는 원작 `0x421403`(좌우)·`0x42130c`(위아래) 뒤집기. */
  texture(pal: RGB[], offset: number, w: number, h: number, flipX = false, flipY = false): Texture | null {
    if (!this.mark || offset + w * h > this.mark.length) return null;
    const swap = offset === MARK_WINDOW.marble ? this.marbleTile : null;
    const src = swap?.data ?? this.mark.subarray(offset);
    let byPal = this.cache.get(pal);
    if (!byPal) {
      byPal = new Map();
      this.cache.set(pal, byPal);
    }
    const key = `${swap?.key ?? offset}:${w}:${h}:${flipX ? 1 : 0}${flipY ? 1 : 0}`;
    const hit = byPal.get(key);
    if (hit) return hit;
    const out = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const sx = flipX ? w - 1 - x : x;
        const sy = flipY ? h - 1 - y : y;
        const c = src[sy * w + sx]!;
        const o = (y * w + x) * 4;
        const [r, g, b] = pal[c] ?? [0, 0, 0];
        out[o] = r;
        out[o + 1] = g;
        out[o + 2] = b;
        out[o + 3] = c === 0 ? 0 : 255;
      }
    }
    const t = new Texture({ source: new BufferImageSource({ resource: out, width: w, height: h, scaleMode: 'nearest' }) });
    byPal.set(key, t);
    return t;
  }

  /** 창 바탕(`0x4752f2`): kind 0 양피지 32×48, 1 회색 무늬 48×48. 좌표는 컨테이너 기준(0, 0)–(w, h). */
  frame(pal: RGB[], kind: 0 | 1, w: number, h: number): Container {
    const c = new Container();
    const tile = kind === 0 ? this.texture(pal, MARK_WINDOW.parchment, 32, 48) : this.texture(pal, MARK_WINDOW.marble, 48, 48);
    if (tile) {
      c.addChild(new TilingSprite({ texture: tile, width: w, height: h }));
    } else {
      c.addChild(new Graphics().rect(0, 0, w, h).fill({ color: kind === 0 ? 0xd8cfa8 : 0xc8c8c8 }));
    }
    const { shadow, light } = windowEdgeColors(kind);
    const g = new Graphics();
    for (let i = 0; i < 3; i++) {
      const col = hex(pal[shadow[i]!]);
      // 아래: (x+i, y+h+i)–(x+w, y+h+i), 오른쪽: (x+w+i, y+i)–(x+w+i, y+h+2) — 1px 선을 사각형으로.
      g.rect(i, h + i, w - i, 1).fill({ color: col });
      g.rect(w + i, i, 1, h + 3 - i).fill({ color: col });
    }
    const lc = hex(pal[light]);
    g.rect(0, -1, w, 1).fill({ color: lc });
    g.rect(-1, -1, 1, h + 1).fill({ color: lc });
    c.addChild(g);
    return c;
  }

  /** 흰 글상자: 색 0x12 사각형 + 양 끝 16×64 둥근 모서리. */
  panel(pal: RGB[], p: { x: number; y: number; w: number; h: number }, left: { x: number; y: number }, right: { x: number; y: number }): Container {
    const c = new Container();
    c.addChild(new Graphics().rect(p.x, p.y, p.w, p.h).fill({ color: hex(pal[DIALOG_COLORS.panel]) || SCREEN_WHITE }));
    const lt = this.texture(pal, MARK_WINDOW.cornerLeft, 16, 64);
    const rt = this.texture(pal, MARK_WINDOW.cornerRight, 16, 64);
    if (lt) c.addChild(Object.assign(new Sprite(lt), { x: left.x, y: left.y }));
    else c.addChild(new Graphics().rect(left.x, left.y, 16, 64).fill({ color: SCREEN_WHITE }));
    if (rt) c.addChild(Object.assign(new Sprite(rt), { x: right.x, y: right.y }));
    else c.addChild(new Graphics().rect(right.x, right.y, 16, 64).fill({ color: SCREEN_WHITE }));
    return c;
  }

  /** 안쪽 꼬리(얼굴을 가리킴). */
  innerTail(pal: RGB[], x: number, y: number, left: boolean): Sprite | null {
    const t = this.texture(pal, left ? MARK_WINDOW.innerTailLeft : MARK_WINDOW.innerTailRight, 16, 16);
    return t ? Object.assign(new Sprite(t), { x, y }) : null;
  }

  /** 바깥 꼬리(`0x42f53b`~`0x42f60c`): 0 위(아래 꼬리 위아래 뒤집기), 1 오른쪽(왼쪽 꼬리 좌우 뒤집기), 2 아래, 3 왼쪽. */
  outerTail(pal: RGB[], kind: BalloonTailKind, x: number, y: number): Sprite | null {
    const t =
      kind === 0
        ? this.texture(pal, MARK_WINDOW.tailDown, 16, 16, false, true)
        : kind === 1
          ? this.texture(pal, MARK_WINDOW.tailLeft, 16, 16, true, false)
          : kind === 2
            ? this.texture(pal, MARK_WINDOW.tailDown, 16, 16)
            : this.texture(pal, MARK_WINDOW.tailLeft, 16, 16);
    return t ? Object.assign(new Sprite(t), { x, y }) : null;
  }

  /** 「....」 아이콘 24×24. */
  talkIcon(pal: RGB[], mark: number): Texture | null {
    return this.texture(pal, mark, 24, 24);
  }
}
