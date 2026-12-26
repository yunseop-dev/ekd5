// 세이브/로드 라운드트립 검증(saveData.ts/saveStorage.ts). GameState의 "진행 상태" 필드가 전부
// 직렬화/역직렬화를 통해 보존되는지, 전투 중 전용 필드(battle 등)는 세이브에 들어가지 않는지,
// 미래에 GameState에 필드가 추가/제거돼도(battle-wire 등) 깨지지 않는지를 확인한다.
import { describe, expect, it } from 'vitest';
import { createSaveSlot, deserializeGameState, scenarioFileLabel, serializeGameState } from '../../src/app/saveData.js';
import { MemoryStorage, deleteSlot, exportSlotToBlob, importSlotFromFile, loadSlot, loadSlots, onSlotsChanged, saveSlot } from '../../src/app/saveStorage.js';
import { GameState } from '../../src/vm/state.js';

/** 테스트용 GameState: 식별 가능한 값으로 "진행 상태" 필드를 전부 채운다(전투 중 전용 필드는 건드리지 않음 —
 * 세이브는 전투 밖 안전 지점에서만 하므로 항상 기본값이어야 정상이다). */
function fillProgressFields(state: GameState): void {
  state.flags[3] = true;
  state.flags[100] = true;
  state.flags[706] = true; // 256 이상(스토리 플래그, ekd5-scene-notes.md 10.5) — 희소 배열 길이 밖도 보존돼야 함
  state.flags[835] = true; // 데이터가 쓰는 최대 플래그 번호
  state.choiceResult = 2;
  state.kanyuudo = 42;
  state.gold = 1234;
  state.state6 = 7;
  state.scenarioN = 17;
  state.gameMode = 46;
  state.faceFlags = 0x91;
  state.ageStage = 3;
  state.partyMembers.add(0).add(5).add(12);
  state.sortieListBuilt = true;
  state.gameEnded = false;
  state.endingNumber = null;
  state.sortieList = [0, 5, 12];
  state.personEquip.set(5, { weaponId: 10, weaponLevel: 2, armorId: 20, armorLevel: 1, accessoryId: 3 });
  state.personEquip.set(12, { weaponId: 0, weaponLevel: 0, armorId: 0, armorLevel: 0, accessoryId: 0 });
  state.itemBag.set(1, 3);
  state.itemBag.set(7, 1);
  // battle-wire: 전투 간 레벨/경험치 영속화(Map<number, PersonProgress>) — 세이브에도 남아야 다음 세션에서
  // 전투가 레벨 1로 리셋되지 않는다.
  state.personProgress.set(0, { level: 3, exp: 45 });
  state.personProgress.set(5, { level: 1, exp: 0 });
}

/** 세이브에 들어가면 안 되는 전투/일시 전용 필드 — 직렬화 전에 일부러 채워 둬서 "새지 않는지" 확인한다. */
function fillTransientFields(state: GameState): void {
  state.battleOutcome = 'win';
  state.battleOverPending = true;
  state.talkFlag = true;
  state.talkTargetId = 9;
  state.sortieRequested = true;
  state.townPanelVisible = true;
  state.sortieMaxCount = 5;
  state.sortieForced = [1, 2];
  state.sortieExcluded = [3];
  state.forceScenarioN = 99;
  state.nextScenarioSet = true;
}

describe('창고 개수 0 항목', () => {
  it('옛 세이브의 [id, 0] 항목은 불러올 때 버린다', () => {
    const src = new GameState();
    src.itemBag.set(1, 3);
    const data = serializeGameState(src);
    (data as unknown as Record<string, unknown>).itemBag = [[1, 3], [88, 0]];
    const dst = new GameState();
    deserializeGameState(data, dst);
    expect([...dst.itemBag]).toEqual([[1, 3]]);
  });
});

describe('창고 장비 사본(레벨·경험치)', () => {
  it('옛 세이브의 레벨 숫자 목록은 {level, exp: 0} 으로 바꾸고, 새 형식은 경험치까지 라운드트립한다', () => {
    const src = new GameState();
    src.itemBag.set(1, 2);
    src.itemLevels.set(1, [{ level: 3, exp: 42 }]);
    const dst = new GameState();
    deserializeGameState(JSON.parse(JSON.stringify(serializeGameState(src))), dst);
    expect(dst.itemLevels.get(1)).toEqual([{ level: 3, exp: 42 }]);
    const data = serializeGameState(src);
    (data as unknown as Record<string, unknown>).itemLevels = [[1, [2, 4]]];
    const old = new GameState();
    deserializeGameState(data, old);
    expect(old.itemLevels.get(1)).toEqual([{ level: 2, exp: 0 }, { level: 4, exp: 0 }]);
  });
});

describe('serializeGameState/deserializeGameState 라운드트립', () => {
  it('진행 상태 필드가 전부 보존된다(256 이상 스토리 플래그 포함)', () => {
    const src = new GameState();
    fillProgressFields(src);
    const data = serializeGameState(src);
    const dst = new GameState();
    deserializeGameState(data, dst);

    expect(dst.flags[3]).toBe(true);
    expect(dst.flags[100]).toBe(true);
    expect(dst.flags[706]).toBe(true);
    expect(dst.flags[835]).toBe(true);
    expect(dst.flags[4]).not.toBe(true); // 건드리지 않은 칸은 거짓 유지
    expect(dst.choiceResult).toBe(2);
    expect(dst.kanyuudo).toBe(42);
    expect(dst.gold).toBe(1234);
    expect(dst.state6).toBe(7);
    expect(dst.scenarioN).toBe(17);
    expect(dst.gameMode).toBe(46);
    expect(dst.faceFlags).toBe(0x91);
    expect(dst.ageStage).toBe(3);
    expect([...dst.partyMembers].sort((a, b) => a - b)).toEqual([0, 5, 12]);
    expect(dst.sortieListBuilt).toBe(true);
    expect(dst.sortieList).toEqual([0, 5, 12]);
    expect(dst.personEquip.get(5)).toEqual({ weaponId: 10, weaponLevel: 2, armorId: 20, armorLevel: 1, accessoryId: 3 });
    expect(dst.personEquip.get(12)).toEqual({ weaponId: 0, weaponLevel: 0, armorId: 0, armorLevel: 0, accessoryId: 0 });
    expect(dst.itemBag.get(1)).toBe(3);
    expect(dst.itemBag.get(7)).toBe(1);
    expect(dst.personProgress.get(0)).toEqual({ level: 3, exp: 45 });
    expect(dst.personProgress.get(5)).toEqual({ level: 1, exp: 0 });
  });

  it('personProgress(Map<personId, {level, exp}>)가 라운드트립한다(battle-wire 전투 간 영속화 + save-audio 세이브)', () => {
    const src = new GameState();
    src.personProgress.set(0, { level: 5, exp: 12 });
    src.personProgress.set(12, { level: 2, exp: 99 });
    const dst = new GameState();
    dst.personProgress.set(0, { level: 1, exp: 0 }); // 기존 값 — 저장본으로 완전히 교체돼야 한다.
    deserializeGameState(serializeGameState(src), dst);
    expect(dst.personProgress.size).toBe(2);
    expect(dst.personProgress.get(0)).toEqual({ level: 5, exp: 12 });
    expect(dst.personProgress.get(12)).toEqual({ level: 2, exp: 99 });
  });

  it('endingNumber(null이 아닌 값)도 보존된다', () => {
    const src = new GameState();
    src.gameEnded = true;
    src.endingNumber = 1;
    const dst = new GameState();
    deserializeGameState(serializeGameState(src), dst);
    expect(dst.gameEnded).toBe(true);
    expect(dst.endingNumber).toBe(1);
  });

  it('전투/일시 전용 필드는 직렬화 결과에 들어가지 않는다', () => {
    const src = new GameState();
    fillTransientFields(src);
    const data = serializeGameState(src);
    for (const key of [
      'battle',
      'battleDeploy',
      'battleOutcome',
      'battleOverPending',
      'classes',
      'moveTable',
      'battleGrids',
      'persons',
      'items',
      'tactics',
      'unimplemented',
      'talkFlag',
      'talkTargetId',
      'sortieRequested',
      'townPanelVisible',
      'sortieMaxCount',
      'sortieForced',
      'sortieExcluded',
      'forceScenarioN',
      'nextScenarioSet',
    ]) {
      expect(data).not.toHaveProperty(key);
    }
  });

  it('전투 전용 필드를 역직렬화에 억지로 끼워 넣어도 무시된다(세이브가 나중에 오염되더라도 안전)', () => {
    const dst = new GameState();
    deserializeGameState({ battleOutcome: 'lose', forceScenarioN: 5, gold: 99 } as Record<string, unknown>, dst);
    expect(dst.battleOutcome).toBeNull();
    expect(dst.forceScenarioN).toBeNull();
    expect(dst.gold).toBe(99); // 정상 필드는 적용됨
  });

  it('이 코드가 모르는 미래 필드(예: 아직 없는 경험치/레벨)가 섞여 있어도 깨지지 않고 조용히 무시한다', () => {
    const dst = new GameState();
    expect(() => deserializeGameState({ gold: 50, expPoints: 999, personLevel: [[5, 10]] } as Record<string, unknown>, dst)).not.toThrow();
    expect(dst.gold).toBe(50);
    expect((dst as unknown as Record<string, unknown>)['expPoints']).toBeUndefined();
  });

  it('이전 버전 세이브(새 필드가 아예 없음)를 불러와도 그 필드는 생성자 기본값을 유지한다', () => {
    const dst = new GameState();
    dst.gold = 777; // "기존에 진행 중이던 값" 시늉
    deserializeGameState({ kanyuudo: 10 } as Record<string, unknown>, dst); // gold 키가 아예 없는 "옛날 세이브"
    expect(dst.kanyuudo).toBe(10);
    expect(dst.gold).toBe(777); // 건드려지지 않음(덮어쓰지 않는다 — 기본값/기존값 유지)
  });

  it('같은 personId를 다시 저장하면 이전 장비가 아니라 저장된 장비로 완전히 교체된다(병합 아님)', () => {
    const src = new GameState();
    src.personEquip.set(5, { weaponId: 1, weaponLevel: 1, armorId: 0, armorLevel: 0, accessoryId: 0 });
    const dst = new GameState();
    dst.personEquip.set(5, { weaponId: 99, weaponLevel: 9, armorId: 99, armorLevel: 9, accessoryId: 99 });
    dst.personEquip.set(6, { weaponId: 1, weaponLevel: 1, armorId: 1, armorLevel: 1, accessoryId: 1 });
    deserializeGameState(serializeGameState(src), dst);
    expect(dst.personEquip.get(5)).toEqual({ weaponId: 1, weaponLevel: 1, armorId: 0, armorLevel: 0, accessoryId: 0 });
    expect(dst.personEquip.has(6)).toBe(false); // Map 전체를 지우고 다시 채운다(clear 후 set)
  });
});

describe('createSaveSlot/scenarioFileLabel', () => {
  it('짝수 n -> R_xx.EEX, 홀수 n -> S_xx.EEX', () => {
    expect(scenarioFileLabel(0)).toBe('R_00.EEX');
    expect(scenarioFileLabel(17)).toBe('S_08.EEX');
    expect(scenarioFileLabel(116)).toBe('R_58.EEX');
  });

  it('슬롯 메타(파일 라벨·장 라벨·금·간웅도)가 지금 state를 반영한다', () => {
    const state = new GameState();
    state.scenarioN = 17;
    state.ageStage = 3;
    state.gold = 500;
    state.kanyuudo = 60;
    const slot = createSaveSlot(state);
    expect(slot.fileLabel).toBe('S_08.EEX');
    expect(slot.chapterLabel).toBe('제4장');
    expect(slot.gold).toBe(500);
    expect(slot.kanyuudo).toBe(60);
    expect(slot.version).toBe(1);
    expect(() => new Date(slot.savedAt).toISOString()).not.toThrow();
  });
});

describe('saveStorage(localStorage 10슬롯, MemoryStorage로 주입)', () => {
  it('슬롯 저장/조회/삭제', () => {
    const storage = new MemoryStorage();
    const state = new GameState();
    state.gold = 10;
    const slot = createSaveSlot(state);
    expect(saveSlot(3, slot, storage)).toBe(true);

    const loaded = loadSlot(3, storage);
    expect(loaded?.gold).toBe(10);

    const all = loadSlots(storage);
    expect(all[3]?.gold).toBe(10);
    expect(all[0]).toBeNull();
    expect(all.length).toBe(10);

    expect(deleteSlot(3, storage)).toBe(true);
    expect(loadSlot(3, storage)).toBeNull();
  });

  it('저장·삭제가 성공하면 onSlotsChanged 를 부르고, 실패나 해제 뒤에는 부르지 않는다(HTML 저장 패널 갱신용)', () => {
    const storage = new MemoryStorage();
    const slot = createSaveSlot(new GameState());
    let calls = 0;
    const off = onSlotsChanged(() => calls++);
    expect(saveSlot(2, slot, storage)).toBe(true);
    expect(calls).toBe(1);
    expect(saveSlot(10, slot, storage)).toBe(false);
    expect(calls).toBe(1);
    expect(deleteSlot(2, storage)).toBe(true);
    expect(calls).toBe(2);
    off();
    saveSlot(2, slot, storage);
    expect(calls).toBe(2);
  });

  it('범위 밖 인덱스는 저장/삭제가 실패(false)한다', () => {
    const storage = new MemoryStorage();
    const slot = createSaveSlot(new GameState());
    expect(saveSlot(-1, slot, storage)).toBe(false);
    expect(saveSlot(10, slot, storage)).toBe(false);
    expect(deleteSlot(10, storage)).toBe(false);
  });

  it('손상된 JSON이 들어 있어도 던지지 않고 빈 슬롯 10개로 취급한다', () => {
    const storage = new MemoryStorage();
    storage.setItem('ekd5-save-slots', '{이건 JSON이 아님');
    expect(loadSlots(storage)).toEqual(new Array(10).fill(null));
  });

  it('storage가 없으면(null) 모든 호출이 조용히 실패하고 던지지 않는다', () => {
    const slot = createSaveSlot(new GameState());
    expect(saveSlot(0, slot, null)).toBe(false);
    expect(loadSlots(null)).toEqual(new Array(10).fill(null));
    expect(deleteSlot(0, null)).toBe(false);
  });

  it('내보내기(Blob) -> 가져오기 라운드트립', async () => {
    const state = new GameState();
    state.gold = 321;
    state.scenarioN = 5;
    const slot = createSaveSlot(state);
    const blob = exportSlotToBlob(slot);
    const imported = await importSlotFromFile(blob);
    expect(imported.gold).toBe(321);
    expect(imported.scenarioN).toBe(5);

    const dst = new GameState();
    deserializeGameState(imported.gameState, dst);
    expect(dst.gold).toBe(321);
    expect(dst.scenarioN).toBe(5);
  });

  it('형식이 아닌 파일을 가져오려 하면 던진다', async () => {
    await expect(importSlotFromFile(new Blob(['그냥 텍스트']))).rejects.toThrow();
    await expect(importSlotFromFile(new Blob([JSON.stringify({ foo: 1 })]))).rejects.toThrow();
  });
});
