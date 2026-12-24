import { describe, expect, it } from 'vitest';
import { itemGetCaption, levelUpCaption, objectParticle, subjectParticle, topicParticle } from '../../src/vm/josa.js';

describe('조사 고르기(`0x40e9c8`, `0x4105c9`)', () => {
  it('받침에 따라 은/는·을/를·이/가', () => {
    expect([topicParticle('조홍'), topicParticle('하후연'), topicParticle('관우')]).toEqual(['은', '은', '는']);
    expect([objectParticle('고정도'), objectParticle('의천검')]).toEqual(['를', '을']);
    expect([subjectParticle('장비'), subjectParticle('조인')]).toEqual(['가', '이']);
  });
  it('숫자는 끝자리 2·4·5·9 면 받침 없음', () => {
    expect(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'].map(subjectParticle)).toEqual(['이', '가', '이', '가', '가', '이', '이', '이', '가', '이']);
  });
  it('문구', () => {
    expect(levelUpCaption('조홍', 4)).toBe('조홍은 레벨 4가 되었다!');
    expect(levelUpCaption('하후연', 5)).toBe('하후연은 레벨 5가 되었다!');
    expect(itemGetCaption('고정도')).toBe('고정도를 손에 넣었습니다!');
  });
});
