// 전투 모델 공통 타입(Pixi·EEX 의존 없음). 근거: ekd5-battle-notes-map.md 0.3/0.4, formula-notes 0.2/0.11.
// 조립 힌트: 스크립트 통합 단계가 op 0x44~0x4b 인자로 DeployRecord[115] 를 채우고, stats.ts 의 initUnit() 으로
// BattleUnit[] 을 만든 뒤 move.ts(이동)·attackRange.ts(공격 표시)·victory.ts(승패)를 그 배열 위에서 부른다.

/** 유닛 슬롯 수. 0~14 아군 출진, 15~34 우군 NPC(op 0x46), 35~114 적/제3세력(op 0x47). */
export const SLOT_COUNT = 115;
export const SORTIE_SLOT_END = 15; // 슬롯 0~14
export const ALLY_NPC_SLOT_END = 35; // 슬롯 15~34
/** 빈 슬롯의 장수 ID. */
export const NO_PERSON = 0xffff;
/** 점유 격자에서 빈 칸. */
export const NO_UNIT = 0xff;
/** 아이템 없음(마스터 무기/방어구 ID 255, formula-notes 0.8). */
export const NO_ITEM = 255;

/** 아군측 그룹(아군+우군) 여부. Unit_IsAlly(0x406a90) = 슬롯 < 35. */
export function isAllySide(slot: number): boolean {
  return slot < ALLY_NPC_SLOT_END;
}

/** 진영(런타임 +5). */
export const Faction = {
  Player: 0, // 아군(빨강)
  Ally: 1, // 우군(주황)
  Enemy: 2, // 적군(파랑)
  Third: 3, // 제3세력(파랑)
} as const;
export type Faction = (typeof Faction)[keyof typeof Faction];

/** 유닛 상태(런타임 +0xc). */
export const UnitStatus = {
  Empty: 0, // 슬롯 미사용(모델 편의값)
  Waiting: 1, // 대기/숨김(아직 맵에 없음)
  OnMap: 2,
  Retreated: 3,
  Dead: 4,
} as const;
export type UnitStatus = (typeof UnitStatus)[keyof typeof UnitStatus];

/** 상태이상 비트(런타임 +0x1e). 이름은 formula-notes 0.2. */
export const Ailment = {
  Immobile: 0x02, // 부동(이동력 0)
  Silence: 0x04, // 금책
  Confusion: 0x08, // 혼란
  Poison: 0x10, // 독
} as const;

/** 상태이상 비트 이름(UI·로그용). 4비트만 쓴다. */
export const AILMENT_NAMES: readonly [number, string][] = [
  [Ailment.Confusion, '혼란'],
  [Ailment.Poison, '독'],
  [Ailment.Immobile, '부동'],
  [Ailment.Silence, '금책'],
];

/** 지형 번호 26 = 불(MAP_OBJECT 0x21 이 칸 지형을 이것으로 바꾼다, `0x458120`). 27 = 배(같은 루틴 모드 1·2). */
export const TERRAIN_FIRE = 26;
export const TERRAIN_SHIP = 27;

/**
 * 맵 오브젝트(op 0x21, 전투 상태 표 `0x4be499` 5바이트 × 250: x, y, 새 지형, 이전 지형, 종류).
 * kind = 오브젝트 층(버퍼 `0x4b92b0`+0x1f40, 칸마다 1바이트, 0xFF = 없음)에 적히는 값. 0 = 불(MARK.E5 4프레임 애니메이션).
 */
export interface MapObject {
  x: number;
  y: number;
  kind: number;
  /** 놓기 직전 칸 지형(치우면 되돌린다, `0x4587a1`). */
  prevTerrain: number;
}

/**
 * 성문·얼음성 그림(GATE.E5) 한 장이 덮은 자리: 칸 (x, y) 를 가운데로 한 3×3 칸. image = GATE.E5 엔트리 번호 —
 * 놓기 종류·2 − 8(닫힌 성문·얼음벽), 치우기 종류·2 − 7(열린 성문 = 맵 바탕과 같은 그림).
 */
export interface GateDraw {
  x: number;
  y: number;
  image: number;
}

/** 맵 오브젝트 종류가 GATE.E5 그림을 쓰는 첫 번호(`0x458441` cmp 4). 그 아래는 오브젝트 층(불·배)이다. */
export const GATE_KIND_MIN = 4;

/** 런타임 방향: 0 위, 1 오른쪽, 2 아래, 3 왼쪽. */
export type Direction = 0 | 1 | 2 | 3;
/** 4방향 이웃 오프셋(방향 번호 순). 표 0x498778. */
export const DIR_OFFSETS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
/**
 * 스크립트 방향(태그 43, 0~3) → 런타임 방향. **항등**(0 위, 1 오른쪽, 2 아래, 3 왼쪽): `0x44bca7` 이 0→0x20, 1→0x08,
 * 2→0x40, 3→0x10 플래그로 바꾸고 `0x4448a1` → `0x44bc68` 이 0x20→0, 0x08→1, 0x40→2, 0x10→3 으로 되돌린다.
 * (예전 표 [1, 3, 0, 2] 는 `0x44bca7` 점프표 순서를 잘못 읽은 것 — S_00 황건적1(6,16) 방향 1 이 오른쪽 궁병2(7,16)를 본다.)
 */
export function scriptDirToRuntime(d: number): Direction {
  return (d & 3) as Direction;
}

/** 내부 AI 모드 값 중 "플레이어가 조작". */
export const AI_PLAYER = 7;
/** 스크립트 AI 모드(0~6) → 내부 모드(표 0x498bf8). 목표는 3·5 = 유닛, 4·6 = 좌표. */
export const SCRIPT_AI_TO_INTERNAL: readonly number[] = [3, 1, 2, 0, 0, 4, 4];
export function scriptAiToInternal(mode: number): number {
  return SCRIPT_AI_TO_INTERNAL[mode] ?? 1;
}
export type AiTargetKind = 'none' | 'unit' | 'pos';
export function scriptAiTargetKind(mode: number): AiTargetKind {
  return mode === 3 || mode === 5 ? 'unit' : mode === 4 || mode === 6 ? 'pos' : 'none';
}

/** 배치 레코드(스크립트 상태 +0x2044 + i·64). op 0x44/0x46/0x47/0x4b/0x48/0x4e 가 채운다. */
export interface DeployRecord {
  personId: number; // NO_PERSON = 빈 슬롯
  x: number;
  y: number;
  faction: Faction;
  hidden: boolean; // 처음엔 맵에 없음(op 0x4c 로 등장)
  scriptDir: number; // 태그 43 원본값(0~3). 런타임 방향은 scriptDirToRuntime()
  aiMode: number; // 스크립트 AI 모드(0~6). 아군 출진 슬롯은 플레이어 조작
  aiTargetPerson: number; // 모드 3·5
  aiTargetX: number; // 모드 4·6
  aiTargetY: number;
  classStageMode: number; // 태그 69(기본 2). stats.ts classForStageMode()
  relLevel: number; // 태그 62 상대 레벨 v(≤50:+v, >50:−(v−50)). 아군 출진 슬롯은 쓰지 않음
  equip: [number, number, number] | null; // op 0x48 무기/방어구/보조구 ID(null = 마스터 기본)
  equipLevel: [number, number] | null;
}

export function emptyDeployRecord(): DeployRecord {
  return {
    personId: NO_PERSON,
    x: 0,
    y: 0,
    faction: Faction.Player,
    hidden: false,
    scriptDir: 0,
    aiMode: 1, // +0xc 기본 1
    aiTargetPerson: NO_PERSON,
    aiTargetX: 0,
    aiTargetY: 0,
    classStageMode: 2,
    relLevel: 0,
    equip: null,
    equipLevel: null,
  };
}

/** 능력 증감 단계 6종: 공격·방어·정신·순발·사기·이동. 3 = 보통. */
export type BuffLevels = [number, number, number, number, number, number];

/**
 * 장비 3칸 + 무기·방어구 경험치(phase 2a 추가, formula-notes 0.8/0.6). id 는 아이템 인덱스,
 * null = 없음(NO_ITEM). items.ts 의 resolveEquip() 가 배치 레코드·마스터 기본값·자동 장비로 채운다.
 */
export interface EquipState {
  weaponId: number | null;
  weaponLevel: number;
  weaponExp: number;
  armorId: number | null;
  armorLevel: number;
  armorExp: number;
  accessoryId: number | null;
}

export function emptyEquipState(): EquipState {
  return { weaponId: null, weaponLevel: 1, weaponExp: 0, armorId: null, armorLevel: 1, armorExp: 0, accessoryId: null };
}

/** 런타임 전투 유닛(0x4bd3c8 + i·0x24). */
export interface BattleUnit {
  slot: number;
  personId: number;
  classId: number;
  level: number;
  faction: Faction;
  x: number;
  y: number;
  dir: Direction;
  status: UnitStatus;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  actionDone: boolean; // +0xd 0x02
  moveDone: boolean; // +0xd 0x04
  buffs: BuffLevels;
  ailments: number; // Ailment 비트 합
  aiMode: number; // 내부 모드(0~4, 7 = 플레이어)
  aiTargetPerson: number;
  aiTargetX: number;
  aiTargetY: number;
  /** 장비 효과 플러그(phase 2에서 장비 표로 채움). 기본 꺼짐. */
  chargeMove: boolean; // 0x21 돌격 이동(적토마): ZOC 무시
  roughMove: boolean; // 0x22 험로 이동(적로): 통과 가능한 칸 비용 1
  /**
   * 장수 자질 5종(공격·방어·정신·순발·사기 Lv1 값, 불변, phase 2a 추가). Person.aptitudes 사본 —
   * 전투 중 레벨업으로 능력치가 바뀌어도 stats.ts unitGrowth() 로 그때그때 다시 계산하기 위해 둔다.
   * 저장값 그대로다(DATA.E5 +0x12~ 원값, 로더 `0x408fd5` 가 ×2 없이 복사). 화면에는 ×2 로 보인다
   * (`0x40743a` 둘째 인자 1 → 값 << 1, 출진·장수 정보 대화상자 `0x45e7ba`·`0x47a60a`) — town/personSheet.ts.
   */
  aptitudes: [number, number, number, number, number];
  /** 장수 Lv1 HP/MP 기준값(불변, phase 2a 추가). Person.hpBase/mpBase 사본. */
  hpBase: number;
  mpBase: number;
  /** 경험치(0~99, phase 2a 추가). 레벨업 대상(장수 ID 0~25)만 의미 있다(formula-notes 0.6). */
  exp: number;
  equip: EquipState;
  /**
   * 누적 성장의 기준점(stats.ts unitGrowth). 있으면 성장 k = growth[k] + (현재 레벨 − level) × 현재 병과의 g_k —
   * 원작이 장수 구조체(+0x15~+0x19, +0x1c, +0x20)에 성장을 더해 두는 방식(Person_LevelUp `0x407758`)을
   * 그대로 따른다. 동료(JOIN_PARTY `0x40c70f` 로 합류한 장수)의 출진 유닛은 늘 이 값을 가진다(합류 때 레벨 0 에서
   * LevelUp(레벨) → L × g, 전투 시작 `0x44ed71` 은 동료를 다시 계산하지 않는다). 없으면(적·우군 NPC) 전투 시작
   * 계산식 Person_CalcGrowth(`0x408dbd`, (L−1) × g)로 그때그때 구한다. 병과가 바뀌면 rebaseGrowth 로 다시 잡는다.
   */
  growthAnchor?: GrowthAnchor;
  /**
   * 유닛 +0x20: 공용 퇴장 `0x4438a5` 모드 0 의 퇴각 대사(`0x443ad0`) 허용. 배치 때 켜지고(`0x4447b3`), UNIT_STORY_EXIT
   * (0x1b, `0x416055`)가 둘째 인자로 켜고 끈다. 없으면 켜짐.
   */
  retreatLine?: boolean;
}

/** 능력치 7종(공격·방어·정신·순발·사기·HP·MP) 누적 성장량. */
export type Growth7 = [number, number, number, number, number, number, number];

/** 레벨 level 에서의 누적 성장량(BattleUnit.growthAnchor). */
export interface GrowthAnchor {
  level: number;
  growth: Growth7;
}

/** 전투 전체 설정(op 0x45 BATTLE_SETUP). */
export interface BattleSetup {
  turnLimit: number;
  levelOffsetTag: number; // 태그 62 원본값 c
  enemyLeader: number | null; // 장수 ID
  allyLeader: number | null;
  climate: number; // 0~4
  weatherStage: number; // 1~4
}
