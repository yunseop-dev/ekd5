// 책략 결과 창·장비 경험치(`0x424b40`·`0x4255a5`), 책략 목록과 시전 검사(`0x467a14`·`0x422439`), AI 의 범위 공격 점수(`0x43af36`), 일기토 경험치.
import { describe, expect, it } from 'vitest';
import { attackScoreAgainst, usableTacticsOf } from '../../src/battle/ai.js';
import { resolveTacticCast, type TacticCastResult } from '../../src/battle/battleActions.js';
import { effectAreaCells } from '../../src/battle/attackRange.js';
import { finishDuel, startDuel } from '../../src/battle/duel.js';
import { Rng } from '../../src/battle/rng.js';
import type { BattleSession } from '../../src/battle/session.js';
import { tacticCastReject, tacticTargetCells } from '../../src/battle/tactics.js';
import { type BattleUnit, Faction } from '../../src/battle/types.js';
import { hasLearnedTactic, learnedTacticIds } from '../../src/battle/weather.js';
import type { ResultGains } from '../../src/scene/renderer.js';
import { withDisplayState } from '../../src/vm/resultFx.js';
import { presentTactic, presentTacticCaster, tacticDisplayStart } from '../../src/vm/tacticFx.js';
import { hasDataDir } from '../helpers.js';
import { itemOfEffect, LogRenderer, nameOf, setup } from './resultSetup.js';

/** 결과 창마다 그 순간의 화면 값과 인자를 적는다. */
class PopupLog extends LogRenderer {
  private readonly session: BattleSession;
  constructor(session: BattleSession) {
    super(session);
    this.session = session;
  }
  override async battleResultPopup(slot: number, dHp: number, dMp: number, g: ResultGains, hold = true): Promise<void> {
    if (!dHp && !dMp && !g.exp && !g.weaponExp && !g.armorExp) return;
    const u = this.session.units[slot]!;
    this.seq.push(`popup@${slot} hp${u.hp}(${dHp}) mp${u.mp}(${dMp}) 경험치${u.exp}+${g.exp} 무기${g.weaponExp} 방어구${g.armorExp} ${hold ? 8 : 4}틱`);
  }
}

async function present(s: BattleSession, result: TacticCastResult): Promise<string[]> {
  const r = new PopupLog(s);
  await withDisplayState(s, tacticDisplayStart(result), async () => {
    await presentTactic(s, result, '책략', r, nameOf);
    r.seq.length = 0;
    await presentTacticCaster(s, result, r, nameOf);
  });
  return r.seq;
}
async function presentTargets(s: BattleSession, result: TacticCastResult): Promise<string[]> {
  const r = new PopupLog(s);
  await withDisplayState(s, tacticDisplayStart(result), () => presentTactic(s, result, '책략', r, nameOf));
  return r.seq.filter((l) => !/^se(8|39)$/.test(l));
}
/** 명중할 때까지 씨앗을 바꿔 시전한다(전투를 매번 새로 만든다). */
function castHit(id: number, prep: (t: ReturnType<typeof setup>) => { caster: BattleUnit; target: BattleUnit }): { t: ReturnType<typeof setup>; caster: BattleUnit; target: BattleUnit; res: TacticCastResult } {
  for (let seed = 1; seed < 200; seed++) {
    const t = setup();
    const { caster, target } = prep(t);
    const res = resolveTacticCast(t.session, caster.slot, id, [{ x: target.x, y: target.y }], new Rng(seed));
    if (res.targets[0]!.hit) return { t, caster, target, res };
  }
  throw new Error('명중하지 않음');
}
const weaponOfType = (s: BattleSession, type: number): number => s.getItems().findIndex((it) => it?.type === type);

describe.skipIf(!hasDataDir)('책략 결과 창과 장비 경험치', () => {
  it('시전자: 정신 무기면 무기 경험치 3(La > Lt 면 2), 공격 무기면 0. 빗나가도 받는다(`0x423923`)', () => {
    for (const [type, level, want] of [[10, 5, 3], [10, 20, 2], [0, 5, 0]] as const) {
      for (let seed = 1; seed < 8; seed++) {
        const { session, sou, foe } = setup();
        sou.equip.weaponId = weaponOfType(session, type);
        sou.equip.weaponExp = 10;
        sou.level = level;
        foe.level = 5;
        const res = resolveTacticCast(session, sou.slot, 10, [{ x: foe.x, y: foe.y }], new Rng(seed));
        expect(res.caster!.weaponExp).toBe(want);
        expect(sou.equip.weaponExp).toBe(10 + want);
      }
    }
  });

  it('맞은 플레이어 부대만 방어구 경험치 4(Lt > La 면 3)를 얻는다. 값이 0 인 하강 책략은 없다(`0x423a3b`)', () => {
    const at = (lv: number) =>
      castHit(10, ({ foe, sou }) => {
        foe.level = 10;
        sou.level = lv;
        sou.equip.armorExp = 20;
        return { caster: foe, target: sou };
      });
    expect(at(10).res.targets[0]!.armorExp).toBe(4);
    expect(at(10).target.equip.armorExp).toBe(24);
    expect(at(11).res.targets[0]!.armorExp).toBe(3);
    expect(castHit(10, ({ foe, ally }) => ({ caster: foe, target: ally })).res.targets[0]!.armorExp).toBe(0);
    expect(castHit(29, ({ foe, sou }) => ({ caster: foe, target: sou })).res.targets[0]!.armorExp).toBe(0);
  });

  it('대상 창 → 방어구 레벨업, 그 뒤 시전자 창(−비용). 적 시전자도 창이 뜨고 경험치는 없다', async () => {
    const { t, caster, target, res } = castHit(10, ({ foe, sou }) => {
      foe.mp = foe.maxMp = 50;
      sou.equip.armorLevel = 1;
      sou.equip.armorExp = 97;
      sou.level = foe.level;
      return { caster: foe, target: sou };
    });
    const dmg = res.targets[0]!.hpDamage;
    expect(await presentTargets(t.session, res)).toEqual([
      `popup@${target.slot} hp${200 - dmg}(${-dmg}) mp${target.mp}(0) 경험치${target.exp}+0 무기0 방어구4 8틱`,
      'se13',
      'msg:방어구 레벨 업!',
    ]);
    expect(await present(t.session, res)).toEqual([`popup@${caster.slot} hp200(0) mp${50 - res.mpPaid}(${-res.mpPaid}) 경험치${caster.exp}+0 무기0 방어구0 8틱`]);
    expect([target.hp, caster.mp]).toEqual([200 - dmg, 50 - res.mpPaid]);
  });

  it('효과 범위 책략의 대상 창은 4틱만 두고, 플레이어 시전자 창에는 인물·무기 경험치가 함께 찬다', async () => {
    const { t, caster, target, res } = castHit(12, ({ session, sou, foe }) => {
      sou.equip.weaponId = weaponOfType(session, 10);
      sou.level = foe.level = 5;
      sou.exp = 30;
      sou.mp = sou.maxMp = 60;
      return { caster: sou, target: foe };
    });
    const dmg = res.targets[0]!.hpDamage;
    expect(await presentTargets(t.session, res)).toEqual([`popup@${target.slot} hp${200 - dmg}(${-dmg}) mp${target.mp}(0) 경험치${target.exp}+0 무기0 방어구0 4틱`]);
    expect(await present(t.session, res)).toEqual([`popup@${caster.slot} hp200(0) mp48(-12) 경험치30+${res.casterExpGained} 무기3 방어구0 8틱`]);
  });

  it('MP 는 맨 끝에 빠진다: 조언(44)을 자기에게 쓰면 비용을 내기 전 MP 로 회복량을 구한다(`0x4255a5`)', () => {
    const { session, sou } = setup();
    Object.assign(sou, { mp: 90, maxMp: 100 });
    const res = resolveTacticCast(session, sou.slot, 44, [{ x: sou.x, y: sou.y }], new Rng(1));
    expect(res.targets[0]!.mpHeal).toBe(10);
    expect(sou.mp).toBe(100 - 24);
  });

  it('유혹(20)·첩보(22)의 흡수는 시전자 창에서 비용과 함께 나온다', async () => {
    const a = castHit(20, ({ sou, foe }) => {
      Object.assign(sou, { hp: 195, mp: 40, maxMp: 40 });
      return { caster: sou, target: foe };
    });
    expect(a.res.caster).toMatchObject({ hpGain: 5, mpGain: 0 });
    expect(a.caster.hp).toBe(200);
    const b = castHit(22, ({ sou, foe }) => {
      Object.assign(sou, { mp: 40, maxMp: 40 });
      foe.mp = foe.maxMp = 100;
      return { caster: sou, target: foe };
    });
    // 비용 4 를 뺀 자리만큼만 찬다.
    expect(b.res.caster!.mpGain).toBe(Math.min(b.res.targets[0]!.mpDamage, 4));
    expect(b.caster.mp).toBe(40);
  });

  it('팔진도(38)가 적을 회복시키면 「쓰러뜨림」 식으로 경험치를 준다(`0x423682` 부호 없는 비교)', () => {
    for (let seed = 1; ; seed++) {
      const { session, sou, foe } = setup();
      sou.level = foe.level = 5;
      foe.hp = 100;
      const res = resolveTacticCast(session, sou.slot, 38, [{ x: foe.x, y: foe.y }], new Rng(seed));
      if (res.targets[0]!.kind !== 0x80) continue;
      expect(res.casterExpGained).toBe(32);
      break;
    }
  });

  it('폭염(4)은 대상 뒤로 다섯 칸을 더 태운다(`0x43832a`)', () => {
    const { session, sou } = setup();
    expect(tacticTargetCells(session, sou.slot, 4, { x: 5, y: 4 })).toEqual([4, 3, 2, 1, 0].map((y) => ({ x: 5, y })));
    expect(effectAreaCells(4, 3, 3, 10, 10, { x: 4, y: 4 })).toEqual([{ x: 3, y: 3 }, { x: 2, y: 2 }]); // 4번 = 뒤 한 칸, 대각선도
  });
});

describe.skipIf(!hasDataDir)('책략 목록(`0x467a14`)과 고른 뒤의 검사(`0x422439`)', () => {
  const ctx = (s: BattleSession) => ({ classes: s.getClasses(), items: s.getItems(), moveTable: s.getMoveTable(), tactics: s.getTactics() });

  it('MP 가 모자라거나 악천후여도 배운 책략은 목록에 남는다', () => {
    const { session, sou } = setup();
    const fire = session.getTactics()[0]!;
    sou.classId = fire.learnLevel.findIndex((lv) => lv > 0);
    sou.level = 50;
    sou.mp = 0;
    session.setup.climate = 2;
    session.setup.weatherStage = 3;
    const ids = learnedTacticIds(session, sou.slot);
    expect(ids).toContain(0);
    expect(ids).toEqual(session.getTactics().flatMap((t, i) => ((t.learnLevel[sou.classId] ?? 0) > 0 ? [i] : [])));
  });

  it('불 = 악천후 문구, 명상 = HP, 사신 = 그 책략의 보옥 → 날씨. MP 는 보지 않는다', () => {
    const { session, sou } = setup();
    const c = ctx(session);
    sou.mp = 0;
    expect(tacticCastReject(0, sou, c, 2)).toBe('악천후 때는 사용할 수 없습니다.');
    expect(tacticCastReject(0, sou, c, 1)).toBeNull();
    sou.hp = 2;
    expect(tacticCastReject(62, sou, c, 0)).toBe('HP가 모자랍니다.');
    const orb = (id: number): number => session.getItems().findIndex((it) => it?.type === 0x32 && it.power === id);
    sou.equip.accessoryId = orb(65);
    expect(tacticCastReject(65, sou, c, 0)).toBeNull();
    expect(tacticCastReject(65, sou, c, 1)).toBe('맑은 날씨 이외는 사용할 수 없습니다.');
    // 다른 사신의 보옥으로는 안 된다.
    const need = session.getItems()[orb(64)]!.name;
    expect(tacticCastReject(64, sou, c, 2)).toMatch(new RegExp(`^${session.getTactics()[64]!.name}[을를] 발동하려면 ${need}[이가] 필요합니다\\.$`));
  });

  it('장비 효과 0x33: 옆 칸 유닛(편 무관)이 배운 책략이 단추·목록에 더해지고, AI 목록에는 없다', () => {
    const { session, sou, foe } = setup();
    const tactics = session.getTactics();
    const mage = tactics[0]!.learnLevel.findIndex((lv) => lv > 0);
    sou.classId = tactics[0]!.learnLevel.findIndex((_, c) => tactics.every((t) => (t.learnLevel[c] ?? 0) === 0));
    foe.classId = mage;
    foe.level = 50;
    sou.mp = 99;
    expect(hasLearnedTactic(session, sou.slot)).toBe(false);
    sou.equip.accessoryId = itemOfEffect(session, 0x33);
    expect(sou.equip.accessoryId).toBeGreaterThanOrEqual(0);
    expect(hasLearnedTactic(session, sou.slot)).toBe(true);
    expect(learnedTacticIds(session, sou.slot)).toContain(0);
    expect(usableTacticsOf(session, sou)).toEqual([]);
    foe.level = tactics[0]!.learnLevel[mage]! - 1; // 레벨은 그 옆 유닛의 것을 본다
    expect(learnedTacticIds(session, sou.slot)).not.toContain(0);
    foe.level = 50;
    foe.x += 1;
    expect(hasLearnedTactic(session, sou.slot)).toBe(false);
  });
});

describe.skipIf(!hasDataDir)('AI 공격 점수의 범위 공격 보너스(`0x43adb4` → `0x43af36`)', () => {
  const score = (classId: number, second: { x: number; y: number; hp: number; maxHp?: number } | null, prep?: (t: ReturnType<typeof setup>) => void): number => {
    const t = setup();
    const { session, sou, mate, ally, foe } = t;
    mate.x = 0;
    mate.y = 9;
    ally.x = 9;
    ally.y = 9;
    foe.classId = classId;
    foe.level = 10;
    sou.hp = sou.maxHp = 9999; // 예상 피해가 1/10 미만 → 바탕 점수가 일정하다
    if (second) Object.assign(mate, { maxHp: second.maxHp ?? 200, ...second });
    prep?.(t);
    return attackScoreAgainst(session, 0, foe, sou, null, { x: foe.x, y: foe.y });
  };

  it('궁기병 상위(16·17)는 십자, 옆 적을 쓰러뜨릴 수 있으면 +10, 1/10 이상이면 +4, 혼자면 −4', () => {
    const base = score(15, null);
    for (const cls of [16, 17]) {
      const alone = score(cls, null);
      const none = score(cls, { x: 5, y: 6, hp: 9999, maxHp: 9999 });
      expect(none - alone).toBe(4);
      expect(score(cls, { x: 5, y: 6, hp: 1 }) - none).toBe(10);
      expect(score(cls, { x: 5, y: 6, hp: 200 }) - none).toBe(4);
    }
    expect(base).toBeGreaterThan(0);
  });

  it('병과 43 은 대상 바로 뒤 한 칸, 장비 0x2B 는 그 값(사모 = 4)의 범위. 책략가 계열은 75 점 미만이면 범위 보너스 없이 0', () => {
    const none = score(43, { x: 4, y: 5, hp: 9999, maxHp: 9999 }); // foe(6,5) → sou(5,5) → (4,5)
    expect(score(43, { x: 4, y: 5, hp: 1 }) - none).toBe(10);
    expect(none - score(43, { x: 5, y: 6, hp: 1 })).toBe(4); // 옆 칸은 범위 밖
    const thrust = (hp: number): number =>
      score(0, { x: 4, y: 5, hp }, ({ session, foe }) => {
        foe.equip.weaponId = session.getItems().findIndex((it) => it?.specialEffectCode === 0x2b);
      });
    expect(thrust(1) - thrust(200)).toBe(6);
    expect(score(24, { x: 5, y: 6, hp: 1 })).toBe(0);
  });
});

describe.skipIf(!hasDataDir)('일기토 경험치(`0x44ba60`)', () => {
  it('결과 창이 옛 값에서 차오르도록 쓰기 전·뒤 값을 함께 넘긴다', () => {
    const { session, sou, foe } = setup();
    expect(sou.faction).toBe(Faction.Player);
    Object.assign(sou, { level: 5, exp: 90 });
    const d = startDuel(session, sou.personId, foe.personId, new Set([sou.personId]))!;
    d.exp = 30;
    expect(finishDuel(session, d)).toMatchObject({ exp: 30, levelUps: 1, growth: { before: { level: 5, exp: 90 }, after: { level: 6, exp: 20 } } });
  });

  it('HP 가 가득한 채 레벨이 올라도 레벨업 전 창은 옛 최대 HP 를 넘지 않는다', async () => {
    const { session, sou } = setup();
    Object.assign(sou, { level: 6, hp: 210, maxHp: 210 });
    await withDisplayState(session, new Map([[sou.slot, { level: 5, exp: 90, maxHp: 200, maxMp: sou.maxMp }]]), async () => {
      expect([sou.hp, sou.maxHp]).toEqual([200, 200]);
    });
    expect([sou.hp, sou.maxHp]).toEqual([210, 210]);
  });
});
