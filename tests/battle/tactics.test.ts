// 책략 해석. 근거: formula-notes 0.5. 조조(군주, Lv1, SPI=41+9=50 가정)·황건적(SPI=20) 조합으로
// 실측 가능한 2~3개 책략을 손으로 계산해 맞춰 본다(명중·피해·회복·단계 전이).
import { describe, expect, it } from 'vitest';
import type { Tactic } from '../../src/data/master.js';
import { buildEquipment } from '../../src/battle/items.js';
import { ScriptedRng } from '../../src/battle/rng.js';
import {
  allStatUpIndices,
  buffTierTransition,
  canCast,
  MSG_TACTIC_TERRAIN,
  MSG_TACTIC_NO_ALLY_IN_RANGE,
  MSG_TACTIC_NO_ENEMY_IN_RANGE,
  MSG_TACTIC_OUT_OF_RANGE,
  MSG_TACTIC_TARGET_IS_ALLY,
  MSG_TACTIC_TARGET_IS_ENEMY,
  tacticNoCandidateMessage,
  tacticPickCell,
  tacticTargetTerrainReject,
  debuffStatIndex,
  mpCost,
  statusAilmentFor,
  tacticDamage,
  tacticHeal,
  tacticHitChance,
  tacticWeatherChange,
  weatherKindOf,
} from '../../src/battle/tactics.js';
import { Ailment, type BattleUnit, Faction, emptyEquipState } from '../../src/battle/types.js';
import type { CombatStats } from '../../src/battle/combatStats.js';

function tactic(p: Partial<Tactic>): Tactic {
  return {
    name: p.name ?? '',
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

function unit(p: Partial<BattleUnit>): BattleUnit {
  return {
    slot: 0,
    personId: 0,
    classId: 0,
    level: 1,
    faction: Faction.Player,
    x: 0,
    y: 0,
    dir: 0,
    status: 2,
    hp: 100,
    maxHp: 100,
    mp: 30,
    maxMp: 30,
    actionDone: false,
    moveDone: false,
    buffs: [3, 3, 3, 3, 3, 3],
    ailments: 0,
    aiMode: 7,
    aiTargetPerson: 0xffff,
    aiTargetX: 0,
    aiTargetY: 0,
    aptitudes: [41, 49, 46, 40, 42],
    hpBase: 100,
    mpBase: 30,
    exp: 0,
    equip: emptyEquipState(),
    ...p,
  };
}

function stats(spi: number, mor: number): CombatStats {
  return { atk: 0, def: 0, spi, agi: 0, mor, movePower: 0, maxHp: 0, maxMp: 0, expMult: 10, equipment: buildEquipment(emptyEquipState(), []) };
}

describe('초열(id0, 불, coef7) — 조조(SPI50) vs 황건적(SPI20, 명중 보정 없음)', () => {
  // TacticHitChance: a=SPI+MOR(조조)=50+42=92, t=20+20=40(황건적 MOR20 가정). a>=2t(80) -> 100.
  // ×9/10 보정(초열은 HIT_MULT_9_10 목록에 없음 — 0은 보정 없음 목록) 그대로 100.
  it('명중 100%(사다리 자체가 2배 이상이라 보정 전에 이미 100)', () => {
    const caster = unit({ level: 1 });
    const target = unit({ hp: 90, maxHp: 90, ailments: 0 });
    const cs = stats(50, 42);
    const ts = stats(20, 20);
    expect(tacticHitChance(0, caster, target, cs, ts, false)).toBe(100);
  });

  it('피해: d = 1+25=26, SPI 보정(50>=20: 26+(30/3)=26+10=36), coef7: 36*7/10=25(버림)', () => {
    const caster = unit({ level: 1 });
    const target = unit({ hp: 90, maxHp: 90 });
    const cs = stats(50, 42);
    const ts = stats(20, 20);
    const rng = new ScriptedRng([0, 0]); // 명중 통과 + 분산 r=0(기본값 그대로)
    const r = tacticDamage(0, caster, target, cs, ts, rng, true, false);
    expect(r.hit).toBe(true);
    expect(r.value).toBe(25);
  });
});

describe('피해 최소값(`0x43e416`)', () => {
  it('분산을 더한 뒤에 0 이면 1 — 0 에서 분산이 위로 가면 그 값 그대로다', () => {
    const weak = stats(0, 0);
    const strong = stats(400, 0);
    const caster = unit({ level: 1 });
    const target = unit({ hp: 90, maxHp: 90 });
    const roll = (r: number): number => tacticDamage(0, caster, target, weak, strong, new ScriptedRng([0, r]), true, false).value;
    expect([roll(0), roll(6)]).toEqual([1, 4]);
  });
});

describe('소보급(id39, HP 회복) — h = SPI(C)/10 + 40', () => {
  it('SPI 50 -> h = 5+40 = 45, noRandom 이면 보너스 없이 그대로(상한 안에서)', () => {
    const target = unit({ hp: 30, maxHp: 100 });
    const cs = stats(50, 42);
    const ts = stats(0, 0);
    const rng = new ScriptedRng([]);
    expect(tacticHeal(39, cs, target, ts, rng, false)).toBe(45);
  });
  it('상한: maxHp-hp 보다 크면 상한으로 자른다', () => {
    const target = unit({ hp: 90, maxHp: 100 });
    const cs = stats(50, 42);
    const ts = stats(0, 0);
    const rng = new ScriptedRng([]);
    expect(tacticHeal(39, cs, target, ts, rng, false)).toBe(10);
  });
});

describe('팔진도(id38)/현무(id66): 전부 회복', () => {
  it('maxHp - hp', () => {
    const target = unit({ hp: 40, maxHp: 90 });
    const cs = stats(50, 42);
    const rng = new ScriptedRng([]);
    expect(tacticHeal(38, cs, target, cs, rng, false)).toBe(50);
  });
});

describe('MP 소비(Tactic_PayCost 0x4255a5)', () => {
  it('MP절약(0x31) 있으면 소비 / val', () => {
    const t = tactic({ mpCost: 12 });
    const equipWithSave = buildEquipment(
      { weaponId: null, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: 0 },
      [{ name: '백우선', type: 0x31, specialEffectCode: 255, price: 0, icon: 0, power: 2, specialEffectValue: 0, powerGrowth: 0, uniqueFlag: 0, raw: new Uint8Array(25) }],
    );
    expect(mpCost(t, equipWithSave)).toBe(6);
    expect(mpCost(t, buildEquipment(emptyEquipState(), []))).toBe(12);
  });
});

describe('능력 증감 단계 전이(0.5)', () => {
  it('현재>3: up->6,down->3 / ==3: up->6,down->0 / <3: up->3,down->0', () => {
    expect(buffTierTransition(4, true)).toBe(6);
    expect(buffTierTransition(4, false)).toBe(3);
    expect(buffTierTransition(3, true)).toBe(6);
    expect(buffTierTransition(3, false)).toBe(0);
    expect(buffTierTransition(2, true)).toBe(3);
    expect(buffTierTransition(2, false)).toBe(0);
  });
  it('하강 id -> stat 인덱스', () => {
    expect(debuffStatIndex(23, false)).toBe(3); // 둔병 -> 순발
    expect(debuffStatIndex(27, true)).toBe(2); // 압박 + 책략가 -> 정신
    expect(debuffStatIndex(27, false)).toBe(0); // 압박 + 비책략가 -> 공격
  });
});

describe('61 기합·63 패기(별도 처리기, 0.5)', () => {
  it('기합은 공격 단계만, 패기는 공격·방어·순발·사기 4종', () => {
    expect(allStatUpIndices(61, false)).toEqual([0]);
    expect(allStatUpIndices(61, true)).toEqual([2]); // 책략가 병과는 정신(`0x42334a` → `0x44214e`)
    expect(allStatUpIndices(63, false)).toEqual([3, 4, 0, 1]);
    expect(allStatUpIndices(0, false)).toBeNull();
  });
});

describe('상태이상 id -> 비트', () => {
  it('허보/유언->혼란, 독연/독무->독, 포박/주박->부동, 봉책->금책', () => {
    expect(statusAilmentFor(31)).toBe(Ailment.Confusion);
    expect(statusAilmentFor(33)).toBe(Ailment.Poison);
    expect(statusAilmentFor(35)).toBe(Ailment.Immobile);
    expect(statusAilmentFor(37)).toBe(Ailment.Silence);
  });
});

describe('날씨(Weather_GetType/ChangeTo 0x44c345/0x44c36a)', () => {
  it('기후0: [0,0,0,1,2,3] -> 인덱스3 이상이 악천후', () => {
    expect(weatherKindOf(0, 0)).toBe(0);
    expect(weatherKindOf(0, 3)).toBe(1);
    expect(weatherKindOf(0, 4)).toBe(2);
  });
  it('58 호우: 악천후 중 가장 큰 인덱스, 59 맑음: 종류0 첫 인덱스', () => {
    expect(tacticWeatherChange(58, 0)).toBe(5); // climate0 = [0,0,0,1,2,3] -> idx5=3(>=2)
    expect(tacticWeatherChange(59, 0)).toBe(0);
  });
});

describe('canCast(0x422439)', () => {
  it('불 계열은 악천후(종류>=2)면 불가', () => {
    const caster = unit({});
    const t = tactic({ effectType: 0 });
    const ctx = { classes: [{ move: 4, attackRange: 0, growth: [], equip: [] }], items: [], moveTable: [], tactics: [t] };
    expect(canCast(0, caster, t, ctx, 1).ok).toBe(true);
    expect(canCast(0, caster, t, ctx, 2).ok).toBe(false);
  });
  it('습득하지 않은 병과(learnLevel 0)면 불가', () => {
    const caster = unit({ classId: 0 });
    const t = tactic({ effectType: 1, learnLevel: new Array(53).fill(0) });
    const ctx = { classes: [{ move: 4, attackRange: 0, growth: [], equip: [] }], items: [], moveTable: [], tactics: [t] };
    expect(canCast(5, caster, t, ctx, 0).ok).toBe(false);
  });
  it('MP 부족이면 불가', () => {
    const caster = unit({ mp: 2 });
    const t = tactic({ effectType: 1, mpCost: 10 });
    const ctx = { classes: [{ move: 4, attackRange: 0, growth: [], equip: [] }], items: [], moveTable: [], tactics: [t] };
    expect(canCast(5, caster, t, ctx, 0).ok).toBe(false);
  });
});

describe('플레이어 대상 칸 지형 검사(0x422aba → 0x43fd67)', () => {
  it('바람 계열을 숲(지형 2)에 쓰면 문구를 돌려 시전을 막고, 평지(0)는 통과', () => {
    expect(tacticTargetTerrainReject(3, 2)).toBe(MSG_TACTIC_TERRAIN);
    expect(tacticTargetTerrainReject(3, 0)).toBeNull();
  });
  it('땅 계열은 3·4 만, 효과 종류 4 이상은 지형과 무관', () => {
    expect(tacticTargetTerrainReject(2, 0)).toBe(MSG_TACTIC_TERRAIN);
    expect(tacticTargetTerrainReject(2, 3)).toBeNull();
    expect(tacticTargetTerrainReject(4, 2)).toBeNull();
    expect(tacticTargetTerrainReject(19, 2)).toBeNull();
  });
  it('지형을 모르면(격자 밖) 막지 않는다', () => {
    expect(tacticTargetTerrainReject(3, null)).toBeNull();
  });
});

describe('플레이어 대상 고르기(`0x45731d`: 모드 2 적 / 3 아군)', () => {
  const caster = unit({ slot: 0 });
  const ally = unit({ slot: 20 }); // 우군도 같은 편(`0x406a90` 슬롯 < 35)
  const enemy = unit({ slot: 40 });
  const heal = tactic({ effectType: 19, targetFaction: 1 }); // 소보급류(회복 `0x425e25` 모드 3)
  const rock = tactic({ effectType: 2, targetFaction: 0 }); // 낙석(피해 `0x4257d6` 모드 2)

  it('범위 안 빈 칸은 무시하고 계속 고른다 — 시전(MP 소비)으로 넘어가지 않는다(0x457599)', () => {
    expect(tacticPickCell(heal, caster, null, true)).toEqual({ kind: 'ignore' });
    expect(tacticPickCell(rock, caster, null, true)).toEqual({ kind: 'ignore' });
  });
  it('범위 밖은 「범위내가 아닙니다.」(0x457665)', () => {
    expect(tacticPickCell(heal, caster, ally, false)).toEqual({ kind: 'reject', message: MSG_TACTIC_OUT_OF_RANGE });
    expect(tacticPickCell(rock, caster, null, false)).toEqual({ kind: 'reject', message: MSG_TACTIC_OUT_OF_RANGE });
  });
  it('편이 다르면 문구 뒤 계속 고른다: 아군 책략에 적 → 「적군 부대입니다.」, 적 책략에 같은 편 → 「아군 부대는 공격할 수 없습니다.」', () => {
    expect(tacticPickCell(heal, caster, enemy, true)).toEqual({ kind: 'reject', message: MSG_TACTIC_TARGET_IS_ENEMY });
    expect(tacticPickCell(rock, caster, ally, true)).toEqual({ kind: 'reject', message: MSG_TACTIC_TARGET_IS_ALLY });
    expect(tacticPickCell(heal, caster, ally, true)).toEqual({ kind: 'ok' });
    expect(tacticPickCell(heal, caster, caster, true)).toEqual({ kind: 'ok' });
    expect(tacticPickCell(rock, caster, enemy, true)).toEqual({ kind: 'ok' });
  });
  it('지형은 고르기 단계에서 보지 않는다 — 평지 적도 고를 수 있고, 지형 문구는 처리기(0x422aba)가 낸다', () => {
    expect(tacticPickCell(rock, caster, enemy, true)).toEqual({ kind: 'ok' });
    expect(tacticTargetTerrainReject(rock.effectType, 0)).toBe(MSG_TACTIC_TERRAIN);
  });
  it('범위 안에 고를 편의 부대(HP > 0)가 없으면 「범위내에 아군/적군 부대가 없습니다.」(0x457461)', () => {
    expect(tacticNoCandidateMessage(rock, caster, [caster, ally])).toBe(MSG_TACTIC_NO_ENEMY_IN_RANGE);
    expect(tacticNoCandidateMessage(rock, caster, [unit({ slot: 41, hp: 0 })])).toBe(MSG_TACTIC_NO_ENEMY_IN_RANGE);
    expect(tacticNoCandidateMessage(rock, caster, [enemy])).toBeNull();
    expect(tacticNoCandidateMessage(heal, caster, [enemy])).toBe(MSG_TACTIC_NO_ALLY_IN_RANGE);
    expect(tacticNoCandidateMessage(heal, caster, [caster])).toBeNull();
  });
});
