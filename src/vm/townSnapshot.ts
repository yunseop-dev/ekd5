// 마을 자유 행동 중 저장·복원. 원작 저장(`0x41d706`)은 마을에서도 그 자리를 담는다: 게임 상태(금·간웅도·창고 등), 장면 모드·배경
// (`0x40e105`), 마을 인물 128칸의 자리·방향·자세(`0x42ce36`), 장수 512명(`0x409320`), 그리고 스크립트 실행 문맥 — 플래그 2048개와
// 지금 위치(`0x41a110` → `0x412840`: 섹션·트리거 번호). 불러오면(`0x41d5eb` → `0x419ee0` → `0x4128d6`) 그 위치에서 바로 자유 행동을
// 이어간다. R 파일을 처음부터 다시 돌리면 이미 지난 선택·간웅도·합류·금이 두 번 적용된다.
import type { SceneRenderer, TownViewState } from '../scene/renderer.js';
import type { GameState } from './state.js';

export interface TownSnapshot {
  /** 돌리던 R 파일의 시나리오 번호. state.scenarioN 은 SET_NEXT_SCENARIO 가 바꿀 수 있어 따로 둔다. */
  fileScenarioN: number;
  /** 자유 행동 섹션 번호. */
  section: number;
  /** 명령 버튼판(0x06)이 정한 출진 조건. */
  sortie: { maxCount: number; forced: number[]; excluded: number[] };
  view: TownViewState;
}

export function captureTown(state: GameState, fileScenarioN: number, section: number, view: TownViewState): TownSnapshot {
  return {
    fileScenarioN,
    section,
    sortie: { maxCount: state.sortieMaxCount, forced: [...state.sortieForced], excluded: [...state.sortieExcluded] },
    view,
  };
}

/** 불러온 마을 장면을 화면에 올리고 명령 버튼판을 다시 띄운다. 출진 목록은 저장된 것을 그대로 쓴다(다시 만들지 않는다). */
export async function resumeTown(snapshot: TownSnapshot, state: GameState, renderer: SceneRenderer): Promise<void> {
  const { maxCount, forced, excluded } = snapshot.sortie;
  state.townPanelVisible = true;
  state.sortieMaxCount = maxCount;
  state.sortieForced = [...forced];
  state.sortieExcluded = [...excluded];
  await renderer.restoreTownView?.(snapshot.view);
  await renderer.setTownPanel(true, maxCount, forced, excluded);
}
