// 전리품 화면의 양피지 띠 한 줄(`0x44d2de`~`0x44d5a9`, C11). 띠 위치·순서는 victoryScreen.ts(lootPlan), 여기는 그림만.
//  - 바탕: MARK.E5 오프셋 0x18dc0 의 32×48 조각을 가로로 8장(256×48) [확인: `0x44d307` push 0x18dc0 → blit 0x20×0x30].
//  - 그림자: 오른쪽·아래 바깥 3줄, 색 0x83 + 2i (i = 0..2) [확인: `0x44d36b`~`0x44d41b`].
//  - 테두리: 위·왼쪽 바깥 1줄, 색 0x80 [확인: `0x44d428`~`0x44d49e`].
//  - 아이템 그림 32×32 를 (16, 8)에(원작은 ITEM.E5 — 여기서는 같은 그림의 ItemIcon.dll 큰 그림), 이름은 색 0xac 로
//    (x/8 + 10 칸 = +80 px, +16) [확인: `0x44d508`~`0x44d5a1`]. 색은 전투 팔레트.
import { Container, Graphics, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import type { RGB } from '../../data/gfx.js';
import { LOOT_STRIP_H, LOOT_STRIP_W } from '../victoryScreen.js';
import { indexedRgba, rgbaTexture } from './assets.js';

export const LOOT_TILE_OFFSET = 0x18dc0;
const TILE_W = 32;
const TILE_H = 48;

const hex = (c: RGB | undefined, fallback: number): number => (c ? (c[0] << 16) | (c[1] << 8) | c[2] : fallback);

/** 양피지 조각 32×48 (MARK.E5 가 짧으면 null). */
export function lootTileTexture(mark: Uint8Array, pal: readonly RGB[]): Texture | null {
  const n = TILE_W * TILE_H;
  if (mark.length < LOOT_TILE_OFFSET + n || pal.length === 0) return null;
  return rgbaTexture(indexedRgba(mark.subarray(LOOT_TILE_OFFSET, LOOT_TILE_OFFSET + n), TILE_W, TILE_H, pal), TILE_W, TILE_H);
}

/** 띠 하나(왼쪽 위 = (0,0), 바깥 그림자·테두리 포함). tile 이 없으면 양피지 색 단색. */
export function buildLootStrip(name: string, tile: Texture | null, icon: Texture | null, pal: readonly RGB[]): Container {
  const c = new Container();
  const W = LOOT_STRIP_W;
  const H = LOOT_STRIP_H;
  if (tile) {
    for (let k = 0; k < W / TILE_W; k++) c.addChild(Object.assign(new Sprite(tile), { x: k * TILE_W, y: 0 }));
  } else {
    c.addChild(new Graphics().rect(0, 0, W, H).fill(0xd8d0a0));
  }
  const g = new Graphics();
  for (let i = 0; i < 3; i++) {
    const col = hex(pal[0x83 + 2 * i], 0x404040);
    g.rect(i, H + i, W - i, 1).fill(col);
    g.rect(W + i, i, 1, H + 2 - i + 1).fill(col);
  }
  const edge = hex(pal[0x80], 0xffffff);
  g.rect(0, -1, W, 1).fill(edge);
  g.rect(-1, -1, 1, H + 1).fill(edge);
  c.addChild(g);
  if (icon) c.addChild(Object.assign(new Sprite(icon), { x: 16, y: 8, width: 32, height: 32 }));
  const t = new Text({ text: name, style: new TextStyle({ fill: hex(pal[0xac], 0x101060), fontFamily: ['GulimChe', '굴림체', 'Gulim', 'Malgun Gothic', 'sans-serif'], fontSize: 13 }) });
  t.resolution = 2;
  t.position.set(80, 16);
  c.addChild(t);
  return c;
}
