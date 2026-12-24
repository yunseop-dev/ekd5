// Track A 1번: 이름 말풍선(NameTip)이 대사창/모달 중에도 남아있던 문제의 핵심 로직.
// PixiRenderer는 pixi.js Application(캔버스)이 필요해 node 환경(vitest.config.ts)에서 그대로
// 인스턴스화하기 어렵다 — 그래서 hitTestActorAtStage가 쓰는 순수 판정 함수만 떼어 단위 테스트한다
// ("Tooltip hide logic should get a unit test if feasible via the SceneRenderer interface" 중
//  "if feasible"에 해당하는 선택: SceneRenderer 전체를 구동하는 대신 핵심 결정 로직을 테스트한다).
import { describe, expect, it } from 'vitest';
import { nameTipPosition, shouldShowHoverTip } from '../../src/scene/hoverTip.js';

describe('shouldShowHoverTip', () => {
  it('명령 버튼판이 떠 있고 모달이 없고 인물 위면 보여준다', () => {
    expect(shouldShowHoverTip({ townPanelVisible: true, modalOpen: false, hoveredPersonId: 5 })).toBe(true);
  });

  it('명령 버튼판이 없으면(0x42c484 히트 테스트 자체를 안 함) 숨긴다', () => {
    expect(shouldShowHoverTip({ townPanelVisible: false, modalOpen: false, hoveredPersonId: 5 })).toBe(false);
  });

  it('인물 위가 아니면 숨긴다', () => {
    expect(shouldShowHoverTip({ townPanelVisible: true, modalOpen: false, hoveredPersonId: null })).toBe(false);
  });

  it('모달이 열려 있으면(대사창/선택지/출진 선택/장 전환/엔딩) 인물 위여도 숨긴다', () => {
    expect(shouldShowHoverTip({ townPanelVisible: true, modalOpen: true, hoveredPersonId: 5 })).toBe(false);
  });

  it('모달이면서 버튼판도 없으면 당연히 숨긴다', () => {
    expect(shouldShowHoverTip({ townPanelVisible: false, modalOpen: true, hoveredPersonId: 5 })).toBe(false);
  });
});

describe('nameTipPosition(NameTip 0x4628f6) — #23 이름 위치', () => {
  // 원작: 기준점 (isoX, isoY) + (32, −32). 스프라이트 왼쪽 위 = (isoX, isoY − 24) 이므로 이름 창은 머리 바로 위 약간 오른쪽이다.
  it('보통: 스프라이트 왼쪽 + 32, 위 끝 − 8', () => {
    expect(nameTipPosition({ spriteLeft: 200, spriteTop: 150, width: 40, screenW: 640 })).toEqual({ x: 232, y: 142 });
  });
  it('예전 구현(+72, −32)처럼 멀리 떨어지지 않는다', () => {
    const p = nameTipPosition({ spriteLeft: 200, spriteTop: 150, width: 40, screenW: 640 });
    expect(p.x - 200).toBeLessThan(48); // 스프라이트 폭 안쪽에서 시작
    expect(150 - p.y).toBeLessThanOrEqual(8);
  });
  it('오른쪽 끝(isoX ≥ 화면폭 − 폭 − 32)이면 스프라이트 왼쪽에 붙인다(x = 왼쪽 − 폭 − 8)', () => {
    expect(nameTipPosition({ spriteLeft: 580, spriteTop: 150, width: 40, screenW: 640 })).toEqual({ x: 532, y: 142 });
  });
  it('위쪽 막대(40) 위로는 올라가지 않는다', () => {
    expect(nameTipPosition({ spriteLeft: 100, spriteTop: 30, width: 40, screenW: 640 }).y).toBe(40);
  });
});

describe('NAME_TIP_STYLE (B04)', () => {
  it('흰 바탕 + 파란 테두리 + 검은 글자(원작 영상 1508 s)', async () => {
    const { NAME_TIP_STYLE } = await import('../../src/scene/hoverTip.js');
    expect(NAME_TIP_STYLE.bg).toBe(0xffffff);
    expect(NAME_TIP_STYLE.text).toBe(0x000000);
    const b = NAME_TIP_STYLE.border;
    expect(b & 0xff).toBeGreaterThan((b >> 16) & 0xff); // 파랑이 빨강보다 진하다
    expect(NAME_TIP_STYLE.borderWidth).toBeGreaterThan(0);
  });
});
