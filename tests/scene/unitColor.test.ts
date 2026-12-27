import { Texture, BufferImageSource } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { RGB } from '../../src/data/gfx.js';
import { UnitColor, dimNibbles, nearestColor, poisonNibbles, toneColor, unitDimmed } from '../../src/scene/unitColor.js';

/** 10~245 를 검정으로 채우고 몇 칸만 정한 팔레트. */
function palette(set: Record<number, RGB>): RGB[] {
  return Array.from({ length: 256 }, (_, i) => set[i] ?? [0, 0, 0]);
}

describe('유닛 상태 색(`0x440c8f`)', () => {
  it('행동 끝은 성분마다 4 를 빼고 0 에서 멈춘다(`0x432a30`)', () => {
    expect(dimNibbles([15, 4, 2])).toEqual([11, 0, 0]);
  });
  it('독은 파랑·빨강 −6, 초록 +2 이고 15 를 넘지 않는다(`0x432aee(4, 8, 4)`)', () => {
    expect(poisonNibbles([8, 3, 14])).toEqual([2, 0, 15]);
  });
  it('두 비트가 모두 켜지고 HP 가 남아 있어야 어둡다', () => {
    expect(unitDimmed({ actionDone: true, moveDone: true, hp: 1 })).toBe(true);
    expect(unitDimmed({ actionDone: false, moveDone: true, hp: 1 })).toBe(false);
    expect(unitDimmed({ actionDone: true, moveDone: true, hp: 0 })).toBe(false);
  });
  it('가까운 색: 지배 성분이 같은 색만, 동점이면 뒤 번호, 없으면 0(`0x4320c0`)', () => {
    // 성분 순서는 파랑·빨강·초록. 빨강이 지배하는 (R 8, 나머지 0)
    const pal = palette({ 20: [0x80, 0, 0], 21: [0x80, 0, 0], 22: [0, 0x80, 0], 250: [0x80, 0, 0] });
    expect(nearestColor([0, 8, 0], pal)).toBe(21);
    expect(nearestColor([0, 0, 8], pal)).toBe(22);
    const red = Array.from({ length: 256 }, (): RGB => [0x80, 0, 0]);
    expect(nearestColor([9, 0, 0], red)).toBe(0);
  });
  it('행동 끝과 독이 겹치면 어둡게 한 팔레트 색에 다시 독을 입힌다', () => {
    const pal = palette({ 30: [0xb0, 0xb0, 0xb0], 31: [0x70, 0x70, 0x70], 32: [0x10, 0x90, 0x10] });
    expect(toneColor([0xb0, 0xb0, 0xb0], { dim: true, poison: false }, pal)).toEqual([0x70, 0x70, 0x70]);
    expect(toneColor([0xb0, 0xb0, 0xb0], { dim: true, poison: true }, pal)).toEqual([0x10, 0x90, 0x10]);
  });
  it('텍스처: 투명 화소는 그대로, 같은 그림·같은 색은 다시 쓰고 clear 뒤 새로 만든다', () => {
    const pal = palette({ 30: [0xb0, 0xb0, 0xb0], 31: [0x70, 0x70, 0x70] });
    const c = new UnitColor(() => pal);
    const tex = new Texture({ source: new BufferImageSource({ resource: new Uint8Array([0xb0, 0xb0, 0xb0, 255, 9, 9, 9, 0]), width: 2, height: 1 }) });
    expect(c.apply(tex, { dim: false, poison: false })).toBe(tex);
    const dim = c.apply(tex, { dim: true, poison: false });
    expect([...(dim.source.resource as Uint8Array)]).toEqual([0x70, 0x70, 0x70, 255, 9, 9, 9, 0]);
    expect(c.apply(tex, { dim: true, poison: false })).toBe(dim);
    c.clear();
    expect(c.apply(tex, { dim: true, poison: false })).not.toBe(dim);
  });
});
