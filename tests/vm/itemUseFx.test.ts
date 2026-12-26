// 도구 사용 공용 연출(`0x41ecb2`) 순서. 근거: 회복 `0x41f30c`·상태 회복 `0x41f546`(인자 0x2C)·인수 `0x41fb3c`.
import { describe, expect, it } from 'vitest';
import type { BattleSession } from '../../src/battle/session.js';
import { UnitStatus } from '../../src/battle/types.js';
import type { UnitFxStep } from '../../src/scene/renderer.js';
import { ITEM_USE_FRONT_TICKS, ITEM_USE_RAISE_TICKS, MEFF_ITEM_CURE, SE_ITEM_USE, itemUseMeff, presentItemUse } from '../../src/vm/itemUseFx.js';

function fakeSession(): BattleSession {
  const units = [
    { slot: 0, status: UnitStatus.OnMap, x: 3, y: 4 },
    { slot: 1, status: UnitStatus.OnMap, x: 4, y: 4 },
  ];
  return { units } as unknown as BattleSession;
}

function recorder(withFx: boolean) {
  const calls: string[] = [];
  const r = {
    playSe: (id: number) => void calls.push(`se ${id}`),
    wait: async (ms: number) => void calls.push(`wait ${ms}`),
    battleEffect: async (id: number, x: number, y: number) => void calls.push(`meff ${id} ${x},${y}`),
    battleUnitFx: withFx ? async (step: UnitFxStep) => void calls.push(`fx ${step.kind}`) : undefined,
  };
  return { r, calls };
}

describe('도구 사용 연출(0x41ecb2)', () => {
  it('앞모습 + 아이콘 5틱 → SE 0x29 → 만세 + 아이콘 10틱 → 대상에 16틱 스며듦 → (인자 ≠ 0xFF 면) MEFF', async () => {
    const { r, calls } = recorder(true);
    await presentItemUse(r, fakeSession(), 0, 1, 0, MEFF_ITEM_CURE);
    expect(calls).toEqual(['fx itemUseFront', `se ${SE_ITEM_USE}`, 'fx itemUseRaise', `meff ${MEFF_ITEM_CURE} 4,4`]);
  });

  it('회복·MP·경험치·인수는 인자 0xFF(MEFF 없음), 그림 단계가 없는 renderer 도 같은 시간을 기다린다', async () => {
    const { r, calls } = recorder(false);
    await presentItemUse(r, fakeSession(), 0, 0, 0, itemUseMeff({}));
    expect(calls).toEqual([`wait ${ITEM_USE_FRONT_TICKS * 50}`, 'se 41', `wait ${ITEM_USE_RAISE_TICKS * 50}`]);
    expect(itemUseMeff({ clearAilments: 0x08 })).toBe(0x2c);
    expect(itemUseMeff({ clearAilments: 0 })).toBeNull();
  });
});
