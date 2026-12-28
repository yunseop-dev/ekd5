// 엔딩 스태프롤 계획(scene/endingPlan.ts) — 자리·순서·시간은 EKD5.EXE `0x433840` 이하의 값이다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseImsg } from '../../src/data/imsg.js';
import { outlineBits } from '../../src/scene/bitmapFont.js';
import {
  ENDING_BGM,
  ENDING_WAIT,
  type EndingPerson,
  FACE_SLIDE_X,
  STAFF_IMSG,
  STAFF_PAGES,
  endingPersonCard,
  endingPersonOrder,
  layoutStaffPage,
  staffPages,
} from '../../src/scene/endingPlan.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const imsgOf = (...lines: string[]): string[] => [...new Array<string>(STAFF_IMSG).fill(''), ...lines];

describe('스태프 명단 쪽 나누기(`0x433a56`)', () => {
  it('`;` 마다 한 쪽, `//` 줄은 건너뛴다', () => {
    expect(staffPages(imsgOf('//주석', '%직책', '이름', ';', '//', '%둘', ';', '남은 줄'))).toEqual([['%직책', '이름'], ['%둘']]);
  });

  it('직책 하나·이름 하나: 높이 32+16+64 를 그림 가운데(y 240)에 맞춘다', () => {
    const t = layoutStaffPage(['%직책', '이름']);
    expect(t.map(({ text, x, y, h }) => [text, x, y, h])).toEqual([['직책', 0xd0, 184, 32], ['이름', 0xf0, 232, 64]]);
  });

  it('둘째 직책 앞은 32 띄우고, `% ` 로 이어지는 직책 줄은 띄우지 않는다', () => {
    expect(layoutStaffPage(['%가', '나', '%다', '라']).map((t) => t.y)).toEqual([240 - 128, 160, 256, 304]);
    expect(layoutStaffPage(['%가', '% 나']).map((t) => t.y)).toEqual([208, 240]);
  });

  it.skipIf(!hasDataDir)('원본 IMSG 는 26쪽이고 모든 글자가 그림(y 40~440) 안에 든다', () => {
    const pages = staffPages(parseImsg(new Uint8Array(readFileSync(`${DATA_DIR}/IMSG.E5`))));
    expect(pages).toHaveLength(STAFF_PAGES);
    for (const p of pages) {
      expect(p.length).toBeGreaterThan(0);
      const t = layoutStaffPage(p);
      expect(t[0]!.y).toBeGreaterThanOrEqual(40);
      expect(t.at(-1)!.y + t.at(-1)!.h).toBeLessThanOrEqual(440);
    }
  });
});

describe('장수 전적', () => {
  const base: EndingPerson = { id: 5, name: '가나', joined: true, sorties: 7, retreats: 0, level: 42, className: '군웅' };

  it('장수 1~25 를 출진수 많은 순(같으면 번호 순), 마지막은 조조', () => {
    const n: Record<number, number> = { 0: 99, 7: 30, 3: 12, 9: 12 };
    const order = endingPersonOrder((id) => n[id] ?? 0);
    expect(order).toHaveLength(26);
    expect(order.slice(0, 5)).toEqual([7, 3, 9, 1, 2]);
    expect(order[25]).toBe(0);
  });

  it('동료: 컬러 얼굴과 출진·퇴각·레벨·병과', () => {
    const c = endingPersonCard(base);
    expect(c.look).toBe('normal');
    expect(c.name).toMatchObject({ x: 32, y: 176 }); // 4칸짜리 이름 → (8-4)/2+2 = 4칸
    expect(c.records.map((t) => t.text)).toEqual(['- 최종 전적 -', '출진수  7  퇴각수  0', '- 최종 Lv -', 'Lv 42', '- 최종 부대 속성 -', '군웅']);
    expect(c.records.map((t) => t.y)).toEqual([216, 248, 288, 320, 360, 392]);
    expect(c.records.filter((t) => t.outline)).toHaveLength(3);
  });

  it('동료가 아니면 회색, 3번 장수만 정체를 숨긴다', () => {
    expect(endingPersonCard({ ...base, joined: false }).look).toBe('grey');
    const c = endingPersonCard({ ...base, id: 3, joined: false });
    expect(c.look).toBe('secret');
    expect([c.name.text, c.records[1]!.text, c.records[3]!.text, c.records[5]!.text]).toEqual(['????', '출진수 --  퇴각수 --', 'Lv --', '????']);
    expect(endingPersonCard({ ...base, id: 3 }).look).toBe('normal');
  });
});

describe('시간', () => {
  it('원작 틱 수(1틱 50 ms)', () => {
    expect(ENDING_BGM).toBe(14);
    expect(ENDING_WAIT).toMatchObject({ title: 1000, staff: 6000, beforePage: 500, afterName: 1000, record: 4000, producer: 7000, closing: 5000, closingClick: 20000 });
    expect([FACE_SLIDE_X[0], FACE_SLIDE_X.at(-1), FACE_SLIDE_X.length]).toEqual([-72, 16, 12]);
  });
});

describe('테두리 글자(`0x411920`)', () => {
  it('한 점이 3×3 으로 부푼다', () => {
    const bits = Array.from({ length: 14 }, (_, r) => Array.from({ length: 16 }, (_, c) => r === 5 && c === 4));
    const on = outlineBits({ bits, cellW: 2, yOffset: 0 }).flatMap((row, r) => row.flatMap((v, c) => (v ? [[r, c]] : [])));
    expect(on).toEqual([4, 5, 6].flatMap((r) => [3, 4, 5].map((c) => [r, c])));
  });
});
