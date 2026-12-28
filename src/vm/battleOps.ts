// 전투 설정·유닛 조작 opcode(0x44~0x54). 근거: ekd5-battle-notes-map.md 0.2/0.3/0.7, 2.3~2.5.
// 戦前処理 동안은 GameState.battleDeploy(배치 레코드 115칸 빌더)를 채우고, SCENE_SETUP(모드 3)에서
// finalizeBattle()이 BattleSession 으로 굳힌다. 그 뒤(戦前処理 나머지 연출·戦中処理)는 세션 유닛을 직접 바꾼다.
// battle 레이어(src/battle/*)는 EEX 를 모르므로 Arg 해석은 전부 여기서 한다.
import { BattleResult, BattleSession, UNIT_REF_ANY, UNIT_REF_ANY_ALLY, UNIT_REF_ANY_ENEMY } from '../battle/session.js';
import {
  ALLY_NPC_SLOT_END,
  type BattleSetup,
  type DeployRecord,
  type EquipState,
  Faction,
  NO_PERSON,
  SLOT_COUNT,
  SORTIE_SLOT_END,
  UnitStatus,
  emptyDeployRecord,
} from '../battle/types.js';
import { EQUIP_REMOVE, itemCategory, scriptEquipToItemId } from '../battle/items.js';
import type { Arg } from '../data/eex.js';
import type { GameState, PersonEquip } from './state.js';

const NONE = 0xffff;

/** 태그 값. 생략(['omit', 태그])·형태 불일치는 0xFFFF(= 스크립트 기본값)로 본다. */
function val(a: Arg | undefined): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return NONE;
}

/** loop 서브프로그램 한 행(Arg[]). 원소가 1개뿐이면 decoder 가 펼쳐 두므로 배열로 되돌린다. */
function row(a: Arg | undefined): Arg[] {
  if (Array.isArray(a) && a.length > 0 && Array.isArray(a[0])) return a as Arg[];
  return a === undefined ? [] : [a];
}

function defaultSetup(): BattleSetup {
  // 추정: BATTLE_SETUP 이 오기 전 기본값. 실제 S 파일 58개는 전부 0x44 직후 0x45 를 부른다.
  return { turnLimit: 20, levelOffsetTag: 0, enemyLeader: null, allyLeader: null, climate: 0, weatherStage: 1 };
}

function builder(state: GameState): NonNullable<GameState['battleDeploy']> {
  if (!state.battleDeploy) {
    state.battleDeploy = { records: Array.from({ length: SLOT_COUNT }, emptyDeployRecord), setup: defaultSetup() };
  }
  return state.battleDeploy;
}

/** 0x46/0x47 의 "숨김" 태그 38: 1 = 숨김. 추정: 0xFFFF(생략, 0x47 에 73회)은 기본값 = 보임(S_00 장보·장량이 처음부터 맵 위). */
const flagOn = (v: number): boolean => v !== 0 && v !== NONE;

/** 0x46/0x47 한 행 → 배치 레코드. idx = 진영 태그를 뺀 공통 11인자 시작 위치. */
function fillUnitRecord(rec: DeployRecord, r: Arg[], factionVal: number | null, faction: Faction): void {
  const off = factionVal === null ? 0 : 1; // 0x47 은 장수 다음에 진영 태그가 하나 더 있다
  const person = val(r[0]);
  rec.personId = person;
  if (person === NONE) return;
  rec.faction = faction;
  rec.hidden = flagOn(val(r[1 + off]));
  rec.x = val(r[2 + off]);
  rec.y = val(r[3 + off]);
  rec.scriptDir = val(r[4 + off]) & 3;
  const v = val(r[5 + off]);
  rec.relLevel = v === NONE ? 0 : v;
  const stage = val(r[6 + off]);
  rec.classStageMode = stage === NONE ? 2 : stage; // 기본 2(map 노트 0.3)
  const ai = val(r[7 + off]);
  rec.aiMode = ai === NONE ? 1 : ai; // +0xc 기본 1
  rec.aiTargetPerson = val(r[8 + off]);
  rec.aiTargetX = val(r[9 + off]) === NONE ? 0 : val(r[9 + off]);
  rec.aiTargetY = val(r[10 + off]) === NONE ? 0 : val(r[10 + off]);
}

/** 이 파일의 전투 맵 번호를 파일 이름(S_xx)에서 얻는다. SCENE_SETUP 모드 3 이 없을 때의 대체값. */
export function mapIndexFromFileName(name: string | undefined): number {
  const m = name ? /S_(\d+)/i.exec(name) : null;
  return m ? Number(m[1]) : 0;
}

/** 출진 슬롯 장수와 우군으로 나온 동료의 현재 장비(state.currentEquip, -1 = 미장착) → 전투용 EquipState(null = 미장착). */
function sortieEquip(state: GameState, records: readonly DeployRecord[]): Map<number, EquipState> {
  const out = new Map<number, EquipState>();
  for (let i = 0; i < ALLY_NPC_SLOT_END; i++) {
    const r = records[i];
    if (!r || r.personId === NO_PERSON) continue;
    if (i < SORTIE_SLOT_END ? r.faction !== Faction.Player : !state.partyMembers.has(r.personId)) continue;
    out.set(r.personId, personEquipToEquipState(state.currentEquip(r.personId)));
  }
  return out;
}

export function personEquipToEquipState(e: PersonEquip): EquipState {
  const id = (v: number) => (v >= 0 && v !== 255 && v !== 0xffff ? v : null);
  return {
    weaponId: id(e.weaponId),
    weaponLevel: Math.max(1, e.weaponLevel),
    weaponExp: e.weaponExp ?? 0,
    armorId: id(e.armorId),
    armorLevel: Math.max(1, e.armorLevel),
    armorExp: e.armorExp ?? 0,
    accessoryId: id(e.accessoryId),
  };
}

/**
 * 전투가 끝난 뒤 아군 출진 슬롯 장수의 무기·방어구 레벨/경험치를 personEquip 에 되돌린다(장수 런타임 +0x2f/+0x30,
 * +0x32/+0x33 — 원작은 전투 유닛이 장수 구조체를 직접 쓰므로 따로 저장할 필요가 없다). 예전에는 전투 중 오른
 * 아이템 레벨이 다음 전투에서 사라졌다.
 */
export function persistBattleEquip(state: GameState, session: BattleSession): void {
  for (const u of session.units) {
    if (u.slot >= SORTIE_SLOT_END || u.personId === NO_PERSON || u.status === UnitStatus.Empty) continue;
    const cur = state.currentEquip(u.personId);
    state.personEquip.set(u.personId, {
      ...cur,
      weaponId: u.equip.weaponId ?? -1,
      weaponLevel: u.equip.weaponId === null ? 0 : u.equip.weaponLevel,
      weaponExp: u.equip.weaponExp,
      armorId: u.equip.armorId ?? -1,
      armorLevel: u.equip.armorId === null ? 0 : u.equip.armorLevel,
      armorExp: u.equip.armorExp,
    });
  }
}

/** 배치 빌더 → BattleSession. 빌더가 없으면 null. */
export function finalizeBattle(state: GameState, mapIndex: number): BattleSession | null {
  const b = state.battleDeploy;
  if (!b) return null;
  const session = BattleSession.create({
    records: b.records,
    setup: b.setup,
    mapIndex,
    grid: state.battleGrids?.[mapIndex] ?? null,
    persons: state.persons,
    classes: state.classes,
    moveTable: state.moveTable,
    items: state.items,
    tactics: state.tactics,
    progress: state.personProgress,
    playerEquip: sortieEquip(state, b.records),
    // 파티 공용 창고를 참조로 넘긴다 — 전투 중 도구 소비가 state.itemBag 에 그대로 반영된다(소지품 영속화).
    partyBag: state.itemBag,
    partyMembers: state.partyMembers,
    ageStage: state.ageStage,
    // 테스트 전용 결정적 시드 훅(state.ts nextBattleSeed 주석). null이면 BattleSession 기본값(비결정적)을 쓴다.
    seed: state.nextBattleSeed ?? undefined,
  });
  // 유닛 하나를 놓을 때마다(Unit_Init, 숨김 유닛 포함) 동료의 출진수를 올린다(`0x444961`).
  for (const u of session.units) if (u.status !== UnitStatus.Empty) state.countSortie(u.personId);
  state.battle = session;
  state.battleDeploy = null;
  return session;
}

/** 단일/사각형 선택(태그 44): 0·0xFFFF = 장수 하나(특수값 0x400~0x402 포함), 그 밖 = 사각형 + 진영 필터. */
export function selectUnits(session: BattleSession, sel: number, person: number, rect: [number, number, number, number], filter: number) {
  if (sel === 0 || sel === NONE) {
    if (person === UNIT_REF_ANY || person === UNIT_REF_ANY_ALLY || person === UNIT_REF_ANY_ENEMY) {
      return session.units.filter((u) => session.matchesRef(u, person));
    }
    const u = session.units.find((v) => v.personId === person && v.status !== UnitStatus.Empty);
    return u ? [u] : [];
  }
  return session.unitsInRect({ x1: rect[0], y1: rect[1], x2: rect[2], y2: rect[3] }, filter);
}

/**
 * 전투 opcode 하나를 처리한다. 처리했으면 true(executor 의 default 로그로 떨어지지 않게).
 * 전투 밖(세션·빌더 모두 없음)에서 유닛 조작 op 가 오면 아무 것도 하지 않는다(디버그 강제 승패 경로 등).
 */
export function execBattleOp(op: number, args: Arg[], state: GameState): boolean {
  const a = (i: number) => val(args[i]);
  switch (op) {
    case 0x44: {
      // BATTLE_INIT(0x414600): 전투 지역 플래그 256개 = 0, 배치 레코드 115개 비우기, 출진 목록을 슬롯 0부터.
      state.clearEventFlags();
      state.battle = null;
      state.battleDeploy = null;
      const b = builder(state);
      if (!state.sortieListBuilt) {
        // 마을 SORTIE_DLG(0x06)·SORTIE_LIST(0x4a) 어느 쪽도 거치지 않고 BATTLE_INIT에 닿았다(새 게임을
        // 시나리오 중간부터 직접 시작하는 등, map 노트 0.3 "출진 대화상자" 단계가 아예 없는 경우). 원작은
        // 대화상자로 나머지를 고르지만, 여기서는 대화상자 없이 규칙만으로 채운다: 조조(제외 없음) + 강제
        // 출전(알 수 없어 생략) + 합류 순 동료를 최대 출진 수(15칸)까지 [추정].
        state.buildSortieList(SORTIE_SLOT_END, [], []);
      }
      state.sortieList.slice(0, SORTIE_SLOT_END).forEach((id, i) => {
        const rec = b.records[i]!;
        rec.personId = id;
        rec.faction = Faction.Player;
      });
      return true;
    }
    case 0x45: {
      // BATTLE_SETUP: [38,38,4 제한턴,62 보정,50,2 적총대장,50,2 아군총대장,71 기후,34 날씨]
      const b = builder(state);
      const leader = (v: number) => (v === NONE ? null : v);
      b.setup = {
        turnLimit: a(2) === NONE ? 20 : a(2),
        levelOffsetTag: a(3) === NONE ? 0 : a(3),
        enemyLeader: leader(a(5)),
        allyLeader: leader(a(7)),
        climate: a(8) === NONE ? 0 : a(8),
        weatherStage: a(9) === NONE ? 1 : a(9),
      };
      return true;
    }
    case 0x46: {
      // ALLY_UNITS20(테이블 이름 ENEMY_UNITS 는 틀림): 20행 × 11인자, 슬롯 15~34, 항상 우군.
      const b = builder(state);
      for (let r = 0; r < 20; r++) {
        const rec = emptyDeployRecord();
        fillUnitRecord(rec, row(args[r]), null, Faction.Ally);
        b.records[SORTIE_SLOT_END + r] = rec;
      }
      return true;
    }
    case 0x47: {
      // ENEMY_UNITS80(테이블 이름 UNIT_TABLE80): 80행 × 12인자, 슬롯 35~114. 둘째 인자가 0 이 아니면 제3세력, 그 밖 = 적군.
      // 핸들러 `0x414d74` 가 플래그 = (둘째 인자 ? 2 : 0) | 1 | (숨김 ? 4 : 0) 로 쓰고(`0x4150ac~0x4150cf`), 진영 변환
      // `0x44bcfb` 은 bit0·bit1 이 다 서면 3(제3세력)을 준다. 배치(`0x44ecdc`)도 bit0 이 서 있으면 적 쪽 슬롯(35~)으로 보낸다
      // (`0x44edb4`). 예전 「1 = 우군」 해석은 틀렸다 — S_05 유비·관우·장비·조운이 주황(우군)으로 우리 편 슬롯에 들어갔다.
      const b = builder(state);
      for (let r = 0; r < 80; r++) {
        const cells = row(args[r]);
        const rec = emptyDeployRecord();
        const side = val(cells[1]);
        fillUnitRecord(rec, cells, side, flagOn(side) ? Faction.Third : Faction.Enemy);
        b.records[ALLY_NPC_SLOT_END + r] = rec;
      }
      return true;
    }
    case 0x4a: {
      // SORTIE_LIST(최대 수, 강제×5, 제외×5): 출진 목록만 만든다(0x41aac4). S_00 하나만 쓴다.
      state.buildSortieList(a(0), [a(1), a(2), a(3), a(4), a(5)], [a(6), a(7), a(8), a(9), a(10)]);
      return true;
    }
    case 0x4b: {
      // SORTIE_POS(슬롯, x, y, 방향, 숨김): 장수가 있고 진영 비트 0(아군)인 슬롯만. 나중 값이 이긴다.
      // 전투가 이미 시작됐으면(戦前処理의 SCENE_SETUP 3 뒤, 예: S_20 선택지 0x200f~·0x2219~) 세션이 들고 있는 레코드를
      // 고친다 — 원작 `0x418241` 은 언제 불려도 같은 배치 레코드(`0x49d708`+0x2044)만 쓰고, 숨김 유닛은 UNIT_APPEAR 때
      // 그 자리로 나온다. 예전에는 이때 빌더가 이미 비어(null) 명령이 아무 일도 안 했다.
      if (state.battle) {
        state.battle.setSortiePos(a(0), a(1), a(2), a(3), flagOn(a(4)));
        return true;
      }
      const b = state.battleDeploy;
      const slot = a(0);
      const rec = b?.records[slot];
      if (rec && rec.personId !== NO_PERSON && rec.faction === Faction.Player) {
        rec.x = a(1);
        rec.y = a(2);
        rec.scriptDir = a(3) & 3;
        rec.hidden = flagOn(a(4));
      }
      return true;
    }
    case 0x48: {
      // UNIT_EQUIP(장수, 무기, 무기Lv, 방어구, 방어구Lv, 보조구): 배치 레코드 +0x14~ 에 적는다 [추정, map 노트 0.3].
      // 스크립트 장비 ID 는 "카테고리 안 순번 + 2"다(0x4081dc: 무기 −2 / 방어구 +0x24 / 보조구 +0x33, 분석 노트
      // 3.3 [확인]) — 여기서 아이템 인덱스로 풀어 둔다. 예전에는 원값(예: 여포 무기 29)을 그대로 아이템 번호로
      // 써서 방천화극(27) 대신 이광궁(29)을, 적토마(62) 대신 철곤봉(11)을 보조구로 달았고, 생략 레벨(0xFFFF)을
      // 아이템 레벨 65535 로 읽어 위력이 상한 255 까지 붙었다(적장 공격력 폭증 — 균형 조사 2026-11).
      // 레벨 0/생략은 유닛 레벨로 자동(items.ts scriptEquipLevel). 카테고리가 슬롯과 다르면 무시(0x408246).
      const b = state.battleDeploy;
      const rec = b?.records.find((r) => r.personId === a(0));
      if (rec) {
        const decode = (slot: 0 | 1 | 2, v: number): number => {
          if (v === 1) return EQUIP_REMOVE;
          const id = scriptEquipToItemId(slot, v);
          if (id === null) return NONE;
          const it = state.items[id];
          if (state.items.length > 0 && (!it || itemCategory(it.type) !== slot)) return NONE;
          return id;
        };
        const lv = (v: number): number => (v === NONE ? 0 : v);
        rec.equip = [decode(0, a(1)), decode(1, a(3)), decode(2, a(5))];
        rec.equipLevel = [lv(a(2)), lv(a(4))];
      }
      return true;
    }
    case 0x4e: {
      // UNIT_SET_AI(선택모드, 장수, x1,y1,x2,y2, 진영필터, AI모드, 목표장수, 목표x, 목표y). 모드는 스크립트 값(0~6).
      const mode = a(7);
      if (mode === NONE) return true;
      if (state.battle) {
        for (const u of selectUnits(state.battle, a(0), a(1), [a(2), a(3), a(4), a(5)], a(6))) state.battle.setAi(u, mode, a(8), a(9), a(10));
      } else if (state.battleDeploy) {
        // 세션 전(배치 단계): 레코드의 AI 를 바꾼다. 사각형 선택은 배치 좌표 기준.
        for (const rec of state.battleDeploy.records) {
          if (rec.personId === NO_PERSON) continue;
          const sel = a(0);
          const hit =
            sel === 0 || sel === NONE
              ? rec.personId === a(1)
              : rec.x >= Math.min(a(2), a(4)) && rec.x <= Math.max(a(2), a(4)) && rec.y >= Math.min(a(3), a(5)) && rec.y <= Math.max(a(3), a(5));
          if (!hit) continue;
          rec.aiMode = mode;
          rec.aiTargetPerson = a(8);
          rec.aiTargetX = a(9);
          rec.aiTargetY = a(10);
        }
      }
      return true;
    }
    case 0x4c: {
      // UNIT_APPEAR(테이블 이름 PLAY_WAV 는 틀림): (모드 tag64, 장수, 슬롯). 숨김(상태 1) 유닛을 맵에 올린다.
      // 추정: 모드 0 = 장수로 지정(1212회), 모드 1 = 아군 출진 슬롯 번호로 지정(장수 칸은 0xFFFF 이거나 무시, S_00
      // "曹操軍登場"의 (1, 0xFFFF, 0) 직후 조조가 PERSON_MOVE 로 움직인다).
      const s = state.battle;
      if (!s) {
        const rec = state.battleDeploy?.records.find((r, i) => (a(0) === 1 ? i === a(2) : r.personId === a(1)));
        if (rec) rec.hidden = false;
        return true;
      }
      if (a(0) === 1) {
        if (a(2) < 15) s.appear(a(2));
      } else s.appearPerson(a(1));
      return true;
    }
    case 0x53: {
      // UNIT_WITHDRAW(선택모드, 장수, x1,y1,x2,y2, 진영필터, 방식 tag38).
      // 마지막 태그 38 은 퇴장 연출(1 = 화면 가운데·하얗게 사라짐, 0 = 깜빡)만 고르고, 상태는 늘 퇴각(3)이다
      // (`0x45c7b0` → `0x4438a5` → `0x4439d1` push 3 → `0x4452c0`). 예전 추정(1 = 사망 4)을 바로잡았다.
      const s = state.battle;
      if (!s) return true;
      for (const u of selectUnits(s, a(0), a(1), [a(2), a(3), a(4), a(5)], a(6))) s.withdraw(u.slot, false);
      return true;
    }
    case 0x54:
      // WITHDRAW_ZERO_HP_UNITS: HP 0 유닛 일괄 퇴장(0x44ec5a).
      state.battle?.withdrawZeroHp();
      return true;
    case 0x49:
      // END_BATTLE(0x417bac): B.result = 2. 전투 루프는 이 트리거 본문이 끝나면 빠져나간다.
      if (state.battle) state.battle.result = BattleResult.Win;
      return true;
    default:
      return false;
  }
}
