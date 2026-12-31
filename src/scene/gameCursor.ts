// 마우스 커서 고르기(`0x42df22(n)` + 커서 표 `0x428345`). 표의 그림은 EKD5.EXE 그룹 커서다:
//   0 → 123 평상시 큰 화살표 · 1 → 127 손(마을 사람) · 2~9 → 121·120·122·117·118·116·115·119 스크롤 화살표 · 10·11 → 125·126 클릭 대기 ·
//   12 → 윈도 화살표 · 14 → 모래시계.
// 본 창이 활성일 때만 그림 커서를 걸고, 위 띠(전투 y < 56, 마을 y < 40)와 따로 뜬 창 위에서는 윈도 화살표다. 대화상자는 커서를 바꾸지 않아
// 단추 위에서도 화살표다.

export const CURSOR = { normal: 123, hand: 127, click: [125, 126] } as const;
/** 게임이 쓰는 그룹 커서 번호. */
export const CURSOR_GROUPS: readonly number[] = [115, 116, 117, 118, 119, 120, 121, 122, 123, 125, 126, 127];

export interface CursorState {
  /** 그림·저장을 읽는 중(`0x42df22(0xe)`). */
  loading: boolean;
  /** 제목 없는 창의 바탕을 끄는 중(`0x4709b8` IDC_SIZEALL). */
  dragging: boolean;
  /** 본 창이 활성인가. */
  mainActive: boolean;
  /** 대화상자·메뉴가 떠 있거나, 커서가 위 띠·전장 지도·정보 창 위에 있다. */
  overWindow: boolean;
  /** 클릭 대기 중이면 지금 장(0·1). */
  waiting: number | null;
  /** 가장자리 스크롤 화살표 그룹. */
  edge: number | null;
  /** 말을 걸 수 있는 마을 사람 위. */
  hand: boolean;
}

/** 그룹 커서 번호 또는 CSS 표준 커서 이름. */
export function gameCursor(s: CursorState): number | 'default' | 'move' | 'wait' {
  if (s.dragging) return 'move';
  if (!s.mainActive) return 'default';
  if (s.loading) return 'wait';
  if (s.overWindow) return 'default';
  if (s.waiting !== null) return CURSOR.click[s.waiting & 1]!;
  if (s.edge !== null) return s.edge;
  return s.hand ? CURSOR.hand : CURSOR.normal;
}
