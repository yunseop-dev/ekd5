// 굴림체 Bold 큰 글자(`0x420f64`: CreateFontA 높이 −h, 폭 h/2, 굵기 700, "굴림체"). 스태프롤·턴 배너·결과 화면·장 화면이 같은 함수를 쓴다.
import { CanvasSource, Sprite, Texture } from 'pixi.js';
import type { RGB } from '../data/gfx.js';

/**
 * 글꼴 목록. 굴림체가 없으면 비슷한 고딕으로.
 * 배열이 아니라 문자열로 둔다: Pixi 는 글자를 그릴 때 fontFamily 배열의 칸을 그 자리에서 따옴표 친 이름으로 바꿔 놓는다
 * (fontStringFromTextStyle). 배열을 나눠 쓰면 턴 배너 하나만 그려도 다른 곳의 `ctx.font` 가 `""GulimChe""` 꼴이 되어 무시되고 10px 로 찍힌다.
 */
export const BIG_FONT = 'GulimChe, 굴림체, Gulim, 굴림, "Malgun Gothic", sans-serif';

/** 캔버스 글꼴 문자열. 잘못된 문자열은 오류 없이 무시되어 기본 10px 로 찍히므로 여기 한 곳에서만 만든다. */
export const bigTextFont = (h: number): string => `${h}px ${BIG_FONT}`;

/**
 * GDI 는 굵은 글꼴이 없는 굴림체를 오른쪽으로 1px 겹쳐 찍어 굵게 만들고, 글자마다 칸도 1px 넓어진다. 그래서 브라우저의 bold(더 두껍다) 대신
 * 보통 굵기를 1px 밀어 두 번 찍는다. [확인: 영상 PCkON4qZ3Mo 447 s — h 32 는 글자마다 17px, h 64 는 33px, 전각 h 64 는 65px]
 */
const BOLD_SMEAR = 1;

/** 글자 칸 폭(px): 굴림체는 고정폭(반각 h/2, 전각 h) + 굵게 1px. */
export function bigTextCells(text: string, h: number): { ch: string; w: number }[] {
  return [...text].map((ch) => ({ ch, w: (ch.charCodeAt(0) < 0x80 ? h / 2 : h) + BOLD_SMEAR }));
}

export const bigTextWidth = (text: string, h: number): number => bigTextCells(text, h).reduce((n, c) => n + c.w, 0);

const css = (c: RGB | undefined): string => (c ? `rgb(${c[0]},${c[1]},${c[2]})` : '#000');

/**
 * 큰 글자 한 줄. layers = [밀림(px, 오른쪽 아래), 팔레트 번호] 를 찍는 순서대로(그림자 → 본 글자). 왼쪽 위 = 스프라이트 (0, 0).
 * 글자마다 칸에 맞춰 찍는다 — 굴림체가 없는 컴퓨터에서 대신 쓰이는 비례 글꼴은 칸보다 넓은 글자만 가로로 줄인다.
 */
export function bigTextSprite(text: string, h: number, layers: readonly (readonly [number, number])[], pal: readonly RGB[]): Sprite {
  const cells = bigTextCells(text, h);
  const canvas = document.createElement('canvas');
  canvas.width = bigTextWidth(text, h) + 4;
  canvas.height = h + 8;
  const ctx = canvas.getContext('2d')!;
  ctx.font = bigTextFont(h);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  for (const [d, color] of layers) {
    ctx.fillStyle = css(pal[color]);
    let x = d;
    for (const c of cells) {
      const w = ctx.measureText(c.ch).width;
      const cell = c.w - BOLD_SMEAR;
      for (const smear of [0, BOLD_SMEAR]) {
        ctx.save();
        ctx.translate(x + cell / 2 + smear, d + h * 0.86);
        if (w > cell) ctx.scale(cell / w, 1);
        ctx.fillText(c.ch, 0, 0);
        ctx.restore();
      }
      x += c.w;
    }
  }
  const texture = new Texture({ source: new CanvasSource({ resource: canvas }) });
  const sprite = new Sprite(texture);
  sprite.once('destroyed', () => texture.destroy(true)); // 한 번 쓰고 버리는 그림이라 스프라이트와 함께 지운다
  return sprite;
}
