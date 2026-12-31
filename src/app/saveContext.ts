// 「지금 저장할 수 있는가」와 「지금 저장하면 무엇이 담기는가」를 한곳에서 정한다. 캔버스 「데이터 보존」 창, 개발용 HTML 패널,
// window.__ekd5.saveToSlot 이 모두 이것을 쓴다.
import { battleTitleFor } from '../scene/battleTitle.js';
import { savedSettings } from '../scene/hud/gameSettings.js';
import type { BattleViewState, TownViewState } from '../scene/renderer.js';
import type { SaveDialogStore } from '../scene/saveDialog.js';
import { captureBattle, type BattleSnapshot } from '../vm/battleSnapshot.js';
import type { GameState } from '../vm/state.js';
import { captureTown, type TownSnapshot } from '../vm/townSnapshot.js';
import type { SaveAvailability } from './saveAvailability.js';
import { createSaveSlot, type SaveSlot } from './saveData.js';
import { loadSlots, saveSlot, type StorageLike } from './saveStorage.js';
import { battleEndSaveTitle, battleSaveTitle, townSaveTitle } from './saveTitle.js';

/** 저장에 필요한 화면 상태(PixiRenderer 가 구현). */
export interface SaveViewSource {
  sceneLabels(): { left: string; right: string };
  captureBattleView(): BattleViewState;
  captureTownView(): TownViewState;
  modeInput(): { playerInput: boolean };
}

export interface SaveContext extends SaveDialogStore {
  makeSlot(): SaveSlot;
}

export function createSaveContext(state: GameState, availability: SaveAvailability, view: SaveViewSource, storage?: StorageLike): SaveContext {
  /** 전투 중 저장은 아군 조작 대기에서만 — 연출·AI 차례 한복판의 상태는 이어 돌릴 수 없다. */
  function canSave(): boolean {
    const battle = availability.battle;
    if (battle) return battle.phase === 0 && view.modeInput().playerInput;
    return availability.safe;
  }

  function makeSlot(): SaveSlot {
    const labels = view.sceneLabels();
    let battle: BattleSnapshot | undefined;
    if (availability.battle) battle = captureBattle(availability.battle, availability.scenarioN, view.captureBattleView());
    else if (state.battleResume) battle = state.battleResume; // 불러온 전투를 아직 올리는 중
    let town: TownSnapshot | undefined;
    if (availability.freeRoamSection !== null) town = captureTown(state, availability.scenarioN, availability.freeRoamSection, view.captureTownView());
    else if (state.townResume) town = state.townResume; // 불러온 마을을 아직 올리는 중
    const chapter = battle?.view?.labels.left ?? town?.view.labels.left ?? labels.left;
    let title: string;
    if (availability.savePoint) title = battleEndSaveTitle(chapter, availability.savePoint.battleTitle);
    else if (battle) title = battleSaveTitle(chapter, battleTitleFor(battle.mapIndex, state.battleNames), battle.turn + 1);
    else title = townSaveTitle(chapter, town?.view.labels.right ?? labels.right);
    const cao = battle?.units.find((u) => u.personId === 0 && u.slot < 15);
    return createSaveSlot(state, { title, level: cao?.level ?? state.personLevel(0), battle, town, settings: savedSettings() });
  }

  return {
    canSave,
    makeSlot,
    rows: () => loadSlots(storage).map((s) => (s ? { level: s.level ?? null, title: s.title ?? s.fileLabel } : null)),
    save: (i) => canSave() && saveSlot(i, makeSlot(), storage),
  };
}
