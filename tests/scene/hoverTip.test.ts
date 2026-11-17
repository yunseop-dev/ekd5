// Track A 1번: 이름 말풍선(NameTip)이 대사창/모달 중에도 남아있던 문제의 핵심 로직.
// PixiRenderer는 pixi.js Application(캔버스)이 필요해 node 환경(vitest.config.ts)에서 그대로
// 인스턴스화하기 어렵다 — 그래서 hitTestActorAtStage가 쓰는 순수 판정 함수만 떼어 단위 테스트한다
// ("Tooltip hide logic should get a unit test if feasible via the SceneRenderer interface" 중
//  "if feasible"에 해당하는 선택: SceneRenderer 전체를 구동하는 대신 핵심 결정 로직을 테스트한다).
import { describe, expect, it } from 'vitest';
import { shouldShowHoverTip } from '../../src/scene/hoverTip.js';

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
