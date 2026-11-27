// S_00(영천 전투) 2턴 대사: 허자장 TALK_TO(0x15, "하, 하, 하. 그렇다면 이걸로는 어떨까?")와 허자장 튜토리얼(0x10, `0x4354f9`)이
// 헤드리스 실행에서 대사·시연 호출로 나오는지(실제 데이터). 근거: ekd5-battle-notes-map.md 10절.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import type { TutorialDemo } from '../../src/scene/renderer.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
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

async function runS00(tutorialAnswers: number[]): Promise<{ renderer: FakeRenderer; snap: Snapshot }> {
  const state = new GameState();
  state.scenarioN = 1;
  let snap: Snapshot | null = null;
  let answerIdx = 0;
  const renderer = new FakeRenderer({
    chooseByText: (lines) => {
      if (lines[0] === '그건 고맙소.' || lines[0] === '꼭 부탁한다.') return tutorialAnswers[answerIdx++] ?? 0;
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
    const i = calls.findIndex((c) => c.method === 'showDialog' && c.args[2] === '하, 하, 하.\n그렇다면 이걸로는 어떨까?');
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
    const iStart = texts.indexOf('드디어 시작이군요.\n조조님.');
    const iEnd = texts.indexOf('그럼 저는 떠나겠습니다.\n흐흐흐.');
    expect(iStart).toBeGreaterThan(0);
    expect(iEnd).toBeGreaterThan(iStart);
    for (const t of ['기본 설명은 이상입니다.', '적군과 우군에 관한 설명은 이상입니다.', '부대 조작에 관한 설명은\n이상입니다.', '이상으로 모든 설명이 끝났습니다.']) {
      expect(texts.slice(iStart, iEnd)).toContain(t);
    }
    expect(d[iStart]![0]).toBe(157);
    expect(d[iStart + 1]![0]).toBe(0); // 조조 "오오, 아까 만난 관상가 노인장."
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
    const i = texts.indexOf('드디어 시작이군요.\n조조님.');
    expect(texts.slice(i, i + 7)).toEqual([
      '드디어 시작이군요.\n조조님.',
      '오오, 아까 만난 관상가 노인장.\n왜 이런 전장까지 오셨소?',
      '아니, 이것이 조조님의\n첫출진이라고 나중에 들었기에\n뒤를 쫓아왔지요.',
      '전장에서 기본적으로 유의해야 할 점\n등을 가르쳐 드릴 수 있었으면 해서요.\n어떻습니까? 조조님?',
      '아니, 그 마음은 고맙지만\n나도 조금은 병법을 배운 몸.\n가르침을 받을 필요는 없소.',
      '그렇군요. 역시 조조님.\n아니, 노인의 쓸데없는\n참견이라고 생각해 주십시오.',
      '그럼 저는 떠나겠습니다.\n흐흐흐.',
    ]);
    expect(demos(renderer)).toEqual([]);
  });

  it('1부만 듣고 그만: 마무리 대사 뒤 작별', async () => {
    const { renderer } = await runS00([0, 1]);
    const texts = dialogs(renderer).map((x) => x[2]);
    const i = texts.indexOf('기본 설명은 이상입니다.');
    expect(texts.slice(i, i + 4)).toEqual([
      '기본 설명은 이상입니다.',
      '다음 설명을 들으시겠습니까?',
      '음, 도움이 되었소.\n고맙소, 노인장.',
      '아니, 지식이라고 해 봐야 고작 이 정도.\n앞으로는 조조님 스스로 전투 속에서\n배워 가십시오.',
    ]);
    expect(texts).not.toContain('이어서 우군과 적군의 설명입니다.');
  });
});
