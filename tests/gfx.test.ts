import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeFace, decodeMmap, faceIndexFor, palette, rawPalette, SCREEN_WHITE, screenPalette, toRGBA, unitFrame } from '../src/data/gfx.js';
import { load } from '../src/data/ls12.js';
import { DATA_DIR, hasDataDir, hasGoldenDir, readGoldenJson, skipReason } from './helpers.js';

function sha1(bytes: Uint8Array): string {
  return createHash('sha1').update(bytes).digest('hex');
}

function readFile(name: string): Uint8Array {
  const bytes = readFileSync(join(DATA_DIR, name));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

describe.skipIf(!hasDataDir || !hasGoldenDir)('gfx', () => {
  if (!hasDataDir || !hasGoldenDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const golden = readGoldenJson<{
    faces: Record<string, string>;
    unit_mov_108_frame0: string;
    mmap_0_pal_0: string;
  }>('gfx.json');

  it('얼굴 0/8/223 RGBA SHA-1 일치', () => {
    const pal = rawPalette(load(readFile('PMPALET.E5'))[0]!);
    const face = readFile('FACE.E5');
    for (const idx of [0, 8, 223]) {
      const rgba = toRGBA(decodeFace(face, idx), pal);
      expect(sha1(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))).toBe(golden.faces[String(idx)]);
    }
  });

  it('유닛 108 MOV 0프레임 RGBA SHA-1 일치(투명 인덱스 0)', () => {
    const pal = rawPalette(load(readFile('PMPALET.E5'))[0]!);
    const frame0 = unitFrame('MOV', readFile('UNIT_MOV.E5'), 108, 0);
    const rgba = toRGBA(frame0, pal, 0);
    expect(sha1(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))).toBe(golden.unit_mov_108_frame0);
  });

  it('MMAP 0번 + PMPALET 0 RGBA SHA-1 일치', () => {
    const pal = rawPalette(load(readFile('PMPALET.E5'))[0]!);
    const bg = decodeMmap(readFile('MMAP.E5'), 0);
    const rgba = toRGBA(bg, pal);
    expect(sha1(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength))).toBe(golden.mmap_0_pal_0);
  });
});

describe('화면 팔레트(`0x420754` >> 4, `0x480cce` << 4)', () => {
  it('성분마다 16단계: 흰색은 0xF0, 파일 순서는 B·R·G, 모자란 번호는 검정', () => {
    const p = screenPalette(new Uint8Array([0xff, 0xff, 0xff, 0x1f, 0x95, 0x0f]));
    expect(p.slice(0, 3)).toEqual([[0xf0, 0xf0, 0xf0], [0x90, 0, 0x10], [0, 0, 0]]);
    expect(p).toHaveLength(256);
    expect(rawPalette(new Uint8Array([0x1f, 0x95, 0x0f]))[0]).toEqual([0x95, 0x0f, 0x1f]);
  });
  it.skipIf(!hasDataDir)('실제 PMPALET 0번: 0x12 흰색 = SCREEN_WHITE, 모든 성분이 16의 배수', () => {
    const pal = palette(readFile('PMPALET.E5'), 0);
    const [r, g, b] = pal[0x12]!;
    expect((r << 16) | (g << 8) | b).toBe(SCREEN_WHITE);
    expect(pal.flat().every((v) => v % 16 === 0)).toBe(true);
  });
});

// faceIndexFor: 0x407997 Person_GetFaceIndex 재현. 데이터 폴더 없이도 동작하는 순수 함수 테스트.
// ekd5-rea-hashed-bubble 계획 — 실제 R 파일에서 확인한 값(scan_faceflags.py, 아래 scenarioRestore
// 테스트 참고): 하후돈 0x80은 R_14("여포 하비를 향한다")부터, 값 4(나비트)는 R_26("조조 남하"),
// 제갈양 0x10은 R_46("공명, 돌변하다"), 조비 0x20은 R_58("종결")에서 켜진다. 조창 0x40은 R_00~R_58
// 어느 스크립트에서도 설정되는 사례를 찾지 못했다(미관찰 — 공식만 표로 남긴다).
describe('faceIndexFor(0x407997 Person_GetFaceIndex)', () => {
  const BASE = 1; // 하후돈 master.ts faceBase 예시(기본 얼굴 = base+7 = 8)

  it('조조(0): ageStage<2 면 표정 1~3 -> 1/2/3, 그 외(0) -> 0', () => {
    expect(faceIndexFor(0, 0, 0, 0)).toBe(0);
    expect(faceIndexFor(0, 0, 1, 0)).toBe(1);
    expect(faceIndexFor(0, 0, 2, 1)).toBe(2);
    expect(faceIndexFor(0, 0, 3, 1)).toBe(3);
  });

  it('조조(0): ageStage>=2 면 표정 1~3 -> 5/6/7, 그 외(0) -> 4(늙은 얼굴)', () => {
    expect(faceIndexFor(0, 0, 0, 2)).toBe(4);
    expect(faceIndexFor(0, 0, 1, 2)).toBe(5);
    expect(faceIndexFor(0, 0, 2, 3)).toBe(6);
    expect(faceIndexFor(0, 0, 3, 3)).toBe(7);
  });

  it('하후돈(1): 0x80 꺼짐(이른 파일) -> 0xdf(두 눈)', () => {
    expect(faceIndexFor(1, BASE, 0x00, 0)).toBe(0xdf);
  });

  it('하후돈(1): 0x80 켜짐(R_14 이후) -> 기본(base+7, 안대)', () => {
    expect(faceIndexFor(1, BASE, 0x80, 0)).toBe(BASE + 7);
  });

  it('하후돈(1): 하위 4비트==4(R_26 "조조 남하") -> 0xe0(붕대), 0x80 여부와 무관', () => {
    expect(faceIndexFor(1, BASE, 0x04, 0)).toBe(0xe0);
    expect(faceIndexFor(1, BASE, 0x84, 0)).toBe(0xe0);
  });

  it('제갈양(0x23): 0x10 꺼짐 -> 기본, 켜짐(R_46 "공명, 돌변하다") -> 0xd6(사악한 얼굴)', () => {
    expect(faceIndexFor(0x23, 5, 0x00, 0)).toBe(12);
    expect(faceIndexFor(0x23, 5, 0x10, 0)).toBe(0xd6);
  });

  it('조비(8): 0x20 꺼짐 -> 기본, 켜짐(R_58 "종결") -> 0xe2', () => {
    expect(faceIndexFor(8, 3, 0x00, 0)).toBe(10);
    expect(faceIndexFor(8, 3, 0x20, 0)).toBe(0xe2);
  });

  it('조창(4): 0x40 꺼짐 -> 기본, 켜짐 -> 0xe3(R 파일 스크립트에서 관찰된 사례는 없음 — 공식만 검증)', () => {
    expect(faceIndexFor(4, 2, 0x00, 0)).toBe(9);
    expect(faceIndexFor(4, 2, 0x40, 0)).toBe(0xe3);
  });

  it('그 밖의 장수는 항상 base+7', () => {
    expect(faceIndexFor(42, 10, 0xff & ~0x10, 3)).toBe(17);
  });
});
