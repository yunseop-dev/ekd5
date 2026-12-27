import { describe, expect, it } from 'vitest';
import { BattleClock } from '../../src/scene/battleClock.js';
import { CELL_PX, scrollStepToward, scrollToInclude, walkFollowScroll } from '../../src/scene/battleView.js';

const at = (x: number, y: number) => ({ x: x * CELL_PX, y: y * CELL_PX });

describe('전투 틱(`0x406ab0` 을 부르는 곳에서만 오른다)', () => {
  it('입력 루프에서 400 ms 마다 하나, 8 에서 돈다', () => {
    const c = new BattleClock();
    c.poll(1000, false);
    expect(c.tick).toBe(1);
    c.poll(1399, false);
    expect(c.tick).toBe(1);
    c.poll(1400, false);
    expect(c.tick).toBe(2);
    c.advance(6);
    expect(c.tick).toBe(0);
  });
  it('가장자리를 미는 동안은 멈추고, 멈춘 뒤 100 ms 에 오른다', () => {
    const c = new BattleClock();
    c.poll(1000, false);
    for (let t = 1016; t <= 3000; t += 16) c.poll(t, true);
    expect(c.tick).toBe(1);
    c.poll(3050, false);
    expect(c.tick).toBe(1);
    c.poll(3100, false);
    expect(c.tick).toBe(2);
  });
  it('책략 결과 적용: 틱 & 3 이 0·1 일 때만 둘 올린다', () => {
    const c = new BattleClock();
    c.advanceForResult();
    expect(c.tick).toBe(2);
    c.advanceForResult();
    expect(c.tick).toBe(2);
    c.reset();
    expect(c.tick).toBe(0);
  });
});

describe('화면 옮기기', () => {
  it('걸음마다 min(4, 남은 칸/4 + 1)칸(`0x456ccf`)', () => {
    const xs: number[] = [];
    let p = at(0, 3);
    const to = at(14, 0);
    while (p.x !== to.x || p.y !== to.y) {
      p = scrollStepToward(p, to);
      xs.push(p.x / CELL_PX);
    }
    // 14 → 4, 10 → 3, 7 → 2, 5 → 2, 3·2·1 → 1
    expect(xs).toEqual([4, 7, 9, 11, 12, 13, 14]);
  });
  it('칸에 맞지 않는 옛 저장의 스크롤에서도 끝난다', () => {
    let p = { x: 280, y: 304 };
    for (let i = 0; i < 20; i++) p = scrollStepToward(p, at(9, 2));
    expect(p).toEqual(at(9, 2));
  });
  it('안 보이는 칸은 보일 만큼만 옮긴다(`0x456ef0(…, 0)`)', () => {
    expect(scrollToInclude({ x: 5, y: 5 }, at(3, 2))).toEqual(at(3, 2));
    expect(scrollToInclude({ x: 1, y: 11 }, at(3, 2))).toEqual(at(1, 4));
    expect(scrollToInclude({ x: 16, y: 9 }, at(3, 2))).toEqual(at(4, 2));
  });
  it('걷는 유닛이 가장자리 칸으로 가면 그쪽으로 한 칸 민다(`0x444170`)', () => {
    expect(walkFollowScroll(0, { x: 5, y: 3 }, at(2, 2), 30, 30)).toEqual(at(2, 1));
    expect(walkFollowScroll(0, { x: 5, y: 4 }, at(2, 2), 30, 30)).toEqual(at(2, 2));
    expect(walkFollowScroll(2, { x: 5, y: 9 }, at(2, 2), 30, 30)).toEqual(at(2, 3));
    expect(walkFollowScroll(1, { x: 14, y: 4 }, at(2, 2), 30, 30)).toEqual(at(3, 2));
    expect(walkFollowScroll(3, { x: 3, y: 4 }, at(2, 2), 30, 30)).toEqual(at(1, 2));
    // 맵 끝에서는 밀지 않는다
    expect(walkFollowScroll(3, { x: 1, y: 4 }, at(0, 2), 30, 30)).toEqual(at(0, 2));
    expect(walkFollowScroll(1, { x: 14, y: 4 }, at(2, 2), 15, 30)).toEqual(at(2, 2));
  });
});
