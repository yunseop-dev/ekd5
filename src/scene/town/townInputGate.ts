// 마을 버튼판 입력 막기(출진·구입·매각·장비 대화상자, 메뉴·툴바 창). 버튼판 컨테이너의 eventMode 를 'none' 으로 두고
// 모달 카운터를 올린 뒤, fn 이 어떻게 끝나든(정상·조기 반환·예외) 'static' 과 카운터를 되돌린다.
// R_06 결함: 출진 경로만 되돌리지 않아 다음 마을의 버튼판이 먹통으로 남았다(pixiRenderer openSortieDialog).

export interface TownInputTarget {
  eventMode?: string;
}

export interface ModalCounter {
  open(): void;
  close(): void;
}

export async function withTownInputBlocked<T>(panel: TownInputTarget, modal: ModalCounter, fn: () => Promise<T>): Promise<T> {
  modal.open();
  panel.eventMode = 'none';
  try {
    return await fn();
  } finally {
    panel.eventMode = 'static';
    modal.close();
  }
}
