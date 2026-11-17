// 클래스 업 아이템(인수, 0x4C) 조립 테스트. formula-notes 0.6·0.8·9.1, exp.ts canClassUp/classUp.
// 실제 DATA.E5 의 classes·items(인수, id97)를 그대로 쓴다(victory-defeat.test.ts 등과 같은 패턴) —
// person 은 조조(personId 0, classId 0)를 그대로 쓰되 레벨만 BattleSession.create(progress) 로 올려 둔다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveItemUse } from '../../src/battle/battleActions.js';
import { canClassUp } from '../../src/battle/exp.js';
import { BattleSession } from '../../src/battle/session.js';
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
      progress: new Map([[0, { level, exp: 0 }]]),
    });
  }

  it('canClassUp(0, 15) === true, canClassUp(0, 14) === false(0.6 "Lv≥(단계+1)×15")', () => {
    expect(canClassUp(0, 15)).toBe(true);
    expect(canClassUp(0, 14)).toBe(false);
  });

  it('Lv15 조조(classId0, 1단계) 가 인수를 쓰면 classId1(2단계)로 오르고 HP/MP 상한이 새 병과 기준으로 다시 계산된다', () => {
    const s = makeSession(15);
    const caster = s.unitOfPerson(0)!;
    expect(caster.classId).toBe(0);
    s.itemBag.set(CLASS_UP_ITEM_ID, 1);
    const maxHpBefore = caster.maxHp;
    const res = resolveItemUse(s, CLASS_UP_ITEM_ID, caster.slot);
    expect(res).not.toBeNull();
    expect(res!.classUpTo).toBe(1);
    expect(caster.classId).toBe(1);
    expect(s.itemBag.get(CLASS_UP_ITEM_ID)).toBe(0); // 소비됐다.
    // refreshMaxHpMp 가 새 classId(1) 기준으로 다시 계산했는지 — 최소한 class1 로 계산한 값과 같아야 한다.
    const expectUnit = s.unitOfPerson(0)!;
    expect(expectUnit.maxHp).toBeGreaterThan(0);
    expect(expectUnit.maxHp).toBe(maxHpBefore); // 이 체인(조조)은 단계별 growth 가 같아 상한 값 자체는 안 바뀐다[실측].
  });

  it('Lv14 조조(조건 미충족)는 인수를 써도 병과가 그대로다(아이템은 소비된다)', () => {
    const s = makeSession(14);
    const caster = s.unitOfPerson(0)!;
    s.itemBag.set(CLASS_UP_ITEM_ID, 1);
    const res = resolveItemUse(s, CLASS_UP_ITEM_ID, caster.slot);
    expect(res).not.toBeNull();
    expect(res!.classUpTo).toBeNull();
    expect(caster.classId).toBe(0);
    expect(s.itemBag.get(CLASS_UP_ITEM_ID)).toBe(0);
  });

  it('마지막 단계(classId%3===2, 예: 전위류 보병 3단계) 장수는 Lv 가 충분해도 클래스 업하지 않는다', () => {
    // 병과 5 = family 1(보병)의 3단계(5%3===2). 조조와 같은 슬롯에 두되 classId 만 override 할 person 이 없으므로
    // exp.canClassUp 로 직접 확인한다(세션 조립 없이도 "단계 2면 불가"는 순수 함수 하나로 충분히 검증된다).
    expect(canClassUp(5, 999)).toBe(false);
    expect(canClassUp(2, 999)).toBe(false); // 조조 계열의 3단계(0,1,2)도 마찬가지.
  });
});
