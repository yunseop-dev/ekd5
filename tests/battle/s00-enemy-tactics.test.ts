// S_00(영천 전투) 장보·장량의 책략(실제 데이터). 근거: ekd5-battle-notes-formula.md 10절.
// 1) 책략 목록 = 원작 규칙(`0x43a5d4`: 병과 습득 레벨 ≠ 0 이고 ≤ Lv, MP ≥ 소비) — 장보·장량(병과 30 도사, Lv5)은
//    둔병(습득 Lv5)·허탈(Lv3)·독연(Lv1)을 가진다. 그러나 AI 점수(`0x43b74e`)는 하강 책략(23~30)에 0 점을 주므로
//    AI 가 실제로 고르는 것은 독연뿐이다(사용자 기억 "허탈·둔병은 안 쓰고 독연을 썼다"와 같다).
// 2) 대상 진영(`0x4279e1` → `0x437ea6`): 공격 책략은 시전자와 다른 편, 지원 책략은 같은 편에만 효과가 난다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { aiCandidateTactics, planAiAction, usableTacticsOf } from '../../src/battle/ai.js';
import { castAt, resolveTacticCast, runAiPhase, type TacticCastResult } from '../../src/battle/battleActions.js';
import type { BattleSession } from '../../src/battle/session.js';
import { tacticAreaCells } from '../../src/battle/tactics.js';
import { Ailment, type BattleUnit, UnitStatus, isAllySide } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { parseMaster } from '../../src/data/master.js';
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

const ZHANG_BAO = 146;
const ZHANG_LIANG = 147;
const DUNBYEONG = 23; // 둔병(순발 하강, 효과 범위 1 = 십자)
const HEOTAL = 25; // 허탈(사기 하강, 효과 범위 1 = 십자)
const DOKYEON = 33; // 독연
const GUWONDAE = 41; // 구원대(아군 회복, 효과 범위 1 = 십자)

/** S_00 1턴 아군 페이즈에서 probe 를 한 번 돌리고, 장보·장량을 쓰러뜨려 전투를 끝낸다. */
async function withS00Turn1<T>(probe: (s: BattleSession) => T): Promise<T> {
  const state = new GameState();
  state.scenarioN = 1;
  state.nextBattleSeed = 0x5eed;
  let out: T | undefined;
  let done = false;
  const renderer = new FakeRenderer({
    battleDriver: async (session, controls) => {
      if (!done && session.turn === 1) {
        done = true;
        out = probe(session);
        for (const id of [ZHANG_BAO, ZHANG_LIANG]) session.unitOfPerson(id)!.hp = 0;
      }
      await controls.unitActionDone();
    },
  });
  await runGameLoop(new StopAtR01(), renderer, state, {}).catch(() => {});
  expect(done).toBe(true);
  return out as T;
}

/** (x,y) 에 있는 다른 유닛을 비키고 u 를 옮긴다(테스트 배치용). */
function place(s: BattleSession, u: BattleUnit, x: number, y: number): void {
  const other = s.unitAt(x, y);
  if (other && other !== u) {
    other.x = 0;
    other.y = 0;
  }
  u.x = x;
  u.y = y;
}

describe.skipIf(!hasDataDir)('S_00 장보·장량 책략(원작 목록·AI 선택·대상 진영)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const master = parseMaster(readFileSync(join(DATA_DIR, 'DATA.E5')));
  const nameOf = (id: number) => master.tactics[id]!.name;

  it('DATA.E5 병과 30(도사) 습득 레벨: 독연 1, 허탈 3, 둔병 5, 유혹 7 … — 이름까지 원본 표에서 확인', () => {
    expect(master.persons[ZHANG_BAO]!.classId).toBe(30);
    expect(master.persons[ZHANG_LIANG]!.classId).toBe(30);
    const learn = master.tactics.map((t, id) => [id, t.learnLevel[30]!] as const).filter(([, lv]) => lv > 0);
    expect(learn.map(([id, lv]) => `${nameOf(id)}${lv}`)).toEqual(['유혹7', '둔병5', '허탈3', '압박13', '욕설15', '독연1', '포박11', '소보급9']);
  });

  it('S_00 의 장보·장량은 Lv5 도사 — 원작 목록 규칙으로 둔병·허탈·독연, 그중 AI 후보는 독연뿐', async () => {
    const r = await withS00Turn1((s) =>
      [ZHANG_BAO, ZHANG_LIANG].map((id) => {
        const u = s.unitOfPerson(id)!;
        // 원작 규칙을 원본 표로 직접 계산: 습득 레벨 ≠ 0 && ≤ Lv && MP ≥ 소비.
        const expected = master.tactics
          .map((t, tid) => ({ t, tid }))
          .filter(({ t }) => t.learnLevel[u.classId]! !== 0 && t.learnLevel[u.classId]! <= u.level && u.mp >= t.mpCost)
          .map(({ tid }) => tid);
        return { classId: u.classId, level: u.level, list: usableTacticsOf(s, u), expected, ai: aiCandidateTactics(s, u) };
      }),
    );
    for (const x of r) {
      expect(x.classId).toBe(30);
      expect(x.level).toBe(5);
      expect(x.list).toEqual(x.expected);
      expect(x.list.map(nameOf)).toEqual(['둔병', '허탈', '독연']);
      expect(x.ai.map(nameOf)).toEqual(['독연']);
    }
  });

  it('범위 하강 책략이 유리해 보이는 배치(십자 안 아군 3명)에서도 AI 는 허탈·둔병이 아니라 독연을 고른다', async () => {
    const plans = await withS00Turn1((s) => {
      const bao = s.unitOfPerson(ZHANG_BAO)!; // (9,11), 모드 2(제자리)
      const liang = s.unitOfPerson(ZHANG_LIANG)!;
      place(s, liang, 1, 1); // 장량은 멀리
      // 장보에서 거리 2 인 십자 모양(허탈 사정 13·효과 1)에 조조 쪽 3명. 공격(사정 0 = 인접)은 닿지 않는다.
      const [p0, p1, p2] = [0, 32, 3].map((id) => s.unitOfPerson(id)!);
      place(s, p0!, 9, 9);
      place(s, p1!, 8, 9);
      place(s, p2!, 10, 9);
      for (const p of [p0!, p1!, p2!]) p.ailments = 0;
      bao.ailments = 0; // 1턴 시작 트리거가 적 전원을 혼란시킨다 — 혼란이면 AI 를 건너뛴다(0.11)
      const plan = planAiAction(s, bao.slot, s.rng);
      return { plan, ids: aiCandidateTactics(s, bao) };
    });
    expect(plans.plan.action).toBe('tactic');
    expect(plans.plan.tacticId).toBe(DOKYEON);
    expect(plans.ids).not.toContain(HEOTAL);
    expect(plans.ids).not.toContain(DUNBYEONG);
  });

  it('공격 범위 책략(허탈)은 범위 안의 자기 편(황건적)에게 효과가 없다', async () => {
    const r = await withS00Turn1((s) => {
      const bao = s.unitOfPerson(ZHANG_BAO)!;
      const cheng = s.unitOfPerson(0)!;
      const rebel = s.units.find((u) => u.personId === 474)!; // 황건적1(적 편)
      place(s, cheng, 9, 9);
      place(s, rebel, 8, 9); // 허탈 십자 안(중심 조조의 왼쪽)
      cheng.ailments = Ailment.Confusion; // 혼란 대상은 명중 100(0x43d84f)
      rebel.ailments = Ailment.Confusion;
      const before = { cheng: [...cheng.buffs], rebel: [...rebel.buffs] };
      const res = castAt(s, bao.slot, HEOTAL, { x: 9, y: 9 })!;
      return { res, before, after: { cheng: [...cheng.buffs], rebel: [...rebel.buffs] }, rebelSlot: rebel.slot, chengSlot: cheng.slot };
    });
    expect(r.res.targets.map((t) => t.slot)).toEqual([r.chengSlot]);
    expect(r.after.rebel).toEqual(r.before.rebel); // 자기 편은 그대로
    expect(r.after.cheng[4]).toBeLessThan(r.before.cheng[4]!); // 조조 사기 단계는 내려감
  });

  it('지원 범위 책략(구원대)은 범위 안의 상대 편에게 효과가 없다', async () => {
    const r = await withS00Turn1((s) => {
      const bao = s.unitOfPerson(ZHANG_BAO)!;
      const cheng = s.unitOfPerson(0)!;
      const rebel = s.units.find((u) => u.personId === 474)!;
      place(s, rebel, 9, 9);
      place(s, cheng, 10, 9);
      rebel.hp = 10;
      cheng.hp = 10;
      const g = s.grid!;
      const cells = tacticAreaCells(s.getTactics()[GUWONDAE]!.areaPattern, 9, 9, g.w, g.h);
      const res = resolveTacticCast(s, bao.slot, GUWONDAE, cells, s.rng);
      return { res, rebelHp: rebel.hp, chengHp: cheng.hp, rebelSlot: rebel.slot };
    });
    expect(r.res.targets.map((t) => t.slot)).toEqual([r.rebelSlot]);
    expect(r.rebelHp).toBeGreaterThan(10);
    expect(r.chengHp).toBe(10);
  });

  it('S_00 실전투(실제 AI 페이즈)에서 장보·장량이 쓴 책략은 모두 AI 후보(독연) 안에 있고, 효과는 상대 편에게만 났다', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    state.nextBattleSeed = 0xc0ffee;
    const casts: { caster: number; result: TacticCastResult }[] = [];
    let session: BattleSession | null = null;
    const renderer = new FakeRenderer({
      battleDriver: async (s, controls) => {
        session = s;
        if (s.turn >= 12) for (const id of [ZHANG_BAO, ZHANG_LIANG]) s.unitOfPerson(id)!.hp = 0; // 길어지면 끝낸다
        await controls.unitActionDone();
      },
      battleAiDriver: async (s, kind, controls) => {
        // 장보·장량을 매 페이즈 혼란에서 풀어 AI 를 돌게 한다(2턴 트리거가 맵 위 적 전원을 혼란시킨다).
        for (const id of [ZHANG_BAO, ZHANG_LIANG]) {
          const u = s.unitOfPerson(id);
          if (u && u.status === UnitStatus.OnMap) u.ailments = 0;
        }
        await runAiPhase(s, kind, {
          onTactic: (result) => {
            casts.push({ caster: s.units[result.casterSlot]!.personId, result });
          },
          onUnitActed: async () => {
            await controls.unitActionDone();
          },
        });
      },
    });
    await runGameLoop(new StopAtR01(), renderer, state, {}).catch(() => {});
    expect(session).not.toBeNull();
    const leaderCasts = casts.filter((c) => c.caster === ZHANG_BAO || c.caster === ZHANG_LIANG);
    for (const c of leaderCasts) {
      expect(c.result.tacticId).toBe(DOKYEON);
      for (const t of c.result.targets) expect(isAllySide(t.slot)).toBe(true);
    }
    // 모든 AI 책략(우군 포함)도 진영 규칙을 지킨다.
    for (const c of casts) {
      const fac = master.tactics[c.result.tacticId]!.targetFaction;
      for (const t of c.result.targets) {
        const same = isAllySide(t.slot) === isAllySide(c.result.casterSlot);
        if (fac === 0) expect(same).toBe(false);
        if (fac === 1) expect(same).toBe(true);
      }
    }
    expect(leaderCasts.length).toBeGreaterThan(0);
  }, 30000);
});
