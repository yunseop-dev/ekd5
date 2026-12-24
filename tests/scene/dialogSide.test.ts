// 대사창 좌우·위아래(영상 s01-original.mp4 대조). 좌우 = `0x42fb01`(마을)·`0x42f478`(말풍선), 위아래 = 화면 y > 200.
import { describe, expect, it } from 'vitest';
import { SpeakerSide, stripBannerLayout, townDialogWindowY } from '../../src/scene/dialogLayout.js';
import { gridToBg } from '../../src/data/town.js';

const 조조 = 0;
const 유비 = 32;
const 원소 = 101;
const 여포 = 119;
const 동탁 = 127;
const 이유 = 132;
const 원술 = 136;
const 병사 = 181;
const L = 1;
const R = 0;

describe('SpeakerSide — 좌우 전역은 초기화 없이 이어진다', () => {
  it('R_02 장면 1·2: 첫 화자 동탁과 장면 2 첫 화자 원소는 오른쪽, 조조는 늘 왼쪽', () => {
    const s = new SpeakerSide();
    const scene1 = [동탁, 병사, 동탁, 이유, 동탁, 동탁, 여포, 동탁, 여포, 여포, 동탁, 동탁, 이유];
    expect(scene1.map((id) => s.next(id))).toEqual([R, L, R, L, R, R, L, R, L, L, R, R, L]);
    const scene2 = [원소, 원술, 조조, 원술, 조조, 원소, 원술, 유비];
    expect(scene2.map((id) => s.next(id))).toEqual([R, L, L, R, L, R, L, R]);
  });

  it('S_02 말풍선: S_01 에서 넘어온 값(왼쪽을 마지막으로 쓰지 않은 상태)이면 여포 왼쪽·번주 오른쪽 …', () => {
    const s = new SpeakerSide();
    s.next(1); // 앞 전투의 마지막 말풍선이 오른쪽(0)인 상태
    const 번주 = 200;
    const 장제 = 201;
    expect([여포, 번주, 동탁, 이유, 장제, 유비].map((id) => s.next(id))).toEqual([L, R, L, R, L, R]);
  });

  it('첫 화자가 조조면 왼쪽, 화자 없는 창(null)은 처음엔 뒤집지 않고 뒤에는 한 번 뒤집는다', () => {
    expect(new SpeakerSide().next(조조)).toBe(L);
    const s = new SpeakerSide();
    s.next(null);
    expect(s.next(동탁)).toBe(R);
    s.next(null);
    expect(s.next(동탁)).toBe(R); // 동탁(R) → 가운데 창(L) → 동탁(R)
  });
});

describe('townDialogWindowY — 영상의 9가지 사례(R_02, 배경 좌표 + 띠 40px)', () => {
  const y = (gx: number, gy: number): number => townDialogWindowY(gridToBg(gx, gy)[1] - 64, false);
  it.each([
    ['병사', 50, 55, 56],
    ['손견 「……조조님.」', 54, 60, 56],
    ['손견 「원술!!」', 50, 60, 56],
    ['하후연', 60, 52, 56],
    ['조홍', 60, 46, 56],
    ['이전', 60, 40, 328],
    ['하후돈', 39, 52, 328],
    ['조인', 39, 46, 328],
    ['악진', 39, 40, 328],
  ])('%s (%i, %i) → %i', (_name, gx, gy, win) => {
    expect(y(gx, gy)).toBe(win);
  });
  it('버튼판이 떠 있으면 아래 창은 278', () => {
    expect(townDialogWindowY(144, true)).toBe(278);
  });
});

describe('stripBannerLayout — `0x431a4d`', () => {
  it('영상 1126 s 레벨업(224px, 전투) · 1236 s 아이템 획득(256px)', () => {
    expect(stripBannerLayout('조홍은 레벨 4가 되었다!', true)).toEqual({ x: 208, y: 144, w: 224, h: 48, textX: 16, textY: 16 });
    expect(stripBannerLayout('고정도를 손에 넣었습니다!', true)).toEqual({ x: 192, y: 144, w: 256, h: 48, textX: 24, textY: 16 });
    expect(stripBannerLayout('고정도를 손에 넣었습니다!', false).y).toBe(160);
  });
});
