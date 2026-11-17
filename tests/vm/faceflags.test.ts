// op 0x20 FACE_VARIANT_FLAGS(0x4193de) 비트 연산: 상위 비트는 유지, 하위 4비트만 arg로 교체.
// arg==0xFF -> 0x10 비트를 끈다(제갈양 사악한 얼굴 해제). ekd5-rea-hashed-bubble 계획 2절.
import { describe, expect, it } from 'vitest';
import { GameState } from '../../src/vm/state.js';

describe('GameState.applyFaceVariantFlags(op 0x20)', () => {
  it('처음 설정: 하위 4비트를 그대로 받는다', () => {
    const state = new GameState();
    state.applyFaceVariantFlags(3);
    expect(state.faceFlags).toBe(0x03);
  });

  it('상위 비트(지속 플래그)는 다음 호출에서도 유지된다', () => {
    const state = new GameState();
    state.applyFaceVariantFlags(0x80); // 하후돈 0x80 켜짐(R_14)
    expect(state.faceFlags).toBe(0x80);
    state.applyFaceVariantFlags(3); // 조조 표정 3(하하하!) — 0x80은 유지, 하위 4비트만 3으로
    expect(state.faceFlags).toBe(0x83);
    state.applyFaceVariantFlags(0); // 대사 직후 표정 끄기 — 0x80은 유지
    expect(state.faceFlags).toBe(0x80);
  });

  it('값 4(하후돈 붕대, R_26)도 하위 4비트로 들어가고 상위 비트는 유지된다', () => {
    const state = new GameState();
    state.applyFaceVariantFlags(0x80);
    state.applyFaceVariantFlags(4);
    expect(state.faceFlags).toBe(0x84);
  });

  it('arg==0xFF: (faceFlags & 0xF0) & 0xEF — 0x10 비트를 끄고 나머지 상위 비트·하위 4비트는 지운다', () => {
    const state = new GameState();
    state.applyFaceVariantFlags(0x10); // 제갈양 사악한 얼굴 켜짐
    expect(state.faceFlags).toBe(0x10);
    state.applyFaceVariantFlags(0xff);
    expect(state.faceFlags).toBe(0x00);
  });

  it('arg==0xFF이어도 0x10 외의 상위 비트(예: 0x80)는 유지된다', () => {
    const state = new GameState();
    state.applyFaceVariantFlags(0x90); // 0x80(하후돈) + 0x10(제갈양) 동시에 켜진 상태를 가정
    state.applyFaceVariantFlags(0xff);
    expect(state.faceFlags).toBe(0x80);
  });

  it('조비 0x20, 조창 0x40도 상위 비트로 누적된다', () => {
    const state = new GameState();
    state.applyFaceVariantFlags(0x20);
    state.applyFaceVariantFlags(0x40);
    // 0x4193de: v = cur & 0xF0 (0x20 유지) | 0x40 -> 0x60
    expect(state.faceFlags).toBe(0x60);
  });
});
