// 날씨(전투 상태 B=0x4be480 의 +4 날씨 단계, +0x11 기후). 근거: ekd5-battle-notes-map.md 9장(날씨), formula 노트 0.9.
//
// - 단계(index) 0~5 는 BATTLE_SETUP 마지막 인자(tag34)가 그대로 들어간다(상태 +4). 화면·책략이 보는 "종류"는
//   기후 표 `0x498930[기후·6 + 단계]`(Weather_GetType 0x44c345)로 바꾼 값이다: 0 맑음, 1 흐림, 2 비, 3 큰비, 4 눈 [확인:
//   WEATHER.E5 5장 그림 내용과 일치].
// - 턴 변화(Weather_Change 0x44c102, 인자 0xFF): Battle_TurnLoop(0x450ff2~0x45101f)가 결과 0·턴 > 0 일 때 턴 시작마다
//   부른다(제한 턴 검사 뒤, Battle_OneTurn 앞). 함수는 인자와 상관없이 **먼저 Rand_Below(8)** 을 한 번 소비한다.
//     r = Rand_Below(8); v = 단계 + 1;
//     인자 < 6 이면 단계 = 인자(책략) / 아니면 v > r → v−1, v < r → v+1; v==0 → 5, v==7 → 0, 그 밖 단계 = v−1.
//   종류가 바뀌었으면 MEFF.E5[종류+0x34] 연출 → 날씨 그림 다시 읽기(0x44c061).
// - 날씨 책략(58~60, Tactic_Weather 0x4261c7): 성공했고 목표 단계가 지금 단계와 다를 때만 0x44c102(목표) — 같은 Rand_Below(8)
//   소비가 일어난다[확인: 0x4262c8].
import { computeCombatStats } from './combatStats.js';
import { LEARNABLE_TACTICS } from './exp.js';
import { hasEquipEffect } from './items.js';
import { weatherKindOf } from './tactics.js';
import type { BattleSession } from './session.js';
import type { Rng } from './rng.js';
import type { BattleSetup } from './types.js';

export const WEATHER_NAMES = ['맑음', '흐림', '비', '큰비', '눈'] as const;

/** 날씨 종류(0 맑음, 1 흐림, 2 비, 3 큰비, 4 눈). 2 이상이 악천후(불 책략 금지). */
export function currentWeatherKind(setup: Pick<BattleSetup, 'climate' | 'weatherStage'>): number {
  return weatherKindOf(setup.climate, setup.weatherStage);
}

export function weatherName(kind: number): string {
  return WEATHER_NAMES[kind] ?? '?';
}

export interface WeatherChange {
  fromStage: number;
  toStage: number;
  fromKind: number;
  toKind: number;
  /** 종류(그림)가 바뀌었는가 — 원작은 이때만 연출·그림 갱신을 한다. */
  kindChanged: boolean;
}

/**
 * Weather_Change(0x44c102) 재현. arg ≥ 6(턴 시작은 0xFF)이면 자연 변화, < 6 이면 그 단계로 바로 바꾼다.
 * 어느 쪽이든 Rand_Below(8) 을 정확히 한 번 소비한다.
 */
export function weatherChange(setup: Pick<BattleSetup, 'climate' | 'weatherStage'>, rng: Rng, arg = 0xff): WeatherChange {
  const r = rng.below(8);
  const fromStage = setup.weatherStage;
  const fromKind = currentWeatherKind(setup);
  let toStage: number;
  if ((arg & 0xff) < 6) {
    toStage = arg & 0xff;
  } else {
    let v = (fromStage + 1) & 0xff;
    if (v > r) v -= 1;
    else if (v < r) v += 1;
    toStage = v === 0 ? 5 : v === 7 ? 0 : v - 1;
  }
  setup.weatherStage = toStage;
  const toKind = currentWeatherKind(setup);
  return { fromStage, toStage, fromKind, toKind, kindChanged: fromKind !== toKind };
}

/** 턴 시작 처리(Battle_TurnLoop 0x45100b): 턴 0(첫 턴)은 바꾸지 않는다. 바꿨으면 결과를, 아니면 null. */
export function turnStartWeather(session: { turn: number; setup: BattleSetup; rng: Rng }): WeatherChange | null {
  if (session.turn <= 0) return null;
  return weatherChange(session.setup, session.rng, 0xff);
}

/**
 * 플레이어 책략 창에 오르는 책략(`0x467a14`)과 행동 메뉴 책략 단추(`0x43ffcd`~`0x4401fb`)의 공통 조건: 병과 습득 레벨 ≠ 0 이고 ≤ 레벨.
 * 장비 효과 0x33 이 있으면 상하좌우에 선 유닛(편을 가리지 않음)마다 **그 유닛의** 병과·레벨로 배운 책략도 더한다. MP·날씨·보옥은 보지
 * 않는다 — MP 가 모자란 줄은 회색으로 남고(`0x4679cd`), 나머지는 고른 뒤 띠 문구로 알린다(tactics.ts tacticCastReject).
 * AI 목록(`0x43a5d4`)은 0x33 을 보지 않는다(ai.ts usableTacticsOf).
 */
export function learnedTacticIds(session: BattleSession, slot: number): number[] {
  const u = session.units[slot];
  if (!u) return [];
  const from = [u];
  const { equipment } = computeCombatStats(u, session.getClasses(), session.getItems());
  if (hasEquipEffect(0x33, equipment)) {
    for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
      const n = session.unitAt(u.x + dx, u.y + dy);
      if (n) from.push(n);
    }
  }
  return session.getTactics().flatMap((t, id) => {
    const learned = from.some((v) => {
      const lv = t.learnLevel[v.classId] ?? 0;
      return lv !== 0 && lv <= v.level;
    });
    return id < LEARNABLE_TACTICS && learned ? [id] : [];
  });
}

/** 행동 메뉴 책략 단추를 켜는 조건. */
export function hasLearnedTactic(session: BattleSession, slot: number): boolean {
  return learnedTacticIds(session, slot).length > 0;
}
