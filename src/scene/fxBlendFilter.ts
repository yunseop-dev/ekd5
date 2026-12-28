// 효과 그림을 화면 위에 섞는 셰이더(원작 `0x43230a`·`0x432678`). 배경을 읽어 4비트 색으로 셈하고 색 큐브로 팔레트 색에 맞춘다.
// 그림은 data/fxBlend.ts encodeFxStep 이 만든 부호화 텍스처(미리 곱하지 않은 바이트 그대로)여야 하고, 스프라이트의 alpha 는 1 이다.
// 배경 읽기에는 렌더러의 useBackBuffer 가 켜져 있어야 한다(main.ts).
import { BufferImageSource, defaultFilterVert, Filter, GlProgram, Texture } from 'pixi.js';
import { screenColors } from '../data/fxBlend.js';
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
function cubeTexture(cube: Uint8Array, pal: readonly RGB[]): Texture {
  const px = new Uint8Array(4096 * 4);
  for (let n = 0; n < 4096; n++) {
    const c = pal[cube[n]!] ?? [0, 0, 0];
    px.set([c[0], c[1], c[2], 255], n * 4);
  }
  return new Texture({ source: new BufferImageSource({ resource: px, width: 64, height: 64, scaleMode: 'nearest' }) });
}

function backFilter(name: string, fragment: string, resources: Record<string, unknown>): Filter {
  return new Filter({
    glProgram: GlProgram.from({ vertex: defaultFilterVert, fragment, name }),
    resources: { uBackTexture: Texture.EMPTY, ...resources },
    blendRequired: true,
    antialias: 'off',
    resolution: 1,
    padding: 0,
  });
}

const cubes = new WeakMap<readonly RGB[], Texture>();
const blendFilters = new WeakMap<readonly RGB[], Filter>();

/** 팔레트의 색 큐브 텍스처. 팔레트 배열마다 한 장을 만들어 함께 쓴다. */
function cubeOf(pal: readonly RGB[]): Texture {
  let t = cubes.get(pal);
  if (!t) cubes.set(pal, (t = cubeTexture(screenColors(pal).cube, pal)));
  return t;
}

/** 부호화 그림(encodeFxStep·encodeBlend)을 이 팔레트의 화면에 섞는 필터. 팔레트마다 하나를 함께 쓰므로 부른 쪽이 destroy 하지 않는다. */
export function blendFilter(pal: readonly RGB[]): Filter {
  let f = blendFilters.get(pal);
  if (!f) blendFilters.set(pal, (f = backFilter('ekd5-fx-blend', FRAGMENT, { uCube: cubeOf(pal).source })));
  return f;
}

/** encodeBlend·encodeFxStep 의 바이트를 미리 곱하지 않고 그대로 올린 텍스처. */
export function encodedTexture(bytes: Uint8Array, w: number, h: number): Texture {
  return new Texture({ source: new BufferImageSource({ resource: bytes, width: w, height: h, scaleMode: 'nearest', alphaMode: 'premultiplied-alpha' }) });
}

const DIM_FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform highp sampler2D uTexture;
uniform highp sampler2D uBackTexture;
uniform highp sampler2D uCube;
uniform float uDim;

void main() {
  if (texture(uTexture, vTextureCoord).a < 0.5) {
    finalColor = vec4(0.0);
    return;
  }
  highp vec3 c = max(vec3(0.0), floor(floor(texture(uBackTexture, vTextureCoord).brg * 255.0 + 0.5) / 16.0) - uDim);
  highp vec2 at = vec2(mod(c.y, 4.0) * 16.0 + c.z, c.x * 4.0 + floor(c.y / 4.0));
  finalColor = vec4(texture(uCube, (at + 0.5) / 64.0).rgb, 1.0);
}
`;

/** 이 그림이 덮는 자리의 화면을 `0x432a30(n)` 으로 어둡게 바꾸는 필터(팝업 바탕 `0x455cc7`, 해설 띠 `0x434a47`). 그림의 색은 쓰지 않는다. */
export function createDimFilter(pal: readonly RGB[], n: number): Filter {
  return backFilter('ekd5-dim', DIM_FRAGMENT, { uCube: cubeOf(pal).source, dimUniforms: { uDim: { value: n, type: 'f32' } } });
}

export function setDim(f: Filter, n: number): void {
  (f.resources['dimUniforms'] as { uniforms: { uDim: number } }).uniforms.uDim = n;
}

const FADE_FRAGMENT = `
in vec2 vTextureCoord;
out vec4 finalColor;
uniform highp sampler2D uTexture;
uniform highp sampler2D uBackTexture;
uniform float uStep;

void main() {
  highp vec3 c = floor(floor(texture(uBackTexture, vTextureCoord).rgb * 255.0 + 0.5) / 16.0);
  finalColor = vec4(floor((c * uStep + 0.5) / 10.0) * 16.0 / 255.0, 1.0);
}
`;

/** 화면 전체 페이드(data/fxBlend.ts fadeLevel 과 같은 식). 원작은 팔레트를 바꾸므로 색 큐브를 거치지 않는다. */
export function createFadeFilter(): Filter {
  return backFilter('ekd5-fade', FADE_FRAGMENT, { fadeUniforms: { uStep: { value: 10, type: 'f32' } } });
}

export function setFadeStep(f: Filter, step: number): void {
  (f.resources['fadeUniforms'] as { uniforms: { uStep: number } }).uniforms.uStep = step;
}
