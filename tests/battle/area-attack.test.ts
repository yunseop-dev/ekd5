// 범위 물리 공격(`0x40655c` 대상 목록, `0x406163`·`0x405be9` 대상별 계산·적용)과 대상별로 갈라지는 책략 굴림. 근거는 각 it 의 EXE 주소.
import { describe, expect, it } from 'vitest';
import { resolveTacticCast, runAiPhase } from '../../src/battle/battleActions.js';
import { attackTargets, resolveAttack } from '../../src/battle/combat.js';
import { Rng } from '../../src/battle/rng.js';
import { Ailment, UnitStatus } from '../../src/battle/types.js';
import { attackDisplayStart, presentStrikeResult } from '../../src/vm/resultFx.js';
import { tacticResultByte } from '../../src/vm/tacticFx.js';
import { cursorAreaCells } from '../../src/scene/battleUi/rangeTint.js';
import type { ResultGains } from '../../src/scene/renderer.js';
import { hasDataDir } from '../helpers.js';
import { itemOfEffect, LogRenderer, nameOf, setup } from './resultSetup.js';

/** 부른 굴림을 순서대로 적고, 확률 굴림은 정한 답을 돌려준다(below 는 늘 2 = 분산 0). */
class LogRng extends Rng {
  readonly log: string[] = [];
  private readonly answer: (i: number, p: number) => boolean;
  constructor(answer: (i: number, p: number) => boolean) {
    super(1);
    this.answer = answer;
  }
  override percent(p: number): boolean {
    const r = this.answer(this.log.filter((l) => l[0] === '%').length, p);
    this.log.push(`%${p}`);
    return r;
  }
  override below(n: number): number {
    this.log.push(`<${n}`);
    return Math.min(2, n - 1);
  }
}

/** sou(5,5)가 foe(6,5)를 치고 foe2 는 foe 바로 뒤(7,5). mate 는 foe 위(6,4). */
function lined(classId: number) {
  const b = setup();
  b.sou.classId = classId;
  Object.assign(b.foe2, { x: 7, y: 5 });
  Object.assign(b.mate, { x: 6, y: 4 });
  return b;
}

describe.skipIf(!hasDataDir)('범위 물리 공격의 대상 목록(`0x4386ce` → `0x437ea6` 모드 0)', () => {
  it('병과 16·17 = 첫 대상 둘레 십자, 43·사모(0x2B) = 첫 대상 뒤 한 칸, 그 밖은 첫 대상뿐. 같은 편은 맞지 않는다', () => {
    for (const [cls, hits] of [[15, false], [16, true], [17, true], [43, true], [0, false]] as const) {
      const { session, sou, foe, foe2 } = lined(cls);
      expect(attackTargets(session, sou.slot, foe.slot), `병과 ${cls}`).toEqual(hits ? [foe.slot, foe2.slot] : [foe.slot]);
    }
    const b = lined(0);
    b.sou.equip.weaponId = b.session.getItems().findIndex((it) => it?.specialEffectCode === 0x2b);
    expect(b.sou.equip.weaponId).toBeGreaterThanOrEqual(0);
    expect(attackTargets(b.session, b.sou.slot, b.foe.slot)).toEqual([b.foe.slot, b.foe2.slot]);
  });

  it('십자는 첫 대상 → 위 → 오른쪽 → 아래 → 왼쪽 순서(`0x498778`), 43번은 옆으로 비낀 유닛을 치지 않는다', () => {
    const { session, sou, foe, foe2, mate, ally } = lined(17);
    // 적 공격으로 뒤집어 아군 셋이 한꺼번에 맞는 경우를 본다.
    foe.classId = 17;
    Object.assign(sou, { x: 3, y: 3 });
    Object.assign(mate, { x: 3, y: 4 });
    Object.assign(ally, { x: 3, y: 2 });
    Object.assign(foe2, { x: 4, y: 3 });
    expect(attackTargets(session, foe.slot, sou.slot)).toEqual([sou.slot, ally.slot, mate.slot]);
    foe.classId = 43;
    expect(attackTargets(session, foe.slot, sou.slot)).toEqual([sou.slot]);
  });
});

describe.skipIf(!hasDataDir)('범위 물리 공격의 계산(`0x406851`)', () => {
  it('굴림 순서: 대상마다 명중 → 분산, 필살은 첫 대상만. 모든 대상을 계산한 뒤 연속 공격을 한 번 굴린다. 반격은 첫 대상만', () => {
    const { session, sou, foe, foe2 } = lined(17);
    const rng = new LogRng((i) => i === 0 || i === 2); // 명중 1·2 만 성공, 필살·연속은 실패
    const r = resolveAttack(session, sou.slot, foe.slot, rng);
    expect(rng.log.slice(0, 6).map((l) => l[0])).toEqual(['%', '<', '%', '%', '<', '%']);
    expect(r.area).toBe(true);
    expect(r.strikes).toHaveLength(1);
    expect(r.strikes[0]!.others.map((o) => o.targetSlot)).toEqual([foe2.slot]);
    expect(foe.hp).toBe(200 - r.strikes[0]!.damage);
    expect(foe2.hp).toBe(200 - r.strikes[0]!.others[0]!.damage);
    expect(foe2.hp).toBeLessThan(200);
    if (r.counter) expect(r.counter.attackerSlot).toBe(foe.slot);
  });

  it('인물·무기 경험치는 대상·타격마다 구해 가장 큰 값 하나만 준다(`0x406439`~`0x4064b3`)', () => {
    const one = lined(0);
    one.foe2.level = 20;
    const solo = resolveAttack(one.session, one.sou.slot, one.foe2.slot, new LogRng((i) => i === 0));
    const b = lined(17);
    b.sou.level = one.sou.level;
    b.foe2.level = 20;
    const both = resolveAttack(b.session, b.sou.slot, b.foe.slot, new LogRng((i) => i === 0 || i === 2));
    expect(both.attackerExp).toBe(solo.attackerExp);
    const c = lined(0);
    const twice = resolveAttack(c.session, c.sou.slot, c.foe.slot, new LogRng((i) => i !== 1 && i !== 4)); // 두 번 다 명중
    const d = lined(0);
    const once = resolveAttack(d.session, d.sou.slot, d.foe.slot, new LogRng((i) => i === 0));
    expect(twice.strikes).toHaveLength(2);
    expect(twice.weaponExp).toBe(once.weaponExp);
  });

  it('연속 공격 2타째에도 필살을 굴리고(`0x406234`), 첫 타격에 쓰러뜨려도 연속을 굴려 걸리면 한 번 더 친다(`0x4064e1`)', () => {
    const a = lined(0);
    const r = resolveAttack(a.session, a.sou.slot, a.foe.slot, new LogRng((i) => i !== 1)); // 1타 필살 실패, 그 밖 성공
    expect(r.strikes.map((s) => s.critical)).toEqual([false, true]);
    const b = lined(0);
    b.foe.hp = 1;
    const k = resolveAttack(b.session, b.sou.slot, b.foe.slot, new LogRng(() => true));
    expect(k.strikes).toHaveLength(2);
    expect(k.strikes[1]).toMatchObject({ damage: 0, targetHpBefore: 0 });
    expect(k.counter).toBeNull();
  });

  it('둘 다 쓰러지면 둘 다 HP 0. 자동 콩은 함께 맞은 대상도 따로 쓴다', () => {
    const b = lined(17);
    b.foe.hp = 1;
    b.foe2.hp = 1;
    const r = resolveAttack(b.session, b.sou.slot, b.foe.slot, new LogRng((i) => i === 0 || i === 2));
    expect([b.foe.hp, b.foe2.hp]).toEqual([0, 0]);
    expect(r.strikes[0]!.others[0]!.killed).toBe(true);
    const c = lined(17);
    c.foe2.equip.accessoryId = itemOfEffect(c.session, 0x3e);
    const r2 = resolveAttack(c.session, c.sou.slot, c.foe.slot, new LogRng((i) => i === 0 || i === 2));
    expect(r2.strikes[0]!.beanHeal).toBe(0);
    expect(r2.strikes[0]!.others[0]!.beanHeal).toBeGreaterThan(0);
  });

  it('적·우군 AI 페이즈의 공격도 같은 규칙으로 친다', async () => {
    const { session, sou, mate, ally, foe, foe2 } = setup();
    foe.classId = 43;
    foe2.status = UnitStatus.Retreated;
    ally.status = UnitStatus.Retreated;
    // 맵 구석에 한 줄로 세워 대상 뒤 한 칸이 늘 아군이게 한다.
    Object.assign(foe, { x: 0, y: 0, aiMode: 0 });
    Object.assign(sou, { x: 0, y: 1, hp: 200 });
    Object.assign(mate, { x: 0, y: 2, hp: 200 });
    const hits: number[][] = [];
    await runAiPhase(session, 'enemy', { onAttack: (r) => void hits.push([r.targetSlot, ...r.strikes[0]!.others.map((o) => o.targetSlot)]) });
    expect(hits).toEqual([[sou.slot, mate.slot]]);
  });
});

describe.skipIf(!hasDataDir)('범위 물리 공격의 결과 표시(`0x405be9`)', () => {
  it('대상 순서대로 창을 띄우고 창은 4틱만 둔다. 시작할 때 함께 맞은 대상의 옛 HP 도 되돌린다', async () => {
    const b = lined(17);
    const r = resolveAttack(b.session, b.sou.slot, b.foe.slot, new LogRng((i) => i === 0 || i === 2));
    const start = attackDisplayStart(r);
    expect(start.get(b.foe.slot)?.hp).toBe(200);
    expect(start.get(b.foe2.slot)?.hp).toBe(200);
    b.foe.hp = 200;
    b.foe2.hp = 200;
    const holds: [number, boolean | undefined][] = [];
    const lr = new LogRenderer(b.session);
    lr.battleResultPopup = (async (slot: number, _a: number, _c: number, _g: ResultGains, hold?: boolean) => void holds.push([slot, hold])) as typeof lr.battleResultPopup;
    for (const st of [r.strikes[0]!, ...r.strikes[0]!.others]) await presentStrikeResult(lr, b.session, nameOf, st, !r.area);
    expect(holds).toEqual([[b.foe.slot, false], [b.foe2.slot, false]]);
    expect(b.foe2.hp).toBe(r.strikes[0]!.others[0]!.targetHpAfter);
  });
});

describe('대상 고르기 커서의 효과 범위 표시(`0x453ead`)', () => {
  it('1 = 십자, 2 = 3×3, 3 = 반경 2 마름모, 그 밖은 커서 칸만', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((p) => cursorAreaCells(p, 5, 5, 10, 10).length)).toEqual([0, 4, 8, 12, 0, 0, 0]);
    expect(cursorAreaCells(1, 0, 0, 10, 10)).toEqual([{ x: 1, y: 0 }, { x: 0, y: 1 }]);
  });
});

describe.skipIf(!hasDataDir)('대상별로 따로 굴리는 책략', () => {
  const cast = (id: number, answers: boolean[], hp = 200) => {
    const b = setup();
    b.sou.maxMp = 255;
    b.sou.mp = 255;
    b.foe.hp = hp;
    const rng = new LogRng((i) => answers[i] ?? false);
    const r = resolveTacticCast(b.session, b.sou.slot, id, [b.foe], rng);
    return { ...b, r, rng, t: r.targets.find((t) => t.slot === b.foe.slot)! };
  };

  it('33~36: 상태이상 명중과 피해 명중을 따로 굴린다 — 상태이상이 먼저, 네 가지 결과가 모두 나온다(`0x425be1`)', () => {
    for (const [id, ail, kind] of [[33, Ailment.Poison, 0x70], [35, Ailment.Immobile, 0x72]] as const) {
      const both = cast(id, [true, true]);
      expect(both.rng.log.filter((l) => l[0] === '%')).toHaveLength(2);
      expect(both.t.hpDamage).toBeGreaterThan(0);
      expect(both.foe.ailments & ail).toBe(ail);
      const only = cast(id, [true, false]);
      expect([only.t.hpDamage, only.foe.ailments & ail, tacticResultByte(kind, only.t)]).toEqual([0, ail, kind]);
      const dmg = cast(id, [false, true]);
      expect(dmg.t.hpDamage).toBeGreaterThan(0);
      expect([dmg.foe.ailments & ail, tacticResultByte(kind, dmg.t)]).toEqual([0, 0]);
      const none = cast(id, [false, false]);
      expect([none.t.hpDamage, none.foe.ailments & ail, none.t.hit]).toEqual([0, 0, false]);
    }
  });

  it('33: 상태이상이 명중해도 피해로 쓰러지면 걸리지 않는다(`0x424eaa`)', () => {
    const k = cast(33, [true, true], 1);
    expect(k.foe.hp).toBe(0);
    expect(k.t.ailmentApplied).toBeNull();
  });

  it('38 팔진도의 독 갈래: 피해가 빗나가도 독에 걸린다. 쓰러지면 걸리지 않는다(`0x426710`)', () => {
    const pick = (miss: boolean, hp: number) => {
      const b = setup();
      Object.assign(b.sou, { maxMp: 255, mp: 255 });
      b.foe.hp = hp;
      const rng = new LogRng(() => !miss);
      rng.below = (n: number) => (n === 8 ? POISON_BRANCH : Math.min(2, n - 1));
      return { ...b, t: resolveTacticCast(b.session, b.sou.slot, 38, [b.foe], rng).targets.find((t) => t.slot === b.foe.slot)! };
    };
    const m = pick(true, 200);
    expect([m.t.hpDamage, m.foe.hp, m.foe.ailments & Ailment.Poison]).toEqual([0, 200, Ailment.Poison]);
    const k = pick(false, 1);
    expect([k.foe.hp, k.foe.ailments & Ailment.Poison]).toEqual([0, 0]);
  });
});

/** 팔진도 종류 표(`0x4268b2`)에서 독(0x70)의 자리. */
const POISON_BRANCH = 4;
