// 장비 효과·병과 분기 전수 대조에서 고친 것. 근거는 각 it 의 EXE 주소.
import { describe, expect, it } from 'vitest';
import { AiMode, aiActionOrder, planAiAction, usableTacticsOf } from '../../src/battle/ai.js';
import { castAt, runAiPhase } from '../../src/battle/battleActions.js';
import { type AttackResult, attackCommand, followUpTarget, resolveAttack } from '../../src/battle/combat.js';
import { equipEffectValue } from '../../src/battle/items.js';
import { Rng } from '../../src/battle/rng.js';
import { UnitStatus } from '../../src/battle/types.js';
import { hasDataDir } from '../helpers.js';
import { equipmentOf, itemOfEffect, setup } from './resultSetup.js';

/** 명중만 성공, 필살·연속 공격은 실패, 분산 0. */
class HitRng extends Rng {
  constructor() {
    super(1);
  }
  override percent(p: number): boolean {
    return p >= 50;
  }
  override below(n: number): number {
    return Math.min(2, n - 1);
  }
}

const weaponOf = (b: ReturnType<typeof setup>, code: number): number => b.session.getItems().findIndex((it) => it?.specialEffectCode === code);

/** 방천화극(0x2E)을 든 조조(5,5) — 첫 대상 foe(6,5) HP 1, foe2 는 옆칸. 공격 범위 패턴 1(보병 계열 3). */
function halberd() {
  const b = setup();
  b.sou.classId = 3; // 보병: 주변 8칸
  b.sou.equip.weaponId = weaponOf(b, 0x2e);
  expect(b.sou.equip.weaponId).toBeGreaterThanOrEqual(0);
  b.foe.hp = 1;
  Object.assign(b.foe2, { x: 5, y: 4 });
  return b;
}

describe.skipIf(!hasDataDir)('인도 공격 0x2E(`0x43cd53`·`0x43fc9d`)', () => {
  it('첫 대상을 쓰러뜨리면 범위 안 다른 적을 한 번 더 친다. 쓰러뜨리지 못하거나 장비가 없으면 한 번뿐', async () => {
    const b = halberd();
    const seen: number[] = [];
    const rs = await attackCommand(b.session, b.sou.slot, b.foe.slot, new HitRng(), (r) => void seen.push(r.targetSlot));
    expect(seen).toEqual([b.foe.slot, b.foe2.slot]);
    expect(rs).toHaveLength(2);
    expect(b.foe2.hp).toBeLessThan(200);
    expect(rs[1]!.counter?.attackerSlot).toBe(b.foe2.slot); // 둘째 공격은 반격도 받는다

    const alive = halberd();
    alive.foe.hp = 200;
    expect(await attackCommand(alive.session, alive.sou.slot, alive.foe.slot, new HitRng())).toHaveLength(1);
    const plain = halberd();
    plain.sou.equip.weaponId = null;
    expect(await attackCommand(plain.session, plain.sou.slot, plain.foe.slot, new HitRng())).toHaveLength(1);
  });

  it('둘째 공격에서 또 쓰러뜨려도 셋째는 없다', async () => {
    const b = halberd();
    b.foe2.hp = 1;
    const third = b.session.units.find((u) => u.slot === 37)!;
    Object.assign(third, { ...b.foe2, slot: 37, personId: 476, x: 4, y: 5, hp: 1, equip: { ...b.foe2.equip }, buffs: [...b.foe2.buffs] });
    const rs = await attackCommand(b.session, b.sou.slot, b.foe.slot, new HitRng());
    // 후보 = 위(foe2) → 왼쪽(third). 마지막 후보 third 를 친다.
    expect(rs.map((r) => [r.targetSlot, r.targetKilled])).toEqual([[b.foe.slot, true], [third.slot, true]]);
    expect(b.foe2.hp).toBe(1);
  });

  it('다음 대상은 범위 순서(상·우·하·좌·대각선)의 마지막 적. 같은 편과 HP 0 유닛은 세지 않는다', () => {
    const b = halberd();
    Object.assign(b.foe2, { x: 5, y: 4 });
    Object.assign(b.mate, { x: 4, y: 4 }); // 순서상 맨 뒤지만 같은 편
    const r = resolveAttack(b.session, b.sou.slot, b.foe.slot, new HitRng());
    expect(b.foe.hp).toBe(0);
    expect(followUpTarget(b.session, r)).toBe(b.foe2.slot);
    b.foe2.hp = 0;
    expect(followUpTarget(b.session, r)).toBeNull();
  });

  it('반격으로 쓰러뜨리면 이어 치지 않는다', async () => {
    const b = halberd();
    b.sou.hp = 200;
    b.foe.hp = 1;
    const rs = await attackCommand(b.session, b.foe.slot, b.sou.slot, new HitRng());
    expect(rs).toHaveLength(1);
    expect(b.foe.hp).toBe(0);
    expect(b.foe2.hp).toBe(200);
  });

  it('적 AI 도 같다. 트리거 검사(행동 끝)는 두 공격이 끝난 뒤 한 번', async () => {
    const b = halberd();
    b.foe.hp = 200;
    b.foe.classId = 3;
    b.foe.aiMode = AiMode.StationaryAttackOnly;
    b.foe.equip.weaponId = b.sou.equip.weaponId;
    b.sou.equip.weaponId = null;
    b.foe2.status = UnitStatus.Retreated;
    b.ally.status = UnitStatus.Retreated;
    b.sou.hp = 1;
    Object.assign(b.mate, { x: 6, y: 6 });
    Object.assign(b.session, { rng: new HitRng() });
    const log: string[] = [];
    await runAiPhase(b.session, 'enemy', {
      onBeforeAttack: () => void log.push('preview'),
      onAttack: (r: AttackResult) => void log.push(`hit${r.targetSlot}`),
      onUnitActed: () => void log.push('acted'),
    });
    expect(log).toEqual(['preview', `hit${b.sou.slot}`, `hit${b.mate.slot}`, 'acted']);
  });
});

describe.skipIf(!hasDataDir)('이동 장비', () => {
  it('적토마 0x21: 적의 ZOC 칸에서 멈추지 않는다(`0x439ef9`)', () => {
    const b = setup();
    Object.assign(b.sou, { x: 5, y: 5 });
    Object.assign(b.foe, { x: 6, y: 4 });
    const reach = (): number => {
      const r = b.session.moveRangeOf(b.sou.slot)!;
      let n = 0;
      for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (r.pathTo(x, y)) n++;
      return n;
    };
    const before = reach();
    b.sou.equip.accessoryId = itemOfEffect(b.session, 0x21);
    expect(reach()).toBeGreaterThan(before);
  });

  it('적로 0x22: 지나갈 수 있는 칸은 비용 1(`0x441930`)', () => {
    const b = setup();
    b.sou.classId = 3;
    const slow = b.session.getMoveTable()[1]!.moveCost.findIndex((c) => c > 1 && c < 255);
    b.session.grid!.terrain.fill(slow);
    b.foe.status = UnitStatus.Retreated;
    const reach = (): number => {
      const r = b.session.moveRangeOf(b.sou.slot)!;
      let n = 0;
      for (let y = 0; y < 10; y++) for (let x = 0; x < 10; x++) if (r.pathTo(x, y)) n++;
      return n;
    };
    const before = reach();
    b.sou.equip.accessoryId = itemOfEffect(b.session, 0x22);
    expect(reach()).toBeGreaterThan(before);
  });
});

describe.skipIf(!hasDataDir)('효과값(`0x407ee2`)·MP 절약', () => {
  it('같은 효과가 두 칸에 있으면 나중 칸 값: 의천검 15 + 가죽방패 10 → 10', () => {
    const b = setup();
    const items = b.session.getItems();
    const sword = items.findIndex((it) => it?.specialEffectCode === 0x35 && it.type < 14);
    const shield = items.findIndex((it) => it?.type === 0x35 && it.power === 10);
    expect([sword >= 0, shield >= 0]).toEqual([true, true]);
    b.sou.equip.weaponId = sword;
    expect(equipEffectValue(0x35, equipmentOf(b.session, b.sou))).toBe(15);
    b.sou.equip.accessoryId = shield;
    expect(equipEffectValue(0x35, equipmentOf(b.session, b.sou))).toBe(10);
  });

  it('AI 책략 목록은 백우선(0x31)을 보지 않고 원래 소비 MP 로 거른다(`0x43a679`)', () => {
    const b = setup();
    b.foe.classId = 24; // 책사
    b.foe.level = 50;
    b.foe.equip.accessoryId = itemOfEffect(b.session, 0x31);
    b.foe.mp = 200;
    const t = b.session.getTactics();
    const id = usableTacticsOf(b.session, b.foe).reduce((a, c) => (t[c]!.mpCost > t[a]!.mpCost ? c : a));
    b.foe.mp = t[id]!.mpCost - 1; // 절약(÷2)이면 충분하지만 원래 소비에는 1 모자란다
    expect(usableTacticsOf(b.session, b.foe)).not.toContain(id);
  });
});

describe.skipIf(!hasDataDir)('AI 순서', () => {
  it('행동 순번(`0x44fad1`): 요새 위 → 회복 필요 → 책략가(풍수사 제외) → 간접 → 기마 → 나머지, 안에서는 슬롯 순', () => {
    const b = setup();
    const base = b.foe;
    const mk = (slot: number, classId: number, x: number, hp = 200): void => {
      Object.assign(b.session.units[slot]!, { ...base, slot, personId: 480 + slot, classId, x, y: 0, hp, equip: { ...base.equip }, buffs: [...base.buffs] });
    };
    mk(35, 3, 0); // 보병
    mk(36, 9, 1); // 기병
    mk(37, 6, 2); // 궁병
    mk(38, 27, 3); // 풍수사 → 나머지
    mk(39, 24, 4); // 책사
    mk(40, 3, 5, 10); // 다침
    mk(41, 3, 6); // 요새
    b.session.grid!.terrain[6] = 20;
    expect(aiActionOrder(b.session, 'enemy')).toEqual([41, 40, 39, 37, 36, 35, 38]);
  });

  it('점수가 같은 대상은 공격 범위 순서에서 먼저 나온 쪽(`0x43ab99`): 위가 왼쪽보다 먼저', () => {
    const b = setup();
    b.foe2.status = UnitStatus.Retreated;
    b.ally.status = UnitStatus.Retreated;
    Object.assign(b.foe, { x: 5, y: 5, classId: 3, aiMode: AiMode.StationaryAttackOnly });
    // 슬롯이 앞선 sou 를 왼쪽, mate 를 위쪽에 둔다. 두 유닛의 능력을 같게 한다.
    Object.assign(b.mate, { ...b.sou, slot: b.mate.slot, personId: b.mate.personId, x: 5, y: 4, equip: { ...b.sou.equip }, buffs: [...b.sou.buffs] });
    Object.assign(b.sou, { x: 4, y: 5 });
    expect(planAiAction(b.session, b.foe.slot, new Rng(1)).targetSlot).toBe(b.mate.slot);
  });
});

describe.skipIf(!hasDataDir)('회귀(57)', () => {
  it('맞은 유닛의 행동·이동 완료를 지운다(`0x424e7f`)', () => {
    const b = setup();
    Object.assign(b.sou, { classId: 29, level: 50, mp: 100, maxMp: 100 });
    Object.assign(b.mate, { x: 5, y: 6, actionDone: true, moveDone: true });
    const r = castAt(b.session, b.sou.slot, 57, { x: 5, y: 6 });
    expect(r?.targets.map((t) => [t.slot, t.hit])).toEqual([[b.mate.slot, true]]);
    expect([b.mate.actionDone, b.mate.moveDone]).toEqual([false, false]);
    expect(b.session.controllableUnits().some((u) => u.slot === b.mate.slot)).toBe(true);
  });

  it('AI 도 이미 행동한 자기 편에게 쓰고, 순번을 다시 매겨 그 유닛이 한 번 더 움직인다(`0x43c0ae`·`0x43d4c5`)', async () => {
    const b = setup();
    // 요새 위라 먼저 행동하는 군주(foe2)와 옆의 주술사(foe). 플레이어는 멀리 있다.
    b.ally.status = UnitStatus.Retreated;
    b.mate.status = UnitStatus.Retreated;
    b.session.grid!.terrain[0] = 20;
    Object.assign(b.foe2, { classId: 0, x: 0, y: 0, aiMode: AiMode.Aggressive });
    const wall = b.session.getMoveTable()[0]!.moveCost.indexOf(255);
    for (const i of [2, 10, 11]) b.session.grid!.terrain[i] = wall; // 두 유닛을 구석에 가둔다
    Object.assign(b.foe, { classId: 45, level: 50, x: 1, y: 0, mp: 24, maxMp: 100, aiMode: AiMode.StationaryAttackOnly });
    Object.assign(b.sou, { x: 9, y: 9 });
    const acted: number[] = [];
    const cast: number[] = [];
    await runAiPhase(b.session, 'enemy', { onTactic: (r) => void cast.push(r.tacticId), onUnitActed: (slot) => void acted.push(slot) });
    expect(cast).toEqual([57]);
    expect(acted).toEqual([b.foe2.slot, b.foe.slot, b.foe2.slot]);
    expect(b.foe.mp).toBe(0);
  });
});
