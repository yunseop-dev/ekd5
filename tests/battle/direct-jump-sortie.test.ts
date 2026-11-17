// 시나리오 직접 점프(마을 출진 절차 없이 S 파일부터 시작) 시 출진 목록이 비어 조조(또는 그 전투의
// 아군 총대장)가 미출진 상태로 전투가 시작되는 결함의 회귀 테스트(과제 b-3).
// - restoreStateForScenarioJump(scenarioRestore.ts)가 JOIN_PARTY(0x3b)/UNIT_STORY_EXIT(0x1b)를 훑어
//   partyMembers를 복원하고,
// - BATTLE_INIT(0x44, battleOps.ts)이 state.sortieListBuilt == false(마을 SORTIE_DLG/SORTIE_LIST를
//   거치지 않음)일 때 map 노트 0.3 규칙(조조 + 강제(알 수 없어 생략) + 합류 순 동료, 최대 15칸)대로
//   출진 목록을 스스로 채운다.
// 58개 S 파일 전부를 각자의 시나리오 번호로 "직접 점프"해 戦前処理 직후 즉시 승리로 몰아간 뒤
// (전투 모델 자체를 검증하는 게 아니라 배치 단계만 본다), 그 시점에 세션이 이미 패배 상태가 아닌지
// 확인한다 — 패배 상태라면 거의 항상 "아군 총대장이 맵 위에 없음"(COND_DEFEAT, map 노트 0.7)이 원인이다.
import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BattleSession } from '../../src/battle/session.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { parseMaster } from '../../src/data/master.js';
import { runFile } from '../../src/vm/executor.js';
import { restoreStateForScenarioJump } from '../../src/vm/scenarioRestore.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

describe.skipIf(!hasDataDir)('시나리오 직접 점프 — 전투 58개 전부 배치 단계에서 즉시 패배하지 않는다', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const files = new NodeGameFiles(DATA_DIR);
  const sFiles = readdirSync(DATA_DIR)
    .filter((n) => /^S_\d+\.EEX$/i.test(n))
    .sort((a, b) => Number(a.slice(2, 4)) - Number(b.slice(2, 4)));
  expect(sFiles.length).toBe(58);

  it.each(sFiles.map((name) => [name, Number(name.slice(2, 4))] as const))('%s(k=%i): 점프 직후 배치가 즉시 패배가 아니다', async (name, k) => {
    const n = 2 * k + 1;
    const state = new GameState();
    const master = parseMaster(await files.read('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(await files.read('HEXZMAP.E5')));
    await restoreStateForScenarioJump(files, state, n);
    state.scenarioN = n;

    let session: BattleSession | null = null;
    let defeatAtStart: boolean | null = null;
    const renderer = new FakeRenderer({
      // 戦前処理 직후(첫 트리거 검사 전) 배치만 들여다보고 바로 강제 승리로 끝낸다 — 전투 모델 자체(AI·
      // 이동)는 이 테스트의 관심사가 아니다.
      battleDriver: async (_s, controls) => controls.forceOutcome('win'),
    });
    const data = await files.read(name);
    try {
      await runFile(
        data,
        {
          state,
          renderer,
          debug: {
            onBattle(s) {
              if (s && session === null) {
                session = s;
                defeatAtStart = s.isDefeat();
              }
            },
          },
        },
        name,
      );
    } catch {
      // SET_NEXT_SCENARIO(FileEndSignal)·GAME_OVER(BattleDefeatSignal) 등 — 여기서는 戦前処理 직후
      // 상태만 보면 되므로 파일이 끝까지 어떻게 마무리되는지는 신경 쓰지 않는다.
    }

    expect(session).not.toBeNull();
    expect(defeatAtStart).toBe(false);
  });
});
