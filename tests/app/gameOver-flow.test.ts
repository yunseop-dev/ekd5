// 게임 오버의 원작 흐름(EKD5.EXE `0x42e544` 바깥 루프 → `0x42e65c` 게임 오버 화면 → `0x41e503` 시작 메뉴):
// 진행 번호 0 → 「한번 더 플레이하시겠습니까?」 → 예: 시작 메뉴(새 게임 = 처음부터 / 불러오기 = 그 세이브부터 / 게임 종료),
// 아니오: 게임 종료. 예전 웹 전용 「재시작(같은 전투 다시)」은 없다.
import { describe, expect, it } from 'vitest';
import { resetGameState, runGameLoop, type GameLoopHooks } from '../../src/app/gameLoop.js';
import { serializeGameState } from '../../src/app/saveData.js';
import { loadConfirmText } from '../../src/app/saveTitle.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GAME_OVER_PICTURE, GAME_OVER_TEXT, GAME_OVER_WAIT_MS, START_MENU_BGM, START_MENU_ITEMS, TITLE_PICTURE } from '../../src/scene/gameOverScreen.js';
import type { StartMenuChoice } from '../../src/scene/renderer.js';
import { LoadGameSignal } from '../../src/vm/loadGame.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

/** 아무 파일도 없다 — S 파일이 없으면 gameLoop 이 승패만 묻고(showBattleResultOverlay), R 파일이 없으면 멈춘다. */
class NoFiles implements GameFiles {
  async read(name: string): Promise<Uint8Array> {
    throw new Error(`없음: ${name}`);
  }
}

/** allow 에 든 파일과 전투 마스터 데이터만 읽는다(그 밖의 EEX 는 없음 → 루프가 멈춘다). */
class Only implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  private readonly allow: Set<string>;
  constructor(allow: string[]) {
    this.allow = new Set(allow);
  }
  async read(name: string): Promise<Uint8Array> {
    const n = name.toUpperCase();
    if (n.endsWith('.EEX') && !this.allow.has(n)) throw new Error(`테스트 범위 밖: ${name}`);
    return this.inner.read(name);
  }
}

function runLost(opts: { gameOver?: boolean[]; menu?: StartMenuChoice[]; slots?: Record<number, GameState>; files?: GameFiles; startN?: number; state?: GameState }) {
  const state = opts.state ?? new GameState();
  state.scenarioN = opts.startN ?? 1; // S_00
  const renderer = new FakeRenderer({ battleResults: ['lose'], gameOverAnswers: opts.gameOver ?? [], startMenuAnswers: opts.menu ?? [] });
  const log: string[] = [];
  const loaded: number[] = [];
  const hooks: GameLoopHooks = {
    onScenario: (n, name) => log.push(`scenario:${n}:${name}`),
    onHalt: (r) => log.push(`halt:${r}`),
    onQuit: () => log.push('quit'),
    onError: () => undefined,
    loadSlot: (i) => {
      loaded.push(i);
      const s = opts.slots?.[i];
      return s ? { gameState: serializeGameState(s) } : null;
    },
  };
  return { state, renderer, log, loaded, done: runGameLoop(opts.files ?? new NoFiles(), renderer, state, hooks) };
}

const methods = (r: FakeRenderer): string[] => r.calls.map((c) => c.method).filter((m) => m === 'showGameOver' || m === 'showStartMenu');

describe('게임 오버 → 「한번 더 플레이하시겠습니까?」 → 시작 메뉴(원작 흐름)', () => {
  it('원작 상수: LOGO.E5[7]·LOGO_P.E5[2], 50틱(2.5 s), 질문 문구, 시작 메뉴 단추 4개·BGM, 타이틀 LOGO.E5[0]', () => {
    expect(GAME_OVER_PICTURE).toEqual({ entry: 7, palette: 2 });
    expect(TITLE_PICTURE).toEqual({ entry: 0, palette: 0 });
    expect(GAME_OVER_WAIT_MS).toBe(2500);
    expect(GAME_OVER_TEXT).toBe('한번 더 플레이하시겠습니까?');
    expect(START_MENU_ITEMS).toEqual(['새로운 게임을 시작한다', '저장 데이터를 불러온다', '환경 설정', '게임 종료']);
    expect(START_MENU_BGM).toBe(16);
  });

  it('아니오 → 시작 메뉴 없이 게임 종료(onHalt → onQuit), 진행 번호는 0', async () => {
    const t = runLost({ gameOver: [false] });
    await t.done;
    expect(methods(t.renderer)).toEqual(['showGameOver']);
    expect(t.log).toEqual(['scenario:1:S_00.EEX', 'halt:게임 종료(게임 오버 — S_00.EEX 없음)', 'quit']);
    expect(t.state.scenarioN).toBe(0);
  });

  it('끝내기 전에 끝맺음 그림(`0x42ddbc`)을 보인다', async () => {
    for (const opts of [{ gameOver: [false] }, { gameOver: [true], menu: [{ kind: 'quit' as const }] }]) {
      const t = runLost(opts);
      Object.assign(t.renderer, { showClosing: async () => void t.log.push('closing') });
      await t.done;
      expect(t.log.slice(-3)).toEqual(['closing', 'halt:게임 종료(게임 오버 — S_00.EEX 없음)', 'quit']);
    }
  });

  it('예 → 시작 메뉴 「게임 종료」 → 게임 종료', async () => {
    const t = runLost({ gameOver: [true], menu: [{ kind: 'quit' }] });
    await t.done;
    expect(methods(t.renderer)).toEqual(['showGameOver', 'showStartMenu']);
    expect(t.log.slice(-2)).toEqual(['halt:게임 종료(게임 오버 — S_00.EEX 없음)', 'quit']);
  });

  it('예 → 「새로운 게임을 시작한다」 → GameState 를 처음 값으로 되돌리고 시나리오 0(R_00)부터', async () => {
    const state = new GameState();
    state.gold = 1234;
    state.kanyuudo = 77;
    state.flags[10] = true;
    state.partyMembers.add(3);
    const t = runLost({ state, gameOver: [true], menu: [{ kind: 'new' }] });
    await t.done;
    expect(methods(t.renderer)).toEqual(['showGameOver', 'showStartMenu']);
    expect(t.log).toEqual(['scenario:1:S_00.EEX', 'scenario:0:R_00.EEX', 'halt:R_00.EEX을 찾을 수 없음']);
    expect(state.gold).toBe(0);
    expect(state.kanyuudo).toBe(0);
    expect(state.flags[10]).toBe(false);
    expect(state.partyMembers.size).toBe(0);
    expect(t.log).not.toContain('quit');
  });

  it('예 → 「저장 데이터를 불러온다」 슬롯 3 → 그 세이브의 시나리오·금·플래그로 이어 간다', async () => {
    const saved = new GameState();
    saved.scenarioN = 4; // R_02
    saved.gold = 900;
    saved.flags[42] = true;
    const state = new GameState();
    state.flags[10] = true;
    const t = runLost({ state, gameOver: [true], menu: [{ kind: 'load', slot: 3 }], slots: { 3: saved } });
    await t.done;
    expect(t.loaded).toEqual([3]);
    expect(t.log).toEqual(['scenario:1:S_00.EEX', 'scenario:4:R_02.EEX', 'halt:R_02.EEX을 찾을 수 없음']);
    expect(state.gold).toBe(900);
    expect(state.flags[42]).toBe(true);
    expect(state.flags[10]).toBe(false); // 지난 판의 플래그는 남지 않는다
  });

  it('불러올 슬롯을 못 읽으면 시작 메뉴로 돌아간다', async () => {
    const t = runLost({ gameOver: [true], menu: [{ kind: 'load', slot: 5 }, { kind: 'quit' }] });
    await t.done;
    expect(t.loaded).toEqual([5]);
    expect(methods(t.renderer)).toEqual(['showGameOver', 'showStartMenu', 'showStartMenu']);
    expect(t.log.at(-1)).toBe('quit');
  });

  it('불러온 세이브가 전투 앞이면 그 S 파일을 다시 연다(원작에서 「같은 전투 다시」는 이 길뿐)', async () => {
    // S_00 없음 → 패배 → 예 → 불러오기(시나리오 1 세이브) → S_00 을 다시 연다.
    const saved = new GameState();
    saved.scenarioN = 1;
    const t = runLost({ gameOver: [true, false], menu: [{ kind: 'load', slot: 0 }], slots: { 0: saved } });
    // FakeRenderer 의 battleResults 큐는 한 번만 'lose' — 두 번째 승패 묻기는 기본 'win' 이라 R_01 로 간다.
    await t.done;
    expect(methods(t.renderer)).toEqual(['showGameOver', 'showStartMenu']);
    expect(t.log).toEqual(['scenario:1:S_00.EEX', 'scenario:1:S_00.EEX', 'scenario:2:R_01.EEX', 'halt:R_01.EEX을 찾을 수 없음']);
  });

  it('resetGameState: 전투·대기 표시까지 비운다(장수 마스터 표는 둔다)', () => {
    const state = new GameState();
    state.loadPersons([{ name: '조조' } as never]);
    state.battleOverPending = true;
    state.forceScenarioN = 9;
    state.battleOutcome = 'lose';
    state.gold = 5;
    resetGameState(state);
    expect(state.battleOverPending).toBe(false);
    expect(state.forceScenarioN).toBeNull();
    expect(state.battleOutcome).toBeNull();
    expect(state.gold).toBe(0);
    expect(state.persons.length).toBe(1);
  });

  it('불러오기 확인 문구(`0x495770` "No.%2d: %s%s\\n불러와도 좋습니까?", 을/를)', () => {
    expect(loadConfirmText(0, '조조 거병  사수관 조조군 본진')).toBe('No. 1: 조조 거병  사수관 조조군 본진을\n불러와도 좋습니까?');
    expect(loadConfirmText(9, '조조 거병 - 영천 전투 - 전투 종료')).toBe('No.10: 조조 거병 - 영천 전투 - 전투 종료를\n불러와도 좋습니까?');
  });
});

describe.skipIf(!hasDataDir)('실제 S 파일 패배 본문(GAME_OVER 0x0e)도 같은 흐름', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_06 패배 → 게임 오버 화면 → 예 → 불러오기(S_06 시작 세이브) → 같은 전투를 다시 연다 → 다시 지고 아니오 → 종료', async () => {
    const saved = new GameState();
    saved.scenarioN = 13; // S_06
    const t = runLost({ startN: 13, files: new Only(['S_06.EEX']), gameOver: [true, false], menu: [{ kind: 'load', slot: 2 }], slots: { 2: saved } });
    // 두 번째 전투도 지게 한다.
    (t.renderer as unknown as { battleResults: string[] }).battleResults.push('lose');
    await t.done;
    expect(methods(t.renderer)).toEqual(['showGameOver', 'showStartMenu', 'showGameOver']);
    expect(t.log).toEqual(['scenario:13:S_06.EEX', 'scenario:13:S_06.EEX', 'halt:게임 종료(게임 오버 — S_06.EEX)', 'quit']);
    expect(t.state.scenarioN).toBe(0);
  });

  it('S_06 패배 → 예 → 새 게임 → R_00 부터(지난 판의 금·플래그 없이)', async () => {
    const state = new GameState();
    state.gold = 777;
    const t = runLost({ state, startN: 13, files: new Only(['S_06.EEX']), gameOver: [true], menu: [{ kind: 'new' }] });
    await t.done;
    expect(t.log).toEqual(['scenario:13:S_06.EEX', 'scenario:0:R_00.EEX', 'halt:R_00.EEX을 찾을 수 없음']);
    expect(state.gold).toBe(0);
    expect(state.flags.some((f) => f)).toBe(false);
  });
});

describe.skipIf(!hasDataDir)('게임 중 「불러오기」(`0x41c979`)', () => {
  const run = async (startN: number, only: string, renderer: FakeRenderer, slots: Record<number, GameState>) => {
    const state = new GameState();
    state.scenarioN = startN;
    state.gold = 777;
    const log: string[] = [];
    await runGameLoop(new Only([only]), renderer, state, {
      onScenario: (n) => log.push(`scenario:${n}`),
      onHalt: () => log.push('halt'),
      onError: () => undefined,
      onQuit: () => log.push('quit'),
      loadSlot: (i) => (slots[i] ? { gameState: serializeGameState(slots[i]) } : null),
    });
    return { state, log };
  };
  const saved = new GameState();
  saved.scenarioN = 40;
  saved.gold = 5;

  it('전투의 아군 차례에서 고르면 전투를 버리고 그 세이브로 이어 간다', async () => {
    const renderer = new FakeRenderer({ battleDriver: async () => Promise.reject(new LoadGameSignal(2)) });
    const t = await run(13, 'S_06.EEX', renderer, { 2: saved });
    expect(t.log).toEqual(['scenario:13', 'scenario:40', 'halt']);
    expect([t.state.gold, t.state.battle]).toEqual([5, null]);
    expect(methods(renderer)).toEqual([]);
  });

  it('마을 자유 행동에서 고르면 그 장면을 버린다. 슬롯을 읽을 수 없으면 시작 메뉴로 간다', async () => {
    const town = (): FakeRenderer => new FakeRenderer({ freeRoamDriver: async () => Promise.reject(new LoadGameSignal(1)), startMenuAnswers: [{ kind: 'quit' }] });
    const t = await run(2, 'R_01.EEX', town(), { 1: saved });
    expect(t.log).toEqual(['scenario:2', 'scenario:40', 'halt']);
    expect(t.state.gold).toBe(5);
    const r = town();
    expect((await run(2, 'R_01.EEX', r, {})).log).toEqual(['scenario:2', 'halt', 'quit']);
    expect(methods(r)).toEqual(['showStartMenu']);
  });
});
