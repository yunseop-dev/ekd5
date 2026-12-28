// 유닛 정보 창(0x4425ff) 데이터 조립 — 순수 함수만(그리기는 pixiRenderer). 사용자 보고 9.
import { describe, expect, it } from 'vitest';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction, emptyEquipState } from '../../src/battle/types.js';
import type { Class, Item, MoveRow, Person } from '../../src/data/master.js';
import { GameState } from '../../src/vm/state.js';
import { buildUnitInfo, formatUnitInfoLines, personBiography, PERSON_BIOGRAPHY_BASE, PERSON_BIOGRAPHY_MAX_ID } from '../../src/scene/unitInfoView.js';

function flatMap(w: number, h: number) {
  return { w, h, terrain: new Uint8Array(w * h).fill(0) };
}

const CLASS: Class = { move: 4, attackRange: 1, growth: [3, 3, 3, 3, 3, 5, 1], equip: new Array(18).fill(0) };
const CLASSES: Class[] = new Array(53).fill(null).map(() => CLASS);
const MOVE_TABLE: MoveRow[] = new Array(27).fill(null).map(() => ({ terrainEffect: new Array(30).fill(10), moveCost: new Array(30).fill(1) }));

function person(name: string): Person {
  return { name, faceBase: 0, gfxByte: 0, criticalLineType: 0, aptitudes: [40, 40, 40, 40, 40], hpBase: 100, mpBase: 30, classId: 1, level: 10, exp: 0, weaponId: 255, armorId: 255 };
}

function item(p: Partial<Item>): Item {
  return { name: p.name ?? '', type: p.type ?? 0, specialEffectCode: p.specialEffectCode ?? 255, price: p.price ?? 0, icon: p.icon ?? 0, power: p.power ?? 0, specialEffectValue: p.specialEffectValue ?? 0, powerGrowth: p.powerGrowth ?? 0, uniqueFlag: p.uniqueFlag ?? 0, raw: new Uint8Array(25) };
}

function makeSessionAndUnit(faction: Faction, imsg: string[] = []) {
  const persons: Person[] = [person('조조')];
  const records = Array.from({ length: 115 }, () => emptyDeployRecord());
  records[0] = { ...emptyDeployRecord(), personId: 0, x: 3, y: 3, faction };
  const items: Item[] = [item({ name: '단검' }), item({ name: '가죽갑옷', type: 14 }), item({ name: '부적', type: 20 })];
  const session = BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: flatMap(10, 10),
    persons,
    classes: CLASSES,
    moveTable: MOVE_TABLE,
    items,
    tactics: [],
  });
  const unit = session.unitOfPerson(0)!;
  unit.equip = { ...emptyEquipState(), weaponId: 0, armorId: 1, accessoryId: 2 };
  const state = new GameState();
  state.loadPersons(persons);
  state.imsg = imsg;
  return { session, unit, state };
}

describe('personBiography(IMSG 450+personId)', () => {
  it('450 = 조조 열전 텍스트', () => {
    const imsg = new Array(650).fill('');
    imsg[450] = '자는 맹덕...';
    expect(personBiography(imsg, 0)).toBe('자는 맹덕...');
  });
  it('범위 밖(병사류, personId>198)이면 null', () => {
    const imsg = new Array(650).fill('x');
    expect(personBiography(imsg, PERSON_BIOGRAPHY_MAX_ID + 1)).toBeNull();
  });
  it('IMSG를 못 읽었으면(빈 배열) null', () => {
    expect(personBiography([], 0)).toBeNull();
  });
  it('상수가 analysis 노트 그대로(450~648, 199개)', () => {
    expect(PERSON_BIOGRAPHY_BASE).toBe(450);
    expect(PERSON_BIOGRAPHY_MAX_ID).toBe(198);
  });
});

describe('buildUnitInfo(0x4425ff 데이터 조립)', () => {
  it('편(side)은 아군/우군/적군 세 갈래', () => {
    const player = makeSessionAndUnit(Faction.Player);
    const ally = makeSessionAndUnit(Faction.Ally);
    const enemy = makeSessionAndUnit(Faction.Enemy);
    expect(buildUnitInfo(player.unit, player.session, player.state).side).toBe('아군');
    expect(buildUnitInfo(ally.unit, ally.session, ally.state).side).toBe('우군');
    expect(buildUnitInfo(enemy.unit, enemy.session, enemy.state).side).toBe('적군');
  });

  it('이름은 state.personName, 장비 3칸 이름이 그대로 들어간다', () => {
    const { unit, session, state } = makeSessionAndUnit(Faction.Player);
    const info = buildUnitInfo(unit, session, state);
    expect(info.name).toBe('조조');
    expect(info.equipment).toEqual({ weapon: '단검', armor: '가죽갑옷', accessory: '부적' });
  });

  it('이름의 숫자는 지운다(`0x47a957` → `0x407b47`)', () => {
    const { unit, session, state } = makeSessionAndUnit(Faction.Enemy);
    state.personName = () => '보병12';
    expect(buildUnitInfo(unit, session, state).name).toBe('보병');
  });

  it('능력치는 combatStats.computeCombatStats 그대로(장비 보정 포함)', () => {
    const { unit, session, state } = makeSessionAndUnit(Faction.Player);
    const info = buildUnitInfo(unit, session, state);
    expect(info.stats.atk).toBeGreaterThan(0);
    expect(info.stats.movePower).toBeGreaterThan(0);
    expect(info.hp).toBe(unit.hp);
    expect(info.maxHp).toBe(unit.maxHp);
  });

  it('장수열전은 IMSG가 있으면 채워지고 없으면 null', () => {
    const withBio = makeSessionAndUnit(Faction.Player, (() => {
      const imsg = new Array(650).fill('');
      imsg[450] = '자는 맹덕...';
      return imsg;
    })());
    expect(buildUnitInfo(withBio.unit, withBio.session, withBio.state).biography).toBe('자는 맹덕...');
    const noBio = makeSessionAndUnit(Faction.Player);
    expect(buildUnitInfo(noBio.unit, noBio.session, noBio.state).biography).toBeNull();
  });
});

describe('formatUnitInfoLines', () => {
  it('이름·편·레벨, HP/MP, 능력치, 장비, 열전 줄로 나눈다', () => {
    const { unit, session, state } = makeSessionAndUnit(Faction.Player, (() => {
      const imsg = new Array(650).fill('');
      imsg[450] = '가나다라마바사아자차카타파하';
      return imsg;
    })());
    const info = buildUnitInfo(unit, session, state);
    const lines = formatUnitInfoLines(info, 5);
    expect(lines[0]).toContain('조조');
    expect(lines[0]).toContain('아군');
    expect(lines.some((l) => l.startsWith('HP'))).toBe(true);
    expect(lines.some((l) => l.includes('장비: 단검, 가죽갑옷, 부적'))).toBe(true);
    // 열전은 wrapWidth(5)로 줄바꿈된다.
    const bioLines = lines.filter((l) => /^[가-힣]+$/.test(l));
    expect(bioLines.every((l) => l.length <= 5)).toBe(true);
    expect(bioLines.join('')).toBe('가나다라마바사아자차카타파하');
  });

  it('장비가 하나도 없으면 "장비 없음"', () => {
    const { unit, session, state } = makeSessionAndUnit(Faction.Player);
    unit.equip = emptyEquipState();
    const info = buildUnitInfo(unit, session, state);
    const lines = formatUnitInfoLines(info);
    expect(lines).toContain('장비 없음');
  });
});
