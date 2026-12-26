// 레벨업·인수 연출 순서(vm/levelUpFx.ts). 근거: Person_LevelUp `0x407758`(표시 1), 인수 처리기 `0x41fa2b`.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { resolveItemUse } from '../../src/battle/battleActions.js';
import { LEARNABLE_TACTICS, tacticsLearnedAt } from '../../src/battle/exp.js';
import { BattleSession } from '../../src/battle/session.js';
import { emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { parseMaster } from '../../src/data/master.js';
import type { UnitFxStep } from '../../src/scene/renderer.js';
import { classUpNewLevels, classUpOldLevels } from '../../src/scene/unitPresenceView.js';
import { presentClassUp, presentLevelUps } from '../../src/vm/levelUpFx.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

type Call = string;

function recorder(s: BattleSession, slot: number) {
  const calls: Call[] = [];
  const r = {
    battleScrollTo: async (x: number, y: number) => void calls.push(`scroll ${x},${y}`),
    battleUnitAnim: async (sl: number, anim: number) => void calls.push(`anim ${sl} ${anim} class${s.units[slot]!.classId}`),
    playSe: (id: number) => void calls.push(`se ${id}`),
    showMessage: async (text: string) => void calls.push(`msg ${text}`),
    wait: async (ms: number) => void calls.push(`wait ${ms}`),
    battleUnitFx: async (step: UnitFxStep) => void calls.push(`fx ${step.kind}${'classId' in step ? ` ${step.classId}` : ''}`),
  };
  return { r, calls };
}

describe('인수 변신 밝기 단계(0x41fa2b)', () => {
  it('앞 16틱 = (i >> 1) + 1 누적(16 이상은 흰색), 뒤 16틱 = (16 − i) >> 1', () => {
    expect(classUpOldLevels()).toEqual([1, 2, 4, 6, 9, 12, 16, 20, 25, 30, 36, 42, 49, 56, 64, 72]);
    expect(classUpNewLevels()).toEqual([8, 7, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2, 2, 1, 1, 0]);
  });
});

describe.skipIf(!hasDataDir)('레벨업·인수 연출(실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  const master = parseMaster(readFile('DATA.E5'));

  function makeSession(level: number): BattleSession {
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 5, y: 5, faction: Faction.Player };
    return BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 0 },
      mapIndex: 0,
      grid: { w: 10, h: 10, terrain: new Uint8Array(100) },
      persons: master.persons,
      classes: master.classes,
      moveTable: master.moveTable,
      items: master.items,
      tactics: master.tactics,
      progress: new Map([[0, { level, exp: 0 }]]),
    });
  }

  it('레벨업은 레벨마다: 화면 맞춤 → 돌기(UNIT_ANIM 11) → SE 0x0b → 「레벨 N」 → 그 레벨 습득 책략마다 「배웠다」(0x407758)', async () => {
    const learn = master.tactics.map((t) => t.learnLevel);
    // 군주(병과 0)가 무언가를 배우는 레벨 L 을 찾아 L−2 → L 로 두 레벨을 올린다.
    const L = Array.from({ length: 49 }, (_, i) => i + 2).find((lv) => tacticsLearnedAt(0, lv, learn).length > 0)!;
    expect(L).toBeDefined();
    const s = makeSession(L);
    const { r, calls } = recorder(s, 0);
    await presentLevelUps(r, s, 0, '조조', 0, L - 2, L);
    const names = (lv: number) => tacticsLearnedAt(0, lv, learn).map((id) => `msg 책략「${master.tactics[id]!.name}」`);
    const head = (lv: number) => ['scroll 5,5', 'anim 0 11 class0', 'se 11', `msg 조조는 레벨 ${lv}`];
    const want = [...head(L - 1), ...names(L - 1), ...head(L), ...names(L)];
    // 띠 글자는 조사까지 비교하지 않고 앞부분만(조사는 josa.test.ts).
    expect(calls.map((c, i) => c.slice(0, want[i]?.length ?? 0))).toEqual(want);
    expect(tacticsLearnedAt(0, L, learn).every((id) => id < LEARNABLE_TACTICS)).toBe(true);
  });

  it('인수: 옛 병과로 돌기 → SE 0x21 옛 그림 하얗게 → SE 0x0c 새 그림 → 「클래스가 올라갔다」 → 배운 책략 → 평소 모습(0x41fa2b)', async () => {
    const s = makeSession(15);
    const u = s.unitOfPerson(0)!;
    s.itemBag.set(97, 1); // 인수
    const res = resolveItemUse(s, 97, u.slot)!;
    expect(res.classUpTo).toBe(1);
    const { r, calls } = recorder(s, u.slot);
    await presentClassUp(r, s, u.slot, '조조', 0, 1, '군웅', ['화계']);
    expect(calls).toEqual([
      'scroll 5,5',
      'anim 0 11 class0',
      'se 33',
      'fx classUpOld 0',
      'se 12',
      'fx classUpNew 1',
      'msg 조조는 군웅으로 클래스가 올라갔다!',
      'msg 책략「화계」를 배웠다!',
      'fx classUpEnd',
      'anim 0 0 class1',
    ]);
    expect(u.classId).toBe(1);
  });
});
