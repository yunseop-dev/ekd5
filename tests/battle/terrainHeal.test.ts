// 지형 회복 비율(0x43eeed → 게이트 0x437322: 지형 0x12~0x16, 비율 0x43f1c1 점프표 0x43f204 = [0x19,0x14,0x14,0x0f,0x14]).
// S_18 순우경(최대 HP 230)이 병영(22)에서 46, 마을(21)에서 34 회복하는 것은 이 표 그대로다.
import { describe, expect, it } from 'vitest';
import { terrainHealPercent } from '../../src/battle/turnStart.js';

describe('terrainHealPercent', () => {
  it('성 25 · 관문·요새·병영 20 · 마을 15 · 그 밖 0', () => {
    expect([18, 19, 20, 21, 22].map(terrainHealPercent)).toEqual([25, 20, 20, 15, 20]);
    expect(terrainHealPercent(17)).toBe(0);
    expect(terrainHealPercent(23)).toBe(0);
    expect(terrainHealPercent(null)).toBe(0);
  });
  it('최대 HP 230: 병영 46, 마을 34(버림)', () => {
    expect(Math.floor((terrainHealPercent(22) * 230) / 100)).toBe(46);
    expect(Math.floor((terrainHealPercent(21) * 230) / 100)).toBe(34);
  });
});
