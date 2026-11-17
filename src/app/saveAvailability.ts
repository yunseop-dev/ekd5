// 세이브 가능 시점 추적. ekd5-scene-notes.md 9.0 "메뉴·툴바" 표: 원작은 게임 모드 ≠ 0(자유 행동)일 때만
// 파일 메뉴(불러오기·저장·게임 종료)가 활성화된다 — 연출 중(모드 0)에는 메뉴 전체가 비활성.
// 이 재구현은 그 조건(자유 행동 대기 중, onFreeRoam이 non-null을 준 동안)에 더해, 재구현 편의로
// "시나리오 파일 경계"(새 R/S 파일이 막 시작돼 아직 첫 명령을 실행하지 않은 순간)도 안전 지점으로 허용한다 —
// 이 지점은 아직 어떤 연출/대화/전투도 시작되지 않았으므로 세이브해도 되돌릴 상태가 없다.
// gameLoop.ts/executor.ts는 건드리지 않고 GameLoopHooks를 감싸는 방식으로만 구현한다(배틀 쪽과 충돌 피함).
import type { GameLoopHooks } from './gameLoop.js';

export interface SaveAvailability {
  /** 지금 세이브해도 안전한지. */
  readonly safe: boolean;
  /** 안전하지 않다면 사람이 읽을 이유. */
  readonly reason: string;
  /** 가장 최근 onScenario가 알려준 파일명(세이브 슬롯 라벨용). */
  readonly currentFileLabel: string;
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
  let safe = true;
  let reason = '시작 전';
  let currentFileLabel = '-';
  let listener: ((state: SaveAvailability) => void) | null = null;

  function snapshot(): SaveAvailability {
    return { safe, reason, currentFileLabel };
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
      // 파일이 막 시작됐다 — 아직 명령을 하나도 안 돌렸으니 안전.
      set(true, '시나리오 경계');
      inner.onScenario?.(n, fileName);
    },
    onInstr(instr) {
      // 명령이 실제로 실행되기 시작하면 더 이상 "파일 경계"가 아니다.
      if (safe && reason === '시나리오 경계') set(false, '장면 진행 중');
      inner.onInstr?.(instr);
    },
    onFreeRoam(info) {
      if (info) set(true, '마을 자유 행동 대기 중');
      else set(false, '장면 진행 중');
      inner.onFreeRoam?.(info);
    },
    onBattle(session, controls) {
      if (session) set(false, '전투 중');
      inner.onBattle?.(session, controls);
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
    hooks,
    onChange(cb) {
      listener = cb;
    },
  };
}
