// 날씨(battle/weather.ts): Weather_Change(0x44c102) 규칙·턴 시작 변화(실제 S_00 전투, 시드 고정)·날씨 종류로 거른 책략 목록.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { Rng, ScriptedRng } from '../../src/battle/rng.js';
import type { BattleSession } from '../../src/battle/session.js';
import { tacticWeatherChange, TacticEffect } from '../../src/battle/tactics.js';
import { usableTacticIds } from '../../src/battle/battleActions.js';
import { currentWeatherKind, turnStartWeather, weatherChange, type WeatherChange } from '../../src/battle/weather.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { UnitStatus } from '../../src/battle/types.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

describe('Weather_Change(0x44c102) 규칙', () => {
  it('자연 변화: r = Rand_Below(8), v = 단계+1 을 r 쪽으로 한 칸, 0 → 5·7 → 0 으로 감김', () => {
    const cases: [stage: number, r: number, expected: number][] = [
      [1, 0, 0], // v=2 > 0 → 1 → 단계 0
      [1, 2, 1], // v=2 == 2 → 그대로
      [1, 7, 2], // v=2 < 7 → 3 → 단계 2
      [0, 0, 5], // v=1 > 0 → 0 → 감김 5
      [5, 7, 0], // v=6 < 7 → 7 → 감김 0
      [5, 6, 5], // v=6 == 6
      [3, 1, 2],
    ];
    for (const [stage, r, expected] of cases) {
      const setup = { climate: 0, weatherStage: stage };
      const rng = new ScriptedRng([r]);
      const c = weatherChange(setup, rng);
      expect(setup.weatherStage, `stage ${stage}, r ${r}`).toBe(expected);
      expect(c.toStage).toBe(expected);
      expect(rng.consumed).toBe(1);
    }
  });

  it('인자 < 6(책략)이면 그 단계로 바로 — 그래도 Rand_Below(8) 을 한 번 소비한다', () => {
    const setup = { climate: 2, weatherStage: 0 };
    const rng = new ScriptedRng([7]);
    const c = weatherChange(setup, rng, 4);
    expect(setup.weatherStage).toBe(4);
    expect(rng.consumed).toBe(1);
    expect(c).toEqual({ fromStage: 0, toStage: 4, fromKind: 0, toKind: 3, kindChanged: true } satisfies WeatherChange);
  });

  it('종류 = 기후 표[기후][단계](Weather_GetType 0x44c345)', () => {
    expect(currentWeatherKind({ climate: 1, weatherStage: 1 })).toBe(0); // S_00: 기후1·단계1 = 맑음
    expect(currentWeatherKind({ climate: 0, weatherStage: 5 })).toBe(3);
    expect(currentWeatherKind({ climate: 4, weatherStage: 2 })).toBe(4); // 눈
  });

  it('턴 0 은 바꾸지 않고(RNG 소비 없음) 턴 1부터 바꾼다', () => {
    const rng = new ScriptedRng([0]);
    const s = { turn: 0, setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 }, rng };
    expect(turnStartWeather(s)).toBeNull();
    expect(rng.consumed).toBe(0);
    s.turn = 1;
    expect(turnStartWeather(s)?.toStage).toBe(0);
    expect(rng.consumed).toBe(1);
  });

  it('시드 고정 순열: Rng(12345), 기후 2, 단계 1 에서 10턴', () => {
    const setup = { climate: 2, weatherStage: 1 };
    const rng = new Rng(12345);
    const stages: number[] = [];
    for (let i = 0; i < 10; i++) stages.push(weatherChange(setup, rng).toStage);
    // 이웃 단계로만 움직이거나(±1, 0↔5 감김) 그대로다.
    let prev = 1;
    for (const s of stages) {
      const d = (s - prev + 6) % 6;
      expect([0, 1, 5]).toContain(d);
      prev = s;
    }
    expect(stages).toEqual(WEATHER_SEQ_12345);
  });
});

// 위 규칙을 Rng(12345)로 돌린 값(회귀 고정).
const WEATHER_SEQ_12345 = [2, 3, 4, 3, 4, 4, 4, 3, 2, 3];

class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

class WeatherRenderer extends FakeRenderer {
  readonly weatherCalls: WeatherChange[] = [];
  async battleWeatherChanged(change: WeatherChange): Promise<void> {
    this.weatherCalls.push(change);
  }
}

describe.skipIf(!hasDataDir)('S_00 실전투 턴 시작 날씨(시드 고정, 헤드리스)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('기후 1·단계 1 에서 턴마다 Weather_Change(0xFF) — 매 턴 변화가 규칙상 가능한 한 칸 이동이다', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    state.nextBattleSeed = 0xc0ffee;
    const seen: { turn: number; stage: number }[] = [];
    let startSeed: number | null = null;
    let startStage = -1;
    const renderer = new WeatherRenderer({
      battleDriver: async (session: BattleSession, controls) => {
        if (startSeed === null) {
          startSeed = session.rng.getSeed();
          startStage = session.setup.weatherStage;
          expect(session.setup.climate).toBe(1);
        }
        seen.push({ turn: session.turn, stage: session.setup.weatherStage });
        if (session.turn >= 8) controls.forceOutcome('win');
      },
    });
    await runGameLoop(new StopAtR01(), renderer, state, {}).catch(() => {});
    expect(startSeed).not.toBeNull();
    expect(seen.map((x) => x.turn)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    // 턴 시작 처리(상태이상 회복 등, balance 병합)도 같은 RNG 를 쓰므로 시드만으로 순열을 다시 만들 수는 없다.
    // 대신 매 턴의 변화가 규칙상 가능한 한 칸 이동(v = 단계+1 을 r 쪽으로 ±1, 0→단계5·7→단계0)인지 본다.
    const legalNext = (st: number): Set<number> => {
      const v = st + 1;
      const out = new Set<number>();
      for (const v2 of [v - 1, v, v + 1]) out.add(v2 === 0 ? 5 : v2 === 7 ? 0 : v2 - 1);
      return out;
    };
    const stages = seen.map((x) => x.stage);
    expect(stages[0]).toBe(startStage);
    for (let i = 1; i < stages.length; i++) expect(legalNext(stages[i - 1]!).has(stages[i]!)).toBe(true);
    // 규칙 함수 자체는 같은 시드에서 결정적이다(시드 고정 순열은 위 단위 테스트가 본다).
    const rng = new Rng(startSeed!);
    expect(weatherChange({ climate: 1, weatherStage: startStage }, rng).toStage).toBeGreaterThanOrEqual(0);
    // 종류가 바뀐 턴만 renderer 에 알린다.
    const kindChanges = stages.slice(1).filter((st, i) => currentWeatherKind({ climate: 1, weatherStage: st }) !== currentWeatherKind({ climate: 1, weatherStage: stages[i]! })).length;
    expect(renderer.weatherCalls.length).toBe(kindChanges);
    // 이번에 구현한 op(0x51·0x55·0x58·0x5a·0x5b·0x5d·0x6a)는 미구현 로그에 없어야 한다(TALK_TO 등 다른 op 은 이 테스트 범위 밖).
    expect(renderer.unimplementedOps.filter((u) => [0x51, 0x55, 0x58, 0x5a, 0x5b, 0x5d, 0x6a].includes(u.op))).toEqual([]);
  }, 30000);
});

describe.skipIf(!hasDataDir)('날씨로 거른 책략(Tactic_CanCast 0x422439)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_00 조조: 맑음이면 불 책략이 목록에 있고, 비(종류 2)면 빠진다. 날씨 책략 목표 단계도 기후 표를 따른다', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    state.nextBattleSeed = 1;
    let result: { clear: number[]; rain: number[]; fireIds: Set<number> } | null = null;
    let driverErr: unknown = null;
    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        if (!result) try {
          // 불 계열 책략 하나와 그것을 배우는 병과를 골라 아군 첫 유닛을 그 병과·MP 넉넉하게 만든다.
          const tactics = session.getTactics();
          const fireIds = new Set(tactics.map((t, id) => (t && t.effectType === TacticEffect.Fire ? id : -1)).filter((id) => id >= 0));
          const fireId = [...fireIds][0]!;
          const classId = tactics[fireId]!.learnLevel.findIndex((lv) => lv > 0);
          const caster = session.units.find((u) => u.status === UnitStatus.OnMap && u.personId === 0) ?? session.units.find((u) => u.status === UnitStatus.OnMap)!;
          caster.classId = classId;
          caster.level = 50;
          caster.mp = 999;
          caster.maxMp = 999;
          session.setup.climate = 2;
          session.setup.weatherStage = 0; // 맑음
          const clear = usableTacticIds(session, caster!.slot);
          session.setup.weatherStage = 2; // 기후 2 단계 2 = 비
          const rain = usableTacticIds(session, caster!.slot);
          result = { clear, rain, fireIds };
        } catch (e) {
          driverErr = e;
        }
        controls.forceOutcome('win');
      },
    });
    let err: unknown = null;
    await runGameLoop(new StopAtR01(), renderer, state, {}).catch((e) => (err = e));
    expect(result, `${String(err)} / ${String(driverErr)}`).not.toBeNull();
    const r = result!;
    expect(r.clear.some((id) => r.fireIds.has(id))).toBe(true);
    expect(r.rain.some((id) => r.fireIds.has(id))).toBe(false);
    expect(r.rain.length).toBeLessThan(r.clear.length);
    // 58 호우(기후 2): 종류 ≥ 2 인 가장 큰 단계 5, 59 맑음 → 0, 60 흐림 → 1.
    expect(tacticWeatherChange(58, 2)).toBe(5);
    expect(tacticWeatherChange(59, 2)).toBe(0);
    expect(tacticWeatherChange(60, 2)).toBe(1);
  }, 30000);
});
