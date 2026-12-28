// NARRATION(0x2c) 띠 줄 계산 + 어둡게 단계(darken) 순수 로직 단위 테스트.
// 원본 0x43498f Narration_Print / 어둡게 0x432a30(ekd5-scene-notes.md 3.3.1).
import { describe, expect, it } from 'vitest';
import {
  NARRATION_DIM_LEVELS,
  NARRATION_DARKEN_STEP_MS,
  applyNarration,
  narrationVisibleText,
} from '../../src/scene/narration.js';

describe('띠 어둡게(`0x4349da` → `0x432a30(0~4)`, 5단계 × 2틱 = 100ms)', () => {
  it('첫 단계는 그대로, 마지막은 4비트 성분 −4', () => {
    expect(NARRATION_DIM_LEVELS).toEqual([0, 1, 2, 3, 4]);
  });

  it('단계 간격은 100ms — 5단계 전체 연출 시간은 500ms', () => {
    expect(NARRATION_DARKEN_STEP_MS).toBe(100);
    expect(NARRATION_DIM_LEVELS.length * NARRATION_DARKEN_STEP_MS).toBe(500);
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
