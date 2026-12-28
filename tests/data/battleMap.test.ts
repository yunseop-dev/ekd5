import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BATTLE_COUNT,
  TERRAIN_NAMES,
  TILE_BYTES,
  expandBattleMap,
  getTile,
  hmFileName,
  loadHexzmap,
  loadSmlmap,
  loadSpalet,
} from '../../src/data/battleMap.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

function readFile(name: string): Uint8Array {
  const bytes = readFileSync(join(DATA_DIR, name));
  return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

describe('battleMap 상수', () => {
  it('지형 이름 30종', () => {
    expect(TERRAIN_NAMES).toHaveLength(30);
    expect(TERRAIN_NAMES[0]).toBe('평지');
    expect(TERRAIN_NAMES[18]).toBe('성');
    expect(TERRAIN_NAMES[29]).toBe('지중');
  });
});

describe.skipIf(!hasDataDir)('battleMap (원본 데이터)', () => {
  if (!hasDataDir) {
    it.skip(`원본 데이터 폴더를 찾을 수 없음: ${DATA_DIR} — 테스트 건너뜀`, () => {});
    return;
  }

  const grids = loadHexzmap(readFile('HEXZMAP.E5'));
  const files = new NodeGameFiles(DATA_DIR);

  it('HEXZMAP 58개, 크기 20~40칸, 지형 값 0~29', () => {
    expect(grids).toHaveLength(BATTLE_COUNT);
    for (const g of grids) {
      expect(g.w).toBeGreaterThanOrEqual(20);
      expect(g.w).toBeLessThanOrEqual(40);
      expect(g.h).toBeGreaterThanOrEqual(20);
      expect(g.h).toBeLessThanOrEqual(40);
      expect(g.terrain.length).toBe(g.w * g.h);
      for (const t of g.terrain) expect(t).toBeLessThan(30);
    }
  });

  it('여러 전투의 HM 파일 크기 == w*h*2304 (대소문자 무시 읽기)', async () => {
    for (const k of [0, 3, 15, 27, 56]) {
      const g = grids[k]!;
      const hm = await files.read(hmFileName(k).toLowerCase());
      expect(hm.length).toBe(g.w * g.h * TILE_BYTES);
      expect(getTile(hm, g.w, g.w - 1, g.h - 1).length).toBe(TILE_BYTES);
      expect(expandBattleMap(hm, g.w, g.h).length).toBe(hm.length);
    }
  });

  it('58개 전부 HM 파일 크기 일관성', () => {
    grids.forEach((g, k) => {
      expect(statSync(join(DATA_DIR, hmFileName(k))).size, hmFileName(k)).toBe(g.w * g.h * TILE_BYTES);
    });
  });

  it('SMLMAP 58개, 각 엔트리 == w*h*36', () => {
    const raw = loadSmlmap(readFile('SMLMAP.E5'));
    expect(raw).toHaveLength(BATTLE_COUNT);
    raw.forEach((e, k) => expect(e.length, `SMLMAP[${k}]`).toBe(grids[k]!.w * grids[k]!.h * 36));
    const cut = loadSmlmap(readFile('SMLMAP.E5'), grids);
    expect(cut[3]!.length).toBe(grids[3]!.w * 6 * grids[3]!.h * 6);
  });

  it('SPALET 58개, 각 256색으로 채움', () => {
    const pals = loadSpalet(readFile('SPALET.E5'));
    expect(pals).toHaveLength(BATTLE_COUNT);
    for (const p of pals) {
      expect(p).toHaveLength(256);
      for (const c of p) for (const v of c) expect(v).toBe(v & 0xf0); // 화면 색 = 16단계(gfx.ts screenPalette)
    }
  });
});
