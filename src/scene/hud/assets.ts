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
import { extractBitmapResource, imageListMaskedRgba, type DecodedBitmap } from '../../data/peResources.js';
import { readExeOnce } from '../../data/exeFile.js';
import { dyeRgba } from '../../data/fxBlend.js';
import { SORTIE_SORT_BAND, SORTIE_SORT_RECTS } from '../../town/sortieModel.js';

export function rgbaTexture(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Texture {
  const buf = rgba instanceof Uint8Array ? rgba : new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  return new Texture({ source: new BufferImageSource({ resource: buf, width: w, height: h, scaleMode: 'nearest' }) });
}

const solidTexture = (r: number, g: number, b: number): Texture => rgbaTexture(new Uint8Array(Array.from({ length: 16 }, () => [r, g, b, 255]).flat()), 4, 4);

/** rowPattern 의 화소 계산. */
export function tintRow(rgba: Uint8Array, pal: readonly RGB[], color: number): void {
  const n4 = (v: number): number => v & 0xf0;
  const base = pal[0x16]!.reduce((a, v) => a + n4(v), 0);
  for (let i = 0; i < rgba.length; i += 4) {
    const sum = n4(rgba[i]!) + n4(rgba[i + 1]!) + n4(rgba[i + 2]!);
    for (let k = 0; k < 3; k++) rgba[i + k] = Math.min(255, Math.trunc((n4(pal[color]![k]!) * sum) / base));
  }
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

/**
 * 출진 창 정렬 단추의 띠: 창을 열 때 격자 바탕에서 띠 자리(단추 +2,+4)를 `0x432c5a(빨강 0, 초록 0x70, 파랑 0xF0, 기준 0x3D)` 로 다시 칠한다
 * (`0x45fbaa`~`0x45fc62`). 그래서 테두리 없이 바탕 무늬가 비치는 밝은 청록 띠가 된다.
 */
export function dyeSortBands(rgba: Uint8Array, w: number, pal: readonly RGB[]): void {
  const { dx, dy, w: bw, h: bh } = SORTIE_SORT_BAND;
  for (const r of SORTIE_SORT_RECTS) {
    const row = (y: number): number => ((r.y + dy + y) * w + r.x + dx) * 4;
    const cut = new Uint8Array(bw * bh * 4);
    for (let y = 0; y < bh; y++) cut.set(rgba.subarray(row(y), row(y) + bw * 4), y * bw * 4);
    const dyed = dyeRgba(cut, 0, 0x70, 0xf0, 0x3d, pal);
    for (let y = 0; y < bh; y++) rgba.set(dyed.subarray(y * bw * 4, (y + 1) * bw * 4), row(y));
  }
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
  private sortie: Uint8Array[] | null | undefined;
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
    if (this.exe === undefined) this.exe = await readExeOnce(this.files);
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
    if (this.sortie === undefined) {
      const b = await tryRead('U_SELECT.E5');
      try {
        this.sortie = b ? load(b) : null;
      } catch {
        this.sortie = null;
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

  /** CMDICON.DLL 100~103(공격·책략·도구·대기). 이미지 목록 마스크 = 팔레트 번호 0(`0x40a97a(0)`, imageListMaskedRgba). */
  commandIcon(index: number, disabled = false): Texture | null {
    return this.memo(`cmd:${index}:${disabled}`, () => {
      const bmp = this.cmdDll ? extractBitmapResource(this.cmdDll, 100 + index, 1041) : null;
      if (!bmp) return null;
      const rgba = new Uint8Array(imageListMaskedRgba(bmp).buffer);
      for (let i = 0; i < rgba.length; i += 4) {
        if (rgba[i + 3] === 0) continue;
        if (disabled) {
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

  /** 「대화 상자의 상태」(gameSettings.ts DialogType): 0~3 = LOGO.E5[8 + n], 4 = 무늬 없음. */
  private windowType = 0;
  /** 무늬 없음을 골라도 게임 안 창·선택지·일기토 바탕은 앞서 읽은 무늬가 남는다(`0x40b367`: 4 면 버퍼 `0x4b92c8` + 0x1a8c0 을 안 바꾼다). */
  private tileType = 0;

  setWindowType(type: number): void {
    this.windowType = type;
    if (type < 4) this.tileType = type;
  }

  /** 대화상자 바탕. 「무늬 없음」은 단추 표면색(COLOR_BTNFACE)이다. */
  windowPattern(): Texture | null {
    if (this.windowType < 4) return this.pattern((8 + this.windowType) as 8 | 9 | 10 | 11);
    return this.memo('plain', () => solidTexture(0xc0, 0xc0, 0xc0));
  }

  /** 선택지·일기토 바탕에 까는 48×48 조각(팔레트 번호). LOGO.E5 가 없으면 null. */
  windowTile(): { key: string; data: Uint8Array } | null {
    const e = this.logo?.[8 + this.tileType];
    return e ? { key: `logo${8 + this.tileType}`, data: e.subarray(0, 48 * 48) } : null;
  }

  /**
   * 목록 줄 바탕 무늬: 지금 고른 창 무늬(LOGO.E5[8~11], 「무늬 없음」이면 단색)를 팔레트 color 번 색으로 물들인 타일(`0x40ae29`). 화소마다 밝기(R+G+B)를 바탕색 0x16 의
   * 밝기로 나눈 비율을 color 에 곱하고 255 에서 자른다. 색은 원작 팔레트 `0x4a1ee8` 처럼 4비트(×16)로 줄여서 셈한다 [확인].
   */
  rowPattern(color: number): Texture | null {
    return this.memo(`row:${this.windowType}:${color}`, () => {
      if (this.windowType >= 4 && this.pal.length) return solidTexture(...(this.pal[color] as [number, number, number]));
      const e = this.logo?.[8 + this.windowType];
      if (!e || !this.pal.length) return null;
      const rgba = indexedRgba(e, 48, 48, this.pal);
      tintRow(rgba, this.pal, color);
      return rgbaTexture(rgba, 48, 48);
    });
  }

  /** 출진 창 그림(U_SELECT.E5, `0x460c35`~): 0 빈 칸·1 채워야 할 칸(▽)·2 강제 칸(50×50, 0번 = 투명), 3 격자 바탕 400×296, 4 출진장수 바탕 400×128. */
  sortieArt(index: number): Texture | null {
    return this.memo(`sortie:${index}`, () => {
      const e = this.sortie?.[index];
      if (!e || !this.pal.length) return null;
      const [w, h] = index === 3 ? [400, 296] : index === 4 ? [400, 128] : [50, 50];
      const rgba = indexedRgba(e, w, h, this.pal, index < 3 ? 0 : undefined);
      if (index === 3) dyeSortBands(rgba, w, this.pal);
      return rgbaTexture(rgba, w, h);
    });
  }

  /** 창 안 막대의 8×8 무늬(MARK.E5 바이트 오프셋, winKit GAUGE_STYLES). */
  gaugeTile(off: number): Texture | null {
    return this.memo(`gauge:${off}`, () => {
      const m = this.mark;
      if (!m || !this.pal.length || m.length < off + 64) return null;
      return rgbaTexture(indexedRgba(m.subarray(off, off + 64), 8, 8, this.pal), 8, 8);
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

  /** MARK.E5 원본 바이트(띠 라벨 무늬 stripLabel.ts). */
  markBytes(): Uint8Array | null {
    return this.mark ?? null;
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
