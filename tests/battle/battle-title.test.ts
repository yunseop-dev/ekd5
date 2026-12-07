// 전투 이름 「OO 전투」(IMSG.E5 250+k)와 0x5a 배너 글자(ekd5-scene-notes.md 13.2 — 정정: 영상 160 s / 693 s).
// 전투 이름은 전투 진입 타이틀(battleTitleCard, `0x44f481` 돌 문양 화면)에 나오고, 0x5a BATTLE_START_BANNER(`0x44db19`)의
// 글자는 늘 「작전개시」(문자열 `0x498a04`)다. direct-jump-sortie.test.ts와 같은 방식으로 각 전투에 직접 점프해 본다.
import { describe, expect, it } from 'vitest';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import { battleTitleFor, FALLBACK_BATTLE_TITLE } from '../../src/scene/battleTitle.js';
import { runFile } from '../../src/vm/executor.js';
import { restoreStateForScenarioJump } from '../../src/vm/scenarioRestore.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

describe.skipIf(!hasDataDir)('전투 시작 배너 — "OO 전투" 제목(IMSG.E5 250+k)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const files = new NodeGameFiles(DATA_DIR);

  // BATTLE_START_BANNER(0x5a)는 S 파일마다 다른 턴의 트리거 본문에 있다(S_00은 2턴째 — 튜토리얼 대사 뒤,
  // S_01은 1턴째 — scene-notes.md 13절). 첫 아군 페이즈에서 바로 강제 승리를 걸면 그 트리거 검사 전에
  // 전투가 끝나 버리므로, 몇 턴 지나서야(제한 턴 20 안에서 넉넉히) 강제 승리를 건다.
  async function runBattlePrelude(k: number): Promise<FakeRenderer> {
    const n = 2 * k + 1;
    const state = new GameState();
    const master = parseMaster(await files.read('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(await files.read('HEXZMAP.E5')));
    state.loadImsg(parseImsg(await files.read('IMSG.E5')));
    await restoreStateForScenarioJump(files, state, n);
    state.scenarioN = n;

    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        if (session.turn >= 3) controls.forceOutcome('win');
      },
    });
    const name = `S_${String(k).padStart(2, '0')}.EEX`;
    await runFile(await files.read(name), { state, renderer }, name);
    return renderer;
  }

  it('S_00(k=0) 전투 타이틀 = "영천 전투", 0x5a 배너 = "작전개시"', async () => {
    const renderer = await runBattlePrelude(0);
    const titles = renderer.calls.filter((c) => c.method === 'battleTitleCard');
    expect(titles.map((c) => c.args)).toEqual([['영천 전투']]);
    // 타이틀은 SCENE_SETUP 모드 3 의 beginBattle 바로 앞이다.
    const iTitle = renderer.calls.findIndex((c) => c.method === 'battleTitleCard');
    expect(renderer.calls[iTitle + 1]!.method).toBe('beginBattle');
    const banners = renderer.calls.filter((c) => c.method === 'battleStartBanner');
    expect(banners.length).toBeGreaterThan(0);
    expect(banners[0]!.args).toEqual(['작전개시']);
  });

  it('S_01(k=1) 전투 타이틀 = "사수관 전투", 0x5a 배너 = "작전개시"', async () => {
    const renderer = await runBattlePrelude(1);
    const titles = renderer.calls.filter((c) => c.method === 'battleTitleCard');
    expect(titles.map((c) => c.args)).toEqual([['사수관 전투']]);
    // 타이틀은 SCENE_SETUP 모드 3 의 beginBattle 바로 앞이다.
    const iTitle = renderer.calls.findIndex((c) => c.method === 'battleTitleCard');
    expect(renderer.calls[iTitle + 1]!.method).toBe('beginBattle');
    const banners = renderer.calls.filter((c) => c.method === 'battleStartBanner');
    expect(banners.length).toBeGreaterThan(0);
    expect(banners[0]!.args).toEqual(['작전개시']);
  });

  it('battleTitleFor: IMSG.E5 레코드가 없으면(빈 배열) 대체 문구', () => {
    expect(battleTitleFor(1, [])).toBe(FALLBACK_BATTLE_TITLE);
  });

  it('battleTitleFor: 250+k 레코드를 그대로 돌려준다', async () => {
    const names = parseImsg(await files.read('IMSG.E5'));
    expect(battleTitleFor(0, names)).toBe('영천 전투');
    expect(battleTitleFor(1, names)).toBe('사수관 전투');
    expect(battleTitleFor(2, names)).toBe('호로관 전투');
  });
});
