// 전투 세션: 배치 레코드 115개 → 런타임 유닛 115개 + 턴/페이즈/결과 상태(Pixi·EEX 의존 없음).
// 근거: ekd5-battle-notes-map.md 0.3(배치)·0.4(런타임 유닛)·0.6(턴 진행)·0.7(조건)·2.4(유닛 생성).
// 스크립트 레이어(src/vm/executor.ts)가 戦前処理 op(0x44~0x4e)로 DeployRecord[] 를 채운 뒤 BattleSession.create()로
// 굳히고, 전투 루프(runBattleSection)와 화면(SceneRenderer.runBattlePlayerPhase 등)이 이 객체 하나를 함께 본다.
import type { BattleGrid } from '../data/battleMap.js';
import type { Class, Item, MoveRow, Person } from '../data/master.js';
import { buildEquipment, equipBonus } from './items.js';
import { type MoveRangeResult, buildOccupancy, moveCostRow, moveRange } from './move.js';
import { baseLevel, effectiveMovePower, initUnit, unitLevel } from './stats.js';
import {
  ALLY_NPC_SLOT_END,
  type BattleSetup,
  type BattleUnit,
  type DeployRecord,
  type Direction,
  Faction,
  NO_PERSON,
  SLOT_COUNT,
  SORTIE_SLOT_END,
  UnitStatus,
  emptyEquipState,
  isAllySide,
  scriptAiToInternal,
} from './types.js';
import { type Rect, countUnits, forceRetreatAllies, isDefeat, isVictory } from './victory.js';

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
  phase: BattlePhase = 0;
  result: BattleResult = BattleResult.Running;
  /** 출진 장수 레벨 절사 평균 + 보정(L0). 디버그 표시용. */
  readonly baseLevel: number;
  private readonly classes: readonly Class[];
  private readonly moveTable: readonly MoveRow[];
  /** 아이템 표(phase 2a 추가). combat.ts/tactics.ts/ai.ts 가 getClasses()/getItems()/getMoveTable() 로 읽는다. */
  private readonly items: readonly Item[];

  private constructor(init: BattleSessionInit, units: BattleUnit[], L0: number) {
    this.units = units;
    this.setup = init.setup;
    this.mapIndex = init.mapIndex;
    this.grid = init.grid;
    this.classes = init.classes;
    this.moveTable = init.moveTable;
    this.items = init.items ?? [];
    this.baseLevel = L0;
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
  /** (x, y) 칸의 지형 번호. 맵이 없거나 범위 밖이면 null. */
  terrainAt(x: number, y: number): number | null {
    const g = this.grid;
    if (!g || x < 0 || y < 0 || x >= g.w || y >= g.h) return null;
    return g.terrain[y * g.w + x] ?? null;
  }

  /**
   * 배치 레코드 115개 → 런타임 유닛(0x44ecdc). 진영 비트 0(아군) 레코드는 런타임 슬롯 0부터, 우군은 15부터,
   * 적·제3세력은 35부터 차례로 채운다(레코드 번호와 런타임 슬롯이 다를 수 있다 — op 0x47 의 "우군" 행은
   * 슬롯 15~ 쪽으로 옮겨 간다). 빈 슬롯은 status Empty 로 둔다.
   */
  static create(init: BattleSessionInit): BattleSession {
    const { records, persons, classes } = init;
    const sortieLevels: number[] = [];
    for (let i = 0; i < SORTIE_SLOT_END; i++) {
      const r = records[i];
      if (!r || r.personId === NO_PERSON) continue;
      // 추정: 레벨업 상태 저장소가 아직 없어 출진 장수 레벨 = 마스터 기본 레벨로 근사한다.
      sortieLevels.push(persons[r.personId]?.level ?? 1);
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
      const person = persons[rec.personId];
      const level = playerSlot ? (person?.level ?? 1) : unitLevel(L0, rec.relLevel);
      let unit: BattleUnit;
      if (person && classes[person.classId]) {
        unit = initUnit({ slot, rec, person, classes, level, items: init.items });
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
    // Unit_Init → 0x444c58: 숨김이 아니면 맵에 놓되 칸이 차 있으면 가까운 빈칸으로(0x4411b0).
    for (const u of units) {
      if (u.status !== UnitStatus.OnMap) continue;
      const cell = session.nearestFreeCell(u.x, u.y, u.slot);
      u.x = cell.x;
      u.y = cell.y;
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
      chargeMove: false,
      roughMove: false,
      aptitudes: [0, 0, 0, 0, 0],
      hpBase: 0,
      mpBase: 0,
      exp: 0,
      equip: emptyEquipState(),
    };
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

  /** 두 유닛(지정)이 맵 위에서 상하좌우로 붙어 있는가(0x45cfc3). */
  isAdjacent(refA: number, refB: number): boolean {
    const as = this.onMapUnitsMatching(refA);
    const bs = this.onMapUnitsMatching(refB);
    return as.some((a) => bs.some((b) => a.slot !== b.slot && Math.abs(a.x - b.x) + Math.abs(a.y - b.y) === 1));
  }

  /** 플레이어가 조작할 수 있는(맵 위, AI 7, 행동 전) 유닛. */
  controllableUnits(): BattleUnit[] {
    return this.units.filter((u) => u.status === UnitStatus.OnMap && u.aiMode === 7 && !u.actionDone);
  }

  // ---- 이동 ----

  /** 이 유닛의 이동 범위(맵·병과 표가 없으면 null). */
  moveRangeOf(slot: number): MoveRangeResult | null {
    const u = this.units[slot];
    if (!u || !this.grid || u.status !== UnitStatus.OnMap) return null;
    const cls = this.classes[u.classId];
    if (!cls) return null;
    // phase 2a: 장비 이동력 보조(0x20)까지 반영(equipBonus(7, ...)).
    const equipMoveBonus = equipBonus(7, buildEquipment(u.equip, this.items));
    const power = effectiveMovePower(cls.move, equipMoveBonus, u.buffs[5], (u.ailments & 0x02) !== 0);
    const occ = buildOccupancy(this.grid.w, this.grid.h, this.units);
    return moveRange(this.grid, occ, u, power, moveCostRow(this.moveTable, u.classId), {
      ignoreZoc: u.chargeMove,
      roughTerrain: u.roughMove,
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

  /** 스크립트 이동(PERSON_MOVE 0x32 를 전투 중에 쓸 때): 장수 유닛을 (x, y)로 옮기고 방향(스크립트 0~3 아님, 태그 43 원값)을 정한다. */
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
   * (x, y)에서 가장 가까운(맨해튼 고리 순) 빈 칸. 자기 슬롯이 이미 있는 칸은 빈 칸으로 본다(0x4411b0).
   * 맵이 없으면 그대로 돌려준다.
   */
  nearestFreeCell(x: number, y: number, selfSlot: number): { x: number; y: number } {
    const g = this.grid;
    if (!g) return { x, y };
    const free = (cx: number, cy: number): boolean =>
      cx >= 0 && cy >= 0 && cx < g.w && cy < g.h && !this.units.some((u) => u.slot !== selfSlot && u.status === UnitStatus.OnMap && u.x === cx && u.y === cy);
    if (free(x, y)) return { x, y };
    const maxR = g.w + g.h;
    for (let r = 1; r <= maxR; r++) {
      for (let dy = -r; dy <= r; dy++) {
        const dx = r - Math.abs(dy);
        for (const sx of dx === 0 ? [0] : [-dx, dx]) {
          if (free(x + sx, y + dy)) return { x: x + sx, y: y + dy };
        }
      }
    }
    return { x, y };
  }

  /** 숨김(상태 1) 유닛을 맵에 등장시킨다(op 0x4c UNIT_APPEAR). 이미 맵 위거나 퇴장한 유닛이면 무시. */
  appear(slot: number): boolean {
    const u = this.units[slot];
    if (!u || u.status !== UnitStatus.Waiting) return false;
    const cell = this.nearestFreeCell(u.x, u.y, slot);
    u.x = cell.x;
    u.y = cell.y;
    u.status = UnitStatus.OnMap;
    return true;
  }

  appearPerson(personId: number): boolean {
    const u = this.units.find((v) => v.personId === personId && v.status === UnitStatus.Waiting);
    return u ? this.appear(u.slot) : false;
  }

  /** 유닛 퇴장. dead = 사망(상태 4), 아니면 퇴각(상태 3). 빈/이미 퇴장 슬롯은 무시. */
  withdraw(slot: number, dead: boolean): boolean {
    const u = this.units[slot];
    if (!u || !this.present(u) || isGone(u.status)) return false;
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

  /** HP 0 유닛 일괄 퇴장(op 0x54, 0x44ec5a). 추정: 퇴장 방식은 사망(상태 4). */
  withdrawZeroHp(): number {
    let n = 0;
    for (const u of this.units) if (u.status === UnitStatus.OnMap && u.hp <= 0 && this.withdraw(u.slot, true)) n++;
    return n;
  }

  /** 제한 턴 초과: 아군측 슬롯 0~34 퇴각(Battle_TurnLoop). */
  forceRetreatAllies(): void {
    const next = forceRetreatAllies(this.units);
    next.forEach((u, i) => {
      this.units[i]!.status = u.status;
    });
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
}
