// VM 실행 상태. ekd5-analysis.md 3.8(간웅도)·4.7(VAR_OP 대상)·scene-notes.md 참고.
import type { BattleSession, PersonProgress } from '../battle/session.js';
import type { BattleSetup, DeployRecord } from '../battle/types.js';
import type { BattleGrid } from '../data/battleMap.js';
import type { TutorialText } from '../data/tutorialText.js';
import type { BattleSnapshot } from './battleSnapshot.js';
import type { TownSnapshot } from './townSnapshot.js';
import { autoEquipFor, initialEquipExp, itemCategory, scriptEquipLevel, scriptEquipToItemId } from '../battle/items.js';
import { canPersonClassEquip } from '../town/items.js';
import { joinGrowth } from '../battle/stats.js';
import { SystemRecord } from './systemRecord.js';
import type { Class, Item, MoveRow, Person, Shop, Tactic } from '../data/master.js';

export const NUM_FLAGS = 256;

/** VAR_OP(0x3a)/COND_VAR(0x37) 대상 번호. */
export const VAR_GOLD = 0;
export const VAR_STATE6 = 1; // 상태+6, 의미 [미확인]
export const VAR_KANYUUDO = 2; // 간웅도(간웅도, 0~100)

export interface UnimplementedLogEntry {
  op: number;
  at: number;
  count: number;
}

/**
 * 戦前処理 동안 op 0x44~0x4e 가 채우는 배치 레코드 빌더(스크립트 상태 +0x2044 의 115칸 + BATTLE_SETUP).
 * SCENE_SETUP(모드 3) 때(또는 섹션 0 이 끝날 때) BattleSession 으로 굳는다(executor.ts finalizeBattle).
 */
export interface BattleDeployBuilder {
  records: DeployRecord[];
  setup: BattleSetup;
}

export interface PersonEquip {
  weaponId: number;
  weaponLevel: number;
  armorId: number;
  armorLevel: number;
  accessoryId: number;
  /** 무기·방어구 경험치(장수 런타임 +0x30/+0x33, 0~99, 최대 레벨이면 0xFF). 전투가 끝날 때 battle 결과로 갱신. */
  weaponExp?: number;
  armorExp?: number;
}

/** 장수 전적(state.battleRecords). */
export interface BattleRecord {
  sorties: number;
  retreats: number;
}

/** 창고 장비 사본 한 칸의 레벨·경험치(원작 창고 칸 +0x14/+0x15). */
export interface StoredEquipCopy {
  level: number;
  exp: number;
}

/** 장비 "미장착" 내부 값(town/inventory.ts NONE 과 같다 — 아이템 0(단검)과 구분). */
const EQUIP_NONE = -1;

/** 조조전 R 장면 VM의 전역 상태. 256 이벤트 플래그, 간웅도, 금, 시나리오 번호 등. */
export class GameState {
  readonly flags: boolean[] = new Array(NUM_FLAGS).fill(false);
  /** CHOICE(0x12)가 저장하는 결과(1부터 시작). 0 = 아직 선택 안 함. */
  choiceResult = 0;
  /** 간웅도(0~100). 시작값은 R_00의 VAR_OP(2, 설정, 50)이 정한다. */
  kanyuudo = 0;
  /** 세이브와 따로 있는 게임 전체 공용 기록(본 엔딩·얻은 보물). 저장소에 잇는 것은 main.ts 가 한다. */
  record = new SystemRecord();
  /** 금(0~999999). */
  gold = 0;
  /** 상태+6(VAR 대상 1). 의미 [미확인]. */
  state6 = 0;
  /** 다음에 로드할 시나리오 번호. SET_NEXT_SCENARIO(0x11)가 바꾼다. */
  scenarioN = 0;
  /** SET_NEXT_SCENARIO(0x11)가 이 파일 실행 중 호출됐는지(파일 시작 전 false로 리셋). gameLoop은
   * 파일이 끝나면 이 값과 무관하게 항상 scenarioN+1을 다음 번호로 쓴다(ekd5-scene-notes.md 10.0 "반환 4"
   * 처리처 [확인]) — 이 플래그는 추적/디버깅용으로만 남아 있다. */
  nextScenarioSet = false;
  /** 디버그 점프(main.ts jumpTo)·미리보기 전용: 다음에 "그대로"(scenarioN+1 증가 없이) 로드할 시나리오
   * 번호. 지금 실행 중인 파일이 자기 스스로 SET_NEXT_SCENARIO를 부르면(nextScenarioSet=true) 그 값이
   * 우선하고 이 값은 버려진다. null = 대기 중인 점프 없음. */
  forceScenarioN: number | null = null;
  /** GAME_OVER(0x0e)가 세우는 표시(10.4 [확인]): 그 트리거 본문이 끝까지 실행된 뒤 runFile이 섹션 루프
   * 에서 이 값을 보고 BattleDefeatSignal을 던진다(전후처리/다음 섹션은 실행되지 않는다). */
  battleOverPending = false;
  /** SET_GAME_MODE(0x08). 0 = 일반 상호작용, 1 = 출진 대화상자 직전 등. */
  gameMode = 0;
  /** FACE_VARIANT_FLAGS(0x20). 상태+0x11, 단일 전역 바이트. gfx.ts faceIndexFor가 읽는다. */
  faceFlags = 0;
  /** 나이 단계(상태+6). CHAPTER_SCREEN(0x67)이 max(장 번호 − 1, 0)으로 쓴다. 조조 얼굴 선택에 쓰인다. */
  ageStage = 0;
  /** JOIN_PARTY(0x3b)로 참가한 장수 ID 집합. */
  readonly partyMembers = new Set<number>();
  /**
   * buildSortieList()가 한 번이라도 불렸는지(SORTIE_DLG 0x06 표시 또는 SORTIE_LIST 0x4a). BATTLE_INIT
   * (0x44, battleOps.ts)이 "마을 출진 절차를 거치지 않고 BATTLE_INIT에 닿았다"(새 게임 직접 시작·시나리오
   * 점프로 S 파일부터 시작 등, map 노트 0.3)를 구분하는 데 쓴다 — 그 경우에만 조조 + 동료로 출진 목록을
   * 다시 만든다. restoreStateForScenarioJump가 점프할 때마다 false로 되돌린다.
   */
  sortieListBuilt = false;
  /** 게임 오버/엔딩 등을 알리는 플래그(0x0f GAME_END). */
  gameEnded = false;
  /** GAME_END(0x0f)의 엔딩 번호. */
  endingNumber: number | null = null;

  /**
   * 전투 결과 "강제 지정"(디버그 즉시 승리/패배 버튼, 또는 테스트가 미리 채움). null = 강제 없음.
   * 값이 있으면 COND_VICTORY(0x42)/COND_DEFEAT(0x43, cond.ts)가 전투 모델 대신 이 값을 읽고, 전투 루프
   * (executor.ts runBattleSection)는 예전 스텁과 똑같이 "마지막 참 트리거 하나"만 실행하고 전투를 끝낸다.
   * 전투가 자연스럽게 끝나도 루프가 결과를 여기 적어 둔다(gameLoop 이 S 파일 뒤에 null 로 되돌린다).
   */
  battleOutcome: 'win' | 'lose' | null = null;

  /**
   * 진행 중인 전투 세션. 戦前処理의 SCENE_SETUP(모드 3)에서 만들어지고, runFile 이 다음 파일을 시작할 때 비운다
   * (파일 하나 안에서만 산다 — 끝난 뒤에도 테스트·디버거가 들여다볼 수 있게 runFile 끝에서는 지우지 않는다).
   * null = 전투 밖. cond.ts 의 전투 조건(0x25/0x26/0x2e/0x36/0x3f/0x40/0x41)이 이것을 읽는다.
   */
  battle: BattleSession | null = null;
  /** 전투 중 저장을 불러온 직후: gameLoop 이 그 S 파일을 열고 runFile 이 戦前処理 대신 이 스냅샷으로 전투를 잇는다. */
  battleResume: BattleSnapshot | null = null;
  /** 마을 자유 행동 중 저장을 불러온 직후: gameLoop 이 그 R 파일을 열고 runFile 이 자유 행동 섹션부터 잇는다. */
  townResume: TownSnapshot | null = null;
  /** 허자장 튜토리얼 글(EKD5.EXE 에서 읽는다, gameLoop). null = 못 읽음 → 그 장면을 건너뛴다. */
  tutorialText: TutorialText | null = null;
  /** 戦前処理 중 배치 레코드 빌더(BATTLE_INIT 0x44 가 만든다). 세션으로 굳으면 null. */
  battleDeploy: BattleDeployBuilder | null = null;
  /**
   * 출진 목록(`0x495498`, 슬롯 0부터 채울 장수 ID). SORTIE_DLG(0x06, 표시)·SORTIE_LIST(0x4a)·출진 확정 때
   * buildSortieList()가 만든다. BATTLE_INIT(0x44)이 이 순서대로 슬롯 0~14 에 넣는다.
   */
  sortieList: number[] = [];
  /** DATA.E5 병과/이동 표(전투 HP·이동 범위용). 비어 있으면 전투 세션이 자리표시 값을 쓴다. */
  classes: Class[] = [];
  moveTable: MoveRow[] = [];
  /** DATA.E5 책략 표(phase 2b, 전투 중 책략용). 비어 있으면 그 기능은 비활성화된다.
   * 아이템 표는 `items`(아래, town-shop) 하나로 합쳐졌다 — loadItems()가 채운다. */
  tactics: Tactic[] = [];
  /** HEXZMAP.E5 지형 격자(전투 58개). null = 아직 안 읽음. */
  battleGrids: BattleGrid[] | null = null;
  /** IMSG.E5 전체 레코드(932개, phase 2 "소리·연출" 보강). 전투 이름은 battleTitle.ts 가 이 중 250+k(k=mapIndex)를
   * 읽는다(ekd5-analysis.md 3.5 "Hex Battle Name Start", scene-notes.md 13절). 비어 있으면(IMSG.E5 못 읽음)
   * battleTitle.ts 가 안전하게 대체 문구를 쓴다. */
  battleNames: string[] = [];

  /**
   * 다음 전투(finalizeBattle)에 넘길 RNG 시드(테스트 전용 훅). null(기본값)이면 session.ts 기본값
   * (Date.now() 기반, 비결정적)을 그대로 쓴다 — 실전투 기본 동작은 바뀌지 않는다. 테스트가 전투 전에
   * 이 값을 채우면 그 전투 하나만 결정적 시드로 돈다(배포 코드는 이 필드를 읽기만 하고 쓰지 않는다).
   * 헤드리스 자동 플레이 테스트(S_00 실전투 등)가 "1/8 확률로 실패"하던 비결정성(RNG 시드가 매번
   * Date.now()라서 공격 명중/피해가 실행마다 달랐다)을 없애려고 추가했다.
   */
  nextBattleSeed: number | null = null;

  /**
   * 장수 ID(≤25) → 레벨·경험치(phase 2b, 전투 간 영속화). 전투가 끝날 때마다 runFile 이
   * BattleSession.progressSnapshot() 을 여기 병합하고, 다음 전투는 BattleSession.create 가 이 값을
   * (마스터 고정 레벨 대신) 출진 장수의 시작 레벨/경험치로 쓴다. GameState 생명주기(게임 세션) 동안만 산다 —
   * 저장/불러오기(세이브 포맷)에 쓰는 것은 이번 단계 범위 밖이다[미구현].
   */
  readonly personProgress: Map<number, PersonProgress> = new Map();

  /** 전투 하나가 끝난 뒤 그 결과를 영속화한다(기존 값을 덮어쓴다 — 더 적은 경험치로 되돌아가지 않는다고 가정). */
  applyPersonProgress(entries: readonly [number, PersonProgress][]): void {
    for (const [personId, p] of entries) {
      const aptitudes = p.aptitudes ?? this.personProgress.get(personId)?.aptitudes;
      this.personProgress.set(personId, aptitudes ? { ...p, aptitudes } : p);
    }
    this.refreshAptitudes();
  }

  /**
   * 장수별 전적(런타임 장수 +0x27 출진수, +0x29 퇴각수, 각각 상한 255) — 엔딩 스태프롤(scene/endingPlan.ts)이 보인다. 이 필드가 없던
   * 세이브는 0 부터 센다. +0x28(이긴 전투에 끝까지 남은 수, `0x450d78`)은 원작에 읽는 곳이 없어 두지 않는다.
   */
  readonly battleRecords = new Map<number, BattleRecord>();

  battleRecord(personId: number): BattleRecord {
    return this.battleRecords.get(personId) ?? { sorties: 0, retreats: 0 };
  }

  /** 전투 유닛으로 놓일 때(Unit_Init `0x4448a1` → `0x444961`~): 동료면 출진수 +1, 아니면 전적을 0 으로 되돌린다. */
  countSortie(personId: number): void {
    if (!this.partyMembers.has(personId)) {
      this.battleRecords.delete(personId);
      return;
    }
    const r = this.battleRecord(personId);
    this.battleRecords.set(personId, { ...r, sorties: Math.min(255, r.sorties + 1) });
  }

  /** 맵에서 퇴각할 때(`0x4438a5` 방식 0, `0x44398b`~`0x4439cc`): 동료면 퇴각수 +1. */
  countRetreat(personId: number): void {
    if (!this.partyMembers.has(personId)) return;
    const r = this.battleRecord(personId);
    this.battleRecords.set(personId, { ...r, retreats: Math.min(255, r.retreats + 1) });
  }

  /** DATA.E5 그대로의 장수 표(저장하지 않는다). */
  #masterPersons: Person[] = [];

  /** 장수 표에 열매로 오른 자질(personProgress.aptitudes)을 입힌다. 전투가 끝났을 때와 세이브를 불러온 뒤에 부른다. */
  refreshAptitudes(): void {
    if (this.#masterPersons.length === 0) return;
    this.persons = this.#masterPersons.map((p, id) => {
      const a = this.personProgress.get(id)?.aptitudes;
      return a ? { ...p, aptitudes: [a[0]!, a[1]!, a[2]!, a[3]!, a[4]!] } : p;
    });
  }

  /** 말 걸기 상태 플래그([0x4baee8].w & 0x20, `0x41a737 Eex_RunTalkTo`). COND_TALK_TO(0x2d) 평가 중에만 true. */
  talkFlag = false;
  /** EEX 변수 1번(`ctx.var[1]`) — 말 건 대상 인물 ID. talkFlag가 true인 동안만 의미 있음. */
  talkTargetId = -1;
  /** 전역 `[0x4b8c38] g_SortieRequested` — 출진 버튼 확정 시 true, COND_SORTIE_CMD(0x07) 평가 시 소비(지워짐). */
  sortieRequested = false;
  /** 명령 버튼판(0x06 SORTIE_DLG/TOWN_PANEL) 표시 여부. */
  townPanelVisible = false;
  /** SORTIE_DLG(0x06) tag4 — 최대 출진 수(0이면 1). */
  sortieMaxCount = 1;
  /** SORTIE_DLG(0x06) tag56×5 — 강제 출전 장수 ID(0/0xFFFF=빈칸). */
  sortieForced: number[] = [];
  /** SORTIE_DLG(0x06) tag57×5 — 출전 불가 장수 ID(0/0xFFFF=빈칸). */
  sortieExcluded: number[] = [];

  /** PERSON_EQUIP(0x3e) 런타임 장비. 마스터 레코드(weaponId/armorId)는 건드리지 않는다. */
  readonly personEquip = new Map<number, PersonEquip>();

  /** DATA.E5에서 로드한 장수 테이블(이름 조회·디버거 표시용). */
  persons: Person[] = [];
  private personsByName = new Map<string, number>();
  /** DATA.E5 블록1(아이템 104종, master.ts Item). town/inventory.ts·town/items.ts가 읽는다. */
  items: Item[] = [];
  /**
   * IMSG.E5(216B 고정폭 CP949 텍스트 932개, ekd5-analysis.md 3.5). 비어 있으면(아직 못 읽음) 장수열전이
   * 없는 것으로 본다 — src/scene/unitInfoView.ts personBiography()가 450+personId(0~198, 648까지)로 찾는다.
   */
  imsg: string[] = [];

  /** 파티 공용 창고(아이템ID -> 보유 개수). 구입·ITEM_GET(0x3d)·BATTLE_REWARD(0x59)가 늘리고,
   * 매각·장비(town/inventory.ts)가 줄인다. 마스터 기본 장비(장수 레코드 weaponId/armorId)는 여기
   * 포함되지 않는다 — "창고 재고"가 아니라 "원래부터 들고 있던 것"이기 때문이다. */
  readonly itemBag = new Map<number, number>();
  /**
   * 창고에 든 무기·방어구 사본들의 {레벨, 경험치}(아이템ID -> 사본 목록). 원작 창고는 200칸 × {아이템, 레벨, 경험치}
   * (상태+0x13/+0x14/+0x15, 읽기 `0x474cb0`/`0x474cd0`/`0x474cf0`, 넣기 `0x40dc0a`)라 같은 아이템도 칸마다 레벨·경험치가
   * 다르고, 장비를 풀어 창고에 넣을 때(`0x46a414` → `0x40dc0a`) 그 경험치도 그대로 들어간다. 개수 표 itemBag 옆에 Lv1·Exp0
   * 이 아닌 사본만 따로 둔다. 목록에 없는 사본은 Lv1·Exp0 으로 본다(itemBag 이 권위, town/inventory.ts bagCopies).
   * 옛 세이브는 레벨 숫자만 담았다 — app/saveData.ts deserializeGameState 가 {level, exp: 0} 으로 바꾼다.
   */
  readonly itemLevels = new Map<number, StoredEquipCopy[]>();
  /** DATA.E5 블록2 장별 상점 표(town/shop.ts shopStock). 마스터 데이터라 세이브하지 않는다. */
  shops: Shop[] = [];

  loadItems(items: Item[]): void {
    this.items = items;
  }

  loadShops(shops: Shop[]): void {
    this.shops = shops;
  }

  readonly unimplemented = new Map<number, UnimplementedLogEntry>();

  loadPersons(persons: Person[]): void {
    this.#masterPersons = persons;
    this.refreshAptitudes();
    this.personsByName.clear();
    persons.forEach((p, id) => {
      if (p.name && !this.personsByName.has(p.name)) this.personsByName.set(p.name, id);
    });
  }

  /** 전투용 마스터(병과·이동 표)와 지형 격자. gameLoop/PixiRenderer 가 한 번 채운다.
   * 아이템은 loadItems(), 책략은 loadTactics()로 따로 채운다(둘 다 비어 있으면 그 기능은 비활성화). */
  loadBattleData(classes: Class[], moveTable: MoveRow[], grids: BattleGrid[] | null): void {
    this.classes = classes;
    this.moveTable = moveTable;
    if (grids) this.battleGrids = grids;
  }

  /** DATA.E5 책략 표 로드(phase 2b). */
  loadTactics(tactics: Tactic[]): void {
    if (tactics.length) this.tactics = tactics;
  }

  /** IMSG.E5 전체 레코드 로드(gameLoop.ts ensureBattleData, DATA.E5/HEXZMAP.E5와 같은 자리).
   * 전투 이름(battleTitle.ts, 250+맵)과 장수열전(unitInfoView.ts, 450+장수)이 같은 레코드를 쓴다. */
  loadImsg(records: string[]): void {
    if (!records.length) return;
    this.imsg = records;
    this.battleNames = records;
  }

  findPersonByName(name: string): number | undefined {
    return this.personsByName.get(name);
  }

  personName(id: number): string {
    return this.persons[id]?.name ?? `#${id}`;
  }

  getVar(target: number): number {
    if (target === VAR_GOLD) return this.gold;
    if (target === VAR_KANYUUDO) return this.kanyuudo;
    return this.state6;
  }

  setVar(target: number, value: number): void {
    if (target === VAR_GOLD) this.gold = Math.max(0, Math.min(999999, value));
    else if (target === VAR_KANYUUDO) this.kanyuudo = Math.max(0, Math.min(100, value));
    else this.state6 = value;
  }

  /** VAR_OP(0x3a): op 0=설정 1=증가 2=감소. */
  applyVarOp(target: number, op: number, value: number): void {
    const cur = this.getVar(target);
    const next = op === 0 ? value : op === 1 ? cur + value : op === 2 ? cur - value : cur;
    this.setVar(target, next);
  }

  /** FACE_VARIANT_FLAGS(0x20, `0x4193de`): v = faceFlags & 0xF0(상위 비트 유지, 하위 4비트 비움);
   * arg==0xFF면 v & 0xEF, 아니면 v | arg(하위 4비트뿐 아니라 arg의 상위 비트도 더해짐 — 지속 비트는 이렇게 켜진다). */
  applyFaceVariantFlags(arg: number): void {
    const v = this.faceFlags & 0xf0;
    this.faceFlags = arg === 0xff ? v & 0xef : v | arg;
  }

  /** CHAPTER_SCREEN(0x67, `0x415f3c`): 나이 단계 = max(장 번호 − 1, 0)(`0x482020`). */
  applyChapterScreen(chapter: number): void {
    this.ageStage = Math.max(chapter - 1, 0);
  }

  /** SORTIE_DLG(0x06): 표시 여부 + 출진 인자 저장(ekd5-scene-notes.md 9.0/9.6). */
  applyTownPanel(visible: boolean, maxCount: number, forced: number[], excluded: number[]): void {
    this.townPanelVisible = visible;
    this.sortieMaxCount = maxCount === 0 ? 1 : maxCount;
    this.sortieForced = forced;
    this.sortieExcluded = excluded;
    // 0x417f55 가 표시 모드에서 0x41aac4 를 부른다(map 노트 0.3). 숨김 모드(0, 최대 0, 전부 0xFFFF)는 목록을 건드리지 않는다
    // — 출진 확정 직후 패널을 닫는 호출이라 여기서 다시 만들면 조조 혼자만 남는다.
    if (visible) this.buildSortieList();
  }

  /**
   * 출진 목록 만들기(`0x41aac4 Sortie_BuildList`, map 노트 0.3): 조조(0)가 제외 목록에 없으면 맨 앞,
   * 강제 5명 중 0·0xFFFF 가 아니고 동료인 사람, 그래도 최대 수보다 적으면 "출진 대화상자"로 나머지를 고른다.
   * 추정: 출진 선택 UI 가 아직 없어 대화상자 대신 합류 순서대로(partyMembers 삽입 순) 제외 목록에 없는 동료를 채운다.
   * 제외 목록의 0 은 "조조 제외"라는 뜻이다(R_25/R_30 등) — 빈칸은 0xFFFF.
   */
  buildSortieList(maxCount = this.sortieMaxCount, forced = this.sortieForced, excluded = this.sortieExcluded): number[] {
    const max = Math.max(1, Math.min(maxCount === 0 ? 1 : maxCount, 15));
    const ex = new Set(excluded.filter((v) => v !== 0xffff));
    const list: number[] = [];
    const push = (id: number) => {
      if (list.length < max && !list.includes(id) && !ex.has(id)) list.push(id);
    };
    if (!ex.has(0)) push(0);
    for (const id of forced) if (id !== 0 && id !== 0xffff && this.partyMembers.has(id)) push(id);
    for (const id of this.partyMembers) push(id);
    this.sortieList = list;
    this.sortieListBuilt = true;
    return list;
  }

  /**
   * 출진 목록을 "사용자가 고른" 명단(selectedIds)으로 만든다(town-shop M2, 장수 선택 대화상자).
   * buildSortieList와 규칙은 같되(조조 자동 포함, 강제 명단 우선, 최대 수 상한, 제외 명단 차단),
   * 나머지 동료는 합류 순서가 아니라 selectedIds 순서로 채운다 — 플레이어가 실제로 선택한 결과다.
   */
  applySortieSelection(selectedIds: number[]): number[] {
    const max = Math.max(1, Math.min(this.sortieMaxCount === 0 ? 1 : this.sortieMaxCount, 15));
    const ex = new Set(this.sortieExcluded.filter((v) => v !== 0xffff));
    const list: number[] = [];
    const push = (id: number) => {
      if (list.length < max && !list.includes(id) && !ex.has(id)) list.push(id);
    };
    if (!ex.has(0)) push(0);
    for (const id of this.sortieForced) if (id !== 0 && id !== 0xffff && this.partyMembers.has(id)) push(id);
    for (const id of selectedIds) if (this.partyMembers.has(id)) push(id);
    this.sortieList = list;
    this.sortieListBuilt = true;
    return list;
  }

  /**
   * PERSON_EQUIP(0x3e, `0x41871f` → 전투 밖 `0x4081dc`): 무기(id,레벨)/방어구(id,레벨)/보조구(id)를 장수에 직접 장비.
   * 인자 0(0xFFFF→0) = 그대로, 1 = 해제, 그 밖 = 장착. 장비 ID 는 "카테고리 안 순번 + 2"(무기 −2, 방어구 +0x24,
   * 보조구 +0x33, 분석 노트 3.3 [확인]) — 예: R_00 (조조, 25) = 의천검(23), R_48 (관우, 27, 보조 11) = 청룡언월도·적토마.
   * 레벨 0 = 장수 레벨로 자동(고유 min(Lv/4+1,9), 일반 Lv≥36?3:(Lv%12>>2)+1, items.ts scriptEquipLevel) [확인].
   * 결과는 town/inventory.ts 와 같은 규약(-1 = 미장착)으로 personEquip 에 통째로 쓴다(마스터 기본 장비에서 출발).
   * 원작 버그 [확인]: 방어구·보조구 칸의 "해제" 판단도 무기 인자 == 1 로 한다(`0x418927`·`0x41897f`) — 무기 인자가 1 이면 0 이 아닌
   * 방어구·보조구 인자는 모두 해제가 되고, 아니면 방어구·보조구 인자 1 은 해제가 아니라 장착 시도(없는 번호라 무시)다.
   * 장착은 그 장수의 병과가 찰 수 있을 때만(`0x4081dc` → Person_CanEquip `0x407cf7`), 아니면 아무것도 바뀌지 않는다(보물도감도).
   */
  applyPersonEquip(personId: number, weaponId: number, weaponLevel: number, armorId: number, armorLevel: number, accessoryId: number): void {
    const given: number[] = [];
    const norm = (v: number) => (v === 0xffff ? 0 : v);
    const next: PersonEquip = { ...this.currentEquip(personId) };
    const lvOf = this.personLevel(personId);
    const classId = this.personClassId(personId);
    const unequip = norm(weaponId) === 1;
    const apply = (slot: 0 | 1 | 2, raw: number, rawLevel: number) => {
      const v = norm(raw);
      if (v === 0) return;
      if (unequip) {
        if (slot === 0) Object.assign(next, { weaponId: EQUIP_NONE, weaponLevel: 0, weaponExp: 0 });
        else if (slot === 1) Object.assign(next, { armorId: EQUIP_NONE, armorLevel: 0, armorExp: 0 });
        else next.accessoryId = EQUIP_NONE;
        return;
      }
      const id = scriptEquipToItemId(slot, v);
      const item = id === null ? undefined : this.items[id];
      if (id === null || (this.items.length > 0 && (!item || itemCategory(item.type) !== slot))) return;
      if (item && this.classes.length > 0 && !canPersonClassEquip(this.classes, classId, item)) return;
      given.push(id);
      const level = item ? scriptEquipLevel(item, lvOf, norm(rawLevel)) : Math.max(1, norm(rawLevel));
      if (slot === 0) Object.assign(next, { weaponId: id, weaponLevel: level, weaponExp: initialEquipExp(item, level) });
      else if (slot === 1) Object.assign(next, { armorId: id, armorLevel: level, armorExp: initialEquipExp(item, level) });
      else next.accessoryId = id;
    };
    apply(0, weaponId, weaponLevel);
    apply(1, armorId, armorLevel);
    apply(2, accessoryId, 0);
    this.personEquip.set(personId, next);
    // 우리 편 장수(+0x2a == 0)가 받은 보물은 보물도감에 오른다(`0x408399`~`0x4083c9`).
    if (personId === 0 || this.partyMembers.has(personId)) this.record.addTreasures(given, this.items);
  }

  /** 장수의 현재 장비(override 가 없으면 마스터 기본, -1 = 미장착). town/inventory.ts effectiveEquip 과 같은 규칙. */
  currentEquip(personId: number): PersonEquip {
    const override = this.personEquip.get(personId);
    if (override) return override;
    const p = this.persons[personId];
    const armorId = p ? (p.armorId === 255 ? EQUIP_NONE : p.armorId) : EQUIP_NONE;
    const weaponId = p ? (p.weaponId === 255 ? EQUIP_NONE : p.weaponId) : EQUIP_NONE;
    return { weaponId, weaponLevel: 1, armorId, armorLevel: 1, accessoryId: EQUIP_NONE };
  }

  /** 장수의 현재 병과(전투 간 영속화 값 → 마스터 → 0). */
  personClassId(personId: number): number {
    return this.personProgress.get(personId)?.classId ?? this.persons[personId]?.classId ?? 0;
  }

  /** 장수의 현재 레벨(전투 간 영속화 값 → 마스터 레벨 → 1). */
  personLevel(personId: number): number {
    return this.personProgress.get(personId)?.level ?? this.persons[personId]?.level ?? 1;
  }

  /**
   * 동료 기준 레벨(`0x40c5d2`): 장수 0~25 중 동료(+0x2a == 0)인 사람의 레벨을 내림차순 정렬해 위에서 최대
   * 15명 평균(버림), 1 이하이거나 동료가 없으면 1 [확인]. ITEM_GET(0x3d) 자동 장비 레벨도 이 값을 쓴다(`0x4168cb`).
   * 원작 그대로: 거품 정렬(`0x40c636`~`0x40c6a1`, a[j] < a[j+1] 이면 맞바꿈)의 맞바꿈 임시 변수 [ebp-4] 를 합계 변수로
   * 다시 쓰면서 0 으로 되돌리지 않는다(`0x40c6a3`~`0x40c6cd`) — 마지막으로 맞바꾼 작은 쪽 레벨이 합계에 더 얹힌다.
   * 바뀐 적이 없으면(이미 내림차순) 0 이라 보통 평균과 같다.
   */
  partyBaseLevel(): number {
    const lv: number[] = [];
    for (let id = 0; id < 26; id++) if (this.partyMembers.has(id)) lv.push(this.personLevel(id));
    let sum = 0; // [ebp-4]: 맞바꿈 임시 변수 겸 합계
    for (let i = 0; i < lv.length; i++) {
      for (let j = 0; j < lv.length - 1; j++) {
        if (lv[j]! < lv[j + 1]!) {
          sum = lv[j]!;
          lv[j] = lv[j + 1]!;
          lv[j + 1] = sum;
        }
      }
    }
    const n = Math.min(lv.length, 15);
    if (n === 0) return 1;
    for (let i = 0; i < n; i++) sum += lv[i]!;
    const avg = Math.floor(sum / n);
    return avg <= 1 ? 1 : avg;
  }

  /**
   * JOIN_PARTY(0x3b, 핸들러 `0x416d??` → `0x40c70f`) — 인자 (장수, 모드 tag14, 상대 레벨 tag62).
   * - 모드 0xFF(0xFFFF→0xFF) = 이탈: 장비 3칸을 창고로 돌리고(`0x4081b4`×3 → `0x40dd7e`) 동료 플래그 +0x2a = 0xFF.
   * - 모드 0 = 합류. 이미 동료면 아무것도 안 한다(`0x41c710`). 아니면 레벨 = rel ≤ 50 ? min(기준+rel, 50) :
   *   max(기준−(rel−50), 1)(기준 = partyBaseLevel), 마스터에서 장수를 다시 읽고(`0x41dba2`), 병과 ≤ 38 이면
   *   Lv ≥ 30 → +2단계, ≥ 15 → +1단계, LevelUp(레벨)(`0x407758`), 무기·방어구 자동 장비(한 단계 낮춤,
   *   `0x4083d7(slot, 1)`), 동료 플래그 = 0.
   * 전투 중(`0x40bd02`)에는 아무것도 안 한다(데이터상 S 파일에는 0x3b 가 없다). 예전 구현은 모드와 상대 레벨을
   * 무시하고 "동료 집합에 추가"만 해서, 합류 장수가 전부 Lv1 로 남고 이탈(R_11 전위 등)도 처리되지 않았다.
   * 원작 LevelUp 은 레벨 0 에서 n 번, 그때의 병과(아직 마스터 병과 — 단계 올림 `0x40e440` 은 LevelUp 뒤)로
   * 성장시키므로 능력치가 같은 레벨 NPC 식((L−1) × g)보다 1레벨분 많다 [확인]. 그 성장량을 PersonProgress.growth
   * 에 남긴다(stats.ts joinGrowth). store = 이탈 장비를 창고에 넣는 방법(없으면 한도 없이 바로 넣는다). 원작 영상 R_01 출진 창 조조 Lv3 HP 117·공격력 66 등이 이 값이다.
   */
  joinParty(personId: number, mode: number, relLevel: number, store?: (id: number, level: number, exp: number) => void): void {
    if (personId === 0xffff || personId >= 512) return;
    const m = mode === 0xffff ? 0xff : mode;
    const rel = relLevel === 0xffff ? 0 : relLevel;
    if (m === 0xff) {
      const eq = this.currentEquip(personId);
      // 이탈한 장수의 장비 3칸은 레벨·경험치 그대로 창고로(`0x40c798`~`0x40c822`: `0x40e480` 이 {아이템, 레벨, 경험치}
      // 3바이트를 꺼내 Storage_Add `0x40dd7e` → `0x40dc0a` 로 넣는다). town/inventory.ts grantItem 과 같은 규약.
      const back = (id: number, level = 1, exp = 0) => {
        if (id < 0) return;
        if (store) return store(id, level, exp);
        this.itemBag.set(id, (this.itemBag.get(id) ?? 0) + 1);
        if (level > 1 || exp > 0) this.itemLevels.set(id, [...(this.itemLevels.get(id) ?? []), { level, exp }]);
      };
      back(eq.weaponId, eq.weaponLevel, eq.weaponExp ?? 0);
      back(eq.armorId, eq.armorLevel, eq.armorExp ?? 0);
      back(eq.accessoryId);
      this.personEquip.set(personId, { weaponId: EQUIP_NONE, weaponLevel: 0, armorId: EQUIP_NONE, armorLevel: 0, accessoryId: EQUIP_NONE });
      this.partyMembers.delete(personId);
      return;
    }
    if (m !== 0 || this.partyMembers.has(personId)) return;
    this.battleRecords.delete(personId); // `0x40c70f` 가 마스터를 다시 읽으며 +0x27·+0x29 를 0 으로 둔다(`0x4091b0`)
    const base = this.partyBaseLevel();
    const level = rel <= 50 ? Math.min(base + rel, 50) : Math.max(base - (rel - 50), 1);
    const person = this.persons[personId];
    let classId = person?.classId ?? 0;
    if (classId <= 38) classId += level >= 30 ? 2 : level >= 15 ? 1 : 0;
    const progress: PersonProgress = { level, exp: 0, classId };
    if (person && this.classes[person.classId]) progress.growth = joinGrowth(this.classes, person.classId, person.aptitudes, level);
    this.personProgress.set(personId, progress);
    const cls = this.classes[classId] ?? (person ? this.classes[person.classId] : undefined);
    if (cls && this.items.length > 0) {
      const w = autoEquipFor('weapon', cls, level, this.items, true);
      const a = autoEquipFor('armor', cls, level, this.items, true);
      this.personEquip.set(personId, {
        weaponId: w ? w.id : EQUIP_NONE,
        weaponLevel: w ? w.level : 0,
        weaponExp: w ? initialEquipExp(this.items[w.id], w.level) : 0,
        armorId: a ? a.id : EQUIP_NONE,
        armorLevel: a ? a.level : 0,
        armorExp: a ? initialEquipExp(this.items[a.id], a.level) : 0,
        accessoryId: EQUIP_NONE,
      });
    }
    this.partyMembers.add(personId);
  }

  /**
   * FLAG_CLEAR_ALL(0x0a)/PREBATTLE_44(0x44): 원본은 플래그 저장소가 **배열 하나**다 — EEX 컨텍스트
   * `0x49d708`+0x38부터 dword×2048(ekd5-scene-notes.md 10.0/10.5 [확인], get/set `0x41aa0c`/`0x41aa2b`,
   * 범위 검사 없음). 두 핸들러 모두 그중 **0~255만** 0으로 지운다(`0x417ee7` `cmp i, 0x100`로 확인).
   * 256 이상(606/706/707/727/635/735/645/835 …)은 그대로 남는다 — S_06/S_07이 전투 승리 시
   * 706/707을 세팅하고 R_07/R_08이 그 값을 트리거 조건으로 읽는 흐름(Track A 2번)이 FLAG_CLEAR_ALL
   * 뒤에도 살아남아야 하는 이유이기도 하다. `flags` 배열은 2048개를 다 쓰지 않고 실제로 쓰이는 번호
   * (최대 835)까지만 늘어나 있을 뿐, 256개로 범위를 한정하는 것 자체는 재구현의 편의가 아니라 원작과
   * 같은 동작이다.
   */
  clearEventFlags(): void {
    for (let i = 0; i < NUM_FLAGS; i++) this.flags[i] = false;
  }

  logUnimplemented(op: number, at: number): void {
    const key = op;
    const prev = this.unimplemented.get(key);
    if (prev) prev.count += 1;
    else this.unimplemented.set(key, { op, at, count: 1 });
  }
}
