// 물리 공격 한 번의 27단계(`0x404849`, 단계 표 `0x405a8a`, 갈래 표 `0x405a62`)를 틱 단위로 늘어놓은 순수 계획. 단계마다 그림을 그리고 1틱
// 기다린다(`0x405a47`). 그리기는 PixiRenderer.playStrike 가 맡는다. 1틱 = 50 ms.
//
//  단계  하는 일
//  0     전투 틱 +1, 공격자 평소 모습(`0x4049ca`)
//  2     ATK 첫 장 + 휘두름 소리(`0x404b68`)
//  8     전투 틱 +1, 준비 그림(궁병·궁기병만 둘째 장). 필살이면 SE33 뒤 1틱씩 여섯 번 밝힌다. **궁병·궁기병만** 8틱 더 멈춘다(`0x404ea6`)
//  12    ATK 둘째 장(`0x40501c`)
//  13    ATK 셋째 장 + 대상 반응 + 소리(`0x4050f6`): 맞음 = SPC 3 을 밀고 +12 밝힘(`0x4052a6`), 막음 = 막기 그림을 밀고 공격자를 본 채 남음
//  14    ATK 넷째 장. 맞음은 +12(`0x4054d2`), 필살이면 그 위에 노란 색조(`0x4054fa`)
//  15    반응 그림을 원래 색으로 제자리에(`0x40558c`)
//  17    숫자(`0x4056bf`), 이어서 함께 맞은 대상(`0x4044e6(17)`)
//  25    모두 평소 모습 — 숫자도 지워진다(`0x4058aa`), 이어서 함께 맞은 대상(`0x4044e6(25)`)
import { strikeNumber, strikeReactionSe, SE_CRIT_WINDUP } from '../vm/attackFx.js';
import type { StrikeResult } from '../battle/combat.js';

/** 그림에 차례로 거는 색 셈. 숫자 = 밝히기 `0x432970(n)`, 'yellow' = 색조 `0x432aee(15, 15, 4)`. */
export type ToneOp = number | 'yellow';

/** 필살 준비에서 거듭 밝히는 양(`0x404e01`: i / 2 + 1, i = 0..5). */
export const CRIT_LEVELS: readonly number[] = [1, 1, 2, 2, 3, 3];
/** 맞는 순간 밝히는 양(`0x4052a6`·`0x4054d2` push 0xc). */
export const HIT_FLASH = 12;

export interface StrikeReaction {
  pose: 'hit' | 'guard';
  /** 공격자 반대쪽으로 밀리는 거리(px). */
  push: number;
  tone: readonly ToneOp[];
}

export interface StrikeStep {
  /** 원작 단계 번호. */
  stage: number;
  /** 이 장면을 보이는 틱 수(0 = 다음 장면과 같은 때). */
  ticks: number;
  /** 전투 틱(깜빡임·걷기 그림)을 하나 올린다. */
  clock?: true;
  /** 공격자 그림: 평소 모습 또는 ATK 방향 n 째 장. 없으면 그대로 둔다. */
  attacker?: { frame: 'still' | 0 | 1 | 2 | 3; tone: readonly ToneOp[] };
  /** 반응을 바꿀 대상: 0 = 첫 대상, 1.. = 함께 맞은 대상. */
  target?: { index: number; show: 'still' | StrikeReaction };
  /** 막은 대상이 공격자를 본 채로 남는다(`0x4379c9(대상, 공격자)`). */
  turnTarget?: true;
  number?: { index: number; value: number; mp: boolean };
  se?: number;
}

/** 단계 13·14 의 반응. 이미 쓰러진 대상은 평소 모습 그대로다(`0x40517d`). 막기는 필살과 상관없이 8px(`0x404200`). */
function reaction(kind: 'hit' | 'guard' | 'down', critical: boolean, stage: 13 | 14 | 15): 'still' | StrikeReaction {
  if (kind === 'down') return 'still';
  const moved = stage < 15;
  if (kind === 'guard') return { pose: 'guard', push: moved ? 8 : 0, tone: [] };
  const tone: ToneOp[] = moved ? [HIT_FLASH] : [];
  if (stage === 14 && critical) tone.push('yellow');
  return { pose: 'hit', push: moved ? (critical ? 8 : 4) : 0, tone };
}

function kindOf(s: Pick<StrikeResult, 'damage' | 'mpDamage' | 'targetHpBefore'>): 'hit' | 'guard' | 'down' {
  if (s.targetHpBefore <= 0) return 'down';
  return strikeNumber(s) ? 'hit' : 'guard';
}

/** 타격 하나의 장면 목록. archer = 궁병·궁기병 계열(`0x442203`), swingSe = 휘두름 소리. */
export function strikePlan(strike: StrikeResult, archer: boolean, swingSe: number): StrikeStep[] {
  const out: StrikeStep[] = [];
  const kind = kindOf(strike);
  const crit = strike.critical;
  const ready = archer ? 1 : 0;
  const readyTicks = 4 + (archer ? 8 : 0); // 8~11단계, 궁병·궁기병은 8틱 더
  out.push({ stage: 0, ticks: 2, clock: true, attacker: { frame: 'still', tone: [] } });
  out.push({ stage: 2, ticks: 6, attacker: { frame: 0, tone: [] }, se: swingSe });
  if (crit) {
    out.push({ stage: 8, ticks: 1, clock: true, attacker: { frame: ready, tone: [] }, se: SE_CRIT_WINDUP });
    CRIT_LEVELS.forEach((_, i) => {
      out.push({ stage: 8, ticks: i === CRIT_LEVELS.length - 1 ? readyTicks : 1, attacker: { frame: ready, tone: CRIT_LEVELS.slice(0, i + 1) } });
    });
  } else out.push({ stage: 8, ticks: readyTicks, clock: true, attacker: { frame: ready, tone: [] } });
  out.push({ stage: 12, ticks: 1, attacker: { frame: 1, tone: [] } });
  out.push({
    stage: 13,
    ticks: 1,
    attacker: { frame: 2, tone: [] },
    target: { index: 0, show: reaction(kind, crit, 13) },
    ...(kind === 'guard' && { turnTarget: true as const }),
    se: kind === 'down' ? 7 : strikeReactionSe(strike),
  });
  out.push({ stage: 14, ticks: 1, attacker: { frame: 3, tone: [] }, target: { index: 0, show: reaction(kind, crit, 14) } });
  out.push({ stage: 15, ticks: 2, target: { index: 0, show: reaction(kind, crit, 15) } });
  const shown = kind === 'hit' ? strikeNumber(strike) : null;
  out.push({ stage: 17, ticks: 0, ...(shown && { number: { index: 0, ...shown } }) });
  // 함께 맞은 대상은 하나씩: 4틱 뒤 제자리 반응 그림(밀림·번쩍임·돌아보기 없음) → 2틱 뒤 숫자와 소리. 쓰러져 있던 대상은 4틱만 지난다(`0x404618`).
  strike.others.forEach((o, i) => {
    out.push({ stage: 17, ticks: 4 });
    const k = kindOf(o);
    if (k === 'down') return;
    out.push({ stage: 17, ticks: 2, target: { index: i + 1, show: { pose: k, push: 0, tone: [] } } });
    const n = strikeNumber(o);
    // 소리는 첫 대상의 필살 여부(+0x604)를 따른다.
    out.push({ stage: 17, ticks: 0, se: strikeReactionSe({ ...o, critical: crit }), ...(n && { number: { index: i + 1, ...n } }) });
  });
  out.push({ stage: 17, ticks: 8 });
  out.push({ stage: 25, ticks: 0, attacker: { frame: 'still', tone: [] }, target: { index: 0, show: 'still' } });
  strike.others.forEach((_, i) => {
    out.push({ stage: 25, ticks: 4 });
    out.push({ stage: 25, ticks: 0, target: { index: i + 1, show: 'still' } });
  });
  out.push({ stage: 25, ticks: 2 });
  return out;
}

export const strikeTicks = (steps: readonly StrikeStep[]): number => steps.reduce((n, s) => n + s.ticks, 0);
