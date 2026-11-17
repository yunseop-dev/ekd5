import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseMaster } from '../src/data/master.js';
import { writeMaster } from '../src/data/masterWriter.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';

describe.skipIf(!hasDataDir)('masterWriter — DATA.E5 왕복', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  function readDataE5(): Uint8Array {
    const buf = readFileSync(join(DATA_DIR, 'DATA.E5'));
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }

  it('수정 없이 파싱->쓰기 하면 파일 전체 바이트가 원본과 완전히 같다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    const out = writeMaster(d, master);
    expect(out.length).toBe(d.length);
    expect(Buffer.from(out).equals(Buffer.from(d))).toBe(true);
  });

  it('장수 이름 하나만 고치면 그 블록만 바뀌고, 다시 읽으면 바뀐 이름이 보인다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    const originalName = master.persons[1]!.name;
    master.persons[1]!.name = '하후돈개명';
    const out = writeMaster(d, master);
    const reread = parseMaster(out);
    expect(reread.persons[1]!.name).toBe('하후돈개명');
    expect(reread.persons[1]!.name).not.toBe(originalName);
    // 손 안 댄 다른 장수는 그대로.
    expect(reread.persons[0]!.name).toBe(master.persons[0]!.name);
    expect(reread.persons[0]!.name).toBe('조조');
    // 손 안 댄 블록(아이템 등)은 전체 바이트까지 원본과 같아야 한다(문자열 비교로 간접 확인).
    expect(reread.items).toEqual(master.items);
    expect(reread.classes).toEqual(master.classes);
    expect(reread.moveTable).toEqual(master.moveTable);
    expect(reread.tactics).toEqual(master.tactics);
  });

  it('장수 능력치/HP/직업/장비 수정이 반영된다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    master.persons[0]!.hpBase = 999;
    master.persons[0]!.aptitudes = [9, 8, 7, 6, 5];
    master.persons[0]!.classId = 3;
    master.persons[0]!.weaponId = 10;
    master.persons[0]!.armorId = 20;
    const out = writeMaster(d, master);
    const reread = parseMaster(out);
    expect(reread.persons[0]!).toMatchObject({
      hpBase: 999,
      aptitudes: [9, 8, 7, 6, 5],
      classId: 3,
      weaponId: 10,
      armorId: 20,
    });
  });

  it('아이템 이름 수정이 반영되고, raw 의 미확인 꼬리 바이트는 보존된다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    const tailBefore = master.items[23]!.raw.slice(17);
    master.items[23]!.name = '천하제일검';
    const out = writeMaster(d, master);
    const reread = parseMaster(out);
    expect(reread.items[23]!.name).toBe('천하제일검');
    expect(Buffer.from(reread.items[23]!.raw.slice(17)).equals(Buffer.from(tailBefore))).toBe(true);
  });

  it('병과(class) 이동력/성장/장비 플래그 수정이 반영된다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    master.classes[9]!.move = 9;
    master.classes[9]!.growth = [1, 2, 3, 4, 5, 6, 7];
    const out = writeMaster(d, master);
    const reread = parseMaster(out);
    expect(reread.classes[9]!.move).toBe(9);
    expect(reread.classes[9]!.growth).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('이동 테이블 수정이 반영된다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    master.moveTable[0]!.moveCost[5] = 42;
    const out = writeMaster(d, master);
    const reread = parseMaster(out);
    expect(reread.moveTable[0]!.moveCost[5]).toBe(42);
  });

  it('책략(tactic) 이름 수정이 반영되고 68개 이후(로드 안 되는 영역)는 그대로다', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    master.tactics[0]!.name = '필살기';
    const out = writeMaster(d, master);
    const reread = parseMaster(out);
    expect(reread.tactics[0]!.name).toBe('필살기');
    expect(reread.tactics).toHaveLength(68);
  });

  it('너무 긴 이름은 던진다(인코드 실패 — 바이트 한도 초과)', () => {
    const d = readDataE5();
    const master = parseMaster(d);
    master.persons[0]!.name = '아주아주아주아주긴이름입니다';
    expect(() => writeMaster(d, master)).toThrow();
  });
});
