// 전투 맵 UI 그림(원본 파일에서 런타임에 읽는다 — 저장소에 넣지 않음).
// - 범위 체크 무늬(rangeTint.ts)·MARK.E5 0xcc0 빨간 체크 테두리: 전투 팔레트.
// - 지형 팝업 책략 속성 아이콘: MARK.E5 0x1a2c0 + i·0x100(16×16), 못 쓰는 속성은 회색(terrainPopup.ts).
// - 책략 아이콘: MgcIcon.dll(EXE 문자열 0x4951cc, 이미지 목록 `0x40baba`) 비트맵 100 + 2·n = 16×16, 101 + 2·n = 32×32.
//   n = 책략 레코드 +0x10(master.ts Tactic.animation): 0 불·1 물·2 바람(노란 회오리 — 선풍, 영상 S_01 168s)·3 땅·4 흐림·5 호우·6 맑음·
//   7 하트(회복)·8 깃털(MP)… 31개 [확인: 리소스 덤프와 68개 책략의 +0x10 값 대조].
import type { StatTile } from './statBar.js';
import type { BarTile } from './unitPopup.js';
import { BufferImageSource, Texture } from 'pixi.js';
import type { GameFiles } from '../../data/fs.js';
import { greyRgba } from '../../data/fxBlend.js';
import type { RGB } from '../../data/gfx.js';
import { extractBitmapResource } from '../../data/peResources.js';
import { MARK_AREA_FRAME_OFF, MARK_ATTACK_FRAME_OFF, checkerRgba } from './rangeTint.js';

function tex(rgba: Uint8Array, w: number, h: number): Texture {
  return new Texture({ source: new BufferImageSource({ resource: rgba, width: w, height: h, scaleMode: 'nearest' }) });
}

function indexed(data: Uint8Array, w: number, h: number, pal: readonly RGB[], transparent: number | null): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    const v = data[i] ?? 0;
    const c = pal[v] ?? [0, 0, 0];
    out[i * 4] = c[0];
    out[i * 4 + 1] = c[1];
    out[i * 4 + 2] = c[2];
    out[i * 4 + 3] = v === transparent ? 0 : 255;
  }
  return out;
}

export class BattleArt {
  private mark: Uint8Array | null | undefined;
  private mgcDll: Uint8Array | null | undefined;
  private mapAttrDll: Uint8Array | null | undefined;
  private pal: readonly RGB[] = [];
  private cache = new Map<string, Texture | null>();
  private readonly files: GameFiles;

  constructor(files: GameFiles) {
    this.files = files;
  }

  /** MARK.E5 원본 바이트(지형 가림·나룻배 unitCover.ts). */
  markBytes(): Uint8Array | null {
    return this.mark ?? null;
  }

  /** 나룻배 48×48(MARK.E5 off, 0 = 투명). */
  boat(off: number): Texture | null {
    return this.markCell(off);
  }

  private async tryRead(name: string): Promise<Uint8Array | null> {
    try {
      return await this.files.read(name);
    } catch {
      return null;
    }
  }

  /** DLL 그림(책략·지형)만 읽는다 — 전투 밖에서 여는 창(장수 정보·지형 정보 일람)도 쓴다. 팔레트와 상관없다. */
  async loadIcons(): Promise<void> {
    if (this.mgcDll === undefined) this.mgcDll = await this.tryRead('MGCICON.DLL');
    if (this.mapAttrDll === undefined) this.mapAttrDll = await this.tryRead('MAPATR.DLL');
  }

  async load(pal: readonly RGB[]): Promise<void> {
    if (this.mark === undefined) this.mark = await this.tryRead('MARK.E5');
    await this.loadIcons();
    if (pal !== this.pal) {
      // 범위 무늬·커서처럼 Graphics 의 채움 그림으로 쓴 텍스처는 Pixi 가 모듈 전역 묶음 캐시(getTextureBatchBindGroup)에 계속 물고 있어
      // source 까지 destroy 하면 「textureSource / textureSampler was destroyed while still bound to a shader」 경고가 난다.
      // 그래서 GPU 메모리만 내리고(unload) source 객체는 캐시에 남긴다(48×48 이하 몇 장이라 양은 작다).
      for (const t of this.cache.values()) {
        t?.source.unload();
        t?.destroy();
      }
      this.cache.clear();
      this.pal = pal;
    }
  }

  private memo(key: string, make: () => Texture | null): Texture | null {
    if (!this.cache.has(key)) {
      let t: Texture | null = null;
      try {
        t = make();
      } catch {
        t = null;
      }
      this.cache.set(key, t);
    }
    return this.cache.get(key) ?? null;
  }

  /** 팔레트 번호 color 의 48×48 체크 무늬. */
  checker(colorIndex: number): Texture | null {
    return this.memo(`chk:${colorIndex}`, () => {
      const c = this.pal[colorIndex];
      return c ? tex(checkerRgba(c), 48, 48) : null;
    });
  }

  /** MARK.E5 0xcc0 빨간 체크 테두리(0 = 투명). */
  attackFrame(): Texture | null {
    return this.markCell(MARK_ATTACK_FRAME_OFF);
  }

  /** MARK.E5 0x15c0 초록 체크 테두리(효과 범위 칸). */
  areaFrame(): Texture | null {
    return this.markCell(MARK_AREA_FRAME_OFF);
  }

  /** 게이지 무늬(MARK.E5 8×8). 책략 창 `0x46342f`: spent = 쓴 뒤 사라질 만큼, left = 남는 만큼. 유닛 팝업: unitPopup.ts BarTile. */
  barTile(kind: 'spent' | 'left' | BarTile | StatTile): Texture | null {
    const off = { spent: 0, harm: 0, left: 0x40, mp: 0x40, hp: 0x80, heal: 0x100, ability: 0xc0, exp: 0x140 }[kind];
    return this.memo(`bar:${off}`, () => {
      const m = this.mark;
      if (!m || !this.pal.length || m.length < off + 64) return null;
      return tex(indexed(m.subarray(off, off + 64), 8, 8, this.pal, -1), 8, 8);
    });
  }

  /** MARK.E5 48×48 그림(0 = 투명). */
  private markCell(off: number): Texture | null {
    return this.memo(`m48:${off}`, () => {
      const m = this.mark;
      if (!m || !this.pal.length || m.length < off + 48 * 48) return null;
      return tex(indexed(m.subarray(off, off + 48 * 48), 48, 48, this.pal, 0), 48, 48);
    });
  }

  /** MARK.E5 16×16 아이콘(0 = 투명). grey 면 회색. */
  markIcon16(off: number, grey: boolean): Texture | null {
    return this.memo(`m16:${off}:${grey}`, () => {
      const m = this.mark;
      if (!m || !this.pal.length || m.length < off + 256) return null;
      const rgba = indexed(m.subarray(off, off + 256), 16, 16, this.pal, 0);
      return tex(grey ? greyRgba(rgba, this.pal) : rgba, 16, 16);
    });
  }

  /** MgcIcon.dll 책략 아이콘(16 = 목록용). */
  tacticIcon(iconIndex: number, size: 16 | 32 = 16): Texture | null {
    return this.memo(`mgc:${iconIndex}:${size}`, () => {
      const bmp = this.mgcDll ? extractBitmapResource(this.mgcDll, 100 + iconIndex * 2 + (size === 32 ? 1 : 0), 1041) : null;
      if (!bmp) return null;
      return tex(new Uint8Array(bmp.rgba), bmp.width, bmp.height);
    });
  }

  /** MAPATR.DLL 48×48 지형 그림(비트맵 100 + 지형 번호, 28개, `0x46e6e2`). */
  terrainIcon(terrain: number): Texture | null {
    return this.memo(`map:${terrain}`, () => {
      const bmp = this.mapAttrDll ? extractBitmapResource(this.mapAttrDll, 100 + terrain, 1041) : null;
      return bmp ? tex(new Uint8Array(bmp.rgba), bmp.width, bmp.height) : null;
    });
  }
}
