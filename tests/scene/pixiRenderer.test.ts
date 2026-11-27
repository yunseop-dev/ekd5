// pixiRenderer.ts 의 순수 헬퍼만(결함 3 안전망). PixiRenderer 자체는 Pixi Application·canvas·window 가 필요해
// 여기서는 띄우지 않는다 — BattleFxView.clearOverride 쪽 테스트는 tests/scene/battleFxView.test.ts.
import { describe, expect, it } from 'vitest';
import { battleUnitKey } from '../../src/scene/pixiRenderer.js';

describe('battleUnitKey(결함 3 안전망)', () => {
  it('방향·상태이상·HP·칸·행동 끝 여부가 모두 같아야 같은 키', () => {
    const base = { dir: 0, ailments: 0, hp: 20, x: 3, y: 4, actionDone: false };
    expect(battleUnitKey(base)).toBe(battleUnitKey({ ...base }));
  });

  it('행동이 끝나면(actionDone) 키가 바뀐다 — 다음 프레임에 override() 가 저절로 지운다', () => {
    const base = { dir: 0, ailments: 0, hp: 20, x: 3, y: 4, actionDone: false };
    expect(battleUnitKey(base)).not.toBe(battleUnitKey({ ...base, actionDone: true }));
  });

  it('방향·상태이상·HP·칸 중 하나라도 바뀌면 키가 바뀐다', () => {
    const base = { dir: 0, ailments: 0, hp: 20, x: 3, y: 4, actionDone: false };
    expect(battleUnitKey(base)).not.toBe(battleUnitKey({ ...base, dir: 1 }));
    expect(battleUnitKey(base)).not.toBe(battleUnitKey({ ...base, ailments: 8 }));
    expect(battleUnitKey(base)).not.toBe(battleUnitKey({ ...base, hp: 19 }));
    expect(battleUnitKey(base)).not.toBe(battleUnitKey({ ...base, x: 4 }));
  });
});
