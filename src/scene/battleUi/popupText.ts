// 팝업·맵 위 숫자의 글자(글자 객체 `0x49d6b0`): 비트맵 글꼴, 바탕 투명, 테두리는 켤 때만. 색은 전투 팔레트 번호다.
import { type Container, TextStyle } from 'pixi.js';
import type { RGB } from '../../data/gfx.js';
import { type FontData, HybridText } from '../bitmapFont.js';

const FALLBACK = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];

export const palHex = (pal: readonly RGB[], i: number): number => {
  const c = pal[i] ?? [255, 255, 255];
  return (c[0] << 16) | (c[1] << 8) | c[2];
};

export function popupText(fonts: FontData | null, pal: readonly RGB[], text: string, color: number, edge?: number): HybridText {
  const fill = palHex(pal, color);
  const outline = edge === undefined ? undefined : palHex(pal, edge);
  const style = new TextStyle({ fill, fontFamily: FALLBACK, fontSize: 16, ...(outline !== undefined && { stroke: { color: outline, width: 2 } }) });
  const t = new HybridText(fonts, style, { fill, lineHeight: 16, ...(outline !== undefined && { outline }) });
  t.text = text;
  return t;
}

/** 다시 그릴 때마다 새로 만드는 글자·막대라 글자 텍스처까지 지운다. */
export function clearTexts(layer: Container): void {
  for (const c of layer.removeChildren()) c.destroy({ children: true, texture: true, textureSource: true });
}
