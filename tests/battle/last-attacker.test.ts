// ITEM_GET 의 받는 사람 1027(0x403) = EKD5.EXE 객체 `0x4c0568` +4. 쓰는 곳은 셋뿐이다:
// 전투 시작 `0x457fbf`(0xFFFF), 물리 공격 시작 `0x4066d4`~`0x4066ef`(공격자 슬롯 < 35 일 때만, 반격도 같은 `0x406851`),
// 책략 시전 `0x4279c5`~`0x4279d6`(진영 무관). 읽는 곳 `0x4580d0` 은 맵 위이고 HP > 0 일 때만 돌려준다.
import { describe, expect, it } from 'vitest';
import { resolveTacticCast } from '../../src/battle/battleActions.js';
import { resolveAttack } from '../../src/battle/combat.js';
import { Rng } from '../../src/battle/rng.js';
import { Ailment, type BattleUnit } from '../../src/battle/types.js';
import type { Trigger } from '../../src/data/eex.js';
import { captureBattle, restoreBattleSession } from '../../src/vm/battleSnapshot.js';
import { checkBattleTriggers, runBattleSection, type BattlePhaseControls } from '../../src/vm/executor.js';
import { resolveUnitRef, UNIT_REF_LAST_ACTOR } from '../../src/vm/unitRefs.js';
import { bagCount } from '../../src/town/inventory.js';
import { hasDataDir } from '../helpers.js';
import { FakeRenderer, type FakeRendererOptions } from '../vm/fakeRenderer.js';
import { setup, type Setup } from './resultSetup.js';

const ITEM = 52;
const itemGet: Trigger = { at: 0, label: '', conds: [], body: [[0, 0x3d, [[23, ITEM], [73, 0], [38, 0], [2, UNIT_REF_LAST_ACTOR]]]] };

const receiver = (b: Setup): number | null => resolveUnitRef(b.session, UNIT_REF_LAST_ACTOR);

/** defender 를 attacker 옆에 세우고, 맞으면 반드시 쓰러지게 한다(혼란 = 명중 100%, 반격 없음). */
function doomed(attacker: BattleUnit, victim: BattleUnit): void {
  Object.assign(victim, { x: attacker.x + 1, y: attacker.y, hp: 1, ailments: Ailment.Confusion });
}

/** 적 foe 가 victim 을 치고 victim 의 반격에 쓰러질 때까지 시드를 바꿔 가며 친다. */
function counterKill(b: Setup, victim: BattleUnit): void {
  const { foe, session } = b;
  Object.assign(victim, { x: foe.x - 1, y: foe.y });
  for (let seed = 1; seed < 500; seed++) {
    Object.assign(victim, { hp: 200, ailments: 0 });
    Object.assign(foe, { hp: 1, ailments: 0 });
    resolveAttack(session, foe.slot, victim.slot, new Rng(seed));
    if (foe.hp === 0 && victim.hp > 0) return;
  }
  throw new Error('반격으로 쓰러뜨리는 시드를 찾지 못함');
}

/** 책략 0(화계 첫 단계)으로 victim 을 쓰러뜨릴 때까지. */
function tacticKill(b: Setup, caster: BattleUnit, victim: BattleUnit): void {
  for (let seed = 1; seed < 500; seed++) {
    Object.assign(victim, { hp: 1 });
    caster.mp = 99;
    resolveTacticCast(b.session, caster.slot, 0, [{ x: victim.x, y: victim.y }], new Rng(seed));
    if (victim.hp === 0) return;
  }
  throw new Error('책략으로 쓰러뜨리는 시드를 찾지 못함');
}

describe.skipIf(!hasDataDir)('1027 = 마지막 아군·우군 물리 공격자 또는 마지막 책략 시전자', () => {
  it('전투 시작에는 아무도 없다', () => {
    expect(receiver(setup())).toBeNull();
  });

  it('적 차례에 반격으로 쓰러뜨리면 반격한 아군', () => {
    const b = setup();
    counterKill(b, b.sou);
    expect(receiver(b)).toBe(b.sou.personId);
  });

  it('우군이 쓰러뜨리면 그 우군(반격 포함)', () => {
    const b = setup();
    doomed(b.ally, b.foe);
    resolveAttack(b.session, b.ally.slot, b.foe.slot, new Rng(1));
    expect(b.foe.hp).toBe(0);
    expect(receiver(b)).toBe(b.ally.personId);
    const c = setup();
    counterKill(c, c.ally);
    expect(receiver(c)).toBe(c.ally.personId);
  });

  it('빗나가도 기록하고, 적의 공격은 기록을 바꾸지 않는다', () => {
    const b = setup();
    Object.assign(b.foe, { x: b.sou.x + 1, y: b.sou.y });
    let seed = 1;
    let missed = false;
    for (; seed < 500 && !missed; seed++) {
      Object.assign(b.sou, { hp: 200 });
      Object.assign(b.foe, { hp: 200 });
      const r = resolveAttack(b.session, b.sou.slot, b.foe.slot, new Rng(seed));
      missed = r.strikes.every((s) => !s.hit);
    }
    expect(missed).toBe(true);
    expect(receiver(b)).toBe(b.sou.personId);
    Object.assign(b.mate, { x: b.foe2.x - 1, y: b.foe2.y, ailments: Ailment.Confusion }); // 반격 못 함
    resolveAttack(b.session, b.foe2.slot, b.mate.slot, new Rng(1));
    expect(receiver(b)).toBe(b.sou.personId);
  });

  it('책략으로 쓰러뜨리면 시전자. 적 시전자도 기록한다', () => {
    const b = setup();
    tacticKill(b, b.mate, b.foe);
    expect(receiver(b)).toBe(b.mate.personId);
    tacticKill(b, b.foe2, b.sou);
    expect(receiver(b)).toBe(b.foe2.personId);
  });

  it('공격자가 반격에 쓰러지면 받는 사람이 없고 아이템은 창고로 간다', async () => {
    const b = setup();
    Object.assign(b.foe, { x: b.sou.x + 1, y: b.sou.y });
    resolveAttack(b.session, b.sou.slot, b.foe.slot, new Rng(1));
    b.sou.hp = 0;
    expect(receiver(b)).toBeNull();
    const r = new FakeRenderer();
    await checkBattleTriggers([itemGet], { state: b.state, renderer: r });
    expect(r.calls.some((c) => c.method === 'battleUnitAnim')).toBe(false);
    expect(bagCount(b.state, ITEM)).toBe(1);
  });

  it('행동 끝(대기·도구)은 기록을 바꾸지 않는다 — 적 차례 반격 뒤 ITEM_GET 은 반격한 장수가 든다', async () => {
    const b = setup();
    let got: number | null = null;
    const opts: FakeRendererOptions = {
      battleDriver: async (_s, controls: BattlePhaseControls) => controls.unitActionDone(b.mate.slot),
      battleAiDriver: async (_s, kind, controls) => {
        if (kind !== 'enemy') return;
        counterKill(b, b.sou);
        await controls.unitActionDone(b.foe.slot);
        got = receiver(b);
        controls.forceOutcome('win');
      },
    };
    await runBattleSection([], { state: b.state, renderer: new FakeRenderer(opts) }, b.session);
    expect(got).toBe(b.sou.personId);
  });

  it('저장·불러오기에 남는다(옛 세이브의 unitRefs 꼴 그대로)', () => {
    const b = setup();
    counterKill(b, b.sou);
    const snapshot = captureBattle(b.session, 0, null);
    expect(snapshot.unitRefs).toEqual({ matched: null, actor: b.sou.personId });
    const loaded = restoreBattleSession(snapshot, b.state);
    expect(resolveUnitRef(loaded, UNIT_REF_LAST_ACTOR)).toBe(b.sou.personId);
  });
});
