// 원작 영상 대조(compare-s01 part-a D-E1·N5, part-c C07) 회귀 테스트. 실제 S_01/S_02 를 시작 번호 점프로 돌리고
// 플레이어는 아무것도 하지 않는다(턴 종료만).
// - C07: S_02 우군 유비·장비·관우·도겸·보병(스크립트 AI 0 = 내부 3, `0x43d39e`)은 이동력 안에 칠 적이 없으면 제자리다.
//   적(여포 등 AI 2, 동탁군 AI 0)도 움직이지 않는다. 우군이 움직이기 시작하는 것은 스크립트 트리거(아군이 x 7~13 에
//   들어오면 UNIT_SET_AI 3(목표 여포)·1)다 — 원작 영상 1758~1966 s(1~6턴 정지) → 7턴 「때가 되었군」.
// - D-E1: S_01 화웅(AI 1)이 1턴 적군 차례에 정보를 대각선 칸에서 치면 COND_ADJACENT(134, 아군 아무나, 1)(`0x45cfc3`, 주변
//   8칸)가 참이 되어 「내 이름은 화웅!」이 나온다(원작 195~198 s).
// - N5: 화웅 → 정보 명중 100%(원작 195.5 s) = 순발 사다리 90% + 무명장갑(0x27 명중 +10, `0x43d7bc`).
import { describe, expect, it } from 'vitest';
import { runAiPhase } from '../../src/battle/battleActions.js';
import type { BattleSession } from '../../src/battle/session.js';
import type { BattlePhaseControls } from '../../src/vm/executor.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import { attackPreview } from '../../src/scene/battleUi/preview.js';
import { runFile } from '../../src/vm/executor.js';
import { restoreStateForScenarioJump } from '../../src/vm/scenarioRestore.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

async function setup(jumpN: number): Promise<{ files: NodeGameFiles; state: GameState }> {
  const files = new NodeGameFiles(DATA_DIR);
  const state = new GameState();
  const master = parseMaster(await files.read('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(await files.read('HEXZMAP.E5')));
  state.loadImsg(parseImsg(await files.read('IMSG.E5')));
  await restoreStateForScenarioJump(files, state, jumpN);
  state.scenarioN = jumpN;
  return { files, state };
}

/** 실전 AI(battleActions.runAiPhase)로 우군·적 차례를 돌리고, 유닛 행동마다 트리거 검사(`0x45d5f7` 흉내). */
async function realAi(session: BattleSession, kind: 'ally' | 'enemy', controls: BattlePhaseControls): Promise<void> {
  await runAiPhase(session, kind, {
    onUnitActed: async () => {
      if (!controls.ended) await controls.unitActionDone();
    },
  });
}

type Snap = Map<number, string>;
function snapshot(s: BattleSession, pred: (slot: number) => boolean): Snap {
  const m: Snap = new Map();
  for (const u of s.units) if (u.status === 2 && pred(u.slot)) m.set(u.personId, `${u.x},${u.y}`);
  return m;
}

const LIU_BEI = 32;
const ZHANG_FEI = 33;
const GUAN_YU = 3;
const TAO_QIAN = 145;

describe.skipIf(!hasDataDir)('S_02 호로관: 플레이어가 기다리면 1~6턴 우군·적 모두 제자리(C07)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('1~6턴 정지, 7턴에 아군이 x≤13 에 들어간 뒤 우군 차례에 「때가 되었군」', async () => {
    const { files, state } = await setup(5);
    const snaps: { turn: number; npc: Snap }[] = [];
    const dialogTurn = new Map<string, number>();
    let session: BattleSession | null = null;
    class R extends FakeRenderer {
      override beginBattle(s: BattleSession): void {
        session = s;
        super.beginBattle(s);
      }
      override async showDialog(...args: Parameters<FakeRenderer['showDialog']>): Promise<void> {
        const text = String(args[2]);
        for (const key of ['때가 되었군', '나도 나가 볼까', '전군 돌격', '슬슬 나도 공격']) {
          if (text.includes(key) && !dialogTurn.has(key)) dialogTurn.set(key, session?.turn ?? -1);
        }
        return super.showDialog(...args);
      }
    }
    const renderer = new R({
      battleDriver: async (s, controls) => {
        snaps.push({ turn: s.turn, npc: snapshot(s, (slot) => slot >= 15) });
        if (s.turn === 6) {
          // 7턴: 원작처럼 아군 한 부대가 x 13 으로 들어간다(이동 연출 대신 칸만 옮김 — 주입).
          const cao = s.units.find((u) => u.slot < 15 && u.status === 2)!;
          let placed = false;
          for (let y = 0; y < 20 && !placed; y++) {
            if (!s.unitAt(13, y) && s.terrainAt(13, y) !== null) {
              cao.x = 13;
              cao.y = y;
              placed = true;
            }
          }
          expect(placed).toBe(true);
        }
        if (s.turn >= 7) controls.forceOutcome('win');
      },
      battleAiDriver: realAi,
    });
    await runFile(await files.read('S_02.EEX'), { state, renderer }, 'S_02.EEX');

    expect(snaps.map((x) => x.turn).slice(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    // C01: 원작도 「작전개시」 → 「아군 차례 제 1턴」 → 유비 대사다(0x450dd9 는 1턴에도 배너 0x44cc86 을 무조건 부른다.
    // 4fps 프레임 compare-s01/part-c/img/orig_t1729-1738_contact_4fps.jpg — 2초 간격 표본이 배너를 놓쳤던 것).
    const calls = renderer.calls;
    const iStart = calls.findIndex((c) => c.method === 'battleStartBanner');
    const iBanner1 = calls.findIndex((c) => c.method === 'battleTurnBanner' && c.args[0] === 'player' && c.args[1] === 0);
    const iLiu = calls.findIndex((c) => c.method === 'showDialog' && String(c.args[2]).includes('저 앞에 동탁이 있다'));
    expect(iStart).toBeGreaterThanOrEqual(0);
    expect(iBanner1).toBeGreaterThan(iStart);
    expect(iLiu).toBeGreaterThan(iBanner1);
    const first = snaps[0]!.npc;
    for (const id of [LIU_BEI, ZHANG_FEI, GUAN_YU, TAO_QIAN, 119]) expect(first.has(id)).toBe(true);
    // 2~7턴 시작(= 1~6턴 동안의 우군·적 차례 뒤) 위치가 1턴 시작과 같다.
    for (const sn of snaps.slice(1, 7)) expect([...sn.npc.entries()]).toEqual([...first.entries()]);
    // 「때가 되었군」「나도 나가 볼까」는 7턴(턴 6, 0부터) 우군 차례 — 그 전에는 나오지 않는다.
    expect(dialogTurn.get('때가 되었군')).toBe(6);
    expect(dialogTurn.get('나도 나가 볼까')).toBe(6);
    // 7턴 우군 차례 뒤에는 유비·장비·관우가 여포 쪽으로 움직였다(UNIT_SET_AI 3, 목표 119 → 내부 0 추적).
    const after = snaps[7]!.npc;
    expect([LIU_BEI, ZHANG_FEI, GUAN_YU].some((id) => after.get(id) !== first.get(id))).toBe(true);
  });
});

describe.skipIf(!hasDataDir)('S_01 사수관: 화웅 대각선 공격 → 「내 이름은 화웅!」(D-E1), 명중 100%(N5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('화웅 → 정보 미리보기 명중 100%(무명장갑 +10)', async () => {
    const { files, state } = await setup(3);
    let hit: number | null = null;
    const renderer = new FakeRenderer({
      battleDriver: async (s, controls) => {
        if (s.turn === 0 && hit === null) {
          const hua = s.unitOfPerson(134)!;
          const cheng = s.unitOfPerson(98)!;
          hit = attackPreview(s, hua.slot, cheng.slot)!.hitRate;
        }
        controls.forceOutcome('win');
      },
      battleAiDriver: realAi,
    });
    await runFile(await files.read('S_01.EEX'), { state, renderer }, 'S_01.EEX');
    expect(hit).toBe(100);
  });

  it('1턴 적군 차례에 화웅이 아군에 붙으면(대각선 포함) 2턴 전에 화웅 대사가 나온다', async () => {
    const { files, state } = await setup(3);
    // 시드 고정: 기본 시드는 Date.now() 라 실행마다 AI 행동(난수)이 달라진다. 시드 40개를 돌리면 2개(79191, 293004)에서
    // 화웅이 1턴에 아군 옆으로 오지 않아 이 테스트가 가끔 실패했다. 원작 영상(195~198 s)과 같은 모양이 나오는 시드 하나로 고정한다.
    state.nextBattleSeed = 1;
    let session: BattleSession | null = null;
    let huaTurn: number | null = null;
    let huaDiag = false;
    class R extends FakeRenderer {
      override beginBattle(s: BattleSession): void {
        session = s;
        super.beginBattle(s);
      }
      override async showDialog(...args: Parameters<FakeRenderer['showDialog']>): Promise<void> {
        if (String(args[2]).includes('내 이름은 화웅') && huaTurn === null && session) {
          huaTurn = session.turn;
          const hua = session.unitOfPerson(134)!;
          huaDiag = session.units.some(
            (u) => u.status === 2 && u.slot < 35 && u.hp > 0 && Math.abs(u.x - hua.x) === 1 && Math.abs(u.y - hua.y) === 1,
          );
        }
        return super.showDialog(...args);
      }
    }
    const renderer = new R({
      battleDriver: async (s, controls) => {
        if (s.turn >= 1) controls.forceOutcome('win');
      },
      battleAiDriver: realAi,
    });
    await runFile(await files.read('S_01.EEX'), { state, renderer }, 'S_01.EEX');
    expect(huaTurn).toBe(0);
    // 원작 영상과 같은 모양(정보를 대각선 칸에서 공격)인지도 남긴다.
    expect(huaDiag).toBe(true);
  });
});
