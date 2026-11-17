// DATA.E5(Ls12, 블록 6개) 파서. 레이아웃은 ekd5-analysis.md 3.3/3.6/3.7.
import { decodeCp949 } from './codec.js';
import { load } from './ls12.js';

function cp949z(bytes: Uint8Array): string {
  let end = 0;
  while (end < bytes.length && bytes[end] !== 0) end++;
  return decodeCp949(bytes.subarray(0, end), 'replace');
}

/** 장수/병사 레코드(32B). 오프셋은 3.3 표 참고. */
export interface Person {
  name: string;
  faceBase: number; // u16 @0x0D — FACE.E5 번호 = faceBase + 7 (조조 0은 예외)
  gfxByte: number; // u8 @0x0F
  criticalLineType: number; // u8 @0x10 — 필살 대사 유형(0~9)
  aptitudes: [number, number, number, number, number]; // u8[5] @0x12~0x16, 자질
  hpBase: number; // u16 @0x17, Lv1 최대 HP
  mpBase: number; // u8 @0x19, Lv1 최대 MP
  classId: number; // u8 @0x1A
  level: number; // u8 @0x1B
  exp: number; // u8 @0x1C
  weaponId: number; // u8 @0x1D
  armorId: number; // u8 @0x1E
}

export function parsePersons(block0: Uint8Array): Person[] {
  const RECORD = 32;
  const n = block0.length / RECORD;
  const out: Person[] = [];
  for (let i = 0; i < n; i++) {
    const r = block0.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({
      name: cp949z(r.subarray(0, 12)),
      faceBase: r[0x0d]! | (r[0x0e]! << 8),
      gfxByte: r[0x0f]!,
      criticalLineType: r[0x10]!,
      aptitudes: [r[0x12]!, r[0x13]!, r[0x14]!, r[0x15]!, r[0x16]!],
      hpBase: r[0x17]! | (r[0x18]! << 8),
      mpBase: r[0x19]!,
      classId: r[0x1a]!,
      level: r[0x1b]!,
      exp: r[0x1c]!,
      weaponId: r[0x1d]!,
      armorId: r[0x1e]!,
    });
  }
  return out;
}

/**
 * 아이템 레코드(25B, 마스터 오프셋). ekd5-battle-notes-formula.md 0.8 + 실제 DATA.E5 값으로 검증(town-shop
 * M2): type(<14 무기/<18 방어구/<63 보조구/≥63 소모품), price(255=비매품 — 모든 uniqueFlag=1 항목 + 능력치
 * 열매가 255다[확인, 실측]), icon(ITEM.E5 엔트리 번호, name과 1:1), power(Lv1 보정값/보조 효과값/회복량),
 * effectCode(무기·방어구 전용 특수효과, uniqueFlag일 때만 유효, 255=없음), effectVal(그 효과 값),
 * growPerLevel(레벨당 위력 증가), uniqueFlag(1=고유 장비, 최대 레벨 9 — 그 밖 일반 장비는 3).
 */
export interface Item {
  name: string;
  type: number; // +0x11
  effectCode: number; // +0x12(=마스터 0x12), uniqueFlag일 때만 유효, 255=없음
  price: number; // +0x13(=마스터 0x13 그대로). 255 = 비매품(구입·매각 불가 — 고유 장비·열매류 전부 255)
  icon: number; // +0x14(=마스터 0x14) ITEM.E5 엔트리 번호
  power: number; // +0x15
  effectVal: number; // +0x16
  growPerLevel: number; // +0x17
  uniqueFlag: number; // +0x18. 1 = 고유(최대 레벨 9), 0 = 일반(최대 레벨 3)
  raw: Uint8Array;
}

export function parseItems(block1: Uint8Array): Item[] {
  const RECORD = 25;
  const n = block1.length / RECORD;
  const out: Item[] = [];
  for (let i = 0; i < n; i++) {
    const r = block1.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({
      name: cp949z(r.subarray(0, 17)),
      type: r[0x11]!,
      effectCode: r[0x12]!,
      price: r[0x13]!,
      icon: r[0x14]!,
      power: r[0x15]!,
      effectVal: r[0x16]!,
      growPerLevel: r[0x17]!,
      uniqueFlag: r[0x18]!,
      raw: r,
    });
  }
  return out;
}

/** 병과 레코드(27B): u8 이동력, u8 공격범위 패턴(=HITAREA.E5 번호), u8[7] 성장, u8[18] 장비 플래그. */
export interface Class {
  move: number;
  attackRange: number;
  growth: number[]; // length 7: 능력치5(1~4) + HP(3~6) + MP(1~3)
  equip: number[]; // length 18: 장비 가능 종류 플래그(쌍)
}

export function parseClasses(block3: Uint8Array): Class[] {
  const RECORD = 27;
  const n = block3.length / RECORD;
  const out: Class[] = [];
  for (let i = 0; i < n; i++) {
    const r = block3.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({
      move: r[0]!,
      attackRange: r[1]!,
      growth: Array.from(r.subarray(2, 9)),
      equip: Array.from(r.subarray(9, 27)),
    });
  }
  return out;
}

/** 이동 테이블(60B × 27 계열): 앞 30B 지형 효과(×10%), 뒤 30B 이동 비용(255=불가). */
export interface MoveRow {
  terrainEffect: number[]; // length 30
  moveCost: number[]; // length 30
}

export function parseMoveTable(block4: Uint8Array): MoveRow[] {
  const RECORD = 60;
  const n = block4.length / RECORD;
  const out: MoveRow[] = [];
  for (let i = 0; i < n; i++) {
    const r = block4.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({ terrainEffect: Array.from(r.subarray(0, 30)), moveCost: Array.from(r.subarray(30, 60)) });
  }
  return out;
}

/** 책략 레코드(70B). 73개 중 68개만 로드된다(0x44 루프, 0x40e21d). 이름 외 필드는 [미확인]. */
export interface Tactic {
  name: string;
  raw: Uint8Array;
}

export function parseTactics(block5: Uint8Array): Tactic[] {
  const RECORD = 70;
  const LOADED = 68;
  const out: Tactic[] = [];
  for (let i = 0; i < LOADED; i++) {
    const r = block5.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({ name: cp949z(r.subarray(0, 12)), raw: r });
  }
  return out;
}

export interface Master {
  persons: Person[];
  items: Item[];
  classes: Class[];
  moveTable: MoveRow[];
  tactics: Tactic[];
}

/** DATA.E5 원본 바이트(Ls12 압축 해제 전)를 받아 블록 6개를 모두 파싱한다. */
export function parseMaster(dataE5: Uint8Array): Master {
  const blocks = load(dataE5);
  return {
    persons: parsePersons(blocks[0]!),
    items: parseItems(blocks[1]!),
    // blocks[2] = 전투 58개 설정(36B×58) — M0 범위 밖, 아직 파싱하지 않음
    classes: parseClasses(blocks[3]!),
    moveTable: parseMoveTable(blocks[4]!),
    tactics: parseTactics(blocks[5]!),
  };
}
