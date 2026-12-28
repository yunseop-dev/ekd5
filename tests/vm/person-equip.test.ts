// 대본의 장비 지정(0x3e PERSON_EQUIP `0x41871f` · 0x48 UNIT_EQUIP `0x444b4e` → 둘 다 `0x4081dc`): 병과가 찰 수 있는지(`0x407cf7`) 먼저 본다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { itemCategory, scriptEquipToItemId } from '../../src/battle/items.js';
import { classForStageMode } from '../../src/battle/stats.js';
import { type Arg, type Instruction, section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { canPersonClassEquip } from '../../src/town/items.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

const num = (a: Arg | undefined): number => {
  const v = Array.isArray(a) ? a[1] : a;
  return typeof v === 'number' && v !== 0xffff ? v : 0;
};

/** 조건 안의 명령까지 모두 훑는다. */
function walk(ins: Instruction, op: number, out: number[][]): void {
  if (ins[1] === op) out.push(ins[2].map((a) => num(a)));
  for (const a of ins[2]) if (Array.isArray(a) && a[0] === 'cond' && Array.isArray(a[1])) walk(a[1] as unknown as Instruction, op, out);
}

function scan(op: number): { file: string; args: number[] }[] {
  const out: { file: string; args: number[] }[] = [];
  for (const kind of ['R', 'S'])
    for (let n = 0; n <= 57; n++) {
      const file = `${kind}_${String(n).padStart(2, '0')}.EEX`;
      let d: Uint8Array;
      try {
        d = new Uint8Array(readFileSync(`${DATA_DIR}/${file}`));
      } catch {
        continue;
      }
      const offs = sections(d);
      offs.forEach((o, i) => {
        for (const trig of section(d, o, offs[i + 1] ?? d.length, true)) {
          const got: number[][] = [];
          for (const ins of [...trig.conds, ...trig.body]) walk(ins, op, got);
          for (const args of got) out.push({ file, args });
        }
      });
    }
  return out;
}

describe.skipIf(!hasDataDir)('대본 장비 지정의 착용 검사', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }
  const master = parseMaster(new Uint8Array(readFileSync(`${DATA_DIR}/DATA.E5`)));
  const fresh = (): GameState => {
    const s = new GameState();
    s.loadItems(master.items);
    s.persons = master.persons;
    s.classes = master.classes;
    return s;
  };

  it('전 대본의 0x3e 는 5곳이고 모두 그 장수의 마스터 병과가 찰 수 있다', () => {
    const uses = scan(0x3e);
    expect(uses.map((u) => u.file)).toEqual(['R_00.EEX', 'R_22.EEX', 'R_33.EEX', 'R_46.EEX', 'R_48.EEX']);
    const blocked: string[] = [];
    for (const { file, args } of uses) {
      const [who, w, , a, , acc] = args as [number, number, number, number, number, number];
      ([w, a, acc] as const).forEach((v, slot) => {
        const id = scriptEquipToItemId(slot as 0 | 1 | 2, v);
        if (id !== null && !canPersonClassEquip(master.classes, master.persons[who]!.classId, master.items[id]!)) blocked.push(`${file} ${who} ${id}`);
      });
    }
    expect(blocked).toEqual([]);
  });

  it('전 대본의 0x48 216곳도 못 차는 장비를 주지 않는다(병과 단계 0~3 모두)', () => {
    const blocked: string[] = [];
    const uses = scan(0x48);
    for (const { file, args } of uses) {
      const [who, w, , a, , acc] = args as [number, number, number, number, number, number];
      const p = master.persons[who];
      if (!p) continue;
      ([w, a, acc] as const).forEach((v, slot) => {
        const id = scriptEquipToItemId(slot as 0 | 1 | 2, v);
        const it = id === null ? undefined : master.items[id];
        if (!it || itemCategory(it.type) !== slot) return;
        for (const m of [0, 1, 2, 3] as const)
          if (!canPersonClassEquip(master.classes, classForStageMode(p.classId, 30, m), it)) blocked.push(`${file} ${who} ${id}`);
      });
    }
    expect(uses.length).toBe(216);
    expect(blocked).toEqual([]);
  });

  it('못 차는 장비면 아무것도 바뀌지 않는다: 이전 장비 유지, 보물도감에도 안 오른다(`0x408254`)', () => {
    const s = fresh();
    // 조조(군주)는 활을 못 쓴다 / 기마책사 전용 보조구(+0x17 = 11)도 못 찬다.
    const bow = master.items.findIndex((it) => itemCategory(it.type) === 0 && !canPersonClassEquip(master.classes, master.persons[0]!.classId, it));
    const orb = master.items.findIndex((it) => itemCategory(it.type) === 2 && it.powerGrowth === 11);
    expect(bow).toBeGreaterThanOrEqual(0);
    expect(orb).toBeGreaterThanOrEqual(0);
    const before = s.currentEquip(0);
    s.applyPersonEquip(0, bow + 2, 0, 0, 0, orb - 51);
    expect(s.currentEquip(0)).toEqual(before);
    expect(s.record.hasTreasure(bow)).toBe(false);
    expect(s.record.hasTreasure(orb)).toBe(false);
  });

  it('해제 여부는 세 칸 모두 무기 인자로 정한다(`0x418927`·`0x41897f` 원작 버그)', () => {
    const s = fresh();
    s.applyPersonEquip(0, 25, 0, 0, 0, 0);
    const armor = s.currentEquip(0).armorId;
    s.applyPersonEquip(0, 0, 0, 1, 0, 1); // 무기 인자가 1 이 아니면 방어구·보조구 1 은 없는 번호라 무시
    expect(s.currentEquip(0)).toMatchObject({ weaponId: 23, armorId: armor });
    s.applyPersonEquip(0, 1, 0, 9, 0, 0); // 무기 인자 1 → 방어구 인자(0 아님)도 해제, 보조구 0 은 그대로
    expect(s.currentEquip(0)).toMatchObject({ weaponId: -1, armorId: -1 });
  });
});
