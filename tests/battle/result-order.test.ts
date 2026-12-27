// 적벽~합비 플레이에서 찾은 표시·규칙 차이 회귀 테스트. 근거는 각 it 의 EXE 주소.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveTacticCast } from '../../src/battle/battleActions.js';
import { applyAutoBean, resolveAttack, type AttackResult } from '../../src/battle/combat.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { Rng } from '../../src/battle/rng.js';
import type { BattleSession } from '../../src/battle/session.js';
import { immediateTacticTargets, meditation, tacticFiltersByFaction, tacticTargetCells } from '../../src/battle/tactics.js';
import { runTurnStart } from '../../src/battle/turnStart.js';
import { Ailment, type BattleUnit, emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { hasLearnedTactic } from '../../src/battle/weather.js';
import { parseMaster } from '../../src/data/master.js';
import { execBattleOp, finalizeBattle } from '../../src/vm/battleOps.js';
import { attackDisplayStart, presentAttackExp, presentAutoBean, presentStrikeResult, presentTurnStart, withDisplayState } from '../../src/vm/resultFx.js';
import { GameState } from '../../src/vm/state.js';
import type { ResultGains } from '../../src/scene/renderer.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const BEAN = 87;
const BEAN_POUCH = 0x3e;

interface Setup {
  session: BattleSession;
  sou: BattleUnit;
  mate: BattleUnit;
  ally: BattleUnit;
  foe: BattleUnit;
  foe2: BattleUnit;
}

/** 조조(0)·하후돈(1) = 플레이어 부대, 유비(157) = 우군, 적 둘. 평지 10×10. */
function setup(): Setup {
  const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
  const master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const state = new GameState();
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, null);
  state.loadTactics(master.tactics);
  state.battleGrids = [{ w: 10, h: 10, terrain: new Uint8Array(100) }];
  state.sortieList = [0, 1];
  state.sortieListBuilt = true;
  execBattleOp(0x44, [], state);
  const rec = state.battleDeploy!.records;
  Object.assign(rec[0]!, { x: 5, y: 5 });
  Object.assign(rec[1]!, { x: 1, y: 5 });
  Object.assign(rec[15]!, { ...emptyDeployRecord(), personId: 157, faction: Faction.Ally, x: 8, y: 8 });
  Object.assign(rec[35]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 6, y: 5, relLevel: 0 });
  Object.assign(rec[36]!, { ...emptyDeployRecord(), personId: 475, faction: Faction.Enemy, x: 9, y: 0, relLevel: 0 });
  const session = finalizeBattle(state, 0)!;
  const at = (id: number): BattleUnit => session.unitOfPerson(id)!;
  const r = { session, sou: at(0), mate: at(1), ally: at(157), foe: at(474), foe2: at(475) };
  session.itemBag.clear();
  for (const u of [r.sou, r.mate, r.ally, r.foe, r.foe2]) {
    u.equip.accessoryId = null;
    u.maxHp = 200;
    u.hp = 200;
  }
  return r;
}

const itemOfEffect = (s: BattleSession, code: number): number => s.getItems().findIndex((it) => it?.type === code);
const equipmentOf = (s: BattleSession, u: BattleUnit) => computeCombatStats(u, s.getClasses(), s.getItems()).equipment;

/** 결과 창을 유닛의 그 순간 화면 값과 함께 기록한다. */
class LogRenderer extends FakeRenderer {
  readonly seq: string[] = [];
  private readonly s: BattleSession;
  constructor(s: BattleSession) {
    super();
    this.s = s;
  }
  async battleResultPopup(slot: number, dHp: number, dMp: number, g: ResultGains): Promise<void> {
    if (!dHp && !dMp && !g.exp && !g.weaponExp && !g.armorExp) return;
    const u = this.s.units[slot]!;
    this.seq.push(`popup@${slot} hp${u.hp}(${dHp}) Lv${u.level}`);
  }
  override async showMessage(text: string): Promise<void> {
    this.seq.push(`msg:${text}`);
  }
  override playSe(id: number): void {
    this.seq.push(`se${id}`);
  }
  override async battleEffect(id: number): Promise<void> {
    this.seq.push(`meff${id}`);
  }
}
const nameOf = (id: number): string => `p${id}`;

/** 휘두름 그림을 뺀 공격 연출 순서(pixiRenderer.playAttackStrikes 와 같은 뼈대). */
async function present(r: LogRenderer, s: BattleSession, result: AttackResult): Promise<void> {
  const strikes = async (a: AttackResult): Promise<void> => {
    for (const st of a.strikes) await presentStrikeResult(r, s, nameOf, a.targetSlot, st);
    await presentAttackExp(r, s, nameOf, a);
    if (a.counter) await strikes(a.counter);
  };
  await withDisplayState(s, attackDisplayStart(result), () => strikes(result));
}

describe.skipIf(!hasDataDir)('자동 콩 0x3E(공격 `0x405be9` 끝, 책략 `0x4252f9`)', () => {
  it('플레이어 부대는 회복의 콩(87) 재고가 있을 때만 30 회복하고 하나 줄어든다. 재고가 없으면 아무 일도 없다', () => {
    const { session, sou } = setup();
    sou.equip.accessoryId = itemOfEffect(session, BEAN_POUCH);
    const eq = equipmentOf(session, sou);
    sou.hp = 100;
    expect(applyAutoBean(session, sou, eq, 40)).toBe(0);
    session.itemBag.set(BEAN, 2);
    expect(applyAutoBean(session, sou, eq, 40)).toBe(30);
    expect(sou.hp).toBe(130);
    expect(session.itemBag.get(BEAN)).toBe(1);
    sou.hp = 190;
    expect(applyAutoBean(session, sou, eq, 10)).toBe(10); // 최대까지만
    expect(session.itemBag.has(BEAN)).toBe(false);
  });

  it('우군·적은 재고와 상관없이 쓰고 재고가 줄지 않는다. HP 피해 0(MP 피해만)이거나 쓰러졌으면 쓰지 않는다', () => {
    const { session, ally, foe } = setup();
    session.itemBag.set(BEAN, 1);
    for (const u of [ally, foe]) {
      u.equip.accessoryId = itemOfEffect(session, BEAN_POUCH);
      u.hp = 100;
      expect(applyAutoBean(session, u, equipmentOf(session, u), 0)).toBe(0);
      expect(applyAutoBean(session, u, equipmentOf(session, u), 5)).toBe(30);
      u.hp = 0;
      expect(applyAutoBean(session, u, equipmentOf(session, u), 5)).toBe(0);
    }
    expect(session.itemBag.get(BEAN)).toBe(1);
  });

  it('공격: 콩 회복은 targetHpAfter 에 들어가지 않고(결과 창이 최대 HP 를 넘지 않음) 따로 남는다. 창 → 콩 연출(SE 0x29) → 회복 창 순서', async () => {
    const { session, sou, foe } = setup();
    sou.equip.accessoryId = itemOfEffect(session, BEAN_POUCH);
    session.itemBag.set(BEAN, 9);
    foe.level = 30;
    let result: AttackResult;
    let seed = 1;
    do {
      Object.assign(sou, { hp: 235, maxHp: 244, level: 10, exp: 0 });
      session.itemBag.set(BEAN, 9);
      result = resolveAttack(session, foe.slot, sou.slot, new Rng(seed++));
    } while (result.strikes.length !== 1 || result.strikes[0]!.damage < 31 || result.counter?.counter);
    const st = result.strikes[0]!;
    expect(st.beanHeal).toBe(30);
    expect(st.targetHpAfter).toBe(235 - st.damage);
    expect(st.targetHpAfter + st.damage).toBeLessThanOrEqual(sou.maxHp);
    expect(session.itemBag.get(BEAN)).toBe(8);
    const final = sou.hp;
    const r = new LogRenderer(session);
    await present(r, session, result);
    expect(r.seq.slice(0, 3)).toEqual([`popup@${sou.slot} hp${235 - st.damage}(${-st.damage}) Lv${sou.level}`, 'se41', `popup@${sou.slot} hp${265 - st.damage}(30) Lv${sou.level}`]);
    expect(sou.hp).toBe(final);
  });

  it('책략 피해에도 같은 규칙이 붙는다', async () => {
    const { session, sou, foe } = setup();
    sou.equip.accessoryId = itemOfEffect(session, BEAN_POUCH);
    session.itemBag.set(BEAN, 1);
    foe.mp = 100;
    let eff;
    let seed = 1;
    do {
      sou.hp = 200;
      eff = resolveTacticCast(session, foe.slot, 0, [{ x: sou.x, y: sou.y }], new Rng(seed++)).targets[0]!;
    } while (!eff.hit);
    expect(eff.beanHeal).toBe(Math.min(30, eff.hpDamage));
    expect(session.itemBag.has(BEAN)).toBe(false);
    const r = new LogRenderer(session);
    sou.hp = 150;
    await presentAutoBean(r, session, sou.slot, 30);
    expect(r.seq).toEqual(['se41', `popup@${sou.slot} hp180(30) Lv${sou.level}`]);
  });
});

describe.skipIf(!hasDataDir)('공격 경험치 순서(`0x405fcc` → 반격 `0x4066fa`)', () => {
  it('결과 창은 옛 레벨로 뜨고, 레벨업 띠·무기 레벨업은 반격 앞에 나온다', async () => {
    const { session, sou, foe } = setup();
    let result: AttackResult;
    let seed = 1;
    const lv = sou.level;
    const base = { ...sou.equip };
    do {
      Object.assign(sou, { level: lv, exp: 99, hp: 150, maxHp: 200 });
      Object.assign(sou.equip, base, { weaponLevel: 1, weaponExp: 99 });
      foe.hp = 200;
      result = resolveAttack(session, sou.slot, foe.slot, new Rng(seed++));
    } while (!result.counter?.strikes[0]!.damage || result.strikes.length !== 1 || !result.strikes[0]!.damage);
    expect(result.attackerGrowth!.before.level).toBe(lv);
    expect(result.attackerGrowth!.after.level).toBe(lv + 1);
    expect(result.weaponLevelUp).toMatchObject({ from: 1, to: 2 });
    expect(attackDisplayStart(result).get(sou.slot)).toMatchObject({ level: lv, exp: 99, weaponExp: 99 });
    const weaponExpAfter = sou.equip.weaponExp;
    const r = new LogRenderer(session);
    await present(r, session, result);
    expect(sou.equip.weaponExp).toBe(weaponExpAfter);
    const expAt = r.seq.findIndex((x) => x.startsWith(`popup@${sou.slot}`) && x.endsWith(`(0) Lv${lv}`));
    const bandAt = r.seq.findIndex((x) => x.startsWith('msg:') && x.includes('레벨') && !x.includes('무기'));
    const weaponAt = r.seq.indexOf('msg:무기 레벨 업!');
    const counterAt = r.seq.findIndex((x) => x.startsWith(`popup@${sou.slot}`) && x.includes('(-'));
    expect(expAt).toBeGreaterThanOrEqual(0);
    expect(bandAt).toBeGreaterThan(expAt);
    expect(weaponAt).toBeGreaterThan(bandAt);
    expect(counterAt).toBeGreaterThan(weaponAt);
    expect(sou.level).toBe(lv + 1);
  });

  it('무기 경험치는 공격자가 플레이어 부대일 때만 쌓인다(`0x403d33`)', () => {
    const { session, sou, foe } = setup();
    foe.equip.weaponId = 0;
    foe.equip.weaponExp = 10;
    const r = resolveAttack(session, foe.slot, sou.slot, new Rng(3));
    expect(r.weaponExp).toBe(0);
    expect(foe.equip.weaponExp).toBe(10);
  });
});

describe.skipIf(!hasDataDir)('대상을 고르지 않는 책략(사정 범위 11)', () => {
  it('사정 범위 11 은 14·58~63·66·67 이고, tacticFiltersByFaction 이 false 인 것과 같다', () => {
    const { session } = setup();
    const ids = session.getTactics().flatMap((t, id) => (id < 68 && t.rangePattern === 11 ? [id] : []));
    expect(ids).toEqual([14, 58, 59, 60, 61, 62, 63, 66, 67]);
    expect(ids.every((id) => !tacticFiltersByFaction(id))).toBe(true);
  });

  it('대상: 자기 강화·날씨 = 시전자, 모래폭풍 = 지형이 맞는 적 전원(없으면 시전자), 현무 = 전원, 백호 = 같은 편 전원', () => {
    const { session, sou, mate, ally, foe, foe2 } = setup();
    for (const id of [58, 59, 60, 61, 62, 63]) expect(immediateTacticTargets(session, sou, id)).toEqual([sou]);
    expect(immediateTacticTargets(session, sou, 14)).toEqual([foe, foe2]);
    session.grid!.terrain[foe.y * 10 + foe.x] = 12; // 바람 계열 불가
    expect(immediateTacticTargets(session, sou, 14)).toEqual([foe2]);
    session.grid!.terrain.fill(12);
    expect(immediateTacticTargets(session, sou, 14)).toEqual([sou]);
    expect(immediateTacticTargets(session, sou, 66)).toHaveLength(5);
    expect(immediateTacticTargets(session, sou, 67)).toEqual([sou, mate, ally]);
    expect(tacticTargetCells(session, sou.slot, 61, { x: 0, y: 0 })).toEqual([{ x: sou.x, y: sou.y }]);
  });

  it('기합: 난수 없이 늘 걸리고 공격(책략가는 정신) 단계만 오른다. 패기는 순발·사기·공격/정신·방어', () => {
    const { session, sou } = setup();
    const cast = (id: number, classId: number) => {
      sou.classId = classId;
      sou.buffs.fill(3);
      const rng = new Rng(7);
      const before = rng.getSeed();
      const r = resolveTacticCast(session, sou.slot, id, [{ x: sou.x, y: sou.y }], rng);
      expect(rng.getSeed()).toBe(before);
      expect(r.targets[0]!.hit).toBe(true);
      return [...sou.buffs];
    };
    expect(cast(61, 18)).toEqual([6, 3, 3, 3, 3, 3]);
    expect(cast(61, 24)).toEqual([3, 3, 6, 3, 3, 3]);
    expect(cast(63, 0)).toEqual([6, 6, 3, 6, 6, 3]);
  });

  it('명상: HP 50 → MP 25, HP ≤ 50 이면 HP−1 의 절반, MP 가 가득이면 HP 도 깎지 않는다', () => {
    expect(meditation({ hp: 120, mp: 10, maxMp: 100 })).toEqual({ hpCost: 50, mpGain: 25 });
    expect(meditation({ hp: 50, mp: 10, maxMp: 100 })).toEqual({ hpCost: 49, mpGain: 24 });
    expect(meditation({ hp: 120, mp: 95, maxMp: 100 })).toEqual({ hpCost: 50, mpGain: 5 });
    expect(meditation({ hp: 120, mp: 100, maxMp: 100 })).toEqual({ hpCost: 0, mpGain: 0 });
    const { session, sou } = setup();
    Object.assign(sou, { hp: 120, mp: 0, maxMp: 40 });
    resolveTacticCast(session, sou.slot, 62, [{ x: sou.x, y: sou.y }], new Rng(1));
    expect([sou.hp, sou.mp]).toEqual([70, 25]);
  });

  it('현무(`0x426ea8`)는 대상마다 7가지, 팔진도(`0x426574`)는 8가지 중 하나를 뽑는다 — 둘 다 전원 회복이 아니다', () => {
    const { session, sou, foe } = setup();
    const kinds = (id: number): Set<number> => {
      const out = new Set<number>();
      for (let seed = 1; seed < 300; seed++) {
        foe.hp = 100;
        const e = resolveTacticCast(session, sou.slot, id, [{ x: foe.x, y: foe.y }], new Rng(seed)).targets[0]!;
        out.add(e.kind!);
      }
      return out;
    };
    expect([...kinds(66)].sort((a, b) => a - b)).toEqual([0x6f, 0x70, 0x71, 0x72, 0x74, 0x80, 0xaf]);
    expect([...kinds(38)].sort((a, b) => a - b)).toEqual([0x40, 0x6f, 0x70, 0x71, 0x72, 0x74, 0x80, 0xaf]);
  });

  it('백호(`0x426bab`): 회복하고 상태이상도 푼다', () => {
    const { session, sou, mate } = setup();
    mate.hp = 50;
    mate.ailments = Ailment.Poison | Ailment.Confusion;
    resolveTacticCast(session, sou.slot, 67, [{ x: mate.x, y: mate.y }], new Rng(1));
    expect(mate.hp).toBeGreaterThan(50);
    expect(mate.ailments).toBe(0);
  });

  it('책략 단추는 배운 책략이 있으면 켜진다(`0x44014b`) — 금책·MP 0 이어도', () => {
    const { session, sou } = setup();
    sou.classId = 24;
    sou.level = 10;
    sou.mp = 0;
    sou.ailments = Ailment.Silence;
    expect(hasLearnedTactic(session, sou.slot)).toBe(true);
    sou.level = 0;
    expect(hasLearnedTactic(session, sou.slot)).toBe(false);
  });
});

describe.skipIf(!hasDataDir)('턴 시작(`0x450dd9`): 전원 상태 회복 → 전원 독 → 전원 회복', () => {
  it('단계마다 슬롯 전체를 돌고, 상태 난수는 부동 → 금책 → 혼란 → 독 순서다', async () => {
    const { session, sou, mate } = setup();
    session.grid!.terrain[sou.y * 10 + sou.x] = 18; // 성
    sou.hp = 100;
    sou.ailments = Ailment.Poison;
    mate.hp = 100;
    mate.ailments = Ailment.Poison;
    sou.aptitudes[4] = 0; // 풀리지 않음
    mate.aptitudes[4] = 100; // 늘 풀림
    mate.buffs[0] = 2;
    const events = runTurnStart(session, 'ally');
    expect(events.map((e) => `${e.kind}@${e.slot}`)).toEqual([`recover@${mate.slot}`, `recover@${mate.slot}`, `poison@${sou.slot}`, `regen@${sou.slot}`]);
    expect(sou.hp).toBe(100 - 20 + 50);
    const r = new LogRenderer(session);
    await presentTurnStart(r, session, nameOf, events);
    expect(r.seq).toEqual(['meff44', 'meff34', `popup@${sou.slot} hp80(-20) Lv${sou.level}`, `popup@${sou.slot} hp130(50) Lv${sou.level}`]);
    expect(sou.hp).toBe(130);
  });

  it('혼란 굴림이 독 굴림보다 먼저다(`0x43e8e6`)', () => {
    const { session, sou } = setup();
    sou.aptitudes[4] = 60;
    sou.ailments = Ailment.Confusion | Ailment.Poison;
    const asked: number[] = [];
    session.rng.percent = (p: number) => {
      asked.push(p);
      return false;
    };
    runTurnStart(session, 'ally');
    expect(asked.slice(0, 2)).toEqual([45, 60]);
  });

  it('매턴 무기 경험치(0x16)로 무기 레벨이 오르면 SE 0x0d + 「무기 레벨 업!」(`0x4087df`)', async () => {
    const { session, sou } = setup();
    sou.equip.accessoryId = itemOfEffect(session, 0x16);
    sou.equip.weaponLevel = 1;
    sou.equip.weaponExp = 99;
    const events = runTurnStart(session, 'ally');
    const r = new LogRenderer(session);
    await presentTurnStart(r, session, nameOf, events);
    expect(sou.equip.weaponLevel).toBe(2);
    expect(r.seq.slice(-2)).toEqual(['se13', 'msg:무기 레벨 업!']);
  });
});
