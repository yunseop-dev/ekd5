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
 * 아이템 레코드(25B). formula-notes 0.8(마스터 오프셋 기준, 런타임 오프셋은 재배치된다).
 * type: <14 무기, <18 방어구, <63 보조구, ≥63 소모품 — 보조구·소모품은 이 값 자체가 효과 코드(0x12~0x4C).
 * raw 는 masterWriter.ts 의 바이트 보존(이름 뒤 미확인 바이트)용으로 그대로 둔다.
 */
export interface Item {
  name: string;
  type: number; // 0x11
  specialEffectCode: number; // 0x12: 무기·방어구 고유 효과 코드(255=없음, type 가 홀수일 때만 유효)
  price: number; // 0x13. 255 = 비매품(구입·매각 불가 — 고유 장비·열매류 전부 255, town-shop 실측 [확인])
  icon: number; // 0x14: ITEM.E5 엔트리 번호
  power: number; // 0x15: 무기·방어구 Lv1 보정값 / 보조구 효과 값 / 소모품 회복량(255=전부)
  specialEffectValue: number; // 0x16
  powerGrowth: number; // 0x17: 레벨당 위력 증가(무기·방어구)
  uniqueFlag: number; // 0x18: 1 = 고유(최대 레벨 9), 0 = 일반(최대 레벨 3)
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
      specialEffectCode: r[0x12]!,
      price: r[0x13]!,
      icon: r[0x14]!,
      power: r[0x15]!,
      specialEffectValue: r[0x16]!,
      powerGrowth: r[0x17]!,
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

/**
 * 책략 레코드(70B). 73개 중 68개만 로드된다(0x44 루프, 0x40e21d). formula-notes 0.5(마스터 오프셋).
 * learnLevel[classId] = 0 이면 그 병과는 못 배운다. raw 는 masterWriter.ts 바이트 보존용.
 */
export interface Tactic {
  name: string;
  effectType: number; // 0x0B: 0~27(0.5 효과 종류 표)
  targetFaction: number; // 0x0C: 0 적, 1 아군, 2 자기/날씨
  rangePattern: number; // 0x0D: 사정 범위 = HITAREA 번호
  areaPattern: number; // 0x0E: 효과 범위 = EFFAREA 번호
  mpCost: number; // 0x0F: MP 소비량(조언·헌책은 이 값만큼 MP 회복)
  animation: number; // 0x10: 뜻 미확인(계열별 묶음 번호로 보임). 책략 연출 MEFF 번호가 아니다 — 원작은 EXE 표 `0x48f718`(vm/tacticFx.ts TACTIC_MEFF)을 쓴다
  learnLevel: number[]; // 0x11~0x45, length 53: 병과별 습득 레벨(0 = 못 배움)
  raw: Uint8Array;
}

export function parseTactics(block5: Uint8Array): Tactic[] {
  const RECORD = 70;
  const LOADED = 68;
  const out: Tactic[] = [];
  for (let i = 0; i < LOADED; i++) {
    const r = block5.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({
      name: cp949z(r.subarray(0, 11)),
      effectType: r[0x0b]!,
      targetFaction: r[0x0c]!,
      rangePattern: r[0x0d]!,
      areaPattern: r[0x0e]!,
      mpCost: r[0x0f]!,
      animation: r[0x10]!,
      learnLevel: Array.from(r.subarray(0x11, 0x11 + 53)),
      raw: r,
    });
  }
  return out;
}

/**
 * 장(章)별 상점 표(DATA.E5 블록2, 36B × 58). 런타임에는 `0x4b92e0` + 장번호×0x28(앞 4B = 객체 vtable 자리)에 놓인다.
 * 장번호 = 진행 번호(상태+7, 이 재구현의 scenarioN) ÷ 2(`0x40d6fd`) — 즉 R_xx 의 xx [확인].
 * - weapons: 무기상 16칸(`0x474d10`, 레코드 +4..+19 → 런타임 +8), 255 = 빈칸 [확인]
 * - tools: 도구상 16칸(`0x474d30`, 레코드 +20..+35 → 런타임 +0x18) [확인]
 * - header: 앞 4B. +0 은 구입/매각/장비 첫 클릭 대사의 담당 장수 ID(`0x463c00`, 9.10) [추정], 나머지 의미 [미확인]
 */
export interface Shop {
  header: [number, number, number, number];
  weapons: number[];
  tools: number[];
}

export function parseShops(block2: Uint8Array): Shop[] {
  const RECORD = 36;
  const n = Math.floor(block2.length / RECORD);
  const out: Shop[] = [];
  for (let i = 0; i < n; i++) {
    const r = block2.subarray(i * RECORD, (i + 1) * RECORD);
    out.push({
      header: [r[0]!, r[1]!, r[2]!, r[3]!],
      weapons: Array.from(r.subarray(4, 20)).filter((v) => v !== 255),
      tools: Array.from(r.subarray(20, 36)).filter((v) => v !== 255),
    });
  }
  return out;
}

export interface Master {
  persons: Person[];
  items: Item[];
  /** 장별 상점 표(블록2). writeMaster 는 블록2 를 원본 그대로 보존한다(편집 대상 아님). */
  shops: Shop[];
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
    // blocks[2] = 장별 상점 표(36B×58). 예전 주석의 "전투 58개 설정"은 틀렸다(0x468af9/0x468c53 [확인]).
    shops: parseShops(blocks[2]!),
    classes: parseClasses(blocks[3]!),
    moveTable: parseMoveTable(blocks[4]!),
    tactics: parseTactics(blocks[5]!),
  };
}
