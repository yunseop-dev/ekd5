// 공격 전 「손해·명중」 미리보기(vid-hud D23)·AI 행동 전 미리보기 훅 순서. 합성 S_00 데이터(조조 Lv1 vs 황건적 Lv1).
// 기대값은 combat.ts 공식에 실제 능력치(computeCombatStats — vid-stats 의 합류 성장 L×g 반영)를 넣어 구한다.
import { describe, expect, it } from 'vitest';
import { physHitChance } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { runAiPhase } from '../../src/battle/battleActions.js';
import { Ailment } from '../../src/battle/types.js';
import { attackPreview, itemPreview, tacticPreview } from '../../src/scene/battleUi/preview.js';
import { popupContent, popupLayout } from '../../src/scene/battleUi/unitPopup.js';
import { itemUseReject, resolveItemUse } from '../../src/battle/battleActions.js';
import { hasDataDir } from '../helpers.js';
import { setup } from '../battle/resultSetup.js';
import { session00 } from './hudFixture.js';

describe('attackPreview (D23)', () => {
  it('조조 → 황건적: 손해 = 분산 없는 기본 피해, 명중 = hitLadder', () => {
    const s = session00();
    const p = attackPreview(s, 0, 35)!;
    const a = computeCombatStats(s.units[0]!, s.getClasses(), s.getItems());
    const t = computeCombatStats(s.units[35]!, s.getClasses(), s.getItems());
    expect(p.hitRate).toBe(physHitChance(a.agi, t.agi, false, false, false, null, null, null));
    expect(p.damage).toBeGreaterThan(0);
    expect(p.hpAfter).toBe(s.units[35]!.hp - p.damage);
  });

  it('미리보기는 상태를 바꾸지 않는다(HP·RNG 그대로)', () => {
    const s = session00();
    const hp = s.units[35]!.hp;
    attackPreview(s, 0, 35);
    expect(s.units[35]!.hp).toBe(hp);
  });

  it('혼란 대상은 명중 100%', () => {
    const s = session00();
    s.units[35]!.ailments |= Ailment.Confusion;
    expect(attackPreview(s, 0, 35)!.hitRate).toBe(100);
  });

  it('명중은 combat.ts physHitChance 와 같은 값', () => {
    const s = session00();
    const a = computeCombatStats(s.units[35]!, s.getClasses(), s.getItems());
    const t = computeCombatStats(s.units[0]!, s.getClasses(), s.getItems());
    expect(attackPreview(s, 35, 0)!.hitRate).toBe(physHitChance(a.agi, t.agi, false, false, false, null, null, null));
  });

  it('손해는 대상 HP 를 넘지 않는다', () => {
    const s = session00();
    s.units[35]!.hp = 5;
    expect(attackPreview(s, 0, 35)!.damage).toBe(5);
    expect(attackPreview(s, 0, 35)!.hpAfter).toBe(0);
  });
});

describe('runAiPhase 미리보기 훅 순서 (D23)', () => {
  it('유닛마다 onBeforeAct 가 먼저, 공격이면 onBeforeAttack 이 결과 계산 전에 불린다', async () => {
    const s = session00();
    const log: string[] = [];
    let hpAtBeforeAttack = -1;
    await runAiPhase(s, 'enemy', {
      onBeforeAct: (slot) => {
        log.push(`act:${slot}`);
      },
      onMove: (slot) => {
        log.push(`move:${slot}`);
      },
      onBeforeAttack: (a, t) => {
        log.push(`preview:${a}>${t}`);
        hpAtBeforeAttack = s.units[t]!.hp;
      },
      onAttack: (r) => {
        log.push(`attack:${r.attackerSlot}>${r.targetSlot}`);
      },
    });
    expect(log[0]).toBe('act:35');
    const pi = log.indexOf('preview:35>0');
    const ai = log.indexOf('attack:35>0');
    expect(ai).toBeGreaterThanOrEqual(0);
    expect(pi).toBeGreaterThanOrEqual(0);
    expect(pi).toBeLessThan(ai);
    // 미리보기 시점에는 아직 피해가 적용되지 않았다.
    expect(hpAtBeforeAttack).toBe(s.units[0]!.maxHp);
  });
});

describe.skipIf(!hasDataDir)('책략·도구 대상 미리보기(`0x44261e` 갈래 2~4)', () => {
  const lines = (p: ReturnType<typeof tacticPreview>) => [p!.foot!.left, p!.foot!.value, p!.foot!.right, p!.foot!.rate];

  it('적 책략: 피해는 「손해 N 명중 P%」+ HP 막대, 첩보는 MP 막대, 상태이상은 효과 이름만', () => {
    const { session, sou, foe } = setup();
    Object.assign(sou, { classId: 24, level: 30 });
    foe.mp = foe.maxMp = 50;
    const fire = tacticPreview(session, sou.slot, foe.slot, 0)!;
    expect(fire.damage).toBeGreaterThan(0);
    expect(fire.hpAfter).toBe(foe.hp - fire.damage);
    expect(lines(fire)).toEqual(['손해', String(fire.damage), '명중', `${fire.hitRate}%`]);
    const spy = tacticPreview(session, sou.slot, foe.slot, 22)!;
    expect(spy.hpAfter).toBe(foe.hp);
    expect(spy.mpAfter).toBe(foe.mp - spy.damage);
    expect(spy.damage).toBeGreaterThan(0);
    expect(lines(tacticPreview(session, sou.slot, foe.slot, 31))).toEqual(['혼란', null, '명중', `${tacticPreview(session, sou.slot, foe.slot, 31)!.hitRate}%`]);
    expect([foe.hp, foe.mp]).toEqual([200, 50]);
  });

  it('지형이 안 맞으면 손해 0 명중 0%(`0x43e12d`·`0x43d929`)', () => {
    const { session, sou, foe } = setup();
    session.grid!.terrain[foe.y * 10 + foe.x] = 7; // 물 위에서 화계
    const p = tacticPreview(session, sou.slot, foe.slot, 0)!;
    expect([p.damage, p.hitRate, p.hpAfter]).toEqual([0, 0, foe.hp]);
  });

  it('아군 책략: 회복량은 최대 HP 를 넘지 않고 「효과」, 능력 상승은 이름만', () => {
    const { session, sou, mate } = setup();
    mate.hp = 195;
    const p = tacticPreview(session, sou.slot, mate.slot, 39)!;
    expect(p.hpAfter).toBe(200);
    expect(lines(p)).toEqual(['HP회복', '5', '효과', '100%']);
    mate.maxMp = 60;
    mate.mp = 10;
    const adv = tacticPreview(session, sou.slot, mate.slot, 44)!;
    expect(lines(adv)).toEqual(['MP회복', '24', '효과', '100%']);
    expect(adv.mpAfter).toBe(34);
    expect(lines(tacticPreview(session, sou.slot, mate.slot, 57))).toEqual(['재행동', null, '효과', '100%']);
    expect(tacticPreview(session, sou.slot, sou.slot, 57)!.hitRate).toBe(0);
  });

  it('도구: 회복량, 상태 회복약은 「유효/무효」, 인수도 조건을 본다', () => {
    const { session, mate } = setup();
    const items = session.getItems();
    const id = (type: number): number => items.findIndex((it) => it?.type === type);
    mate.hp = 1;
    const bean = itemPreview(session, mate.slot, id(0x3f))!;
    expect([bean.foot!.left, bean.foot!.value, bean.foot!.right]).toEqual(['HP회복', String(bean.hpAfter - 1), null]);
    expect(itemPreview(session, mate.slot, id(0x41))!.foot).toMatchObject({ left: '혼란 회복', value: '무효' });
    mate.ailments = Ailment.Confusion;
    expect(itemPreview(session, mate.slot, id(0x41))!.foot).toMatchObject({ value: '유효' });
    Object.assign(mate, { classId: 3, level: 14 });
    expect(itemPreview(session, mate.slot, id(0x4c))!.foot).toMatchObject({ left: '클래스 상승', value: '무효' });
    mate.level = 15;
    expect(itemPreview(session, mate.slot, id(0x4c))!.foot).toMatchObject({ value: '유효' });
  });

  it('막대: 회복은 지금 HP 뒤로 늘어날 부분을 따로 칠한다', () => {
    const s = session00();
    const u = { ...s.units[0]!, hp: 50, maxHp: 100 };
    const segs = (hpAfter: number) => popupLayout(popupContent(s, u, '', { preview: { damage: 0, hitRate: 0, hpAfter } })).bars[0]!.segs;
    expect(segs(80)).toEqual([{ tile: 'heal', len: 102 }, { tile: 'hp', len: 64 }]);
    expect(segs(20)).toEqual([{ tile: 'harm', len: 64 }, { tile: 'hp', len: 25 }]);
  });

  it('Item_CanUse(`0x41ea39`) 문구. 레벨 50 유닛에게 레벨 상승 도구를 쓰면 막고 아이템을 잃지 않는다', () => {
    const { session, mate } = setup();
    const id = session.getItems().findIndex((it) => it?.type === 0x4b);
    const seal = session.getItems().find((it) => it?.type === 0x4c)!;
    mate.level = 50;
    session.itemBag.set(id, 1);
    expect(itemUseReject(session.getItems()[id]!, mate)).toBe('더 이상 레벨을 올릴 수 없습니다.');
    expect(resolveItemUse(session, id, mate.slot)).toBeNull();
    expect(session.itemBag.get(id)).toBe(1);
    expect(itemUseReject(seal, { classId: 40, level: 50 })).toBe('클래스 업을 할 수 없는 부대입니다.');
    expect(itemUseReject(seal, { classId: 5, level: 50 })).toBe('더 이상 클래스를 올릴 수 없습니다.');
    expect(itemUseReject(seal, { classId: 4, level: 20 })).toBe('다음 클래스는 레벨이 30이상 필요합니다.');
  });
});
