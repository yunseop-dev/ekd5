// S_00(영천 전투) 2턴 대사: 허자장 TALK_TO(0x15, 주작 소환 직전의 도발)와 허자장 튜토리얼(0x10, `0x4354f9`)이
// 헤드리스 실행에서 대사·시연 호출로 나오는지(실제 데이터). 근거: ekd5-battle-notes-map.md 10절.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import type { TutorialDemo } from '../../src/scene/renderer.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, originalTutorialText, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

interface Snapshot {
  pos: Record<number, { x: number; y: number; slot: number }>;
}

// 원본이 없으면 아래 describe 전체를 건너뛰므로 글을 읽지 않는다.
const T = hasDataDir ? originalTutorialText() : () => '';
/** 선택지 글의 첫 줄(번호를 뗀 것). */
const firstLine = (va: number): string => T(va).split('\n')[0]!.replace(/^\d\./, '');

async function runS00(tutorialAnswers: number[]): Promise<{ renderer: FakeRenderer; snap: Snapshot }> {
  const state = new GameState();
  state.scenarioN = 1;
  let snap: Snapshot | null = null;
  let answerIdx = 0;
  const renderer = new FakeRenderer({
    chooseByText: (lines) => {
      if (lines[0] === firstLine(0x496e94) || lines[0] === firstLine(0x496ccc)) return tutorialAnswers[answerIdx++] ?? 0;
      return undefined;
    },
    battleDriver: async (session, controls) => {
      if (session.turn === 1 && !snap) {
        snap = {
          pos: Object.fromEntries(
            [0, 32, 157].map((id) => {
              const u = session.unitOfPerson(id)!;
              return [id, { x: u.x, y: u.y, slot: u.slot }];
            }),
          ),
        };
        for (const id of [146, 147]) session.unitOfPerson(id)!.hp = 0;
        await controls.unitActionDone();
      }
    },
  });
  await runGameLoop(new StopAtR01(), renderer, state, {});
  expect(snap).not.toBeNull();
  return { renderer, snap: snap! };
}

const dialogs = (r: FakeRenderer) => r.calls.filter((c) => c.method === 'showDialog').map((c) => c.args as [number | undefined, string, string]);
const demos = (r: FakeRenderer) => r.calls.filter((c) => c.method === 'battleTutorial').map((c) => (c.args as [TutorialDemo])[0]);

describe.skipIf(!hasDataDir)('S_00 허자장 TALK_TO·튜토리얼(헤드리스)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('TALK_TO: 허자장(등장 전)이 화자인 대사 → 이어서 주작 소환', async () => {
    const { renderer } = await runS00([0, 0, 0, 0]);
    const calls = renderer.calls;
    // 글은 S_00 스크립트의 것이라 옮기지 않고, 허자장이 화자인 첫 대사로 찾는다.
    const i = calls.findIndex((c) => c.method === 'showDialog' && c.args[0] === 157);
    expect(i).toBeGreaterThan(0);
    expect(calls[i]!.args.slice(0, 2)).toEqual([157, '허자장']);
    // 이때 허자장은 아직 등장 전(맵 위 아님) → A·B 둘 다 맵에 없어 화자 B(157)로 대사창만 뜬다(`0x45b8de`), 화면 이동 없음.
    expect(calls[i - 1]!.method).not.toBe('battleScrollTo');
    // 다음 대사는 관우 "응?"·장비 "누구냐?", 그 뒤 주작(MCALL 재생).
    const iSummon = calls.findIndex((c) => c.method === 'battleSummonPlay');
    expect(i).toBeLessThan(iSummon);
    expect(renderer.unimplementedOps.filter((u) => u.op === 0x15 || u.op === 0x10)).toEqual([]);
  });

  it('전투 중 TALK: 화자 유닛이 맵 위면 대사 직전에 그 칸으로 화면을 옮긴다', async () => {
    const { renderer } = await runS00([1]);
    const calls = renderer.calls;
    const i = calls.findIndex((c) => c.method === 'showDialog' && c.args[1] === '장비' && String(c.args[2]).startsWith('안되겠군'));
    expect(i).toBeGreaterThan(0);
    expect(calls[i - 1]!.method).toBe('battleScrollTo');
  });

  it('튜토리얼 끝까지: 4부 대사·시연, 흰 테두리가 조조·유비 칸에 멈춘다', async () => {
    const { renderer, snap } = await runS00([0, 0, 0, 0]);
    const d = dialogs(renderer);
    const texts = d.map((x) => x[2]);
    const iStart = texts.indexOf(T(0x496cf0));
    const iEnd = texts.indexOf(T(0x496c90));
    expect(iStart).toBeGreaterThan(0);
    expect(iEnd).toBeGreaterThan(iStart);
    // 1~4부의 끝 대사
    for (const t of [0x4971f8, 0x4975d8, 0x497a08, 0x497efc].map(T)) {
      expect(texts.slice(iStart, iEnd)).toContain(t);
    }
    expect(d[iStart]![0]).toBe(157);
    expect(d[iStart + 1]![0]).toBe(0); // 조조의 대답
    // 테두리: 허자장 칸에서 오른쪽 1·아래 6 → 조조, 왼쪽 1 → 유비(원작 S_00 배치 그대로 맞아떨어진다).
    const steps = demos(renderer);
    let cur: { x: number; y: number } | null = null;
    const infoAt: { slot: number; at: { x: number; y: number } | null }[] = [];
    for (const st of steps) {
      if (st.kind === 'cursor') cur = { x: st.x, y: st.y };
      if (st.kind === 'unitInfo') infoAt.push({ slot: st.slot, at: cur });
    }
    const sou = snap.pos[0]!;
    const ryu = snap.pos[32]!;
    expect(infoAt[0]).toEqual({ slot: sou.slot, at: { x: sou.x, y: sou.y } });
    expect(infoAt[1]).toEqual({ slot: ryu.slot, at: { x: ryu.x, y: ryu.y } });
    expect(steps.filter((s) => s.kind === 'moveRange')).toEqual([
      { kind: 'moveRange', slot: ryu.slot, own: false },
      { kind: 'moveRange', slot: sou.slot, own: true },
      { kind: 'moveRange', slot: sou.slot, own: true },
    ]);
    expect(steps.some((s) => s.kind === 'actionMenu')).toBe(true);
    expect(steps.some((s) => s.kind === 'terrainInfo')).toBe(true);
    // 조조 이동 시연 뒤 원래 칸으로 되돌아와 있다(이동 취소 `0x437260`).
    expect(snap.pos[0]).toEqual(sou);
    // 몸짓은 UNIT_ANIM(0x50) 연출로 나온다.
    expect(renderer.calls.some((c) => c.method === 'battleUnitAnim' && c.args[0] === snap.pos[157]!.slot && c.args[1] === 5)).toBe(true);
  });

  it('튜토리얼 거절: 조조의 거절 대사 → 허자장 작별, 시연 없음', async () => {
    const { renderer } = await runS00([1]);
    const texts = dialogs(renderer).map((x) => x[2]);
    const i = texts.indexOf(T(0x496cf0));
    // 시작 → 조조 → 첫출진 2줄 → 조조의 사양 → 허자장 → 작별
    expect(texts.slice(i, i + 7)).toEqual([0x496cf0, 0x496d0c, 0x496d44, 0x496d88, 0x496ee0, 0x496f30, 0x496c90].map(T));
    expect(demos(renderer)).toEqual([]);
  });

  it('1부만 듣고 그만: 마무리 대사 뒤 작별', async () => {
    const { renderer } = await runS00([0, 1]);
    const texts = dialogs(renderer).map((x) => x[2]);
    const i = texts.indexOf(T(0x4971f8));
    // 1부 끝 → 더 듣겠느냐 → 조조의 마무리 → 허자장의 마무리
    expect(texts.slice(i, i + 4)).toEqual([0x4971f8, 0x496cb0, 0x496f7c, 0x496fa0].map(T));
    expect(texts).not.toContain(T(0x497210));
  });
});
