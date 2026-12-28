// GAME_END → 엔딩 → 게임 종료(원작 `0x42dcf0(0)`) → 다음에 켤 때 본 엔딩 기록·튜토리얼 혜택, 장수 전적(출진·퇴각) 세기.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resetGameState, runGameLoop } from '../../src/app/gameLoop.js';
import { deserializeGameState, serializeGameState } from '../../src/app/saveData.js';
import { Faction, UnitStatus } from '../../src/battle/types.js';
import { type Instruction, section, sections } from '../../src/data/eex.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { withdrawWithFx } from '../../src/vm/unitPresence.js';
import { GameEndSignal, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { SystemRecord } from '../../src/vm/systemRecord.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

class MemoryStore {
  readonly data = new Map<string, string>();
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.data.set(k, v);
  }
}

const R58 = 116;

describe.skipIf(!hasDataDir)('R_58 실제 대본 → 엔딩', () => {
  // 645 = 역사 루트. 간웅도 85 부터 n = 0(비교 0 = 이상), 그 밑은 n = 1(비교 1 = 미만), 가상 루트는 간웅도와 무관하게 n = 2.
  it.each([
    [true, 84, 1],
    [true, 85, 0],
    [true, 100, 0],
    [false, 0, 2],
    [false, 100, 2],
  ])('플래그 645 = %s, 간웅도 %i → 엔딩 %i, 끝나면 게임 종료', async (history, kanyuudo, n) => {
    const store = new MemoryStore();
    const state = new GameState();
    state.record = new SystemRecord(store);
    state.scenarioN = R58;
    state.flags[645] = history;
    state.kanyuudo = kanyuudo;
    const renderer = new FakeRenderer({});
    const log: string[] = [];
    await runGameLoop(new NodeGameFiles(DATA_DIR), renderer, state, { onHalt: () => log.push('halt'), onQuit: () => log.push('quit') });
    expect(renderer.calls.filter((c) => c.method === 'showEnding').map((c) => c.args)).toEqual([[n]]);
    expect(renderer.calls.at(-1)!.method).toBe('showEnding'); // 시작 메뉴·게임 오버로 가지 않는다
    expect(log).toEqual(['halt', 'quit']);
    expect(state.scenarioN).toBe(R58);
    expect(state.imsg.length).toBeGreaterThan(800); // 스태프 명단을 읽어 둔 뒤 연출한다

    // 다시 켜면(새 SystemRecord) 기록이 남아 있고 새 게임에도 이어진다.
    const again = new GameState();
    again.record = new SystemRecord(store);
    resetGameState(again);
    expect(again.record.hasEnding(n)).toBe(true);
    expect(again.record.clears).toBe(1);
  });
});

describe('장수 전적(+0x27 출진수, +0x29 퇴각수)', () => {
  it('동료만 세고 255 에서 멈춘다. 동료가 아닌 채 놓이면 0 으로 돌아간다', () => {
    const s = new GameState();
    s.partyMembers.add(5);
    for (let i = 0; i < 300; i++) s.countSortie(5);
    s.countRetreat(5);
    s.countSortie(6);
    s.countRetreat(6);
    expect(s.battleRecord(5)).toEqual({ sorties: 255, retreats: 1 });
    expect(s.battleRecord(6)).toEqual({ sorties: 0, retreats: 0 });
    s.partyMembers.delete(5);
    s.countSortie(5);
    expect(s.battleRecord(5)).toEqual({ sorties: 0, retreats: 0 });
  });

  it('세이브에 남고, 이 필드가 없던 세이브는 0 부터 센다', () => {
    const s = new GameState();
    s.partyMembers.add(1);
    s.countSortie(1);
    const saved = JSON.parse(JSON.stringify(serializeGameState(s))) as Record<string, unknown>;
    const load = (data: Record<string, unknown>): GameState => {
      const t = new GameState();
      deserializeGameState(data, t);
      return t;
    };
    expect(load(saved).battleRecord(1).sorties).toBe(1);
    delete saved['battleRecords'];
    expect(load(saved).battleRecord(1)).toEqual({ sorties: 0, retreats: 0 });
  });

  it.skipIf(!hasDataDir)('S_00 실제 전투: 출진 +1, 퇴각 +1, 이야기 퇴장은 세지 않는다', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    let seen = false;
    const renderer = new FakeRenderer({
      battleDriver: async (session) => {
        if (seen) return;
        seen = true;
        const u = session.unitOfPerson(0)!;
        expect(u.faction).toBe(Faction.Player);
        expect(state.battleRecord(0)).toEqual({ sorties: 1, retreats: 0 });
        await withdrawWithFx(state, renderer, session, u, { story: true, center: false }, false);
        expect(state.battleRecord(0).retreats).toBe(0);
        u.status = UnitStatus.OnMap;
        await withdrawWithFx(state, renderer, session, u, { story: false, center: false }, false);
        expect(state.battleRecord(0).retreats).toBe(1);
        await withdrawWithFx(state, renderer, session, u, { story: false, center: false }, false); // 이미 퇴각
        expect(state.battleRecord(0).retreats).toBe(1);
      },
    });
    const inner = new NodeGameFiles(DATA_DIR);
    const files = { read: async (n: string) => (n.toUpperCase() === 'R_01.EEX' ? Promise.reject(new Error('여기까지')) : inner.read(n)) };
    await runGameLoop(files, renderer, state, {});
    expect(seen).toBe(true);
  });
});

describe.skipIf(!hasDataDir)('후반 대본(R_42~45·S_42~45·R_58)의 명령', () => {
  it.each(['R_42', 'R_43', 'R_44', 'R_45', 'R_58', 'S_42', 'S_43', 'S_44', 'S_45'])('%s: 조건·명령마다 따로 실행해도 미구현 기록이 없다', async (name) => {
    const d = new Uint8Array(readFileSync(`${DATA_DIR}/${name}.EEX`));
    const offs = sections(d);
    const seen = new Set<string>();
    const missing = new Set<number>();
    for (const [i, o] of offs.entries()) {
      for (const t of section(d, o, offs[i + 1] ?? d.length, true)) {
        // IF(1) 안의 조건도 조건으로 센다.
        const ifConds = t.body.flatMap(([, op, args]) => (op === 1 ? [(args[0] as ['cond', Instruction])[1]] : []));
        for (const [isCond, list] of [[true, [...t.conds, ...ifConds]], [false, t.body]] as const) {
          for (const instr of list) {
            const op = instr[1];
            if (seen.has(`${isCond}${op}`) || op === 0 || op === 1 || op === 3) continue; // END·블록 표시·ELSE 는 구조
            seen.add(`${isCond}${op}`);
            const state = new GameState();
            const renderer = new FakeRenderer({});
            try {
              await runSection([{ at: 0, label: null, conds: isCond ? [instr] : [], body: isCond ? [] : [instr] }], { state, renderer });
            } catch (err) {
              if (err instanceof Error && !(err instanceof GameEndSignal)) throw err;
            }
            for (const u of state.unimplemented.values()) missing.add(u.op);
          }
        }
      }
    }
    expect(seen.size).toBeGreaterThan(5);
    expect([...missing]).toEqual([]);
  });
});
