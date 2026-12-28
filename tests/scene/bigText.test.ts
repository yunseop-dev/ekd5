// 큰 글자(굴림체 Bold `0x420f64`) — play-bugs44. 전투를 거친 뒤 엔딩에서 스태프 이름이 10px 로 나오던 결함의 회귀 시험.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { TextStyle, fontStringFromTextStyle } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import { BIG_FONT, bigTextCells, bigTextFont, bigTextWidth } from '../../src/scene/bigText.js';

describe('큰 글자 글꼴', () => {
  it('Pixi 글자에 먼저 쓴 뒤에도 캔버스 글꼴 문자열이 그대로다', () => {
    const before = bigTextFont(64);
    fontStringFromTextStyle(new TextStyle({ fontFamily: BIG_FONT, fontSize: 48 }));
    expect(bigTextFont(64)).toBe(before);
    expect(before).toMatch(/^64px GulimChe, /);
    expect(before).not.toContain('""');
  });

  it('배열로 두면 Pixi 가 칸을 바꿔 놓는다(문자열이어야 하는 까닭)', () => {
    const list = ['GulimChe', 'sans-serif'];
    fontStringFromTextStyle(new TextStyle({ fontFamily: list, fontSize: 48 }));
    expect(list[0]).toBe('"GulimChe"');
  });

  it('캔버스 `ctx.font` 에 글꼴 목록 상수를 끼워 넣는 곳은 bigText.ts 한 곳뿐이다', () => {
    const root = join(__dirname, '../../src');
    const hits = (readdirSync(root, { recursive: true }) as string[])
      .filter((f) => f.endsWith('.ts'))
      .filter((f) => /\.font\s*=\s*(`[^`]*\$\{|[^'"`\s])/.test(readFileSync(join(root, f), 'utf8')));
    expect(hits).toEqual(['scene/bigText.ts']);
  });
});

describe('큰 글자 칸 폭: 반각 h/2 + 1, 전각 h + 1', () => {
  it('영상 실측(PCkON4qZ3Mo 447 s)과 결과 화면 글자 폭', () => {
    expect(bigTextCells('A', 32)[0]!.w).toBe(17);
    expect(bigTextCells('A', 64)[0]!.w).toBe(33);
    expect(bigTextCells('曹', 64)[0]!.w).toBe(65);
    expect(bigTextWidth('Congratulations!', 48)).toBe(400);
    expect(bigTextWidth('전작전 종료', 48)).toBe(5 * 49 + 25);
  });
});
