// DATA.E5(Ls12, 블록 6개) 라이터(M2). master.ts 의 파서가 다루는 필드(장수/아이템/병과/
// 이동표/책략)만 되돌려 쓰고, 그 필드가 덮지 않는 바이트(레코드 사이 미확인 간격·장수 레코드의
// 0x0c·0x11·0x1f, 책략 블록의 69~72번째 레코드 등 — ekd5-analysis.md 3.3/3.6/3.7 참고)는
// 원본 블록 바이트를 그대로 복사해 보존한다.
//
// 파일 전체 바이트 왕복을 위해: 수정 안 한 블록은 원본 압축 엔트리 바이트를 그대로 재사용하고
// (우리 압축기는 원작 인코더와 달라 같은 내용도 다시 압축하면 바이트가 달라진다), 수정한
// 블록만 ls12Writer 의 자체 압축기로 다시 압축한다. 사전(dict)도 원본 파일 것을 그대로 쓴다.
import { encodeCp949 } from './codec.js';
import { entries, load } from './ls12.js';
import { packLs12, type PackEntry } from './ls12Writer.js';
import type { Class, Item, Master, MoveRow, Person, Tactic } from './master.js';

/** 이름 칸(최대 len바이트, 널종단) 중 실제로 쓰는 [base, base+encoded.length] 만 고친다 —
 * cp949z(읽기 쪽)는 첫 널에서 멈추므로, 그 뒤 바이트는 이름과 무관한 다른 필드가 숨어 있을
 * 수 있다(실측: 책략 레코드 일부는 이름이 짧고 그 뒤 칸에 0이 아닌 값이 있었다). 그 바이트까지
 * 0으로 밀어버리면 "손 안 댄 바이트 보존"이 깨진다. */
function writeCp949z(buf: Uint8Array, base: number, len: number, text: string): void {
  const encoded = encodeCp949(text);
  if (encoded.length > len - 1) {
    throw new Error(`이름이 너무 깁니다(최대 ${len - 1}바이트, 인코드 결과 ${encoded.length}바이트): "${text}"`);
  }
  buf.set(encoded, base);
  buf[base + encoded.length] = 0;
}

function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function writePersons(block0: Uint8Array, persons: Person[]): Uint8Array {
  const RECORD = 32;
  const out = block0.slice();
  persons.forEach((p, i) => {
    const base = i * RECORD;
    writeCp949z(out, base, 12, p.name);
    out[base + 0x0d] = p.faceBase & 0xff;
    out[base + 0x0e] = (p.faceBase >>> 8) & 0xff;
    out[base + 0x0f] = p.gfxByte;
    out[base + 0x10] = p.criticalLineType;
    for (let k = 0; k < 5; k++) out[base + 0x12 + k] = p.aptitudes[k]!;
    out[base + 0x17] = p.hpBase & 0xff;
    out[base + 0x18] = (p.hpBase >>> 8) & 0xff;
    out[base + 0x19] = p.mpBase;
    out[base + 0x1a] = p.classId;
    out[base + 0x1b] = p.level;
    out[base + 0x1c] = p.exp;
    out[base + 0x1d] = p.weaponId;
    out[base + 0x1e] = p.armorId;
  });
  return out;
}

export function writeItems(block1: Uint8Array, items: Item[]): Uint8Array {
  const RECORD = 25;
  const out = block1.slice();
  items.forEach((it, i) => {
    const base = i * RECORD;
    const rec = Uint8Array.from(it.raw); // 17B 이후 미확인 필드는 raw 그대로 보존
    writeCp949z(rec, 0, 17, it.name);
    out.set(rec, base);
  });
  return out;
}

export function writeClasses(block3: Uint8Array, classes: Class[]): Uint8Array {
  const RECORD = 27;
  const out = block3.slice();
  classes.forEach((c, i) => {
    const base = i * RECORD;
    out[base] = c.move;
    out[base + 1] = c.attackRange;
    for (let k = 0; k < 7; k++) out[base + 2 + k] = c.growth[k]!;
    for (let k = 0; k < 18; k++) out[base + 9 + k] = c.equip[k]!;
  });
  return out;
}

export function writeMoveTable(block4: Uint8Array, rows: MoveRow[]): Uint8Array {
  const RECORD = 60;
  const out = block4.slice();
  rows.forEach((r, i) => {
    const base = i * RECORD;
    for (let k = 0; k < 30; k++) out[base + k] = r.terrainEffect[k]!;
    for (let k = 0; k < 30; k++) out[base + 30 + k] = r.moveCost[k]!;
  });
  return out;
}

/** 73개 중 68개만 로드된다(master.ts LOADED=68, 0x40e21d) — 69~73번째 레코드 바이트는
 * tactics 배열에 없으므로 block5.slice() 로 그대로 보존된다. */
export function writeTactics(block5: Uint8Array, tactics: Tactic[]): Uint8Array {
  const RECORD = 70;
  const out = block5.slice();
  tactics.forEach((t, i) => {
    const base = i * RECORD;
    const rec = Uint8Array.from(t.raw);
    writeCp949z(rec, 0, 12, t.name);
    out.set(rec, base);
  });
  return out;
}

/** DATA.E5 원본 바이트 + 수정된 Master 구조체 -> 새 DATA.E5 바이트.
 * blocks[2](장별 상점 표 36B×58, master.ts parseShops — 편집 대상 아님)는 항상 원본 그대로 보존한다. */
export function writeMaster(dataE5: Uint8Array, master: Master): Uint8Array {
  const rows = entries(dataE5);
  const originalBlocks = load(dataE5);
  const newBlocks: Uint8Array[] = [
    writePersons(originalBlocks[0]!, master.persons),
    writeItems(originalBlocks[1]!, master.items),
    originalBlocks[2]!.slice(),
    writeClasses(originalBlocks[3]!, master.classes),
    writeMoveTable(originalBlocks[4]!, master.moveTable),
    writeTactics(originalBlocks[5]!, master.tactics),
  ];
  const originalDict = dataE5.subarray(16, 0x110);
  const packEntries: PackEntry[] = newBlocks.map((nb, i) => {
    const orig = originalBlocks[i]!;
    if (bytesEqual(nb, orig)) {
      // 수정 없음 — 원본 압축 엔트리 바이트를 그대로 재사용해 파일 전체가 원본과 같게 한다.
      const row = rows[i]!;
      return { data: nb, literal: dataE5.subarray(row.offset, row.offset + row.csize) };
    }
    return { data: nb };
  });
  const packed = packLs12(packEntries, originalDict);
  return packed.bytes;
}
