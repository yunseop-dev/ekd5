// 마을 맵 유틸 스모크 테스트. 골든 비교는 없음(픽셀 비교는 ekd5-out/scene-re/scene_render.py 가 기준).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { buildPath, decodeTownBg, gridToBg, isBlocked, parsePmap, personFrame, poseFrames } from '../../src/data/town.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!hasDataDir)('town', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('gridToBg 공식(ekd5-scene-notes.md 2.1)', () => {
    expect(gridToBg(40, 40)).toEqual([312, 4 * 80 - 192]);
    expect(gridToBg(0, 0)).toEqual([312, -192]);
  });

  it('decodeTownBg: v=30(R_00 배경) 640x400 인덱스 이미지', () => {
    const mmap = readFile('MMAP.E5');
    const bg = decodeTownBg(mmap, 30);
    expect(bg.length).toBe(640 * 400);
  });

  it('parsePmap: v=30 격자 100x100, 막힌 칸이 존재', () => {
    const pmap = readFile('PMAP.E5');
    const grid = parsePmap(pmap, 30);
    expect(grid.w).toBe(100);
    expect(grid.h).toBe(100);
    let blockedCount = 0;
    for (let y = 0; y < grid.h; y++) for (let x = 0; x < grid.w; x++) if (isBlocked(grid, x, y)) blockedCount += 1;
    expect(blockedCount).toBeGreaterThan(0);
  });

  it('poseFrames: 0은 순환, 6은 고정 8', () => {
    expect(poseFrames(0)).toEqual([0, 1, 0, 2]);
    expect(poseFrames(6)).toEqual([8]);
  });

  it('personFrame: 조조(g=0x0F) 프레임 48x64, 방향 1/3은 좌우반전', () => {
    const pmapobj = readFile('PMAPOBJ.E5');
    const front = personFrame(pmapobj, 0x0f, 2, 0);
    const flipped = personFrame(pmapobj, 0x0f, 1, 0);
    expect(front.length).toBe(48 * 64);
    expect(flipped.length).toBe(48 * 64);
  });

  it('buildPath: 직선 경로에서 칸 수가 거리와 같다', () => {
    const pmap = readFile('PMAP.E5');
    const grid = parsePmap(pmap, 30);
    const path = buildPath(grid, 40, 5, 40, 15);
    expect(path.length).toBe(10);
    expect(path[path.length - 1]).toEqual({ x: 40, y: 15, dir: 2 });
  });
});
