// MEFF.E5 엔트리·MCALLnn.E5 형식(0x401360 로더) — 실제 데이터로 크기 공식·혼란 효과·주작 소환을 확인한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { load } from '../../src/data/ls12.js';
import { fxSoundAt, fxStepBlend, fxStepMs, parseFxAnim } from '../../src/data/meff.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

const read = (name: string) => new Uint8Array(readFileSync(`${DATA_DIR}/${name}`));

describe.skipIf(!hasDataDir)('MEFF/MCALL 형식(실제 데이터)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('MEFF.E5 58개 엔트리가 모두 "20 + 단계·20 + (그림+마스크)·w·h + 팔레트·768" 크기와 맞는다', () => {
    const entries = load(read('MEFF.E5'));
    expect(entries.length).toBe(58);
    for (const e of entries) {
      const a = parseFxAnim(e);
      expect(20 + a.steps.length * 20 + (a.frames.length + a.masks.length) * a.w * a.h + a.palettes.length * 768).toBe(e.length);
    }
  });

  it('MEFF[48] = 혼란: 16×16 "?" 한 장이 머리 위를 13단계(1틱)로 돈다, 효과음 SE_M_29', () => {
    const a = parseFxAnim(load(read('MEFF.E5'))[48]!);
    expect([a.w, a.h, a.frames.length, a.steps.length, a.se, fxStepMs(a)]).toEqual([16, 16, 1, 13, 29, 50]);
    expect(a.steps.map((s) => [s.dx, s.dy])).toEqual([
      [-18, -18], [-15, -13], [-9, -9], [0, -7], [9, -9], [15, -14], [18, -18], [15, -24], [6, -28], [0, -29], [-6, -28], [-15, -24], [-18, -18],
    ]);
    expect(fxSoundAt(a, 0)).toBe(true);
    expect(fxSoundAt(a, 1)).toBe(false);
    expect(fxStepBlend(a.steps[3]!)).toEqual({ alpha: 1, blend: 'normal' });
  });

  it('MCALL05.E5 = 주작: 300×300 그림 30장·마스크 12장, 30단계 2틱, 효과음 SE_M_12, 앞 20단계는 마스크로 나타남', () => {
    const a = parseFxAnim(read('MCALL05.E5'));
    expect([a.w, a.h, a.frames.length, a.masks.length, a.steps.length, a.se, fxStepMs(a)]).toEqual([300, 300, 30, 12, 30, 12, 100]);
    expect(a.steps.slice(0, 20).every((s) => s.mode === 1)).toBe(true);
    expect(a.steps[0]).toMatchObject({ frame: 0, b2: 0, b3: 1, dx: 189, dy: 84 });
    expect(a.steps[29]).toMatchObject({ frame: 29, mode: 0, dx: 0, dy: -60 });
  });
});
