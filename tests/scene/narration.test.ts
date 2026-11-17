// NARRATION(0x2c) 띠 줄 계산 + 어둡게 단계(darken) 순수 로직 단위 테스트.
// 원본 0x43498f Narration_Print / 어둡게 0x432a30(ekd5-scene-notes.md 3.3.1).
import { describe, expect, it } from 'vitest';
import {
  NARRATION_DARKEN_STEPS,
  NARRATION_DARKEN_STEP_MS,
  applyNarration,
  narrationDarkenAlphas,
  narrationVisibleText,
} from '../../src/scene/narration.js';

describe('narrationDarkenAlphas (0x432a30, 5단계 × 2틱=100ms)', () => {
  it('기본 5단계, 1/5씩 선형으로 올라가 마지막은 1(완전히 어두워짐)', () => {
    expect(narrationDarkenAlphas()).toEqual([0.2, 0.4, 0.6, 0.8, 1]);
  });

  it('NARRATION_DARKEN_STEPS 상수와 길이가 같다', () => {
    expect(narrationDarkenAlphas()).toHaveLength(NARRATION_DARKEN_STEPS);
  });

  it('단계 수를 바꿔도 마지막 값은 항상 1', () => {
    expect(narrationDarkenAlphas(3)).toEqual([1 / 3, 2 / 3, 1]);
    expect(narrationDarkenAlphas(1)).toEqual([1]);
  });

  it('0단계는 빈 배열', () => {
    expect(narrationDarkenAlphas(0)).toEqual([]);
  });

  it('단계 간격은 100ms — 5단계 전체 연출 시간은 500ms', () => {
    expect(NARRATION_DARKEN_STEP_MS).toBe(100);
    expect(NARRATION_DARKEN_STEPS * NARRATION_DARKEN_STEP_MS).toBe(500);
  });
});

describe('narrationVisibleText/applyNarration (기존 줄 계산, 회귀 확인용)', () => {
  it('첫 호출(이어쓰기=false)은 첫 줄부터 시작', () => {
    const lines = applyNarration([''], '지금부터', false, false);
    expect(narrationVisibleText(lines)).toBe('지금부터');
  });

  it('이어쓰기+줄바꿈 없음은 같은 줄에 이어 붙는다', () => {
    let lines = applyNarration([''], '지금부터', false, false);
    lines = applyNarration(lines, ' 약 1800년 전', true, false);
    expect(narrationVisibleText(lines)).toBe('지금부터 약 1800년 전');
  });

  it('줄바꿈=true면 새 줄에서 시작한다', () => {
    let lines = applyNarration([''], '첫줄', false, false);
    lines = applyNarration(lines, '둘째줄', true, true);
    expect(narrationVisibleText(lines)).toBe('첫줄\n둘째줄');
  });
});
