// 정보 > 승리 조건 상자의 글(`0x44be6c`).
import { describe, expect, it } from 'vitest';
import { conditionsMenuText } from '../../src/scene/conditionsText.js';

describe('conditionsMenuText', () => {
  it('0x19 가 보관한 글을 그대로 보인다', () => {
    expect(conditionsMenuText('승리조건\n   1. 장노를 포박한다.')).toBe('승리조건\n   1. 장노를 포박한다.');
  });
  it('비었거나 250바이트(한글 2바이트) 이상이면 표시할 수 없다고 한다', () => {
    expect(conditionsMenuText('')).toBe('현재는 표시할 수 없습니다.');
    expect(conditionsMenuText('가'.repeat(124))).toBe('가'.repeat(124));
    expect(conditionsMenuText('가'.repeat(125))).toBe('현재는 표시할 수 없습니다.');
  });
});
