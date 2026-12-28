// 효과 그림을 화면 위에 섞는 셰이더(원작 `0x43230a`·`0x432678`). 배경을 읽어 4비트 색으로 셈하고 색 큐브로 팔레트 색에 맞춘다.
// 그림은 data/fxBlend.ts encodeFxStep 이 만든 부호화 텍스처(미리 곱하지 않은 바이트 그대로)여야 하고, 스프라이트의 alpha 는 1 이다.
// 배경 읽기에는 렌더러의 useBackBuffer 가 켜져 있어야 한다(main.ts).
import { BufferImageSource, defaultFilterVert, Filter, GlProgram, Texture } from 'pixi.js';
import type { RGB } from '../data/gfx.js';

const FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform highp sampler2D uTexture;
uniform highp sampler2D uBackTexture;
uniform highp sampler2D uCube;

void main() {
  highp vec4 s = floor(texture(uTexture, vTextureCoord) * 255.0 + 0.5);
  highp float c0 = floor(s.r / 16.0);
  highp float c2 = floor(s.g / 16.0);
  highp float kind = s.g - c2 * 16.0;
  if (kind < 0.5) {
    finalColor = vec4(0.0);
    return;
  }
  highp vec3 c = vec3(c0, s.r - c0 * 16.0, c2);
  if (kind > 1.5) {
    highp vec3 b = floor(floor(texture(uBackTexture, vTextureCoord).brg * 255.0 + 0.5) / 16.0);
    c = min(vec3(15.0), floor((b * (s.b + 1.0) + c * (s.a + 1.0)) / 256.0));
  }
  highp vec2 at = vec2(mod(c.y, 4.0) * 16.0 + c.z, c.x * 4.0 + floor(c.y / 4.0));
  finalColor = vec4(texture(uCube, (at + 0.5) / 64.0).rgb, 1.0);
}
`;

/** 색 큐브(4096칸 팔레트 번호)를 64×64 색 텍스처로. 칸 = (c1 % 4 · 16 + c2, c0 · 4 + c1 / 4) = 번호 (n % 64, n / 64). */
export function cubeTexture(cube: Uint8Array, pal: readonly RGB[]): Texture {
  const px = new Uint8Array(4096 * 4);
  for (let n = 0; n < 4096; n++) {
    const c = pal[cube[n]!] ?? [0, 0, 0];
    px.set([c[0], c[1], c[2], 255], n * 4);
  }
  return new Texture({ source: new BufferImageSource({ resource: px, width: 64, height: 64, scaleMode: 'nearest' }) });
}

export function createFxBlendFilter(cube: Texture): Filter {
  return new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment: FRAGMENT, name: 'ekd5-fx-blend' }),
    resources: { uBackTexture: Texture.EMPTY, uCube: cube.source },
    blendRequired: true,
    antialias: 'off',
    resolution: 1,
    padding: 0,
  });
}
