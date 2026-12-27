// 세이브 가능 시점 추적. ekd5-scene-notes.md 9.0 "메뉴·툴바" 표: 원작은 게임 모드 ≠ 0(자유 행동)일 때만
// 파일 메뉴(불러오기·저장·게임 종료)가 활성화된다 — 연출 중(모드 0)에는 메뉴 전체가 비활성.
// 이 재구현은 그 조건(자유 행동 대기 중, onFreeRoam이 non-null을 준 동안)에 더해, 재구현 편의로
// "시나리오 파일 경계"(새 R/S 파일이 막 시작돼 아직 첫 명령을 실행하지 않은 순간)도 안전 지점으로 허용한다 —
// 이 지점은 아직 어떤 연출/대화/전투도 시작되지 않았으므로 세이브해도 되돌릴 상태가 없다.
// gameLoop.ts/executor.ts는 건드리지 않고 GameLoopHooks를 감싸는 방식으로만 구현한다(배틀 쪽과 충돌 피함).
import type { BattleSession } from '../battle/session.js';
import type { GameLoopHooks } from './gameLoop.js';

export interface SaveAvailability {
  /** 지금 세이브해도 안전한지. */
  readonly safe: boolean;
  /** 안전하지 않다면 사람이 읽을 이유. */
  readonly reason: string;
  /** 가장 최근 onScenario가 알려준 파일명(세이브 슬롯 라벨용). */
  readonly currentFileLabel: string;
  /** 가장 최근 onScenario의 시나리오 번호. */
  readonly scenarioN: number;
  /** 전투 루프가 도는 중이면 그 세션(세이브에 전투 상태를 담는다). */
  readonly battle: BattleSession | null;
  /** 마을 자유 행동 입력을 기다리는 중이면 그 섹션 번호(세이브에 마을 상태를 담는다). */
  readonly freeRoamSection: number | null;
  /** 승리 뒤 저장 묻기가 떠 있으면 그 전투 이름. */
  readonly savePoint: { battleTitle: string } | null;
}

export interface SaveAvailabilityTracker extends SaveAvailability {
  /** 원래 훅들을 감싼 새 훅 객체 — gameLoop/panel.hooks 대신 이것을 runGameLoop에 넘긴다. */
  readonly hooks: GameLoopHooks;
  onChange(cb: (state: SaveAvailability) => void): void;
}

/**
 * 넘겨준 GameLoopHooks를 가로채 세이브 가능 여부를 계산하면서, 원래 훅 호출(디버거 패널 갱신 등)은
 * 그대로 전달한다. 반환된 `.hooks`를 runGameLoop에 넘겨야 추적이 동작한다.
 */
export function createSaveAvailabilityTracker(inner: GameLoopHooks): SaveAvailabilityTracker {
  // 게임이 돌기 전(켠 직후·시작 메뉴)에는 저장할 진행 상태가 없다 — 원작도 이때는 파일 메뉴가 꺼져 있다(게임 모드 0).
  let safe = false;
  let reason = '게임 시작 전';
  let currentFileLabel = '-';
  let listener: ((state: SaveAvailability) => void) | null = null;
  let scenarioN = 0;
  let battle: BattleSession | null = null;
  let savePoint: { battleTitle: string } | null = null;
  let section = 0;
  let freeRoamSection: number | null = null;

  function snapshot(): SaveAvailability {
    return { safe, reason, currentFileLabel, scenarioN, battle, freeRoamSection, savePoint };
  }

  function set(nextSafe: boolean, nextReason: string): void {
    safe = nextSafe;
    reason = nextReason;
    listener?.(snapshot());
  }

  const hooks: GameLoopHooks = {
    ...inner,
    onScenario(n, fileName) {
      currentFileLabel = fileName;
      scenarioN = n;
      battle = null;
      savePoint = null;
      freeRoamSection = null;
      // 파일이 막 시작됐다 — 아직 명령을 하나도 안 돌렸으니 안전.
      set(true, '시나리오 경계');
      inner.onScenario?.(n, fileName);
    },
    onStartMenu() {
      battle = null;
      savePoint = null;
      freeRoamSection = null;
      set(false, '게임 시작 전');
      inner.onStartMenu?.();
    },
    onInstr(instr) {
      // 명령이 실제로 실행되기 시작하면 더 이상 "파일 경계"도 "자유 행동 입력 대기"도 아니다.
      // [버그 g5-26] 출진 확정 트리거(말 걸기로 합류 → SORTIE_DLG → ... → PLAY_BGM 정지 → RETURN_TO_GAME,
      // executor.ts runFreeRoamSection/selectAndRun)는 onFreeRoam(null)이 그 트리거가 완전히 끝나야만(=
      // RETURN_TO_GAME으로 섹션을 넘겨야만) 온다 — 트리거 본문이 도는 "동안"에는 onInstr만 불린다. 예전에는
      // 이 핸들러가 reason === '시나리오 경계'일 때만 안전을 내렸기 때문에, reason이 '마을 자유 행동 대기 중'인
      // 채로 출진 확정 트리거가 실행되는 몇 틱(SET_GAME_MODE → FADE_OUT → BGM 정지 → RETURN_TO_GAME) 동안은
      // 계속 "저장해도 됨"으로 남아 있었다. 그 사이(예: 출진 버튼을 누른 직후, 화면이 꺼지는 순간) 저장하면
      // scenarioN이 아직 다음 S 파일로 넘어가기 전 값(직전 R 파일)으로 찍히고, 불러오면 그 R 파일 맨 처음
      // (장 타이틀 CHAPTER_SCREEN)부터 다시 시작한다 — "사수관 전투에서 저장했는데 '패왕 탄생'부터 다시
      // 시작"이 이것이다. 말 걸기 트리거도 도는 동안만 막는다 — 대화 하나가 끝나면
      // executor 가 onFreeRoam(info)를 다시 불러 되돌린다(원작도 게임 모드 ≠ 0 이면 저장 메뉴가 켜져 있다, `0x477bac`).
      if (safe && (reason === '시나리오 경계' || reason === '마을 자유 행동 대기 중')) {
        freeRoamSection = null;
        set(false, '장면 진행 중');
      }
      inner.onInstr?.(instr);
    },
    onFreeRoam(info) {
      freeRoamSection = info ? section : null;
      if (info) set(true, '마을 자유 행동 대기 중');
      else set(false, '장면 진행 중');
      inner.onFreeRoam?.(info);
    },
    onBattle(session, controls) {
      // 원작은 전투 중에도 그 자리를 저장한다. 세션은 vm/battleSnapshot.ts 가 담고, 실제로 저장할 수 있는 순간(아군 조작
      // 대기)은 saveContext.ts 가 화면 상태까지 보고 가린다.
      battle = session;
      if (session) set(true, '전투 중');
      else set(false, '장면 진행 중');
      inner.onBattle?.(session, controls);
    },
    onSavePoint(info) {
      savePoint = info;
      if (info) set(true, '전투 종료');
      else set(false, '장면 진행 중');
      inner.onSavePoint?.(info);
    },
    onBattleEnd(outcome) {
      inner.onBattleEnd?.(outcome);
    },
    onHalt(reason2) {
      set(true, `정지됨(${reason2})`);
      inner.onHalt?.(reason2);
    },
    onError(err) {
      inner.onError?.(err);
    },
    onFile(name) {
      inner.onFile?.(name);
    },
    onSection(index, total) {
      section = index;
      inner.onSection?.(index, total);
    },
    onTrigger(label) {
      inner.onTrigger?.(label);
    },
  };

  return {
    get safe() {
      return safe;
    },
    get reason() {
      return reason;
    },
    get currentFileLabel() {
      return currentFileLabel;
    },
    get scenarioN() {
      return scenarioN;
    },
    get battle() {
      return battle;
    },
    get freeRoamSection() {
      return freeRoamSection;
    },
    get savePoint() {
      return savePoint;
    },
    hooks,
    onChange(cb) {
      listener = cb;
    },
  };
}
