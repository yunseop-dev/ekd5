// PE(.EXE) 리소스에서 BITMAP(RT_BITMAP=2)을 직접 꺼낸다. 마을 명령 버튼판 그림(341~344)용.
// ekd5-rea-hashed-bubble 계획 2절: EKD5.EXE의 .rsrc 섹션을 파싱해 버튼 비트맵을 런타임에 읽는다
// (저장소에는 넣지 않는다). 리소스 디렉터리 구조는 PE/COFF 스펙의 IMAGE_RESOURCE_DIRECTORY 그대로.

function u16(d: Uint8Array, p: number): number {
  return d[p]! | (d[p + 1]! << 8);
}
function u32(d: Uint8Array, p: number): number {
  return (d[p]! | (d[p + 1]! << 8) | (d[p + 2]! << 16) | (d[p + 3]! << 24)) >>> 0;
}
function i32(d: Uint8Array, p: number): number {
  return u32(d, p) | 0;
}

interface Section {
  name: string;
  virtualAddress: number;
  virtualSize: number;
  sizeOfRawData: number;
  pointerToRawData: number;
}

interface DirEntry {
  id: number;
  isDir: boolean;
  /** 리소스 디렉터리(.rsrc 시작 기준) 안에서의 상대 오프셋, 또는(리프일 때) IMAGE_RESOURCE_DATA_ENTRY의 상대 오프셋. */
  local: number;
}

const RT_BITMAP = 2;

function parseSections(d: Uint8Array): Section[] {
  if (d[0] !== 0x4d || d[1] !== 0x5a) throw new Error('MZ 서명이 아님(EXE 파일이 맞는지 확인)');
  const peOff = u32(d, 0x3c);
  if (!(d[peOff] === 0x50 && d[peOff + 1] === 0x45 && d[peOff + 2] === 0 && d[peOff + 3] === 0)) {
    throw new Error('PE 서명이 아님');
  }
  const coff = peOff + 4;
  const numSections = u16(d, coff + 2);
  const optSize = u16(d, coff + 16);
  const secTableOff = coff + 20 + optSize;
  const sections: Section[] = [];
  for (let i = 0; i < numSections; i++) {
    const off = secTableOff + i * 40;
    let nameEnd = off;
    while (nameEnd < off + 8 && d[nameEnd] !== 0) nameEnd++;
    const name = String.fromCharCode(...d.subarray(off, nameEnd));
    sections.push({
      name,
      virtualSize: u32(d, off + 8),
      virtualAddress: u32(d, off + 12),
      sizeOfRawData: u32(d, off + 16),
      pointerToRawData: u32(d, off + 20),
    });
  }
  return sections;
}

/** 가상 주소 → 파일 안 위치를 구하는 함수를 만든다. 파일에 내용이 없는 주소는 null. PE 가 아니면 던진다. */
export function peVaToOffset(d: Uint8Array): (va: number) => number | null {
  const sections = parseSections(d);
  const imageBase = u32(d, u32(d, 0x3c) + 24 + 28);
  return (va) => {
    const rva = va - imageBase;
    const s = sections.find((x) => rva >= x.virtualAddress && rva < x.virtualAddress + x.sizeOfRawData);
    return s ? s.pointerToRawData + (rva - s.virtualAddress) : null;
  };
}

function readDir(d: Uint8Array, rsrcFileBase: number, local: number): DirEntry[] {
  const numNamed = u16(d, rsrcFileBase + local + 12);
  const numId = u16(d, rsrcFileBase + local + 14);
  const entries: DirEntry[] = [];
  let p = rsrcFileBase + local + 16;
  for (let i = 0; i < numNamed + numId; i++) {
    const idOrName = u32(d, p);
    const offField = u32(d, p + 4);
    entries.push({
      id: idOrName & 0x7fffffff,
      isDir: (offField & 0x80000000) !== 0,
      local: offField & 0x7fffffff,
    });
    p += 8;
  }
  return entries;
}

export interface DecodedBitmap {
  width: number;
  height: number;
  /** 상단부터 1행씩, RGBA(Uint8ClampedArray, width*height*4). */
  rgba: Uint8ClampedArray;
  /** 비트맵 리소스(decodeDib)만: 원본 비트수(4/8)와 상단부터의 팔레트 번호(width*height). */
  bitCount?: number;
  indices?: Uint8Array;
}

/**
 * 이미지 목록 마스크(`0x40a97a(0)`): 원작은 8bpp DIB 일 때만 팔레트 번호 0 인 점을 투명으로 하는 마스크를 만들어
 * ImageList_Add 에 넘긴다(8bpp 가 아니면 마스크 없음). ItemIcon.dll(작은·큰 그림)과 CmdIcon.dll 목록이 마스크를 쓴다
 * (`0x40bb4a` 이하 `0x40b631(dll, 개수, 마스크=1, …)`), MgcIcon.dll 작은 그림 목록은 마스크 0.
 * 마스크를 적용한 RGBA 사본을 돌려준다.
 */
export function imageListMaskedRgba(bmp: DecodedBitmap): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(bmp.rgba);
  if (bmp.bitCount !== 8 || !bmp.indices) return rgba;
  for (let i = 0; i < bmp.indices.length; i++) if (bmp.indices[i] === 0) rgba[i * 4 + 3] = 0;
  return rgba;
}

/** BITMAPINFOHEADER(또는 OS/2 호환 12B 헤더는 미지원) + 팔레트 + 픽셀(8bpp/4bpp, BI_RGB, bottom-up)을 RGBA로 디코드. */
function decodeDib(d: Uint8Array, off: number): DecodedBitmap {
  const biSize = u32(d, off);
  if (biSize < 40) throw new Error(`지원하지 않는 DIB 헤더 크기: ${biSize}`);
  const width = i32(d, off + 4);
  const heightRaw = i32(d, off + 8);
  const height = Math.abs(heightRaw);
  const topDown = heightRaw < 0;
  const bitCount = u16(d, off + 14);
  const compression = u32(d, off + 16);
  if (compression !== 0) throw new Error(`압축 DIB는 지원하지 않음(BI_COMPRESSION=${compression})`);
  if (bitCount !== 8 && bitCount !== 4) throw new Error(`지원하지 않는 비트수: ${bitCount}bpp`);
  const clrUsed = u32(d, off + 32) || 1 << bitCount;
  const palOff = off + biSize;
  const palette: [number, number, number][] = [];
  for (let i = 0; i < clrUsed; i++) {
    const p = palOff + i * 4;
    palette.push([d[p + 2]!, d[p + 1]!, d[p]!]); // BGRX -> RGB
  }
  const pixelsOff = palOff + clrUsed * 4;
  const rowBytes = Math.ceil((width * bitCount) / 32) * 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  const indices = new Uint8Array(width * height);
  for (let row = 0; row < height; row++) {
    const srcRow = topDown ? row : height - 1 - row;
    const rowStart = pixelsOff + srcRow * rowBytes;
    for (let x = 0; x < width; x++) {
      let idx: number;
      if (bitCount === 8) {
        idx = d[rowStart + x]!;
      } else {
        const byte = d[rowStart + (x >> 1)]!;
        idx = x % 2 === 0 ? byte >> 4 : byte & 0x0f;
      }
      const [r, g, b] = palette[idx] ?? [0, 0, 0];
      indices[row * width + x] = idx;
      const o = (row * width + x) * 4;
      rgba[o] = r;
      rgba[o + 1] = g;
      rgba[o + 2] = b;
      rgba[o + 3] = 255;
    }
  }
  return { width, height, rgba, bitCount, indices };
}

const RT_ICON = 3;
const RT_GROUP_ICON = 14;

/** 리소스 (종류, id)의 데이터 위치. langId 우선, 없으면 첫 언어. 없으면 null. */
function findResource(exe: Uint8Array, type: number, id: number, langId: number): { off: number; size: number } | null {
  const rsrc = parseSections(exe).find((s) => s.name === '.rsrc');
  if (!rsrc) return null;
  const base = rsrc.pointerToRawData;
  const typeEntry = readDir(exe, base, 0).find((e) => e.id === type && e.isDir);
  if (!typeEntry) return null;
  const nameEntry = readDir(exe, base, typeEntry.local).find((e) => e.id === id && e.isDir);
  if (!nameEntry) return null;
  const langDir = readDir(exe, base, nameEntry.local);
  const langEntry = langDir.find((e) => e.id === langId) ?? langDir[0];
  if (!langEntry) return null;
  const dataEntryOff = base + langEntry.local;
  const size = u32(exe, dataEntryOff + 4);
  const off = base + u32(exe, dataEntryOff) - rsrc.virtualAddress;
  if (size <= 0 || off < 0 || off + size > exe.length) return null;
  return { off, size };
}

/** 아이콘 DIB(높이 = 그림 2배: XOR 그림 + 1bpp AND 마스크, 4/8bpp)를 RGBA 로. 마스크가 켜진 점은 투명. */
function decodeIconDib(d: Uint8Array, off: number): DecodedBitmap | null {
  const biSize = u32(d, off);
  const width = i32(d, off + 4);
  const height = i32(d, off + 8) / 2;
  const bitCount = u16(d, off + 14);
  if (biSize < 40 || (bitCount !== 4 && bitCount !== 8)) return null;
  const colors = u32(d, off + 32) || 1 << bitCount;
  const palOff = off + biSize;
  const xorOff = palOff + colors * 4;
  const xorRow = Math.ceil((width * bitCount) / 32) * 4;
  const andOff = xorOff + xorRow * height;
  const andRow = Math.ceil(width / 32) * 4;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const src = height - 1 - y;
    for (let x = 0; x < width; x++) {
      let idx: number;
      if (bitCount === 8) idx = d[xorOff + src * xorRow + x]!;
      else {
        const byte = d[xorOff + src * xorRow + (x >> 1)]!;
        idx = x % 2 === 0 ? byte >> 4 : byte & 0x0f;
      }
      const p = palOff + idx * 4;
      const transparent = (d[andOff + src * andRow + (x >> 3)]! >> (7 - (x & 7))) & 1;
      const o = (y * width + x) * 4;
      rgba[o] = d[p + 2]!;
      rgba[o + 1] = d[p + 1]!;
      rgba[o + 2] = d[p]!;
      rgba[o + 3] = transparent ? 0 : 255;
    }
  }
  return { width, height, rgba };
}

/** 그룹 아이콘 groupId 에서 폭 size 인 그림을 꺼낸다. 없으면 null. */
export function extractIconResource(exe: Uint8Array, groupId: number, size: number, langId = 1042): DecodedBitmap | null {
  try {
    const group = findResource(exe, RT_GROUP_ICON, groupId, langId);
    if (!group) return null;
    const count = u16(exe, group.off + 4);
    for (let i = 0; i < count; i++) {
      const e = group.off + 6 + i * 14;
      if (exe[e] !== size) continue;
      const icon = findResource(exe, RT_ICON, u16(exe, e + 12), langId);
      return icon ? decodeIconDib(exe, icon.off) : null;
    }
    return null;
  } catch {
    return null;
  }
}

/** EKD5.EXE(PE) 바이트에서 BITMAP 리소스 id를 꺼낸다. langId 우선, 없으면 첫 언어로 대체.
 * 리소스가 없거나 PE 파싱이 실패하면 null(호출 쪽은 텍스트 버튼으로 대체해야 한다). */
export function extractBitmapResource(exe: Uint8Array, id: number, langId = 1042): DecodedBitmap | null {
  try {
    const sections = parseSections(exe);
    const rsrc = sections.find((s) => s.name === '.rsrc');
    if (!rsrc) return null;
    const base = rsrc.pointerToRawData;
    const typeDir = readDir(exe, base, 0);
    const bitmapType = typeDir.find((e) => e.id === RT_BITMAP && e.isDir);
    if (!bitmapType) return null;
    const nameDir = readDir(exe, base, bitmapType.local);
    const nameEntry = nameDir.find((e) => e.id === id && e.isDir);
    if (!nameEntry) return null;
    const langDir = readDir(exe, base, nameEntry.local);
    const langEntry = langDir.find((e) => e.id === langId) ?? langDir[0];
    if (!langEntry) return null;
    const dataEntryOff = base + langEntry.local;
    const offsetToDataRVA = u32(exe, dataEntryOff);
    const size = u32(exe, dataEntryOff + 4);
    if (size <= 0) return null;
    const localInRsrc = offsetToDataRVA - rsrc.virtualAddress;
    const fileOff = base + localInRsrc;
    if (fileOff < 0 || fileOff + 40 > exe.length) return null;
    return decodeDib(exe, fileOff);
  } catch {
    return null;
  }
}
