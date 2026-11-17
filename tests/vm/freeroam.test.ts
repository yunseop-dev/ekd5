// 마을 자유 행동(`ユーザーやりとり`) 섹션: 말 걸기(0x2d)·출진(0x07). ekd5-rea-hashed-bubble 계획 2절.
// R_01.EEX 섹션7(사수관 전쟁 전)로 검증한다 — 트리거 7개: 출진 1개 + 말 걸기 6개(하후돈=1 포함).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import type { GameFiles } from '../../src/data/fs.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { runSection } from '../../src/vm/executor.js';
import type { FreeRoamSession } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

const HD = 1; // 하후돈
const NO_TRIGGER_ID = 9999; // R_01 섹션7에는 없는 인물 ID

function readR01Section7() {
  const buf = readFileSync(`${DATA_DIR}/R_01.EEX`);
  const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  const offs = sections(d);
  return section(d, offs[7]!, d.length, true);
}

/** gameLoop가 R_01.EEX 밖의 파일을 읽으려 하면 멈추도록(테스트를 짧게 묶음). S 파일은 애초에 읽지 않는다. */
class OnlyFile implements GameFiles {
  private readonly inner: GameFiles;
  private readonly allow: string;
  constructor(inner: GameFiles, allow: string) {
    this.inner = inner;
    this.allow = allow;
  }
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() !== this.allow) throw new Error(`bounded-stop: ${name}`);
    return this.inner.read(name);
  }
}

describe.skipIf(!hasDataDir)('R_01 마을 자유 행동(섹션7)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('하후돈에게 말을 걸면 그의 트리거(TALK)가 실행되고, 입력 대기로 돌아간다(다시 말 걸면 재실행)', async () => {
    const trigs = readR01Section7();
    const state = new GameState();
    let talked = 0;
    const renderer = new FakeRenderer({
      freeRoamDriver: async (session: FreeRoamSession) => {
        expect(session.talkTargets.some((t) => t.personId === HD)).toBe(true);
        await session.talkTo(HD);
        talked++;
        await session.talkTo(HD); // 다시 말 걸기 — 매번 트리거 재실행(9.0)
        talked++;
        await session.talkTo(NO_TRIGGER_ID); // 트리거 없는 인물 — 아무 일도 없음
        await session.sortie();
      },
    });
    await runSection(trigs, { state, renderer });
    expect(talked).toBe(2);
    const hdLines = renderer.dialogTexts.filter((t) => t.includes('맹덕, 전의 황건적'));
    expect(hdLines.length).toBe(2); // 말 건 횟수만큼 대사가 다시 나온다
    // 트리거 없는 인물에게 말 걸어도 대사는 없다 — turnTowardHero/restoreDir만 호출된다.
    const turnCalls = renderer.calls.filter((c) => c.method === 'turnTowardHero').map((c) => c.args[0]);
    expect(turnCalls).toContain(NO_TRIGGER_ID);
    const restoreCalls = renderer.calls.filter((c) => c.method === 'restoreDir').map((c) => c.args[0]);
    expect(restoreCalls).toContain(NO_TRIGGER_ID);
    // 출진 트리거 본문: SET_GAME_MODE 0 → TALK "출진하라!" → SORTIE_DLG(hide) → FADE_OUT → BGM 정지 → RETURN_TO_GAME.
    expect(state.gameMode).toBe(0);
    expect(renderer.calls.some((c) => c.method === 'setTownPanel' && c.args[0] === false)).toBe(true);
  });

  it('출진하면 섹션이 끝나고(RETURN_TO_GAME), 다음 시나리오(S 파일)로 진행된다', async () => {
    const files = new OnlyFile(new NodeGameFiles(DATA_DIR), 'R_01.EEX');
    const state = new GameState();
    state.scenarioN = 2; // R_01
    const renderer = new FakeRenderer(); // 기본 드라이버: 대기 목록 순서대로 말 걸고 출진
    const scenarios: { n: number; name: string }[] = [];
    const halts: string[] = [];
    await runGameLoop(files, renderer, state, {
      onScenario: (n, name) => scenarios.push({ n, name }),
      onHalt: (reason) => halts.push(reason),
    });
    expect(scenarios.some((s) => s.n === 2 && s.name === 'R_01.EEX')).toBe(true);
    expect(scenarios.some((s) => s.n === 3 && s.name.startsWith('S_01'))).toBe(true); // 홀수 n=3 → 전투(스텁)
    expect(state.scenarioN).toBe(4); // 승리(FakeRenderer 기본) → n+1
    // R_02.EEX를 읽으려다 OnlyFile이 막아 halt — 테스트 범위를 R_01 하나로 묶기 위한 장치일 뿐, 실패가 아니다.
    expect(halts.some((h) => h.includes('R_02.EEX'))).toBe(true);
  });
});
