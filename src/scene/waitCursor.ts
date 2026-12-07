// 클릭 대기 커서(D04). 원작 `0x42ecf3`(대사·자막 클릭 대기)은 커서 표 10/11 을 3틱마다 번갈아 건다 — 표는 `0x428337`~에서
// LoadCursor 로 채운다: 10 = 그룹 커서 125(0x7d), 11 = 126(0x7e). 둘 다 EKD5.EXE RT_CURSOR 3/4 의 32×32 흑백 「마우스」
// 그림(영상에서 흰 찻주전자처럼 보이는 것). 여기서는 EXE 리소스를 읽어 PNG data URL 로 만들고 CSS cursor 로 건다.

function u16(d: Uint8Array, p: number): number {
  return d[p]! | (d[p + 1]! << 8);
}
function u32(d: Uint8Array, p: number): number {
  return (d[p]! | (d[p + 1]! << 8) | (d[p + 2]! << 16) | (d[p + 3]! << 24)) >>> 0;
}

const RT_CURSOR = 1;
const RT_GROUP_CURSOR = 12;

interface Rsrc {
  base: number;
  va: number;
}

function rsrcOf(d: Uint8Array): Rsrc | null {
  if (d[0] !== 0x4d || d[1] !== 0x5a) return null;
  const pe = u32(d, 0x3c);
  const coff = pe + 4;
  const ns = u16(d, coff + 2);
  const st = coff + 20 + u16(d, coff + 16);
  for (let i = 0; i < ns; i++) {
    const o = st + i * 40;
    const name = String.fromCharCode(...d.subarray(o, o + 8)).replace(/\0.*$/, '');
    if (name === '.rsrc') return { base: u32(d, o + 20), va: u32(d, o + 12) };
  }
  return null;
}

function dirEntries(d: Uint8Array, r: Rsrc, local: number): { id: number; local: number; isDir: boolean }[] {
  const n = u16(d, r.base + local + 12) + u16(d, r.base + local + 14);
  const out = [];
  for (let i = 0; i < n; i++) {
    const p = r.base + local + 16 + i * 8;
    const off = u32(d, p + 4);
    out.push({ id: u32(d, p) & 0x7fffffff, local: off & 0x7fffffff, isDir: (off & 0x80000000) !== 0 });
  }
  return out;
}

/** 리소스 (종류, id) 의 첫 언어 데이터 [파일 오프셋, 크기]. */
function resourceData(d: Uint8Array, r: Rsrc, type: number, id: number): [number, number] | null {
  const t = dirEntries(d, r, 0).find((e) => e.id === type && e.isDir);
  if (!t) return null;
  const n = dirEntries(d, r, t.local).find((e) => e.id === id && e.isDir);
  if (!n) return null;
  const l = dirEntries(d, r, n.local)[0];
  if (!l) return null;
  const de = r.base + l.local;
  return [r.base + u32(d, de) - r.va, u32(d, de + 4)];
}

export interface CursorImage {
  width: number;
  height: number;
  hotX: number;
  hotY: number;
  /** RGBA, 위에서부터. */
  rgba: Uint8ClampedArray;
}

/**
 * 그룹 커서 id → 첫 커서 그림(흑백 1bpp, XOR+AND 마스크). AND=1·XOR=0 은 투명, AND=1·XOR=1(반전)은 검정으로 근사.
 * 없거나 형식이 다르면 null.
 */
export function extractGroupCursor(exe: Uint8Array, groupId: number): CursorImage | null {
  try {
    const r = rsrcOf(exe);
    if (!r) return null;
    const g = resourceData(exe, r, RT_GROUP_CURSOR, groupId);
    if (!g) return null;
    const curId = u16(exe, g[0] + 6 + 12);
    const c = resourceData(exe, r, RT_CURSOR, curId);
    if (!c) return null;
    const hotX = u16(exe, c[0]);
    const hotY = u16(exe, c[0] + 2);
    const bi = c[0] + 4;
    const biSize = u32(exe, bi);
    const w = u32(exe, bi + 4) | 0;
    const h = (u32(exe, bi + 8) | 0) / 2;
    const bpp = u16(exe, bi + 14);
    if (bpp !== 1 || w <= 0 || h <= 0) return null;
    const pal = bi + biSize;
    const colors = [0, 1].map((i) => [exe[pal + i * 4 + 2]!, exe[pal + i * 4 + 1]!, exe[pal + i * 4]!]);
    const rowBytes = Math.ceil(w / 32) * 4;
    const xorOff = pal + 8;
    const andOff = xorOff + rowBytes * h;
    const rgba = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      const sy = h - 1 - y;
      for (let x = 0; x < w; x++) {
        const bit = (base: number) => (exe[base + sy * rowBytes + (x >> 3)]! >> (7 - (x & 7))) & 1;
        const xr = bit(xorOff);
        const an = bit(andOff);
        const o = (y * w + x) * 4;
        if (an === 1 && xr === 0) continue;
        const [cr, cg, cb] = an === 1 ? [0, 0, 0] : colors[xr]!;
        rgba[o] = cr!;
        rgba[o + 1] = cg!;
        rgba[o + 2] = cb!;
        rgba[o + 3] = 255;
      }
    }
    return { width: w, height: h, hotX, hotY, rgba };
  } catch {
    return null;
  }
}

/** CursorImage → CSS cursor 값(`url(data:…) x y, auto`). DOM 이 없으면 null. */
export function cursorCss(img: CursorImage): string | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.putImageData(new ImageData(new Uint8ClampedArray(img.rgba), img.width, img.height), 0, 0);
  return `url(${canvas.toDataURL('image/png')}) ${img.hotX} ${img.hotY}, auto`;
}
