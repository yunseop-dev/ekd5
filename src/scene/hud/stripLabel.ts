// 위 띠의 라벨 칸(전투 이름·턴 수·장 제목·장소, `0x47841d`·`0x47850d`·`0x4786ff`·`0x478802`): MARK.E5 0x1b1c0 의 8×18 무늬로 칸을 채우고
// 게임 비트맵 글꼴로 쓴다(색 0x12). 턴 수 칸은 지난 턴만큼 0x1b250 무늬를 덧칠한다. 글자는 8px 칸에 맞춰 놓인다.
import { Container } from 'pixi.js';
import type { RGB } from '../../data/gfx.js';
import { popupText } from '../battleUi/popupText.js';
import type { FontData } from '../bitmapFont.js';
import { patternFill } from '../town/winKit.js';
import { indexedRgba, rgbaTexture } from './assets.js';

const TILE_W = 8;
const TILE_H = 18;
const TILES = { label: 0x1b1c0, turn: 0x1b250 } as const;
/** 글자색(팔레트 번호). */
const TEXT_COLOR = 0x12;

export interface StripArt {
  fonts: FontData | null;
  pal: readonly RGB[];
  mark: Uint8Array | null;
}

/** 두 바이트 글자 = 2칸(lstrlen). */
export const byteLength = (s: string): number => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x7f ? 2 : 1), 0);

/** 글자를 시작하는 8px 칸: 전투 이름은 (폭/2)/8 − 길이/2, 마을 두 칸은 (폭/8 − 길이)/2, 턴 수는 늘 1. 정수 나눗셈. */
export function stripTextColumn(kind: 'battle' | 'town' | 'turn', w: number, text: string): number {
  const n = byteLength(text);
  if (kind === 'turn') return 1;
  return kind === 'battle' ? (w >> 4) - (n >> 1) : Math.trunc(((w >> 3) - n) / 2);
}

export class StripLabel {
  readonly container = new Container();
  private readonly kind: 'battle' | 'town' | 'turn';
  private readonly w: number;
  private readonly art: () => StripArt;
  private value = '';
  private key = '';
  private pal: readonly RGB[] | null = null;

  constructor(kind: 'battle' | 'town' | 'turn', x: number, y: number, w: number, art: () => StripArt) {
    this.kind = kind;
    this.w = w;
    this.art = art;
    this.container.position.set(x, y);
  }

  get text(): string {
    return this.value;
  }

  /** bar = 지난 턴만큼 덧칠할 폭(px). */
  set(text: string, bar = 0): void {
    const art = this.art();
    const key = `${text}|${bar}|${art.mark !== null}|${art.fonts !== null}`;
    if (key === this.key && art.pal === this.pal) return;
    this.key = key;
    this.pal = art.pal;
    this.value = text;
    for (const c of this.container.removeChildren()) c.destroy({ children: true });
    const fill = (off: number, w: number): void => {
      const n = TILE_W * TILE_H;
      if (w <= 0 || !art.mark || art.mark.length < off + n || !art.pal.length) return;
      patternFill(this.container, 0, 0, w, TILE_H, rgbaTexture(indexedRgba(art.mark.subarray(off, off + n), TILE_W, TILE_H, art.pal), TILE_W, TILE_H));
    };
    fill(TILES.label, this.w);
    fill(TILES.turn, bar);
    const t = popupText(art.fonts, art.pal, text, TEXT_COLOR);
    t.position.set(stripTextColumn(this.kind, this.w, text) * 8, 1);
    this.container.addChild(t);
  }
}
