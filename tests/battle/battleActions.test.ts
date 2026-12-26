// phase 2b 조립 계층(battleActions.ts) 테스트: 책략 시전·도구 사용·AI 페이즈 실행이 session 상태를
// 실제로 바꾸는지(combat.ts/tactics.ts/items.ts/ai.ts 를 그대로 호출해 통합하는 계층이므로 각 모듈의
// 공식 자체는 그쪽 단위 테스트가 이미 검증했다 — 여기서는 "조립"이 맞물리는지만 본다).
import { describe, expect, it } from 'vitest';
import type { Class, Item, MoveRow, Person, Tactic } from '../../src/data/master.js';
import { resolveItemUse, resolveTacticCast, runAiPhase } from '../../src/battle/battleActions.js';
import { Rng } from '../../src/battle/rng.js';
import { BattleResult, BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function flatMap(w: number, h: number) {
  return { w, h, terrain: new Uint8Array(w * h).fill(0) };
}

const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));

function person(aptitudes: [number, number, number, number, number], level = 10): Person {
  return { name: 'p', faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes, hpBase: 100, mpBase: 30, classId: 1, level, exp: 0, weaponId: 255, armorId: 255 };
}

function tactic(p: Partial<Tactic>): Tactic {
  return {
    name: p.name ?? 't',
    effectType: p.effectType ?? 0,
    targetFaction: p.targetFaction ?? 0,
    rangePattern: p.rangePattern ?? 13,
    areaPattern: p.areaPattern ?? 0,
    mpCost: p.mpCost ?? 6,
    animation: p.animation ?? 0,
    learnLevel: p.learnLevel ?? new Array(53).fill(1),
    raw: new Uint8Array(70),
  };
}

function bean(): Item {
  return { name: '콩', type: 0x3f, specialEffectCode: 255, price: 1, icon: 0, power: 30, specialEffectValue: 0, powerGrowth: 0, uniqueFlag: 0, raw: new Uint8Array(25) };
}

function makeSession(opts: {
  casterXY: [number, number];
  targetXY: [number, number];
  casterFaction?: Faction;
  targetFaction?: Faction;
  casterAiMode?: number;
  items?: Item[];
  tactics?: Tactic[];
}): BattleSession {
  const persons: Person[] = [
    person([40, 40, 80, 80, 80]), // 0: 캐스터 — SPI/MOR/AGI 높게(책략·물리 명중 모두 100% 보장)
    person([40, 40, 10, 10, 10]), // 1: 대상 — SPI/MOR/AGI 낮게
  ];
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = {
    ...emptyDeployRecord(),
    personId: 0,
    x: opts.casterXY[0],
    y: opts.casterXY[1],
    faction: opts.casterFaction ?? Faction.Player,
    aiMode: opts.casterAiMode ?? 1,
  };
  const targetSlotIdx = (opts.targetFaction ?? Faction.Enemy) === Faction.Player ? 1 : 35;
  records[targetSlotIdx] = {
    ...emptyDeployRecord(),
    personId: 1,
    x: opts.targetXY[0],
    y: opts.targetXY[1],
    faction: opts.targetFaction ?? Faction.Enemy,
  };
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: flatMap(10, 10),
    persons,
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items: opts.items ?? [],
    tactics: opts.tactics ?? [],
  });
}

describe('resolveTacticCast(책략 시전 조립)', () => {
  it('HP 피해 책략(id0, 초열): MP를 내고 대상 HP를 깎고 경험치를 번다', () => {
    const t = tactic({ effectType: 0, mpCost: 6 }); // id는 호출 인자로 주므로 배열 인덱스=0이면 id=0
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], tactics: [t] });
    const caster = s.unitOfPerson(0)!;
    const target = s.unitOfPerson(1)!;
    const mpBefore = caster.mp;
    const hpBefore = target.hp;
    const expBefore = caster.exp;
    const result = resolveTacticCast(s, caster.slot, 0, [{ x: 5, y: 6 }], new Rng(1));
    expect(result.mpPaid).toBeGreaterThan(0);
    expect(caster.mp).toBe(mpBefore - result.mpPaid);
    expect(result.targets).toHaveLength(1);
    expect(result.targets[0]!.hit).toBe(true); // SPI+MOR 2배 이상 차이 → hitLadder 100%
    expect(result.targets[0]!.hpDamage).toBeGreaterThan(0);
    expect(target.hp).toBe(hpBefore - result.targets[0]!.hpDamage);
    expect(result.casterExpGained).toBeGreaterThan(0);
    expect(caster.exp).toBeGreaterThan(expBefore);
  });

  it('회복 책략(id39, 소보급): 아군 HP를 올리고 MP를 소비한다', () => {
    const t = tactic({ effectType: 19, mpCost: 24, targetFaction: 1 });
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], targetFaction: Faction.Player, tactics: new Array(40).fill(t) });
    const caster = s.unitOfPerson(0)!;
    const target = s.unitOfPerson(1)!;
    target.hp = Math.max(1, target.maxHp - 50);
    const hpBefore = target.hp;
    const result = resolveTacticCast(s, caster.slot, 39, [{ x: 5, y: 6 }], new Rng(1));
    expect(result.targets[0]!.heal).toBeGreaterThan(0);
    expect(target.hp).toBe(Math.min(target.maxHp, hpBefore + result.targets[0]!.heal));
  });

  it('회복 책략 경험치는 20 이 아니라 지원 식(같은 레벨 10, Exp_Tactic 0x423876)', () => {
    const t = tactic({ effectType: 19, mpCost: 6, targetFaction: 1 });
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], targetFaction: Faction.Player, tactics: new Array(40).fill(t) });
    const caster = s.unitOfPerson(0)!;
    const target = s.unitOfPerson(1)!;
    target.hp = Math.max(1, target.maxHp - 50);
    caster.exp = 0;
    const result = resolveTacticCast(s, caster.slot, 39, [{ x: 5, y: 6 }], new Rng(1));
    expect(caster.level).toBe(target.level);
    expect(result.casterExpGained).toBe(10);
    expect(caster.exp).toBe(10);
  });

  it('날씨 책략(id58 호우)은 날씨가 안 바뀌어도 경험치 20 을 준다(진영 2, 0x4262c8 → 0x426323)', () => {
    const t = tactic({ effectType: 23, mpCost: 16, targetFaction: 2 });
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], tactics: new Array(61).fill(t) });
    const caster = s.unitOfPerson(0)!;
    caster.exp = 0;
    const result = resolveTacticCast(s, caster.slot, 58, [{ x: 5, y: 5 }], new Rng(1));
    expect(result.casterExpGained).toBe(20);
    expect(caster.exp).toBe(20);
  });
});

describe('resolveItemUse(도구 조립)', () => {
  it('주머니 아이템을 쓰면 HP를 회복하고 수량이 준다', () => {
    const item = bean();
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], targetFaction: Faction.Player, items: [item] });
    const target = s.unitOfPerson(1)!;
    target.hp = 10;
    s.itemBag.set(0, 3); // 테스트에서 직접 재고를 지정(세션 기본 시딩과 무관하게).
    const res = resolveItemUse(s, 0, target.slot);
    expect(res).not.toBeNull();
    expect(res!.healedHp).toBe(30); // 위력 30, 상한 전이므로 그대로.
    expect(target.hp).toBe(40);
    expect(s.itemBag.get(0)).toBe(2);
  });

  it('마지막 하나를 쓰면 주머니에서 항목째 지운다(개수 0 항목 [id, 0] 을 남기지 않는다)', () => {
    const item = bean();
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], targetFaction: Faction.Player, items: [item] });
    const target = s.unitOfPerson(1)!;
    target.hp = 10;
    s.itemBag.set(0, 1);
    expect(resolveItemUse(s, 0, target.slot)).not.toBeNull();
    expect(s.itemBag.has(0)).toBe(false);
    expect([...s.itemBag]).toEqual([]);
  });

  it('재고가 없으면 null을 돌려주고 아무것도 바꾸지 않는다', () => {
    const item = bean();
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], targetFaction: Faction.Player, items: [item] });
    s.itemBag.set(0, 0);
    const target = s.unitOfPerson(1)!;
    target.hp = 10;
    const res = resolveItemUse(s, 0, target.slot);
    expect(res).toBeNull();
    expect(target.hp).toBe(10);
  });

  // 사용자 보고 13: 태평청령서(보조구)는 "도구" 로 쓸 수 있는 아이템이 아니다(0x41ea39) — 재고가 있어도
  // null 을 돌려주고, 재고(아이템)와 대상 상태 모두 그대로여야 한다(턴을 쓰지 않음은 pixiRenderer 쪽에서
  // performPlayerItem 이 이 null 을 보고 backToBattleMenu 하는 것으로 보장한다).
  it('보조구(태평청령서 같은 type<63)는 재고가 있어도 null — 아이템도 안 줄고 대상도 안 바뀐다', () => {
    const accessory: Item = { name: '태평청령서', type: 20, specialEffectCode: 255, price: 255, icon: 76, power: 0, specialEffectValue: 0, powerGrowth: 255, uniqueFlag: 1, raw: new Uint8Array(25) };
    const s = makeSession({ casterXY: [5, 5], targetXY: [5, 6], targetFaction: Faction.Player, items: [accessory] });
    s.itemBag.set(0, 1);
    const target = s.unitOfPerson(1)!;
    const hpBefore = target.hp;
    const res = resolveItemUse(s, 0, target.slot);
    expect(res).toBeNull();
    expect(s.itemBag.get(0)).toBe(1); // 소비되지 않음
    expect(target.hp).toBe(hpBefore);
  });
});

describe('runAiPhase(AI 페이즈 실행 조립)', () => {
  it('적극 공격(aiMode 1) 적 AI가 이동해 사정거리 안에 들어오면 공격까지 실행한다', async () => {
    // 캐스터를 "적"(enemy) 쪽에 aiMode 1로 두고, "플레이어" 쪽에 고정 표적을 둔다.
    const s = makeSession({ casterXY: [5, 2], targetXY: [5, 5], casterFaction: Faction.Enemy, targetFaction: Faction.Player, casterAiMode: 1 });
    const enemy = s.unitOfPerson(0)!;
    const target = s.unitOfPerson(1)!;
    const hpBefore = target.hp;
    const moved: number[] = [];
    const attacked: number[] = [];
    const acted: number[] = [];
    await runAiPhase(s, 'enemy', {
      onMove: (slot) => void moved.push(slot),
      onAttack: (r) => void attacked.push(r.attackerSlot),
      onUnitActed: (slot) => void acted.push(slot),
    });
    expect(moved).toContain(enemy.slot); // 이동했다(사정거리 1칸 공격범위 안으로).
    expect(attacked).toContain(enemy.slot); // 공격도 실행했다.
    expect(target.hp).toBeLessThan(hpBefore); // 실제로 피해를 입었다(resolveAttack 가 상태를 바꿨다).
    expect(acted).toContain(enemy.slot);
    expect(enemy.actionDone).toBe(true); // 행동 끝 처리까지 마쳤다.
  });

  it('전투가 끝났으면(트리거 승리·B+1 ≠ 0) 남은 AI 유닛은 미리보기·이동·공격을 하지 않는다(0x450a18)', async () => {
    const persons: Person[] = [person([40, 40, 10, 10, 10]), person([40, 40, 10, 10, 10]), person([40, 40, 10, 10, 10])];
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 8, faction: Faction.Player };
    records[40] = { ...emptyDeployRecord(), personId: 1, x: 5, y: 2, faction: Faction.Enemy, aiMode: 1 };
    records[41] = { ...emptyDeployRecord(), personId: 2, x: 6, y: 2, faction: Faction.Enemy, aiMode: 1 };
    const mk = (): BattleSession =>
      BattleSession.create({
        records,
        setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 1 },
        mapIndex: 0,
        grid: flatMap(10, 10),
        persons,
        classes: new Array(53).fill(null).map(() => CLASS),
        moveTable: MOVE_TABLE,
        items: [],
        tactics: [],
      });
    // 첫 유닛 행동 뒤 트리거가 전투를 끝냈다 → 두 번째 유닛은 손대지 않는다.
    const s = mk();
    let over = false;
    const previewed: number[] = [];
    await runAiPhase(s, 'enemy', {
      onBeforeAct: (slot) => void previewed.push(slot),
      onUnitActed: () => {
        over = true;
      },
      ended: () => over,
    });
    const first = s.unitOfPerson(1)!;
    const second = s.unitOfPerson(2)!;
    expect(previewed).toEqual([first.slot]);
    expect(second.x).toBe(6);
    expect(second.y).toBe(2);
    expect(second.actionDone).toBe(false);
    // ended 훅이 없어도 session.result(B+1) 가 진행이 아니면 바로 끝낸다.
    const s2 = mk();
    s2.result = BattleResult.Win;
    const previewed2: number[] = [];
    await runAiPhase(s2, 'enemy', { onBeforeAct: (slot) => void previewed2.push(slot) });
    expect(previewed2).toEqual([]);
  });

  it('혼란(ailments 8)이면 이동도 공격도 하지 않는다(map 노트 0.11)', async () => {
    const s = makeSession({ casterXY: [5, 2], targetXY: [5, 5], casterFaction: Faction.Enemy, targetFaction: Faction.Player, casterAiMode: 1 });
    const enemy = s.unitOfPerson(0)!;
    enemy.ailments |= 0x08;
    const target = s.unitOfPerson(1)!;
    const hpBefore = target.hp;
    await runAiPhase(s, 'enemy', {});
    expect(enemy.x).toBe(5);
    expect(enemy.y).toBe(2);
    expect(target.hp).toBe(hpBefore);
    expect(enemy.actionDone).toBe(true); // 혼란도 "행동"으로 처리해 끝낸다(wait).
  });

  it('책사 계열이 책략을 쓰면 onTactic 훅이 결과+중심 칸과 함께 불린다(§1 AI 책략 연출 — 렌더러가 이 훅으로 MEFF 를 건다)', async () => {
    // 책사 계열(family 8)은 공격 점수가 75 미만이면 0 이라(formula-notes 0.11) AI 가 공격이 아니라 책략을 고른다.
    // 예전에는 공격 불가 병과(attackRange 11)를 썼지만, 원작 모드 1 은 「칠 수 있는 적」을 공격 범위 격자(`0x43c37a`)로 찾으므로
    // (`0x43c8b9` → flags 8) 공격 범위가 없는 병과는 적을 못 찾고 제자리에 머문다 — 그래서 공격 범위 1 로 바꿨다.
    const magicClass: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
    const classes: Class[] = new Array(53).fill(null).map(() => CLASS);
    classes[24] = magicClass; // 책사 계열(family 8 = classId/3===8)
    const t = tactic({ effectType: 0, mpCost: 6, rangePattern: 13, areaPattern: 0, animation: 7, learnLevel: new Array(53).fill(0).map((_, i) => (i === 24 ? 1 : 0)) });
    const persons: Person[] = [{ ...person([40, 40, 80, 80, 80]), classId: 24 }, person([40, 40, 10, 10, 10])];
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 5, faction: Faction.Enemy, aiMode: 1 };
    records[1] = { ...emptyDeployRecord(), personId: 1, x: 5, y: 7, faction: Faction.Player };
    const s = BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 1 },
      mapIndex: 0,
      grid: flatMap(10, 10),
      persons,
      classes,
      moveTable: MOVE_TABLE,
      items: [],
      tactics: [t],
    });
    const caster = s.unitOfPerson(0)!;
    const target = s.unitOfPerson(1)!;
    const hpBefore = target.hp;
    // pixiRenderer.runBattleAiPhase 가 실제로 거는 것과 같은 모양의 훅: onTactic → 렌더러 effect 호출.
    const renderer = new FakeRenderer();
    const tacticCalls: { center: { x: number; y: number } }[] = [];
    await runAiPhase(s, 'enemy', {
      onTactic: (_result, center) => {
        tacticCalls.push({ center });
        renderer.battleEffect(t.animation, center.x, center.y);
      },
    });
    expect(tacticCalls).toHaveLength(1); // onTactic 훅이 불렸다(center 포함).
    expect(renderer.calls.some((c) => c.method === 'battleEffect')).toBe(true); // 렌더러 effect 호출까지 이어졌다.
    expect(target.hp).toBeLessThan(hpBefore); // 실제로 책략이 적용됐다(resolveTacticCast 가 상태를 바꿨다).
    expect(caster.actionDone).toBe(true);
  });
});
