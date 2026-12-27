// unitAnim.ts 순수 계산(0x45976f 연출 표, 0x440c8f 상태 아이콘, 0x454724 맵 오브젝트, 0x45701f 화면 맞춤).
import { describe, expect, it } from 'vitest';
import { MARK_OFFSETS, mapObjectMarkOffset, poisonTintOn, scrollToCellCentered, statusIcon, strikeFrames, unitAnimPlan, unitAnimSkipsWaits } from '../../src/scene/unitAnim.js';
import { swingSe } from '../../src/vm/attackFx.js';

describe('UNIT_ANIM 연출 표', () => {
  it('1~5 는 한 장(SE08), 0 은 되돌림, 13 이상은 없음', () => {
    expect(unitAnimPlan(0, 2)).toEqual({ frames: [], restore: true });
    expect(unitAnimPlan(1, 2)!.frames).toEqual([{ file: 'spc', frame: 4, flip: false, ms: 0, se: 8 }]);
    expect(unitAnimPlan(2, 1)!.frames[0]).toMatchObject({ file: 'spc', frame: 2, flip: true });
    expect(unitAnimPlan(2, 0)!.frames[0]).toMatchObject({ file: 'spc', frame: 1, flip: false });
    expect(unitAnimPlan(3, 3)!.frames[0]).toMatchObject({ file: 'spc', frame: 3 });
    expect(unitAnimPlan(4, 3)!.frames[0]).toMatchObject({ file: 'mov', frame: 9 });
    expect(unitAnimPlan(5, 2)!.frames[0]).toMatchObject({ file: 'atk', frame: 0 });
    expect(unitAnimPlan(5, 0)!.frames[0]).toMatchObject({ file: 'atk', frame: 4 });
    expect(unitAnimPlan(13, 0)).toBeNull();
  });

  it('6 휘두름(ATK 4장 1틱, SE07, 마지막 장 유지) / 7 은 2회 뒤 되돌림', () => {
    const p6 = unitAnimPlan(6, 3)!;
    expect(p6.frames.map((f) => [f.frame, f.flip, f.ms])).toEqual([
      [8, false, 50],
      [9, false, 50],
      [10, false, 50],
      [11, false, 0],
    ]);
    expect(p6.frames[0]!.se).toBe(7);
    expect(p6.restore).toBe(false);
    const p7 = unitAnimPlan(7, 1)!;
    expect(p7.frames.length).toBe(8);
    expect(p7.frames.filter((f) => f.se === 7).length).toBe(2);
    expect(p7.restore).toBe(true);
  });

  it('8 두리번: 오른쪽·왼쪽·위·아래 걷기 4장씩 2틱(SE06 두 번), 마지막 아래 장 유지', () => {
    const p = unitAnimPlan(8, 2)!;
    expect(p.frames.map((f) => `${f.frame}${f.flip ? 'r' : ''}`)).toEqual(['4r', '5r', '4r', '5r', '4', '5', '4', '5', '2', '3', '2', '3', '0', '1', '0', '1']);
    expect(p.frames.filter((f) => f.se === 6).length).toBe(2);
    expect(p.frames.slice(0, -1).every((f) => f.ms === 100)).toBe(true);
    expect(p.frames.at(-1)!.ms).toBe(0);
  });

  it('9 헐떡임, 10 깡충, 11·12 제자리 돌기', () => {
    expect(unitAnimPlan(9, 0)!.frames.map((f) => f.frame)).toEqual([9, 10, 9, 10, 9, 10]);
    const p10 = unitAnimPlan(10, 0)!;
    expect(p10.frames[1]!.dy).toBe(-4);
    expect(p10.restore).toBe(true);
    const p11 = unitAnimPlan(11, 0)!;
    expect(p11.frames.length).toBe(10);
    expect(p11.frames.at(-1)).toMatchObject({ file: 'spc', frame: 4, ms: 0 });
    expect(unitAnimPlan(12, 0)!.frames.map((f) => f.frame)).toEqual([6, 8, 7, 8, 6]);
    expect(unitAnimSkipsWaits(11)).toBe(true);
    expect(unitAnimSkipsWaits(6)).toBe(false);
  });
});

describe('상태 아이콘·불·화면 맞춤', () => {
  it('아이콘 하나는 좌우를 오가고, 둘이면 틱마다 번갈아', () => {
    expect(statusIcon(0, 0)).toBeNull();
    expect(statusIcon(0x10, 0)).toBeNull(); // 독은 아이콘 없음
    expect(statusIcon(8, 0)).toEqual({ offset: MARK_OFFSETS.iconConfusion, x: 4 });
    expect(statusIcon(8, 1)).toEqual({ offset: MARK_OFFSETS.iconConfusion, x: 28 });
    expect(statusIcon(8 | 2, 1)).toEqual({ offset: MARK_OFFSETS.iconConfusion, x: 4 });
    expect(statusIcon(8 | 2, 2)).toEqual({ offset: MARK_OFFSETS.iconImmobile, x: 28 });
    expect(statusIcon(4 | 2, 2)).toEqual({ offset: MARK_OFFSETS.iconSilence, x: 28 });
    expect(poisonTintOn(0x10, 2)).toBe(true);
    expect(poisonTintOn(0x10, 1)).toBe(false);
  });

  it('불은 MARK 0x8bc0 부터 4프레임', () => {
    expect([0, 1, 2, 3, 4].map((k) => mapObjectMarkOffset(0, k))).toEqual([0x8bc0, 0x94c0, 0x9dc0, 0xa6c0, 0x8bc0]);
    expect(mapObjectMarkOffset(9, 0)).toBeNull();
  });

  it('칸 단위 가운데(13×8 칸 뷰) + 맵 끝 묶기', () => {
    expect(scrollToCellCentered(10, 8, 20, 20)).toEqual({ x: 4 * 48, y: 4 * 48 });
    expect(scrollToCellCentered(1, 1, 20, 20)).toEqual({ x: 0, y: 0 });
    expect(scrollToCellCentered(19, 19, 20, 20)).toEqual({ x: (20 - 13) * 48, y: (20 - 8) * 48 }); // 16 px 여백(0x45701f)
  });
});

describe('물리 공격 27단계의 공격자 그림(`0x404849`)', () => {
  it('2단계 첫 장 6틱(휘두름 소리) → 8단계 8틱 → 4틱 → 4장(1·1·1·2틱)', () => {
    expect(strikeFrames('raise', 2, false, 32)).toMatchObject([{ ms: 300, se: 32 }]);
    expect(strikeFrames('hold', 2, false)).toMatchObject([{ ms: 400 }]);
    expect(strikeFrames('swing', 2, false).map((f) => f.ms)).toEqual([200, 50, 50, 50, 100]);
    const first = strikeFrames('raise', 2, false)[0]!.frame;
    expect(strikeFrames('hold', 2, false)[0]!.frame).toBe(first);
    expect(strikeFrames('hold', 2, true)[0]!.frame).toBe(first + 1); // 궁병은 둘째 장
  });

  it('휘두름 소리: 계열 표 SE34·궁병 SE37·그 밖 SE32', () => {
    // 병과 0 군주, 3 보병, 6 궁병, 9 기병, 12 궁기병, 15 포차, 39 서량기병(계열 13)
    expect([0, 3, 6, 9, 12, 15, 39].map(swingSe)).toEqual([34, 34, 37, 32, 37, 32, 32]);
  });
});
