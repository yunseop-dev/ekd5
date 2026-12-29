// 전투 세션: 배치 레코드 115개 → 런타임 유닛 115개 + 턴/페이즈/결과 상태(Pixi·EEX 의존 없음).
// 근거: ekd5-battle-notes-map.md 0.3(배치)·0.4(런타임 유닛)·0.6(턴 진행)·0.7(조건)·2.4(유닛 생성).
// 스크립트 레이어(src/vm/executor.ts)가 戦前処理 op(0x44~0x4e)로 DeployRecord[] 를 채운 뒤 BattleSession.create()로
// 굳히고, 전투 루프(runBattleSection)와 화면(SceneRenderer.runBattlePlayerPhase 등)이 이 객체 하나를 함께 본다.
import type { BattleGrid } from '../data/battleMap.js';
import type { Class, Item, MoveRow, Person, Tactic } from '../data/master.js';
import { attackCells } from './attackRange.js';
import { computeCombatStats } from './combatStats.js';
import { EXP_ELIGIBLE_MAX_ID } from './exp.js';
import { familyOf, isRangedFamily } from './family.js';
import { EquipEffect, buildEquipment, equipBonus, equipEffectValue, hasEquipEffect } from './items.js';
import { type MoveRangeResult, buildOccupancy, moveCostRow, moveRange } from './move.js';
import { Rng } from './rng.js';
import { baseLevel, effectiveMovePower, initUnit, unitGrowth, unitGrowth7, unitLevel } from './stats.js';
import {
  ALLY_NPC_SLOT_END,
  Ailment,
  type BattleSetup,
  type BattleUnit,
  DIR_OFFSETS,
  type DeployRecord,
  type Direction,
  Faction,
  type GateDraw,
  GATE_KIND_MIN,
  type MapObject,
  NO_PERSON,
  SLOT_COUNT,
  SORTIE_SLOT_END,
  TERRAIN_FIRE,
  TERRAIN_SHIP,
  UnitStatus,
  type EquipState,
  emptyEquipState,
  isAllySide,
  scriptAiToInternal,
  scriptDirToRuntime,
} from './types.js';
import { type Rect, countUnits, isDefeat, isVictory } from './victory.js';

/** 레벨업/경험치 영속화용 스냅샷(장수 ID → 레벨·경험치). GameState 가 전투 사이에 들고 다닌다. */
export interface PersonProgress {
  level: number;
  exp: number;
  /** 현재 병과(JOIN_PARTY 의 단계 올림·인수 클래스 업). 없으면 마스터 병과. */
  classId?: number;
  /**
   * 레벨 level 시점의 누적 성장 7종(공격·방어·정신·순발·사기·HP·MP — 원작 장수 구조체에 더해 둔 양).
   * JOIN_PARTY 가 L × g(마스터 병과)로 시작하고, 레벨업마다 그때 병과의 g 를 더한다(stats.ts joinGrowth/
   * addLevelGrowth). 없으면(옛 세이브) stats.ts partyGrowth 대체값을 쓴다.
   */
  growth?: number[];
  /** 열매로 오른 자질 5종(공격·방어·정신·순발·사기). 없으면 마스터 자질. */
  aptitudes?: number[];
}

/** 전투 결과(전투 상태 B+1). 0 진행, 2 승리/종료, 3 패배(map 노트 0.6). */
export const BattleResult = {
  Running: 0,
  Win: 2,
  Lose: 3,
} as const;
export type BattleResult = (typeof BattleResult)[keyof typeof BattleResult];

/** 페이즈(B+0x10). 0 아군, 1 우군, 2 적군. */
export type BattlePhase = 0 | 1 | 2;

/** 스크립트 유닛 지정 특수값(0x45d36a). 0x400 누구든, 0x401 아군 아무나, 0x402 적군 아무나. */
export const UNIT_REF_ANY = 0x400;
export const UNIT_REF_ANY_ALLY = 0x401;
export const UNIT_REF_ANY_ENEMY = 0x402;

/** BattleSession.create 입력. master 가 비어 있어도(테스트·데이터 없는 경우) 세션은 만들어진다. */
export interface BattleSessionInit {
  records: readonly DeployRecord[];
  setup: BattleSetup;
  /** SCENE_SETUP 모드 3 의 맵 번호(= S 파일 번호). */
  mapIndex: number;
  grid: BattleGrid | null;
  persons: readonly Person[];
  classes: readonly Class[];
  moveTable: readonly MoveRow[];
  /** 아이템 표(phase 2a 추가). 생략하면 장비 보정 없이(아이템 없음) 유닛을 만든다(기존 호출부 호환). */
  items?: readonly Item[];
  /** 책략 표(phase 2b 추가). 생략하면 책략을 쓸 수 없다(테스트 호환). */
  tactics?: readonly Tactic[];
  /**
   * 이전 전투에서 넘어온 장수 레벨·경험치(phase 2b, GameState.personProgress). 있으면 아군 출진 슬롯의
   * 마스터 레벨/경험치 대신 이 값을 쓴다 — 전투 밖 레벨업 저장소가 없으므로 이 방식으로 영속화한다.
   */
  progress?: ReadonlyMap<number, PersonProgress>;
  /**
   * RNG 시드. 생략하면 Date.now()와 맵 번호를 섞은 값(비결정적, 실전투 기본값) — 원작이 시드를 언제 처음
   * 넣는지는 노트에 없어([미확인]) 매 전투 "새로 섞는" 쪽을 택했다. 테스트는 명시해 재현한다.
   */
  seed?: number;
  /**
   * 파티 공용 창고(GameState.itemBag)를 **참조로** 그대로 받는다(복사 아님) — 도구 메뉴에서 쓴 소모품이
   * 전투가 끝난 뒤에도 실제로 줄어들어 있어야 한다(battleOps.ts finalizeBattle 이 넘긴다). 생략하면
   * (테스트 등) 전투 전용 빈 주머니를 새로 만든다 — 그 경우 소비는 이 세션 밖으로 전달되지 않는다.
   */
  partyBag?: Map<number, number>;
  /** 동료 집합(GameState.partyMembers). 우군 슬롯에 놓인 동료는 지금 레벨·병과·장비로 나온다. */
  partyMembers?: ReadonlySet<number>;
  /** 이야기 단계(GameState.ageStage) — 이름 없는 병사의 클래스 단계(stats.ts npcStageMode). */
  ageStage?: number;
  /**
   * 아군 출진 장수의 현재 장비(GameState.personEquip — 마을 장비·PERSON_EQUIP 0x3e·JOIN_PARTY 자동 장비).
   * 있으면 마스터 기본 장비 대신 이 값을 쓴다. 예전에는 출진 유닛이 늘 마스터 장비(단검 Lv1 등)로 싸웠다.
   */
  playerEquip?: ReadonlyMap<number, EquipState>;
}

/** 마스터 데이터가 없을 때 쓰는 자리표시 HP(유닛이 "살아 있게"만 한다 — COND_PERSON_STAT HP==0 오발동 방지). */
const PLACEHOLDER_HP = 100;

function isGone(s: UnitStatus): boolean {
  return s === UnitStatus.Retreated || s === UnitStatus.Dead;
}

/** 진영 필터(태그 3): 0~3 그 진영, 4 아군+우군, 5 적+제3세력, 6 전부. 추정: 0xFFFF(생략) = 전부. */
export function factionMatches(filter: number, f: Faction): boolean {
  if (filter <= 3) return f === filter;
  if (filter === 4) return f === Faction.Player || f === Faction.Ally;
  if (filter === 5) return f === Faction.Enemy || f === Faction.Third;
  return true;
}

function inRect(x: number, y: number, r: Rect): boolean {
  const [xa, xb] = r.x1 <= r.x2 ? [r.x1, r.x2] : [r.x2, r.x1];
  const [ya, yb] = r.y1 <= r.y2 ? [r.y1, r.y2] : [r.y2, r.y1];
  return x >= xa && x <= xb && y >= ya && y <= yb;
}

/** 한 칸 이동 방향(목적지 기준). 같은 칸이면 null. */
function stepDir(fx: number, fy: number, tx: number, ty: number): Direction | null {
  const dx = Math.sign(tx - fx);
  const dy = Math.sign(ty - fy);
  if (dx === 0 && dy === 0) return null;
  // 대각이면 가로 우선(경로가 아니라 순간 이동일 때만 해당).
  if (dx !== 0) return dx > 0 ? 1 : 3;
  return dy > 0 ? 2 : 0;
}

export class BattleSession {
  readonly units: BattleUnit[];
  readonly setup: BattleSetup;
  readonly mapIndex: number;
  readonly grid: BattleGrid | null;
  /** 0부터 센다(화면·COND_TURN 은 +1). */
  turn = 0;
  /**
   * 「턴 수 N/M」 띠에 보이는 턴(0부터). 원작은 띠를 전투 시작·불러오기(`0x45112c`)와 턴 시작 처리(`0x450de5`), 대본 0x5d(`0x41953b`)에서만
   * 다시 쓴다. 턴 번호는 그 앞(`0x450f16`)에서 오르므로 제한 턴을 넘긴 퇴각과 턴 시작 날씨 변화 동안에는 지난 턴이 그대로 보인다.
   */
  shownTurn = 0;
  /**
   * ITEM_GET 받는 사람 1027(0x403)의 장수 번호(객체 `0x4c0568` +4). 전투 시작에는 없음(`0x457fbf`). 아군·우군의 물리 공격
   * 시작(`0x4066d4`~`0x4066ef`, combat.ts)과 모든 책략 시전(`0x4279c5`~`0x4279d6`, battleActions.ts)만 고쳐 쓴다.
   */
  lastActor: number | null = null;
  phase: BattlePhase = 0;
  result: BattleResult = BattleResult.Running;
  /** 출진 장수 레벨 절사 평균 + 보정(L0). 디버그 표시용. */
  readonly baseLevel: number;
  /**
   * 맵 오브젝트(op 0x21 MAP_OBJECT, 표 `0x4be499`). 칸 하나에 하나. 놓는 순서대로 쌓인다(화면은 이 목록을 매 프레임 읽어
   * 불 애니메이션을 그린다). grid.terrain 도 함께 바뀌므로 이동 비용(지형 26 불)이 저절로 따라온다.
   */
  readonly mapObjects: MapObject[] = [];
  /**
   * 맵 그림 위에 덮어 그린 GATE.E5 그림(놓은 순서). 원작은 맵 픽셀 버퍼(`0x4b8c20`)의 3×3 칸을 바로 덮어써서 치운 뒤에도 그 그림이
   * 남고, 이웃 성문과 겹치는 칸은 나중 것이 이긴다. 저장에는 따로 담지 않는다(battleSnapshot.ts).
   */
  readonly gateDraws: GateDraw[] = [];
  private readonly classes: readonly Class[];
  private readonly moveTable: readonly MoveRow[];
  /** 아이템 표(phase 2a 추가). combat.ts/tactics.ts/ai.ts 가 getClasses()/getItems()/getMoveTable() 로 읽는다. */
  private readonly items: readonly Item[];
  /** 책략 표(phase 2b 추가). */
  private readonly tactics: readonly Tactic[];
  /**
   * 전투 하나당 Rng 인스턴스 하나(phase 2b, rng.ts 조립 힌트). combat.ts/tactics.ts/ai.ts 호출이 전부 이
   * 인스턴스를 공유해 원작의 "전역 시드 하나"와 같은 소비 순서를 낸다.
   */
  readonly rng: Rng;
  /**
   * 전투용 소모품 주머니(phase 2b, 도구 메뉴). init.partyBag 이 있으면 그 Map 을 그대로(참조로) 쓴다 —
   * 전투 중 소비가 GameState.itemBag(파티 공용 창고)에 그대로 반영된다. 없으면(테스트 등) 전투 전용
   * 빈 Map 을 새로 만든다. key = 아이템 인덱스, value = 남은 개수.
   */
  readonly itemBag: Map<number, number>;
  /**
   * 배치 레코드 115개(스크립트 상태 `0x49d708`+0x2044) 사본. 원작은 전투가 시작된 뒤에도 이 표를 그대로 두고,
   * 戦前処理 뒤쪽·戦中処理의 SORTIE_POS(0x4b, `0x418241`)가 여기 아군 슬롯의 x·y·플래그를 고친다. 숨김 유닛이 나올 때
   * UNIT_APPEAR(0x4c) 는 유닛의 처음 자리가 아니라 이 레코드의 x·y 로 놓는다(모드 1 `0x41745a`~`0x41749f`, 모드 0
   * `0x459129`~`0x4591b6`). 예: S_20 「수송 부대」 선택지가 별동대 슬롯 3·5·7~10 을 수송로 (21~23, 20~24) 로 옮긴다.
   */
  readonly deployRecords: DeployRecord[];

  private constructor(init: BattleSessionInit, units: BattleUnit[], L0: number) {
    this.deployRecords = init.records.map((r) => structuredClone(r));
    this.units = units;
    this.setup = init.setup;
    this.mapIndex = init.mapIndex;
    // 세션마다 지형 사본을 쓴다(MAP_OBJECT 가 지형을 바꾼다 — HEXZMAP 원본 배열을 건드리면 다음 전투에 남는다).
    this.grid = init.grid ? { w: init.grid.w, h: init.grid.h, terrain: Uint8Array.from(init.grid.terrain) } : null;
    this.classes = init.classes;
    this.moveTable = init.moveTable;
    this.items = init.items ?? [];
    this.tactics = init.tactics ?? [];
    this.baseLevel = L0;
    const seed = init.seed ?? ((Date.now() ^ (init.mapIndex * 2654435761)) >>> 0);
    this.rng = new Rng(seed);
    this.itemBag = init.partyBag ?? new Map<number, number>();
  }

  // ---- 전투 로직(phase 2a: combat.ts/tactics.ts/ai.ts)용 마스터 데이터 접근자 ----
  getClasses(): readonly Class[] {
    return this.classes;
  }
  getItems(): readonly Item[] {
    return this.items;
  }
  getMoveTable(): readonly MoveRow[] {
    return this.moveTable;
  }
  getTactics(): readonly Tactic[] {
    return this.tactics;
  }

  /** 주머니에서 아이템 하나를 쓴다(수량 1 감소). 없으면 false. 마지막 하나를 쓰면 항목을 지운다 —
   * 마을 창고 takeItem(town/inventory.ts)과 같게, 개수 0 인 항목([id, 0])이 창고·세이브에 남지 않게 한다. */
  useBagItem(itemId: number): boolean {
    const n = this.itemBag.get(itemId) ?? 0;
    if (n <= 0) return false;
    if (n === 1) this.itemBag.delete(itemId);
    else this.itemBag.set(itemId, n - 1);
    return true;
  }

  /**
   * 레벨업 영속화 스냅샷(장수 ID ≤ 25, formula-notes 0.6 경험치 대상): 이번 전투에서 레벨업한 유닛만이 아니라
   * 전투에 있던 전원을 돌려준다(호출부가 GameState.personProgress 에 병합 — exp.ts addExp() 가 이미 가드하므로
   * 레벨업 불가 대상은 애초에 안 들어온다). 아군 출진 슬롯(0~14)만 담는다 — 우군/적 NPC 로 나온 같은 장수
   * (예: 동료가 되기 전 적으로 나온 관우)는 배치 레코드의 상대 레벨로 만든 임시 레벨이라, 그 값으로 동료의
   * 레벨·병과를 덮으면 안 된다(합류 시 JOIN_PARTY 가 어차피 레벨을 다시 정한다, state.joinParty).
   */
  progressSnapshot(): [number, PersonProgress][] {
    const out: [number, PersonProgress][] = [];
    for (const u of this.units) {
      if (u.slot >= SORTIE_SLOT_END) continue;
      if (u.personId === NO_PERSON || u.personId > EXP_ELIGIBLE_MAX_ID) continue;
      const p: PersonProgress = { level: u.level, exp: u.exp, classId: u.classId };
      if (u.growthAnchor && this.classes[u.classId]) p.growth = unitGrowth7(u, this.classes);
      if (u.aptitudesRaised) p.aptitudes = [...u.aptitudes];
      out.push([u.personId, p]);
    }
    return out;
  }

  /**
   * 배치 레코드 115개 → 런타임 유닛(0x44ecdc). 진영 비트 0(아군) 레코드는 런타임 슬롯 0부터, 우군은 15부터,
   * 적·제3세력은 35부터 차례로 채운다(레코드 번호와 런타임 슬롯이 다를 수 있다 — op 0x47 의 "우군" 행은
   * 슬롯 15~ 쪽으로 옮겨 간다). 빈 슬롯은 status Empty 로 둔다.
   */
  static create(init: BattleSessionInit): BattleSession {
    const { records, persons, classes } = init;
    const progress = init.progress;
    const sortieLevels: number[] = [];
    for (let i = 0; i < SORTIE_SLOT_END; i++) {
      const r = records[i];
      if (!r || r.personId === NO_PERSON) continue;
      // phase 2b: 이전 전투에서 넘어온 레벨(progress)이 있으면 그걸, 없으면 마스터 기본 레벨로 근사한다.
      sortieLevels.push(progress?.get(r.personId)?.level ?? persons[r.personId]?.level ?? 1);
    }
    const L0 = baseLevel(sortieLevels, init.setup.levelOffsetTag);

    const units: BattleUnit[] = [];
    for (let s = 0; s < SLOT_COUNT; s++) units.push(BattleSession.emptyUnit(s));
    let nextPlayer = 0;
    let nextAlly = SORTIE_SLOT_END;
    let nextEnemy = ALLY_NPC_SLOT_END;
    records.forEach((rec, i) => {
      if (rec.personId === NO_PERSON) return;
      let slot: number;
      if (i < SORTIE_SLOT_END && rec.faction === Faction.Player) {
        slot = nextPlayer++;
      } else if (rec.faction === Faction.Ally || rec.faction === Faction.Player) {
        if (nextAlly >= ALLY_NPC_SLOT_END) return; // 우군 20칸 초과 — 원작도 자리가 없다(추정: 버린다)
        slot = nextAlly++;
      } else {
        if (nextEnemy >= SLOT_COUNT) return;
        slot = nextEnemy++;
      }
      const playerSlot = slot < SORTIE_SLOT_END;
      // 우군 슬롯의 장수가 이미 동료면(`0x44edd4` → `0x41c710`) 마스터·상대 레벨 대신 지금 상태로 나온다(S_35·S_46 조조). 적 슬롯은 아니다.
      const partyAlly = !playerSlot && slot < ALLY_NPC_SLOT_END && init.partyMembers?.has(rec.personId) === true;
      const own = playerSlot || partyAlly;
      const person = persons[rec.personId];
      const prog = own ? progress?.get(rec.personId) : undefined;
      const level = own ? (prog?.level ?? person?.level ?? 1) : unitLevel(L0, rec.relLevel);
      let unit: BattleUnit;
      if (person && classes[person.classId]) {
        const classOverride = own && prog?.classId !== undefined && classes[prog.classId] ? prog.classId : undefined;
        const equipOverride = own ? init.playerEquip?.get(rec.personId) : undefined;
        unit = initUnit({ slot, rec, person, classes, level, items: init.items, classIdOverride: classOverride, equipOverride, growthOverride: prog?.growth, ageStage: init.ageStage, partyAlly });
        if (prog) unit.exp = prog.exp; // phase 2b: 영속화된 경험치(레벨은 이미 initUnit 에 반영됨).
      } else {
        // 마스터가 없거나(헤드리스 테스트) 병과 표가 없으면 HP/MP 를 자리표시 값으로 둔다.
        unit = {
          ...BattleSession.emptyUnit(slot),
          personId: rec.personId,
          classId: person?.classId ?? 0,
          level,
          faction: playerSlot ? Faction.Player : rec.faction,
          x: rec.x,
          y: rec.y,
          dir: scriptDirToRuntime(rec.scriptDir),
          status: rec.hidden ? UnitStatus.Waiting : UnitStatus.OnMap,
          hp: PLACEHOLDER_HP,
          maxHp: PLACEHOLDER_HP,
          aiMode: playerSlot ? 7 : scriptAiToInternal(rec.aiMode),
          aiTargetPerson: rec.aiTargetPerson,
          aiTargetX: rec.aiTargetX,
          aiTargetY: rec.aiTargetY,
        };
      }
      units[slot] = unit;
    });
    const session = new BattleSession(init, units, L0);
    // Unit_Init → 0x444c58: 숨김이 아니면 슬롯 차례로 맵에 놓되 칸이 차 있으면 가까운 빈칸으로(0x4411b0). 차지 판정은 먼저 놓인
    // 유닛만 본다(나중 슬롯은 아직 맵에 없다).
    const placed = new Set<number>();
    for (const u of units) {
      if (u.status !== UnitStatus.OnMap) continue;
      const cell = session.nearestFreeCell(u.x, u.y, u.slot, (cx, cy) => placed.has(cy * 0x100 + cx));
      u.x = cell.x;
      u.y = cell.y;
      placed.add(u.y * 0x100 + u.x);
    }
    return session;
  }

  private static emptyUnit(slot: number): BattleUnit {
    return {
      slot,
      personId: NO_PERSON,
      classId: 0,
      level: 1,
      faction: slot < SORTIE_SLOT_END ? Faction.Player : slot < ALLY_NPC_SLOT_END ? Faction.Ally : Faction.Enemy,
      x: 0,
      y: 0,
      dir: 0,
      status: UnitStatus.Empty,
      hp: 0,
      maxHp: 0,
      mp: 0,
      maxMp: 0,
      actionDone: false,
      moveDone: false,
      buffs: [3, 3, 3, 3, 3, 3],
      ailments: 0,
      aiMode: 1,
      aiTargetPerson: NO_PERSON,
      aiTargetX: 0,
      aiTargetY: 0,
      aptitudes: [0, 0, 0, 0, 0],
      hpBase: 0,
      mpBase: 0,
      exp: 0,
      equip: emptyEquipState(),
    };
  }

  /**
   * 레벨이 바뀐 유닛의 최대 HP/MP 를 다시 계산한다(Person_LevelUp `0x407758` 이 AddStat(5/6) 으로 장수의
   * HP·MP 기본값을 올리고, 전투 유닛의 최대치는 그 값 + 장비로 그때그때 계산된다 — formula-notes 0.3/0.6).
   * fill(기본)이면 오르기 전에 가득이었던 HP·MP 를 새 최대치로 채운다 — LEVEL_UP op(`0x416fc7~0x417074`)의 "HP == 최대" 검사다.
   * 경험치로 오른 레벨(`0x408d42` → `0x407758`)은 장수의 기본값만 올리고 유닛의 HP·MP(+0x10·+0x14)를 쓰지 않는다 [확인] —
   * 이 경로는 fill = false 로 부른다(최대치만 오르고 지금 HP·MP 는 그대로).
   */
  refreshMaxHpMp(u: BattleUnit, fill = true): void {
    if (u.personId === NO_PERSON || !this.classes[u.classId]) return;
    const equip = buildEquipment(u.equip, this.items);
    const g = (k: number) => unitGrowth(u, this.classes, k);
    // `0x4075bb`/`0x4075ea`: min(기본 + 장비 보정, 500/250) — 장비 보정을 더한 뒤 자른다.
    const maxHp = Math.min(Math.min(u.hpBase + g(5), 500) + equipBonus(5, equip), 500);
    const maxMp = Math.min(Math.min(u.mpBase + g(6), 250) + equipBonus(6, equip), 250);
    if (fill && u.hp >= u.maxHp) u.hp = maxHp;
    if (fill && u.mp >= u.maxMp) u.mp = maxMp;
    u.maxHp = maxHp;
    u.maxMp = maxMp;
  }

  // ---- 조회 ----

  /** 슬롯이 실제 장수를 담고 있는가(빈 슬롯 제외). */
  private present(u: BattleUnit): boolean {
    return u.status !== UnitStatus.Empty && u.personId !== NO_PERSON;
  }

  unitAt(x: number, y: number): BattleUnit | null {
    return this.units.find((u) => u.status === UnitStatus.OnMap && u.x === x && u.y === y) ?? null;
  }

  /** 장수 ID 로 유닛을 찾는다(같은 장수가 여러 슬롯에 있으면 낮은 슬롯). */
  unitOfPerson(personId: number): BattleUnit | null {
    return this.units.find((u) => this.present(u) && u.personId === personId) ?? null;
  }

  /**
   * 스크립트 유닛 지정(장수 ID 또는 0x400/0x401/0x402)이 이 유닛과 맞는가.
   * 추정: "아군 아무나"(0x401)는 아군측 그룹(슬롯 < 35, Unit_IsAlly)으로 본다.
   */
  matchesRef(u: BattleUnit, ref: number): boolean {
    if (!this.present(u)) return false;
    if (ref === UNIT_REF_ANY) return true;
    if (ref === UNIT_REF_ANY_ALLY) return isAllySide(u.slot);
    if (ref === UNIT_REF_ANY_ENEMY) return !isAllySide(u.slot);
    return u.personId === ref;
  }

  /** 맵 위(상태 2) 유닛 중 지정과 맞는 것들. */
  onMapUnitsMatching(ref: number): BattleUnit[] {
    return this.units.filter((u) => u.status === UnitStatus.OnMap && this.matchesRef(u, ref));
  }

  isVictory(): boolean {
    return isVictory(this.units, this.setup.enemyLeader);
  }

  isDefeat(): boolean {
    return isDefeat(this.units, this.setup.allyLeader);
  }

  countUnits(factionFilter: number, rect?: Rect): number {
    return countUnits(this.units, factionFilter, rect);
  }

  /**
   * COND_ADJACENT(A, B, 태그38)(`0x45cfc3`, 호출 `0x413f0a`). 원작은 A 의 주변 **8칸**(표 `0x498778`: 상·우·하·좌 + 대각선
   * 4칸, `0x437b95`)을 훑는다 — 예전 재구현은 상하좌우만 봐서 S_01 화웅이 대각선에서 정보를 쳐도 「내 이름은 화웅!」
   * (플래그 41)이 열리지 않았다(2026-12 정정).
   * - B 가 그룹 지정(≥ 0x200: 0x400 누구나·0x401 아군 아무나·0x402 적군 아무나)이면 8칸 안에 맞는 유닛이 있으면 참
   *   (`0x45d36a`, 셋째 인자는 보지 않는다).
   * - 둘 다 장수 지정이면 8칸 안에 B 가 있고, 셋째 인자 ≠ 0 이면 그대로 참. 셋째 인자 = 0 이면 **서로의 공격 범위 안**
   *   이어야 참(`0x45d2a1(A,B) && 0x45d2a1(B,A)`) — 일기토 트리거가 이 형태다. 그 검사에서 궁병·궁기병·포차 계열
   *   (`0x407bc0` = 2·4·5)은 공격 범위를 주변 8칸(패턴 1)으로 본다.
   * 두 유닛 모두 맵 위(상태 2)·HP > 0 이어야 한다(`0x428200`·`0x4069d0`).
   */
  isAdjacent(refA: number, refB: number, plain = 1): boolean {
    const alive = (u: BattleUnit) => u.hp > 0;
    const as = this.onMapUnitsMatching(refA).filter(alive);
    const bs = this.onMapUnitsMatching(refB).filter(alive);
    const groupB = refB >= 0x200;
    const near = (a: BattleUnit, b: BattleUnit) => a.slot !== b.slot && Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) === 1;
    return as.some((a) =>
      bs.some((b) => {
        if (!near(a, b)) return false;
        if (groupB || plain !== 0) return true;
        return this.canReachForAdjacency(a, b) && this.canReachForAdjacency(b, a);
      }),
    );
  }

  /** `0x45d2a1(A, B)`: B 가 A 의 공격 범위(0x441a1f, 원거리 계열은 패턴 1) 안에 있는가. */
  private canReachForAdjacency(a: BattleUnit, b: BattleUnit): boolean {
    const g = this.grid;
    if (!g) return false;
    let pattern: number;
    if (isRangedFamily(familyOf(a.classId))) pattern = 1;
    else {
      const equip = computeCombatStats(a, this.getClasses(), this.getItems()).equipment;
      pattern = equipEffectValue(0x2a, equip) ?? this.getClasses()[a.classId]?.attackRange ?? 11;
    }
    return attackCells(pattern, a.x, a.y, g.w, g.h).some((c) => c.x === b.x && c.y === b.y);
  }

  /** 플레이어가 조작할 수 있는(맵 위, AI 7, 행동 전) 유닛. */
  controllableUnits(): BattleUnit[] {
    return this.units.filter((u) => u.status === UnitStatus.OnMap && u.aiMode === 7 && !u.actionDone);
  }

  /**
   * 행동 뒤 「전부대의 명령을 종료하겠습니까?」를 띄울지 셀 때의 남은 유닛(`0x450677~0x450701`): 슬롯 0~34(아군측) 중
   * 행동 안 함(+0xd & 2 = 0) · 혼란 아님(+0x1e & 8 = 0) · 맵 위(+0xc = 2) · 사람 조작(AI 7). 0 개면 확인 상자를 띄운다.
   * 혼란 유닛은 고를 수 없으므로 세지 않는다. 페이즈 시작 검사(`0x450168~0x4501e3`)는 혼란을 보지 않는다(controllableUnits).
   */
  remainingCommandableAllies(): BattleUnit[] {
    return this.controllableUnits().filter((u) => isAllySide(u.slot) && (u.ailments & Ailment.Confusion) === 0);
  }

  // ---- 이동 ----

  /** 이 유닛의 이동 범위(맵·병과 표가 없으면 null). */
  /** 유닛의 이번 턴 이동력(병과 이동력 + 장비 0x20 + 순발 증감 단계, 부동이면 0). 병과 마스터가 없으면 null. */
  movePowerOf(slot: number): number | null {
    const u = this.units[slot];
    if (!u) return null;
    const cls = this.classes[u.classId];
    if (!cls) return null;
    // phase 2a: 장비 이동력 보조(0x20)까지 반영(equipBonus(7, ...)).
    const equipMoveBonus = equipBonus(7, buildEquipment(u.equip, this.items));
    return effectiveMovePower(cls.move, equipMoveBonus, u.buffs[5], (u.ailments & 0x02) !== 0);
  }

  /** 이 유닛의 지금 장비에 효과 코드가 있는가(`0x407df9`). */
  hasEffect(u: BattleUnit, code: number): boolean {
    return hasEquipEffect(code, buildEquipment(u.equip, this.items));
  }

  moveRangeOf(slot: number): MoveRangeResult | null {
    const u = this.units[slot];
    if (!u || !this.grid || u.status !== UnitStatus.OnMap) return null;
    const power = this.movePowerOf(slot);
    if (power === null) return null;
    const occ = buildOccupancy(this.grid.w, this.grid.h, this.units);
    return moveRange(this.grid, occ, u, power, moveCostRow(this.moveTable, u.classId), {
      ignoreZoc: this.hasEffect(u, EquipEffect.ChargeMove),
      roughTerrain: this.hasEffect(u, EquipEffect.RoughMove),
    });
  }

  /**
   * 플레이어/AI 이동 적용: 경로의 마지막 칸으로 옮기고 마지막 걸음 방향을 바라본다. 이동 끝 플래그를 켠다.
   * path 는 move.ts pathTo() 결과(출발 칸 포함) 또는 목적지 한 칸.
   */
  applyMove(slot: number, path: readonly { x: number; y: number }[]): void {
    const u = this.units[slot];
    if (!u || path.length === 0) return;
    const last = path[path.length - 1]!;
    const prev = path.length >= 2 ? path[path.length - 2]! : { x: u.x, y: u.y };
    const d = stepDir(prev.x, prev.y, last.x, last.y);
    if (d !== null) u.dir = d;
    u.x = last.x;
    u.y = last.y;
    u.moveDone = true;
  }

  /** 대기(행동 메뉴 3): +0xd |= 0x06(행동 끝 + 이동 끝). */
  markActionDone(slot: number): void {
    const u = this.units[slot];
    if (!u) return;
    u.actionDone = true;
    u.moveDone = true;
  }

  /** 스크립트 이동(PERSON_MOVE 0x32 를 전투 중에 쓸 때, `0x45b467`): 장수 유닛을 (x, y)로 옮기고 방향(태그 43 = 런타임 값 그대로, null 이면 마지막 걸음 방향)을 정한다. */
  moveUnitTo(personId: number, x: number, y: number, runtimeDir: Direction | null): void {
    const u = this.unitOfPerson(personId);
    if (!u) return;
    const d = runtimeDir ?? stepDir(u.x, u.y, x, y);
    u.x = x;
    u.y = y;
    if (d !== null) u.dir = d;
  }

  // ---- 페이즈 ----

  /** 페이즈 시작. 아군 페이즈(0)에서 모든 유닛의 행동/이동 끝 비트를 푼다(Battle_OneTurn "+0xd 0x06 해제"). */
  startPhase(phase: BattlePhase): void {
    this.phase = phase;
    if (phase === 0) {
      for (const u of this.units) {
        u.actionDone = false;
        u.moveDone = false;
      }
    }
  }

  /** 페이즈 자리표시(phase 1: AI 가 아직 없음): 그 진영 쪽 맵 위 AI 유닛을 즉시 행동 끝으로 표시한다. */
  finishAiUnits(kind: 'ally' | 'enemy'): void {
    for (const u of this.units) {
      if (u.status !== UnitStatus.OnMap || u.aiMode === 7) continue;
      if (kind === 'ally' ? isAllySide(u.slot) : !isAllySide(u.slot)) {
        u.actionDone = true;
        u.moveDone = true;
      }
    }
  }

  // ---- 등장/퇴장 ----

  /**
   * 유닛을 (x, y) 에 놓을 칸(`0x4411b0(칸, 병과 이동 종류)`). 먼저 「중심 칸 → 그 4 이웃(방향 0~3 차례)」을 보고,
   * 못 찾으면 중심을 방향 d(0 위 → 1 오른쪽 → 2 아래)로 한 칸 옮겨 다시 본다. 중심은 (x,y), (x,y−1), (x+1,y−1), (x+1,y) 넷뿐이다.
   * 쓸 수 있는 칸 = 맵 안 · 맵 위 유닛이 없음(`0x437a24`) · 그 병과가 지나갈 수 있는 지형(이동 비용 ≠ 0xFF, `0x4451d0`).
   * 넷 다 막혔으면 맵 전체를 행 우선으로 훑어 (x, y) 에서 |dx| + |dy| 가 가장 작은(같으면 먼저 본) 쓸 수 있는 칸(`0x44135c`~`0x4414ea`).
   * selfSlot = 차지 판정에서 빼는 슬롯(맵에 나오는 중인 유닛 자신). occupied 를 주면 그것으로 차지를 판정한다(배치 순서 재현용).
   */
  nearestFreeCell(x: number, y: number, selfSlot: number, occupied?: (cx: number, cy: number) => boolean): { x: number; y: number } {
    const g = this.grid;
    if (!g) return { x, y };
    const self = this.units[selfSlot];
    const row = self && this.moveTable.length > 0 ? moveCostRow(this.moveTable, self.classId) : null;
    const taken = occupied ?? ((cx: number, cy: number): boolean => this.units.some((u) => u.slot !== selfSlot && u.status === UnitStatus.OnMap && u.x === cx && u.y === cy));
    const inMap = (cx: number, cy: number): boolean => cx >= 0 && cy >= 0 && cx < g.w && cy < g.h;
    const free = (cx: number, cy: number): boolean => {
      if (!inMap(cx, cy) || taken(cx, cy)) return false;
      if (!row) return true;
      return (row[g.terrain[cy * g.w + cx]!] ?? 0xff) !== 0xff;
    };
    let cx = x;
    let cy = y;
    let valid = inMap(cx, cy);
    for (let d = 0; d < 4; d++) {
      if (valid) {
        if (free(cx, cy)) return { x: cx, y: cy };
        for (const [dx, dy] of DIR_OFFSETS) if (free(cx + dx, cy + dy)) return { x: cx + dx, y: cy + dy };
      }
      const [dx, dy] = DIR_OFFSETS[d]!;
      cx += dx;
      cy += dy;
      valid = valid && inMap(cx, cy);
    }
    let best = { x, y };
    let bestDist = 0xffff;
    for (let cy2 = 0; cy2 < g.h; cy2++) {
      for (let cx2 = 0; cx2 < g.w; cx2++) {
        const dist = Math.abs(y - cy2) + Math.abs(x - cx2);
        if (dist < bestDist && free(cx2, cy2)) {
          best = { x: cx2, y: cy2 };
          bestDist = dist;
        }
      }
    }
    return best;
  }

  /**
   * SORTIE_POS(0x4b, `0x418241`)를 전투 중에 받았을 때: 레코드에 장수가 있고 진영 비트가 0(아군)이면 x·y·방향·숨김을 고친다.
   * 맵 위 유닛은 움직이지 않는다 — 원작도 레코드만 쓴다. 숨김 유닛이 나중에 UNIT_APPEAR 로 나올 때 이 자리를 쓴다.
   */
  setSortiePos(slot: number, x: number, y: number, scriptDir: number, hidden: boolean): boolean {
    const rec = this.deployRecords[slot];
    if (!rec || rec.personId === NO_PERSON || rec.faction !== Faction.Player) return false;
    rec.x = x;
    rec.y = y;
    rec.scriptDir = scriptDir & 3;
    rec.hidden = hidden;
    return true;
  }

  /**
   * 숨김 유닛이 나올 자리(놓기 전, 빈 칸 찾기 전). 모드 1(출진 슬롯)은 같은 번호의 레코드, 모드 0(장수)은 장수 ID 가 같은
   * 첫 레코드(0~114 차례, `0x459123`~`0x459150`)의 x·y. 레코드가 없으면(옛 세이브) 유닛의 지금 자리.
   */
  appearSource(slot: number, byPerson: boolean): { x: number; y: number } {
    const u = this.units[slot];
    if (!u) return { x: 0, y: 0 };
    const rec = byPerson ? this.deployRecords.find((r) => r.personId === u.personId) : this.deployRecords[slot];
    return rec && rec.personId !== NO_PERSON ? { x: rec.x, y: rec.y } : { x: u.x, y: u.y };
  }

  /**
   * 숨김(상태 1) 유닛을 맵에 등장시킨다(op 0x4c UNIT_APPEAR). 이미 맵 위거나 퇴장한 유닛이면 무시.
   * 자리 = 배치 레코드(appearSource)에서 가장 가까운 빈 칸(`0x444c58` → `0x4411b0`). byPerson = 모드 0.
   */
  appear(slot: number, byPerson = false): boolean {
    const u = this.units[slot];
    if (!u || u.status !== UnitStatus.Waiting) return false;
    const src = this.appearSource(slot, byPerson);
    const cell = this.nearestFreeCell(src.x, src.y, slot);
    u.x = cell.x;
    u.y = cell.y;
    u.status = UnitStatus.OnMap;
    return true;
  }

  appearPerson(personId: number): boolean {
    const u = this.units.find((v) => v.personId === personId && v.status === UnitStatus.Waiting);
    return u ? this.appear(u.slot, true) : false;
  }

  /** 유닛 퇴장. dead = 사망(상태 4), 아니면 퇴각(상태 3). 빈/이미 퇴장 슬롯은 무시. */
  withdraw(slot: number, dead: boolean): boolean {
    const u = this.units[slot];
    if (!u || u.status !== UnitStatus.OnMap) return false;
    u.status = dead ? UnitStatus.Dead : UnitStatus.Retreated;
    return true;
  }

  withdrawPerson(personId: number, dead: boolean): boolean {
    const u = this.units.find((v) => this.present(v) && v.personId === personId && !isGone(v.status));
    return u ? this.withdraw(u.slot, dead) : false;
  }

  /** 사각형 안(양 끝 포함) 맵 위 유닛 중 진영 필터에 맞는 것을 일괄 퇴장. 퇴장한 수를 돌려준다. */
  withdrawInRect(rect: Rect, factionFilter: number, dead: boolean): number {
    let n = 0;
    for (const u of this.units) {
      if (u.status !== UnitStatus.OnMap || !factionMatches(factionFilter, u.faction) || !inRect(u.x, u.y, rect)) continue;
      if (this.withdraw(u.slot, dead)) n++;
    }
    return n;
  }

  /** HP 0 유닛 일괄 퇴장(op 0x54, 0x44ec5a). 상태는 퇴각(3) — `0x44ec5a` → `0x4438a5` 끝의 `0x4439d1` push 3. */
  withdrawZeroHp(): number {
    let n = 0;
    for (const u of this.units) if (u.status === UnitStatus.OnMap && u.hp <= 0 && this.withdraw(u.slot, false)) n++;
    return n;
  }

  /** AI 모드/목표 설정(op 0x4e). mode 는 스크립트 모드(0~6) — 내부 모드로 바꿔 저장한다. */
  setAi(u: BattleUnit, scriptMode: number, targetPerson: number, tx: number, ty: number): void {
    if (u.aiMode === 7 && u.slot < SORTIE_SLOT_END) {
      // 추정: 플레이어 출진 슬롯의 조작권은 스크립트 AI 지정으로 빼앗지 않는다(map 노트 미해결 10 — 사례 미확인).
      return;
    }
    u.aiMode = scriptAiToInternal(scriptMode);
    u.aiTargetPerson = targetPerson;
    u.aiTargetX = tx;
    u.aiTargetY = ty;
  }

  /** 사각형 일괄 선택(UNIT_SET_AI/UNIT_WITHDRAW 선택모드 ≠ 0): 맵 위 + 진영 필터 + 사각형. */
  unitsInRect(rect: Rect, factionFilter: number): BattleUnit[] {
    return this.units.filter((u) => u.status === UnitStatus.OnMap && factionMatches(factionFilter, u.faction) && inRect(u.x, u.y, rect));
  }

  // ---- 전투 연출 op(0x4f·0x4d·0x21, src/vm/battleFx.ts) ----

  /** 맵 위(상태 2) 유닛 중 그 장수의 첫 슬롯(`0x459408`·`0x45976f` 가 0~114 를 앞에서부터 훑는 방식과 같다). */
  unitOnMapOfPerson(personId: number): BattleUnit | null {
    const u = this.units.find((v) => this.present(v) && v.personId === personId);
    return u && u.status === UnitStatus.OnMap ? u : null;
  }

  /** 방향만 바꾼다(op 0x4f, `0x4069f0` = +0xf 쓰기). */
  setDir(slot: number, dir: Direction): void {
    const u = this.units[slot];
    if (u) u.dir = dir;
  }

  /** 지형 값(칸 밖이면 null). */
  terrainAt(x: number, y: number): number | null {
    const g = this.grid;
    if (!g || x < 0 || y < 0 || x >= g.w || y >= g.h) return null;
    return g.terrain[y * g.w + x]!;
  }

  mapObjectAt(x: number, y: number): MapObject | null {
    return this.mapObjects.find((o) => o.x === x && o.y === y) ?? null;
  }

  /**
   * 맵 오브젝트 놓기(`0x458120`, op 0x21 종류 0). kind 0 → 지형 26(불), 1·2 → 27(배), 그 밖은 지형을 그대로 둔다.
   * 같은 칸에 이미 있으면 그 자리를 덮어쓴다(원작도 표에서 같은 칸을 먼저 찾는다). 이전 지형은 "놓는 순간의" 지형이다.
   * 맵이 없으면(헤드리스 일부) 목록만 쌓는다.
   */
  placeMapObject(x: number, y: number, kind: number): MapObject {
    const cur = this.terrainAt(x, y);
    const next = kind === 0 ? TERRAIN_FIRE : kind <= 2 ? TERRAIN_SHIP : cur;
    let o = this.mapObjectAt(x, y);
    if (o) {
      o.kind = kind;
      o.prevTerrain = cur ?? o.prevTerrain;
    } else {
      o = { x, y, kind, prevTerrain: cur ?? 0 };
      this.mapObjects.push(o);
    }
    const g = this.grid;
    if (g && cur !== null && next !== null) g.terrain[y * g.w + x] = next;
    if (kind >= GATE_KIND_MIN) this.drawGate(x, y, kind * 2 - 8);
    return o;
  }

  /** 맵 오브젝트 치우기(`0x4587a1`, op 0x21 종류 1): (x, y, 종류)가 같은 것만. 지형을 되돌린다. 없으면 false. */
  removeMapObject(x: number, y: number, kind: number): boolean {
    const i = this.mapObjects.findIndex((o) => o.x === x && o.y === y && o.kind === kind);
    if (i < 0) return false;
    const [o] = this.mapObjects.splice(i, 1);
    const g = this.grid;
    if (g && this.terrainAt(x, y) !== null) g.terrain[y * g.w + x] = o!.prevTerrain;
    if (kind >= GATE_KIND_MIN) this.drawGate(x, y, kind * 2 - 7);
    return true;
  }

  /** GATE.E5 그림 한 장을 맵 위에 덮는다. 같은 칸의 앞 그림은 완전히 가려지므로 버린다. */
  drawGate(x: number, y: number, image: number): void {
    const i = this.gateDraws.findIndex((d) => d.x === x && d.y === y);
    if (i >= 0) this.gateDraws.splice(i, 1);
    this.gateDraws.push({ x, y, image });
  }

  /**
   * 상태이상 비트 바꾸기(`0x45ca55` k=6). value 의 0x80 비트가 켜져 있으면 value 비트를 끄고(`0x41b2d0`), 아니면 켠다
   * (`0x406a40`). 비트 뜻은 types.ts Ailment(2 부동, 4 금책, 8 혼란, 0x10 독).
   */
  applyAilment(slot: number, value: number): void {
    const u = this.units[slot];
    if (!u) return;
    u.ailments = value & 0x80 ? u.ailments & ~value & 0xff : (u.ailments | value) & 0xff;
  }

  hasAilment(slot: number, bit: number): boolean {
    return ((this.units[slot]?.ailments ?? 0) & bit) !== 0;
  }

  /**
   * 죽지 않는 피해(`0x45ca55` k=7/8): 새 값 = max(현재 − min(현재, v), 1), 최댓값으로 자른다(`0x44182e`).
   * 원작 그대로 현재 값이 0 이어도 1 이 된다.
   */
  damageNonLethal(slot: number, v: number, which: 'hp' | 'mp'): void {
    const u = this.units[slot];
    if (!u) return;
    const cur = which === 'hp' ? u.hp : u.mp;
    const max = which === 'hp' ? u.maxHp : u.maxMp;
    const next = Math.min(Math.max(cur - Math.min(cur, v), 1), Math.max(max, 1));
    if (which === 'hp') u.hp = next;
    else u.mp = next;
  }

  /** 능력 증감 단계 설정(`0x45ca55` k=0~5 → `0x45d850`~`0x45d8f0`). */
  setBuff(slot: number, k: number, level: number): void {
    const u = this.units[slot];
    if (!u || k < 0 || k > 5) return;
    u.buffs[k] = level;
  }
}
