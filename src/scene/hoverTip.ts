// 마을 자유 행동 중 인물 위 이름 말풍선(NameTip, `0x4628f6`)을 보여줄지 결정하는 순수 로직.
// Track A 1번: 대사창(TALK/NARRATION_FULL)·출진 장수 선택 대화상자·그 밖의 모달이 떠 있는 동안
// 말풍선이 그대로 남아 있던 문제 — DOM/Pixi 의존이 없어 단위 테스트가 가능하다(PixiRenderer가 쓴다).
export interface HoverTipQuery {
  /** 명령 버튼판(0x06 TOWN_PANEL)이 떠 있는지. 원작도 버튼판이 없으면 히트 테스트 자체를 하지 않는다(`0x42c484`). */
  townPanelVisible: boolean;
  /** 대사창/선택지/출진 장수 선택/장 전환 화면/엔딩 같은 모달이 현재 열려 있는지. */
  modalOpen: boolean;
  /** 현재 마우스 아래 인물 ID(없으면 null). */
  hoveredPersonId: number | null;
}

/** true면 그 인물 위에 이름 말풍선을 보여준다. */
export function shouldShowHoverTip(q: HoverTipQuery): boolean {
  return q.townPanelVisible && !q.modalOpen && q.hoveredPersonId !== null;
}
