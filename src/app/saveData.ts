// 세이브/로드 데이터 모델. ekd5-web 재구현 전용 포맷(원본 SV*.E5S 포맷과는 다르다 — 원본 포맷은
// importOriginalSave.ts가 다룬다). vm/state.ts의 GameState를 JSON으로 직렬화/역직렬화한다.
//
// 버전·호환성 정책: battle-wire 등 다른 브랜치가 GameState에 필드를 더 추가할 수 있으므로, 여기서는
// "알려진 필드 목록"을 고정하지 않고 GameState 인스턴스의 own enumerable 필드를 훑어 자동으로
// 직렬화한다(TRANSIENT_FIELDS에 든 것만 제외). 이러면:
//   - 나중에 GameState에 순수 필드(숫자/문자열/불리언/배열/Set/Map)가 추가돼도 이 파일을 고치지 않아도
//     자동으로 세이브에 포함된다.
//   - 옛 세이브(새 필드가 없음)를 새 코드로 불러오면 그 필드는 생성자 기본값 그대로 남는다(try 없이도 안전 —
//     아래 deserializeGameState가 데이터에 없는 키는 아예 건드리지 않는다).
//   - 새 세이브(이 코드가 모르는 필드가 있음, 예: 다운그레이드)를 옛 코드로 불러오면 `key in state`가
//     거짓인 키는 조용히 무시한다.
import type { SavedSettings } from '../scene/hud/gameSettings.js';
import type { BattleSnapshot } from '../vm/battleSnapshot.js';
import type { GameState } from '../vm/state.js';
import type { TownSnapshot } from '../vm/townSnapshot.js';

/** GameState 직렬화에서 빼는 필드: 전투 중에만 의미 있거나(배틀 세션·배치 빌더), 데이터 파일에서 다시 읽어오는 마스터
 * 데이터(DATA.E5 유래), 혹은 현재 트리거/섹션에 종속된 일시 상태. 전투 중 세이브의 턴·유닛 상태는 GameState 가 아니라
 * SaveSlot.battle(vm/battleSnapshot.ts)에 따로 담는다. */
const TRANSIENT_FIELDS = new Set<string>([
  'record', // 슬롯과 따로 두는 공용 기록(vm/systemRecord.ts)
  'tutorialText', // EKD5.EXE 에서 읽는 대사 — 세이브에 글을 넣지 않는다
  'battle',
  'battleResume',
  'townResume',
  'battleDeploy',
  'battleOutcome',
  'battleOverPending',
  'classes',
  'moveTable',
  'battleGrids',
  'persons',
  'personsByName',
  'items',
  'shops',
  'tactics',
  'unimplemented',
  'talkFlag',
  'talkTargetId',
  'sortieRequested',
  'townPanelVisible',
  'sortieMaxCount',
  'sortieForced',
  'sortieExcluded',
  'forceScenarioN',
  'nextScenarioSet',
]);

export const SAVE_FORMAT_VERSION = 1;

/** state.ts PersonEquip과 같은 모양(의존 역전을 피하려고 여기서 다시 선언 — 구조적 타입이라 호환됨). */
export interface SerializedPersonEquip {
  weaponId: number;
  weaponLevel: number;
  armorId: number;
  armorLevel: number;
  accessoryId: number;
}

/** GameState를 JSON.stringify 가능한 평범한 객체로 바꾼 것. 알려지지 않은 미래 필드도 들어올 수 있어
 * 인덱스 시그니처를 열어 둔다(forward-compat). */
export interface SerializedGameState {
  flags: boolean[];
  choiceResult: number;
  kanyuudo: number;
  gold: number;
  state6: number;
  scenarioN: number;
  gameMode: number;
  faceFlags: number;
  ageStage: number;
  partyMembers: number[];
  sortieListBuilt: boolean;
  gameEnded: boolean;
  endingNumber: number | null;
  sortieList: number[];
  personEquip: [number, SerializedPersonEquip][];
  itemBag: [number, number][];
  [key: string]: unknown;
}

/** 세이브 슬롯 하나(메타데이터 + GameState 스냅샷). */
export interface SaveSlot {
  version: number;
  savedAt: string; // new Date().toISOString()
  scenarioN: number;
  /** 파일명 라벨(예: "R_12.EEX"). 이어하기 목록 표시용. */
  fileLabel: string;
  /** ageStage 기반 장 라벨(예: "제4장"). CHAPTER_SCREEN이 안 와서 0인 채면 "-". */
  chapterLabel: string;
  gold: number;
  kanyuudo: number;
  gameState: SerializedGameState;
  /** 「데이터 보존」 창의 설명 줄(app/saveTitle.ts). 옛 세이브·원작 가져오기에는 없다(파일명으로 대신). */
  title?: string;
  /** 조조 레벨(창의 「Lv.」 칸). */
  level?: number;
  /** 환경설정(창 무늬 빼고, `0x40d3d8`). 옛 세이브에는 없다 → 기본값. */
  settings?: SavedSettings;
  /** 전투 중 저장이면 그 전투 상태. */
  battle?: BattleSnapshot;
  /** 마을 자유 행동 중 저장이면 그 자리. 이 필드가 없는 옛 마을 저장은 R 파일 처음부터 다시 돈다. */
  town?: TownSnapshot;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 시나리오 번호 n → 원작 파일명(gameLoop.ts와 같은 홀짝 규칙). */
export function scenarioFileLabel(n: number): string {
  return n % 2 === 0 ? `R_${pad2(n / 2)}.EEX` : `S_${pad2((n - 1) / 2)}.EEX`;
}

function chapterLabel(ageStage: number): string {
  return ageStage > 0 ? `제${ageStage + 1}장` : '-';
}

/** GameState → JSON 직렬화 가능 객체. 생략한 필드는 TRANSIENT_FIELDS 주석 참고. */
export function serializeGameState(state: GameState): SerializedGameState {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(state)) {
    if (TRANSIENT_FIELDS.has(key)) continue;
    const v = (state as unknown as Record<string, unknown>)[key];
    if (typeof v === 'function') continue;
    if (v instanceof Set) out[key] = Array.from(v);
    else if (v instanceof Map) out[key] = Array.from(v.entries());
    else if (Array.isArray(v)) out[key] = v.slice(); // 원본 배열(예: flags)과 참조를 공유하지 않게 복사
    else out[key] = v;
  }
  return out as SerializedGameState;
}

/** JSON 객체 → 기존 GameState 인스턴스에 되먹임(새 인스턴스를 만들지 않는다 — 생성자 기본값이 그대로
 * "데이터에 없는 필드"의 기본값이 된다). 알 수 없는 키(`key in state`가 거짓)는 조용히 무시한다. */
export function deserializeGameState(data: Record<string, unknown>, state: GameState): void {
  for (const [key, value] of Object.entries(data)) {
    if (TRANSIENT_FIELDS.has(key)) continue;
    if (value === undefined) continue;
    if (!(key in state)) continue; // 이 코드가 모르는 필드(예: 세이브가 더 새 버전) — 무시
    const cur = (state as unknown as Record<string, unknown>)[key];
    if (cur instanceof Set) {
      cur.clear();
      if (Array.isArray(value)) for (const v of value) cur.add(v);
    } else if (cur instanceof Map) {
      cur.clear();
      if (Array.isArray(value)) for (const entry of value as [unknown, unknown][]) {
        // 창고 개수 0 항목은 버린다 — 옛 버전 전투 useBagItem 이 다 쓴 소모품을 [id, 0] 으로 남긴 세이브가 있다.
        if (key === 'itemBag' && typeof entry[1] === 'number' && entry[1] <= 0) continue;
        // 창고 장비 사본: 옛 세이브는 레벨 숫자 목록이었다 → {level, exp: 0}(state.ts itemLevels).
        if (key === 'itemLevels' && Array.isArray(entry[1])) {
          cur.set(entry[0], (entry[1] as unknown[]).map((c) => (typeof c === 'number' ? { level: c, exp: 0 } : c)));
          continue;
        }
        cur.set(entry[0], entry[1]);
      }
    } else if (key === 'flags' && Array.isArray(value)) {
      const arr = state.flags;
      const len = Math.max(arr.length, value.length);
      for (let i = 0; i < len; i++) arr[i] = value[i] === true;
    } else {
      (state as unknown as Record<string, unknown>)[key] = value;
    }
  }
  state.refreshAptitudes();
}

/** 지금 state로부터 세이브 슬롯 레코드를 만든다. */
export function createSaveSlot(state: GameState, extra: Pick<SaveSlot, 'title' | 'level' | 'battle' | 'town' | 'settings'> = {}): SaveSlot {
  return {
    version: SAVE_FORMAT_VERSION,
    savedAt: new Date().toISOString(),
    scenarioN: state.scenarioN,
    fileLabel: scenarioFileLabel(extra.battle?.fileScenarioN ?? extra.town?.fileScenarioN ?? state.scenarioN),
    chapterLabel: chapterLabel(state.ageStage),
    gold: state.gold,
    kanyuudo: state.kanyuudo,
    gameState: serializeGameState(state),
    ...extra,
  };
}
