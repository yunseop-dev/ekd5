// 맵 위 큰 글자 연출 계획(순수): 턴 배너·작전개시·승리 조건·작전 종료·장 화면. 근거는 각 파일 머리 주석의 EXE 주소와 영상 시각.
import { describe, expect, it } from 'vitest';
import { chapterLabel, chapterScreenPlan } from '../../src/scene/battleTitleCard.js';
import { BATTLE_START_TEXT, type OverlayStep, bannerFontSize, conditionsPlan, limitBytes, startBannerPlan, turnBannerPlan } from '../../src/scene/turnBanner.js';
import { isFinalReward, rewardText, victoryPlan } from '../../src/scene/victoryScreen.js';

const texts = (steps: OverlayStep[] | null) => (steps ?? []).flatMap((s) => (s.kind === 'text' ? [s.item.text] : []));

describe('turnBannerPlan — `0x44cc86`(D11·D12)', () => {
  it('아군: 진홍 체크(0x2d) + 「아군 차례」 → 「제 1턴」(%2u)', () => {
    const p = turnBannerPlan('player', 0, 20, 640)!;
    expect(p[0]).toEqual({ kind: 'tint', color: 0x2d, sweep: 'ltr' });
    expect(texts(p)).toEqual(['아군 차례', '제 1턴']);
    const sub = p.find((s) => s.kind === 'text' && s.item.text === '제 1턴');
    expect(sub?.kind === 'text' && sub.item.top).toBe(2 * 48 + 16);
  });
  it('두 자리 턴은 공백 없이, 마지막 턴은 「마지막 차례」', () => {
    expect(texts(turnBannerPlan('player', 9, 20, 640))).toEqual(['아군 차례', '제10턴']);
    expect(texts(turnBannerPlan('player', 19, 20, 640))).toEqual(['아군 차례', '마지막 차례']);
  });
  it('적군: 남색 체크(0x3f) + 「적군 차례」 한 줄(턴 번호 없음), 우군은 배너 없음', () => {
    const p = turnBannerPlan('enemy', 3, 20, 640)!;
    expect(p[0]).toEqual({ kind: 'tint', color: 0x3f, sweep: 'rtl' });
    expect(texts(p)).toEqual(['적군 차례']);
    expect(turnBannerPlan('ally', 3, 20, 640)).toBeNull();
  });
  it('글자 높이: 뷰 640 → 48, 720 이상 → 64', () => {
    expect(bannerFontSize(640)).toBe(48);
    expect(bannerFontSize(720)).toBe(64);
  });
});

describe('startBannerPlan — 0x5a 「작전개시」(D10)', () => {
  it('검정 체크 + 「작전개시」 20틱', () => {
    const p = startBannerPlan(640);
    expect(BATTLE_START_TEXT).toBe('작전개시');
    expect(p[0]).toEqual({ kind: 'tint', color: 0x1f, sweep: 'edges' });
    expect(texts(p)).toEqual(['작전개시']);
    expect(p).toContainEqual({ kind: 'wait', ms: 1000 });
    expect(p.at(-1)).toEqual({ kind: 'restore', sweep: 'ttb' }); // `0x44db19`: 위→아래로 걷기
  });
});

describe('conditionsPlan — 승리 조건(`0x44dd7e`, D28)', () => {
  it('「승리조건」 → 공백 2칸 + 본문 → 「제한 턴 수 20」, 왼쪽 위 정렬, 상자 없음', () => {
    const p = conditionsPlan('장보와 장량을 쓰러뜨려라!', 20, 640);
    expect(texts(p)).toEqual(['승리조건', '  장보와 장량을 쓰러뜨려라!', '제한 턴 수 20']);
    const tops = p.flatMap((s) => (s.kind === 'text' ? [s.item.top] : []));
    expect(tops).toEqual([72, 72 + 32 + 16, 72 + 32 + 16 + 32 + 64]);
    expect(p.every((s) => s.kind !== 'text' || s.item.align === 'left')).toBe(true);
  });
  it('덮기·걷기 모두 위→아래, 마지막 줄 뒤 1초 + 최대 2초', () => {
    const p = conditionsPlan('x', 20, 640);
    expect([p[0], p.at(-1)]).toEqual([{ kind: 'tint', color: 0x1f, sweep: 'ttb' }, { kind: 'restore', sweep: 'ttb' }]);
    expect(p.slice(-3, -1)).toEqual([{ kind: 'wait', ms: 1000 }, { kind: 'waitClick', ms: 2000 }]);
  });
  it('본문은 30바이트(CP949)까지만', () => {
    expect(limitBytes('  가나다라마바사아자차카타파하거너더러', 30)).toBe('  가나다라마바사아자차카타파하');
  });
});

describe('victoryPlan — 결과 화면(`0x44d5ff`, D15)', () => {
  it('「작전 종료」 → 금색 「보상금  1000」(%5u), 상자 없음', () => {
    expect(rewardText(1000)).toBe('보상금  1000');
    const p = victoryPlan(1000, [], false, 640);
    expect(texts(p)).toEqual(['작전 종료', '보상금  1000']);
    const gold = p.find((s) => s.kind === 'text' && s.item.text.startsWith('보상금'));
    expect(gold?.kind === 'text' && gold.item.colors).toEqual([0xad, 0x25, 0x43]);
  });
  it('맵을 덮은 직후 BGM 7(내부 9번, `0x44d711`), 보상금·전리품 뒤 최대 3초, 아래→위로 걷기(`0x44dac2`)', () => {
    for (const p of [victoryPlan(1000, ['콩'], false, 640), victoryPlan(0, [], true, 640)]) {
      expect(p.slice(0, 2)).toEqual([{ kind: 'tint', color: 0x1f, sweep: 'edges' }, { kind: 'bgm', track: 7 }]);
      expect(p.at(-1)).toEqual({ kind: 'restore', sweep: 'btt' });
      expect(p.flatMap((s) => (s.kind === 'waitClick' ? [s.ms] : [])).every((ms) => ms === 3000)).toBe(true);
    }
  });
  it('마지막 전투(tag38)는 「전작전 종료」 + Congratulations!', () => {
    expect(texts(victoryPlan(0, [], true, 640))).toEqual(['전작전 종료', 'Congratulations!']);
    expect(isFinalReward(0xffff)).toBe(false);
    expect(isFinalReward(0)).toBe(false);
    expect(isFinalReward(1)).toBe(true);
  });
});

describe('장 화면 — `0x40bd20`(D39)', () => {
  it('「제1장」 → 「패왕 탄생」 두 장면, 같은 글자 크기', () => {
    const p = chapterScreenPlan(1, '패왕 탄생');
    expect(p.map((s) => (s.text.kind === 'text' ? s.text.item.text : ''))).toEqual(['제1장', '패왕 탄생']);
    expect(p.map((s) => (s.text.kind === 'text' ? s.text.item.size : 0))).toEqual([64, 64]);
    expect(p.map((s) => s.clickMs)).toEqual([2000, 4000]); // `0x42ec06(0x14)`·`(0x28)`, 못 넘기는 시간은 없다
  });
  it('장 이름 표: 서장/제1장/제2장/제3장/종장', () => {
    expect([0, 1, 2, 3, 4].map(chapterLabel)).toEqual(['서장', '제1장', '제2장', '제3장', '종장']);
  });
});
