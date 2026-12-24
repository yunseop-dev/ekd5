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

export interface NameTipPlacementInput {
  /** 인물 스프라이트(48×64) 왼쪽 위의 화면 x. 원작 격자→화면 변환 결과 isoX(`0x429995`)와 같다(`0x42a1ef`). */
  spriteLeft: number;
  /** 스프라이트 왼쪽 위의 화면 y. 원작은 isoY + 40(위 막대) − 64 에 그린다(`0x42a1fb`, `0x42c99d`). */
  spriteTop: number;
  /** 이름 창 폭(글자 폭, `0x462b8b`). */
  width: number;
  /** 화면(클라이언트) 폭. */
  screenW: number;
}

/** 이름 창 높이(`[0x48f8d4]` = 20) [확인]. */
export const NAME_TIP_H = 20;

/**
 * 이름 말풍선(NameTip `0x4628f6`) 위치 [확인]: 기준점 (isoX, isoY) 에서 (+32, −32). isoY = 스프라이트 위 끝 + 24 이므로
 * 화면에서는 「스프라이트 왼쪽 + 32, 스프라이트 위 끝 − 8」 — 머리 바로 위 약간 오른쪽이다.
 * - isoX ≥ 화면폭 − 폭 − 32 이면 왼쪽으로: x = isoX − 폭 − 40 + 32 = 스프라이트 왼쪽 − 폭 − 8
 * - isoY − 32 < 40(위 막대) 이면 y 를 40 으로 내린다(isoY += 40 − (isoY − 32)).
 * 예전 구현은 (스프라이트 왼쪽 + 72, 스프라이트 위 끝 − 32)에 그려 이름이 오른쪽 위로 40·24 픽셀 떨어져 보였다(#23).
 */
export function nameTipPosition(q: NameTipPlacementInput): { x: number; y: number } {
  const isoX = q.spriteLeft;
  const isoY = q.spriteTop + 24;
  let x = isoX + 32;
  if (isoX >= q.screenW - q.width - 32) x = isoX - q.width - 40 + 32;
  let y = isoY - 32;
  if (y < 40) y = 40;
  return { x, y };
}

/**
 * 이름 말풍선 색(B04) [근사: 영상 1508 s 픽셀 — 흰 바탕(같은 영상의 흰 대사 말풍선과 같은 값 d8ded8), 파란 테두리
 * (영상 ≈ 402f99 → 같은 비율로 보정 ≈ 4838c0), 검은 글자]. 원작 팔레트 번호는 미확인.
 */
export const NAME_TIP_STYLE = { bg: 0xffffff, border: 0x4838c0, borderWidth: 1, text: 0x000000 } as const;
