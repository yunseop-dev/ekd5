// 1024~1026(누구든·아군 아무나·적군 아무나)을 본문에서 쓰면 마지막으로 고르거나 행동한 유닛이다: 객체 `0x4c0568` +0. 쓰는 곳은
// `0x4504a9`(아군 차례에 고른 유닛, 취소·살펴보기도)·`0x43ff77`·`0x43ce6d`(AI 행동)·`0x457fbf`(전투 시작)뿐이다. 조건 검사는 쓰지 않는다.
import { describe, expect, it } from 'vitest';
import type { Instruction, Trigger } from '../../src/data/eex.js';
import { captureBattle, restoreBattleSession } from '../../src/vm/battleSnapshot.js';
import { evalCond } from '../../src/vm/cond.js';
import { runBattleSection } from '../../src/vm/executor.js';
import { resolveUnitRef } from '../../src/vm/unitRefs.js';
import { hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';
import { setup, type Setup } from './resultSetup.js';

const ANY_ALLY = 1025;
const unitAt = (ref: number, x: number, y: number): Instruction => [0, 0x25, [[2, ref], [4, x], [4, y]]];
const receiver = (b: Setup): number | null => resolveUnitRef(b.session, ANY_ALLY);

/** ITEM_GET 으로 아이템을 든 유닛(UNIT_ANIM 1)의 장수. */
const holders = (b: Setup, r: FakeRenderer): number[] =>
  r.calls.filter((c) => c.method === 'battleUnitAnim' && c.args[1] === 1).map((c) => b.session.units[c.args[0] as number]!.personId);

describe.skipIf(!hasDataDir)('본문의 1025 = 마지막으로 고르거나 행동한 유닛', () => {
  it('전투 시작에는 없고, 조건이 맞아도 바뀌지 않는다', async () => {
    const b = setup();
    expect(await evalCond(unitAt(ANY_ALLY, b.sou.x, b.sou.y), b.state, new FakeRenderer())).toBe(true);
    expect(receiver(b)).toBeNull();
  });

  it('행동 끝·선택 해제·AI 행동이 기록하고, 쓰러졌으면 없다', async () => {
    const b = setup();
    const seen: (number | null)[] = [];
    const renderer = new FakeRenderer({
      battleDriver: async (_s, c) => {
        await c.unitActionDone(b.sou.slot);
        seen.push(receiver(b));
        await c.unitDeselected(b.mate.slot);
        seen.push(receiver(b));
        await c.unitDeselected(b.foe.slot); // 살펴보기는 편을 가리지 않는다
        seen.push(receiver(b));
      },
      battleAiDriver: async (_s, kind, c) => {
        if (kind !== 'ally') return;
        await c.unitActionDone(b.ally.slot);
        seen.push(receiver(b));
        b.ally.hp = 0;
        seen.push(receiver(b));
        c.forceOutcome('win');
      },
    });
    await runBattleSection([], { state: b.state, renderer }, b.session);
    expect(seen).toEqual([b.sou, b.mate, b.foe, b.ally].map((u) => u.personId).concat(null as never));
  });

  it.each([
    ['칸에 선 유닛이 행동하면 그 유닛', 'sou', ANY_ALLY],
    ['조건이 다른 장수의 자리를 보면(S_17 #6 꼴) 행동한 유닛', 'mate', 157],
  ] as const)('ITEM_GET: %s', async (_name, who, ref) => {
    const b = setup();
    const at = ref === ANY_ALLY ? b.sou : b.ally;
    const get: Trigger = { at: 0, label: 'get', conds: [unitAt(ref, 3, 3)], body: [[0, 0x3d, [[23, 87], [73, 0], [38, 0], [2, ANY_ALLY]]]] };
    const renderer = new FakeRenderer({
      battleDriver: async (_s, c) => {
        Object.assign(at, { x: 3, y: 3 });
        await c.unitDeselected(b[who].slot);
        c.forceOutcome('win');
      },
    });
    let during: number[] = [];
    await runBattleSection([get], { state: b.state, renderer, debug: { onBattleEnd: () => void (during = holders(b, renderer)) } }, b.session);
    expect(during).toEqual([b[who].personId]);
  });

  it('저장·불러오기에 남는다(옛 세이브의 unitRefs 꼴 그대로)', async () => {
    const b = setup();
    const renderer = new FakeRenderer({
      battleDriver: async (_s, c) => {
        await c.unitDeselected(b.mate.slot);
        c.forceOutcome('win');
      },
    });
    await runBattleSection([], { state: b.state, renderer }, b.session);
    const snapshot = captureBattle(b.session, 0, null);
    expect(snapshot.unitRefs).toEqual({ matched: b.mate.personId, actor: null });
    expect(resolveUnitRef(restoreBattleSession(snapshot, b.state), ANY_ALLY)).toBe(b.mate.personId);
  });
});
