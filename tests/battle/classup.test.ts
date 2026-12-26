// 클래스 업 아이템(인수, 0x4C) 조립 테스트. formula-notes 0.6·0.8·9.1, exp.ts canClassUp/classUp.
// 실제 DATA.E5 의 classes·items(인수, id97)를 그대로 쓴다(victory-defeat.test.ts 등과 같은 패턴) —
// person 은 조조(personId 0, classId 0)를 그대로 쓰되 레벨만 BattleSession.create(progress) 로 올려 둔다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveItemUse } from '../../src/battle/battleActions.js';
import { canClassUp } from '../../src/battle/exp.js';
import { BattleSession } from '../../src/battle/session.js';
import { unitGrowth7 } from '../../src/battle/stats.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { parseMaster } from '../../src/data/master.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function flatMap(w: number, h: number) {
  return { w, h, terrain: new Uint8Array(w * h).fill(0) };
}

describe.skipIf(!hasDataDir)('인수(클래스 업 아이템, 실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  const master = parseMaster(readFile('DATA.E5'));
  const CLASS_UP_ITEM_ID = 97; // master.items[97] = 인수(type 0x4C) — 실측, inspect 로 확인.

  it('실측: master.items[97] 이 인수(type 0x4C)다', () => {
    expect(master.items[CLASS_UP_ITEM_ID]?.name).toBe('인수');
    expect(master.items[CLASS_UP_ITEM_ID]?.type).toBe(0x4c);
  });

  function makeSession(level: number): BattleSession {
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 5, faction: Faction.Player };
    return BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 0 },
      mapIndex: 0,
      grid: flatMap(10, 10),
      persons: master.persons,
      classes: master.classes,
      moveTable: master.moveTable,
      items: master.items,
      tactics: master.tactics,
      progress: new Map([[0, { level, exp: 0 }]]),
    });
  }

  it('canClassUp(0, 15) === true, canClassUp(0, 14) === false(0.6 "Lv≥(단계+1)×15")', () => {
    expect(canClassUp(0, 15)).toBe(true);
    expect(canClassUp(0, 14)).toBe(false);
  });

  it('Lv15 조조(classId0, 1단계) 가 인수를 쓰면 classId1 로 오르고 HP/MP 최대치가 옛 병과 성장 ×2 만큼 늘며 가득 찬다(0x41fa2b)', () => {
    const s = makeSession(15);
    const caster = s.unitOfPerson(0)!;
    expect(caster.classId).toBe(0);
    s.itemBag.set(CLASS_UP_ITEM_ID, 1);
    const maxHpBefore = caster.maxHp;
    const maxMpBefore = caster.maxMp;
    const growthBefore = unitGrowth7(caster, master.classes);
    caster.hp = 1; // 다친 상태에서 써도 새 최대치로 채운다(0x44182e(0x4075bb)).
    caster.mp = 0;
    const res = resolveItemUse(s, CLASS_UP_ITEM_ID, caster.slot);
    expect(res).not.toBeNull();
    expect(res!.classUpTo).toBe(1);
    expect(caster.classId).toBe(1);
    expect(s.itemBag.has(CLASS_UP_ITEM_ID)).toBe(false); // 소비됐다(마지막 하나라 항목째 지워진다).
    const g = master.classes[0]!.growth;
    expect(caster.maxHp).toBe(Math.min(maxHpBefore + ((g[5]! * 2) & 0xff), 500));
    expect(caster.maxMp).toBe(Math.min(maxMpBefore + ((g[6]! * 2) & 0xff), 250));
    expect(caster.maxHp).toBeGreaterThan(maxHpBefore);
    expect(caster.hp).toBe(caster.maxHp);
    expect(caster.mp).toBe(caster.maxMp);
    expect(unitGrowth7(caster, master.classes).slice(0, 5)).toEqual(growthBefore.slice(0, 5)); // 다른 능력치는 그대로.
    // 새로 쓸 수 있게 된 책략(옛 병과 0, 새 병과 ≠0 이고 ≤ Lv).
    const expected = master.tactics
      .map((t, id) => ({ t, id }))
      .filter(({ t, id }) => id < 0x44 && (t.learnLevel[0] ?? 0) === 0 && (t.learnLevel[1] ?? 0) !== 0 && (t.learnLevel[1] ?? 0) <= 15)
      .map(({ id }) => id);
    expect(res!.learnedTactics).toEqual(expected);
    // 늘어난 성장은 영속 기록(PersonProgress.growth)에 남는다.
    expect(new Map(s.progressSnapshot()).get(0)!.growth![5]).toBe(caster.growthAnchor!.growth[5]);
  });

  it('Lv14 조조(조건 미충족)에게는 인수를 쓸 수 없다(병과 그대로, 아이템 보존)', () => {
    const s = makeSession(14);
    const caster = s.unitOfPerson(0)!;
    s.itemBag.set(CLASS_UP_ITEM_ID, 1);
    const res = resolveItemUse(s, CLASS_UP_ITEM_ID, caster.slot);
    expect(res).toBeNull();
    expect(caster.classId).toBe(0);
    expect(s.itemBag.get(CLASS_UP_ITEM_ID)).toBe(1);
  });

  it('마지막 단계(classId%3===2, 예: 전위류 보병 3단계) 장수는 Lv 가 충분해도 클래스 업하지 않는다', () => {
    // 병과 5 = family 1(보병)의 3단계(5%3===2). 조조와 같은 슬롯에 두되 classId 만 override 할 person 이 없으므로
    // exp.canClassUp 로 직접 확인한다(세션 조립 없이도 "단계 2면 불가"는 순수 함수 하나로 충분히 검증된다).
    expect(canClassUp(5, 999)).toBe(false);
    expect(canClassUp(2, 999)).toBe(false); // 조조 계열의 3단계(0,1,2)도 마찬가지.
  });
});
