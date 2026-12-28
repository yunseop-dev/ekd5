// 대사창·말풍선·선택지 배치와 이름 표시 규칙(순수). 근거: dialogLayout.ts / displayName.ts 주석의 EXE 주소, 영상 frame.
import { describe, expect, it } from 'vitest';
import { MARK_WINDOW, battleBalloonLayout, centerDialogPos, choiceLineText, choiceWindowPos, dialogInnerLayout, talkIconPlacement, windowEdgeColors } from '../../src/scene/dialogLayout.js';
import { displayName } from '../../src/scene/displayName.js';

describe('displayName — `0x407b47` 숫자 지우기(D08)', () => {
  it('끝 숫자를 지운다', () => {
    expect(displayName('보병1')).toBe('보병');
    expect(displayName('황건적1')).toBe('황건적');
    expect(displayName('병사01')).toBe('병사');
    expect(displayName('황건적11')).toBe('황건적');
    expect(displayName('궁병2')).toBe('궁병');
  });
  it('숫자가 없는 이름은 그대로', () => {
    expect(displayName('조조')).toBe('조조');
    expect(displayName('허자장')).toBe('허자장');
  });
});

describe('battleBalloonLayout — 전투 말풍선(`0x42efde`, D02)', () => {
  // 맵 뷰 624×384 → 13열 8행(가운데 6, 4).
  const W = 624;
  const H = 384;

  it('영상 165 s: 황건적(뷰 칸 6,4)은 아래쪽 절반 → 창이 유닛 위, 꼬리가 아래를 가리킨다', () => {
    // 원작 화면(뷰 원점 0,56 더함): 창 (96, 136)–(544, 232), 꼬리 (304, 232).
    const l = battleBalloonLayout({ x: 6, y: 4 }, W, H);
    expect(l).toEqual({ x: 96, y: 80, tail: { x: 304, y: 176, kind: 2 } });
  });

  it('위쪽 절반이면 창이 유닛 아래, 꼬리가 위를 가리킨다(뒤집은 꼬리)', () => {
    const l = battleBalloonLayout({ x: 6, y: 1 }, W, H);
    expect(l.y).toBe(2 * 48 + 16);
    expect(l.tail).toEqual({ x: 6 * 48 + 16, y: 2 * 48, kind: 0 });
  });

  it('왼쪽 끝 두 칸이면 창이 유닛 오른쪽, 꼬리가 왼쪽을 가리킨다', () => {
    const l = battleBalloonLayout({ x: 1, y: 2 }, W, H);
    expect(l).toEqual({ x: 2 * 48 + 16, y: 2 * 48 + 8, tail: { x: 2 * 48, y: 2 * 48 + 16, kind: 3 } });
  });

  it('오른쪽 끝 두 칸이면 창이 유닛 왼쪽(폭 448 + 16), 꼬리가 오른쪽을 가리킨다', () => {
    const l = battleBalloonLayout({ x: 12, y: 6 }, W, H);
    expect(l).toEqual({ x: 12 * 48 - 0x1d0, y: 7 * 48 - 0x68, tail: { x: 12 * 48 - 16, y: 6 * 48 + 16, kind: 1 } });
  });

  it('가로 위치: 왼쪽 가까우면 (ux−1)·48+8, 오른쪽 가까우면 뷰 끝에 붙인다', () => {
    expect(battleBalloonLayout({ x: 3, y: 5 }, W, H).x).toBe(2 * 48 + 8);
    expect(battleBalloonLayout({ x: 9, y: 5 }, W, H).x).toBe(12 * 48 - 0x1c8);
  });

  it('창은 뷰 안에 들어간다(13×8 칸 전부)', () => {
    for (let x = 0; x < 13; x++) {
      for (let y = 0; y < 8; y++) {
        const l = battleBalloonLayout({ x, y }, W, H);
        expect(l.x).toBeGreaterThanOrEqual(0);
        expect(l.x + 448).toBeLessThanOrEqual(W);
        expect(l.y).toBeGreaterThanOrEqual(0);
        expect(l.y + 96).toBeLessThanOrEqual(H);
      }
    }
  });

  it('화자가 맵 위에 없으면 꼬리 없이 가운데 근처', () => {
    expect(battleBalloonLayout(null, W, H)).toEqual({ x: 6 * 48 - 224, y: 4 * 48 - 48, tail: null });
  });
});

describe('centerDialogPos — 화자 없는 가운데 창(`0x42fc15`)', () => {
  it('마을(뷰 640×440): (152, 159) — x 는 뷰 폭/2 − 168(창 폭 절반 176 이 아니다)', () => {
    expect(centerDialogPos(640, 440)).toEqual({ x: 152, y: 159 });
  });
  it('전투(뷰 624×384): (144, 131)', () => {
    expect(centerDialogPos(624, 384)).toEqual({ x: 144, y: 131 });
  });
});

describe('choiceWindowPos — 선택지 창(`0x4303a3`, D06)', () => {
  it('마을(뷰 640×440): (104, 172) — 영상 95 s·1711 s 와 같은 자리', () => {
    expect(choiceWindowPos(640, 440)).toEqual({ x: 104, y: 172 });
  });
  it('전투(뷰 624×384): (96, 144) — 양평관 영상 438 s 실측', () => {
    expect(choiceWindowPos(624, 384)).toEqual({ x: 96, y: 144 });
  });
  it('번호와 글 사이에 빈칸이 없다', () => {
    expect(choiceLineText(0, '전부대로 돌입한다.')).toBe('1.전부대로 돌입한다.');
  });
});

describe('대사창 안 배치(`0x42fdb4`~)·창 테두리 색·「....」 아이콘(D01·D03)', () => {
  it('얼굴 왼쪽(1)/오른쪽(0)', () => {
    const l = dialogInnerLayout(1);
    expect(l.face).toEqual({ x: 8, y: 8 });
    expect(l.panel).toEqual({ x: 112, y: 26, w: 304, h: 64 });
    expect(l.innerTail).toEqual({ x: 80, y: 60, left: true });
    const r = dialogInnerLayout(0);
    expect(r.face).toEqual({ x: 376, y: 8 });
    expect(r.cornerRight).toEqual({ x: 336, y: 26 });
    expect(r.innerTail).toEqual({ x: 352, y: 60, left: false });
  });
  it('양피지 창은 그림자 0x83/0x85/0x87, 회색 창은 0x18/0x1a/0x1c', () => {
    expect(windowEdgeColors(0)).toEqual({ shadow: [0x83, 0x85, 0x87], light: 0x80 });
    expect(windowEdgeColors(1)).toEqual({ shadow: [0x18, 0x1a, 0x1c], light: 0x13 });
  });
  it('「....」: 방향 3 이면 왼쪽(x−16, 꼬리 오른쪽), 방향 1 이면 오른쪽(x+40, 꼬리 왼쪽)', () => {
    expect(talkIconPlacement(100, 50, 3)).toEqual({ x: 84, y: 34, mark: MARK_WINDOW.talkIconTailRight });
    expect(talkIconPlacement(100, 50, 1)).toEqual({ x: 140, y: 34, mark: MARK_WINDOW.talkIconTailLeft });
  });
});
