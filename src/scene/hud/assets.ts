// 창 틀·전투 UI 가 쓰는 원작 그림을 읽어 Pixi 텍스처로 만든다(모두 런타임에 원본 파일에서 읽는다 — 저장소에 넣지 않음).
// - 툴바: EKD5.EXE 비트맵 106(마을, 24×28 × 12)·302(전투, 24×24 × 12) [확인: 리소스 덤프].
// - 대화상자 바탕 무늬: LOGO.E5[8](48×48, 봉황 원 무늬 대리석) [확인: 영상 환경설정 2385s·장수 정보 711s·장비 2409s 바탕과 같은 그림].
//   LOGO.E5[9]·[10]·[11] 은 같은 계열 회색 무늬(행동 메뉴 단추 바탕 = [10] 으로 근사 — 영상 595s 의 회색 돌 단추).
// - 출진 창 왼쪽 파란 바탕: LOGO.E5[5](624×384 돌 용 문양)를 파랑으로 바꿔 칠한 것으로 근사 [추정: 원작은 다른 팔레트로 그린다].
// - 양피지: MARK.E5 0x18fc0(16×16 양피지 무늬, 4장) [확인: 덤프 그림, 영상 831s 아이템 획득 띠·1227s 장소 라벨과 같은 무늬].
// - 정보 팝업 아이콘: MARK.E5 0x180 하트·0x3c0 깃털·0x600 두루마리(24×24), 0x1a6c0 칼·0x1a7c0 갑옷(16×16) [확인: 덤프 그림, 영상 547s·761s].
// - 행동 메뉴 아이콘: CMDICON.DLL 비트맵 100~103(16×16, 공격·책략·도구·대기) [확인: 리소스 덤프, 영상 595s].
import { BufferImageSource, Texture } from 'pixi.js';
import type { GameFiles } from '../../data/fs.js';
import type { RGB } from '../../data/gfx.js';
import { load } from '../../data/ls12.js';
import { extractBitmapResource, type DecodedBitmap } from '../../data/peResources.js';

export function rgbaTexture(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Texture {
  const buf = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  return new Texture({ source: new BufferImageSource({ resource: buf, width: w, height: h, scaleMode: 'nearest' }) });
}

/** 8bpp 인덱스 → RGBA. transparent 번호는 알파 0. */
export function indexedRgba(data: Uint8Array, w: number, h: number, pal: readonly RGB[], transparent?: number): Uint8Array {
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

/** 툴바 비트맵에서 image 번째 그림(24 px 간격)을 잘라 낸다. disabled 면 Win32 회색 돋을새김(흰 그림자 +1,+1 위에 회색). */
export function toolbarIconRgba(bmp: DecodedBitmap, image: number, disabled: boolean): { rgba: Uint8Array; w: number; h: number } {
  const w = 24;
  const h = bmp.height;
  const out = new Uint8Array(w * h * 4);
  const bg = [bmp.rgba[0]!, bmp.rgba[1]!, bmp.rgba[2]!];
  const at = (x: number, y: number): number => (y * bmp.width + image * w + x) * 4;
  const isBg = (o: number): boolean => bmp.rgba[o] === bg[0] && bmp.rgba[o + 1] === bg[1] && bmp.rgba[o + 2] === bg[2];
  if (!disabled) {
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const o = at(x, y);
        const d = (y * w + x) * 4;
        if (isBg(o)) continue;
        out[d] = bmp.rgba[o]!;
        out[d + 1] = bmp.rgba[o + 1]!;
        out[d + 2] = bmp.rgba[o + 2]!;
        out[d + 3] = 255;
      }
    return { rgba: out, w, h };
  }
  // DSS_DISABLED 근사: 배경도 아니고 밝지도 않은 점만 모양으로 본다.
  const mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const o = at(x, y);
      if (isBg(o)) continue;
      const lum = bmp.rgba[o]! * 0.3 + bmp.rgba[o + 1]! * 0.59 + bmp.rgba[o + 2]! * 0.11;
      if (lum < 220) mask[y * w + x] = 1;
    }
  const put = (x: number, y: number, v: number): void => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const d = (y * w + x) * 4;
    out[d] = v;
    out[d + 1] = v;
    out[d + 2] = v;
    out[d + 3] = 255;
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) put(x + 1, y + 1, 255);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (mask[y * w + x]) put(x, y, 128);
  return { rgba: out, w, h };
}

/** MARK.E5 안 그림 위치(바이트 오프셋, 크기). */
export const MARK_ICONS = {
  heart: { off: 0x180, w: 24, h: 24 },
  feather: { off: 0x3c0, w: 24, h: 24 },
  scroll: { off: 0x600, w: 24, h: 24 },
  sword: { off: 0x1a6c0, w: 16, h: 16 },
  armor: { off: 0x1a7c0, w: 16, h: 16 },
  parchment0: { off: 0x18fc0, w: 16, h: 16 },
  parchment1: { off: 0x190c0, w: 16, h: 16 },
  parchment2: { off: 0x191c0, w: 16, h: 16 },
  parchment3: { off: 0x192c0, w: 16, h: 16 },
} as const;
export type MarkIcon = keyof typeof MARK_ICONS;

export class HudAssets {
  private exe: Uint8Array | null | undefined;
  private cmdDll: Uint8Array | null | undefined;
  private logo: Uint8Array[] | null | undefined;
  private mark: Uint8Array | null | undefined;
  private cache = new Map<string, Texture | null>();
  private bitmaps = new Map<number, DecodedBitmap | null>();
  private pal: readonly RGB[] = [];

  private readonly files: GameFiles;
  constructor(files: GameFiles) {
    this.files = files;
  }

  setPalette(pal: readonly RGB[]): void {
    this.pal = pal;
    this.cache.clear();
  }

  /** 필요한 원본 파일을 미리 읽는다(없으면 null 로 두고 그림 없이 그린다). */
  async preload(): Promise<void> {
    const tryRead = async (name: string): Promise<Uint8Array | null> => {
      try {
        return await this.files.read(name);
      } catch {
        return null;
      }
    };
    if (this.exe === undefined) this.exe = await tryRead('EKD5.EXE');
    if (this.cmdDll === undefined) this.cmdDll = await tryRead('CMDICON.DLL');
    if (this.mark === undefined) this.mark = await tryRead('MARK.E5');
    if (this.logo === undefined) {
      const b = await tryRead('LOGO.E5');
      try {
        this.logo = b ? load(b) : null;
      } catch {
        this.logo = null;
      }
    }
    this.loaded = true;
    // 읽기 전에 만들어 둔(빈) 결과는 버린다.
    this.cache.clear();
    this.bitmaps.clear();
  }

  private loaded = false;

  get ready(): boolean {
    return this.exe !== undefined;
  }

  bitmap(id: number): DecodedBitmap | null {
    if (!this.bitmaps.has(id)) this.bitmaps.set(id, this.exe ? extractBitmapResource(this.exe, id, 1042) : null);
    return this.bitmaps.get(id) ?? null;
  }

  private memo(key: string, make: () => Texture | null): Texture | null {
    if (!this.loaded) return null;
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

  toolbarIcon(battle: boolean, image: number, disabled: boolean): Texture | null {
    return this.memo(`tb:${battle}:${image}:${disabled}`, () => {
      const bmp = this.bitmap(battle ? 302 : 106);
      if (!bmp) return null;
      const r = toolbarIconRgba(bmp, image, disabled);
      return rgbaTexture(r.rgba, r.w, r.h);
    });
  }

  /** CMDICON.DLL 100~103(공격·책략·도구·대기). 왼쪽 위 점 색을 투명으로 [추정: ImageList 마스크 색]. */
  commandIcon(index: number, disabled = false): Texture | null {
    return this.memo(`cmd:${index}:${disabled}`, () => {
      const bmp = this.cmdDll ? extractBitmapResource(this.cmdDll, 100 + index, 1041) : null;
      if (!bmp) return null;
      const rgba = new Uint8Array(bmp.rgba);
      const [kr, kg, kb] = [rgba[0], rgba[1], rgba[2]];
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i] === kr && rgba[i + 1] === kg && rgba[i + 2] === kb) rgba[i + 3] = 0;
        else if (disabled) {
          const l = Math.round(rgba[i]! * 0.3 + rgba[i + 1]! * 0.59 + rgba[i + 2]! * 0.11);
          const v = Math.round(160 + l * 0.3);
          rgba[i] = v;
          rgba[i + 1] = v;
          rgba[i + 2] = v;
        }
      }
      return rgbaTexture(rgba, bmp.width, bmp.height);
    });
  }

  /** LOGO.E5 무늬 타일(8 = 봉황 대리석, 9~11 = 회색 무늬). */
  pattern(index: 8 | 9 | 10 | 11): Texture | null {
    return this.memo(`logo:${index}`, () => {
      const e = this.logo?.[index];
      if (!e || !this.pal.length) return null;
      return rgbaTexture(indexedRgba(e, 48, 48, this.pal), 48, 48);
    });
  }

  /** 출진 창 왼쪽 파란 무늬(LOGO.E5[5] 를 파랑으로) [추정]. */
  bluePattern(): Texture | null {
    return this.memo('logo5blue', () => {
      const e = this.logo?.[5];
      if (!e || !this.pal.length) return null;
      const rgba = indexedRgba(e, 624, 384, this.pal);
      for (let i = 0; i < rgba.length; i += 4) {
        const l = rgba[i]! * 0.3 + rgba[i + 1]! * 0.59 + rgba[i + 2]! * 0.11;
        rgba[i] = Math.round(l * 0.12);
        rgba[i + 1] = Math.round(l * 0.2);
        rgba[i + 2] = Math.min(255, Math.round(70 + l * 0.9));
      }
      return rgbaTexture(rgba, 624, 384);
    });
  }

  /** 간웅도 게이지 양 끝 새(LOGO.E5[1] 빨강·[3] 파랑, 64×64, 0번 = 투명) [확인: 덤프 그림 — 영상 73s 게이지 양 끝 새와 같은 모양]. */
  bird(red: boolean): Texture | null {
    return this.memo(`bird:${red}`, () => {
      const e = this.logo?.[red ? 1 : 3];
      if (!e || !this.pal.length) return null;
      const rgba = indexedRgba(e, 64, 64, this.pal, 0);
      return new Texture({ source: new BufferImageSource({ resource: rgba, width: 64, height: 64, scaleMode: 'linear' }) });
    });
  }

  /** 메시지 상자 아이콘 대용(LOGO.E5[2] 노란 새). */
  birdYellow(): Texture | null {
    return this.memo('bird:yellow', () => {
      const e = this.logo?.[2];
      if (!e || !this.pal.length) return null;
      return new Texture({ source: new BufferImageSource({ resource: indexedRgba(e, 64, 64, this.pal, 0), width: 64, height: 64, scaleMode: 'linear' }) });
    });
  }

  markIcon(name: MarkIcon): Texture | null {
    return this.memo(`mark:${name}`, () => {
      const m = this.mark;
      const d = MARK_ICONS[name];
      if (!m || !this.pal.length || m.length < d.off + d.w * d.h) return null;
      return rgbaTexture(indexedRgba(m.subarray(d.off, d.off + d.w * d.h), d.w, d.h, this.pal, 0), d.w, d.h);
    });
  }

  /** 양피지 32×32 타일(16×16 네 장을 2×2 로). */
  parchment(): Texture | null {
    return this.memo('parchment', () => {
      const m = this.mark;
      if (!m || !this.pal.length) return null;
      const out = new Uint8Array(32 * 32 * 4);
      const tiles: MarkIcon[] = ['parchment0', 'parchment1', 'parchment2', 'parchment3'];
      tiles.forEach((name, k) => {
        const d = MARK_ICONS[name];
        const src = indexedRgba(m.subarray(d.off, d.off + 256), 16, 16, this.pal);
        const ox = (k % 2) * 16;
        const oy = Math.floor(k / 2) * 16;
        for (let y = 0; y < 16; y++) out.set(src.subarray(y * 64, y * 64 + 64), ((oy + y) * 32 + ox) * 4);
      });
      return rgbaTexture(out, 32, 32);
    });
  }
}
