// 환경설정(RT_DIALOG "KANKYOU") 값. 브라우저 localStorage 에 한 사람 몫으로 둔다(실패해도 메모리 값으로 동작).
// 실제로 효과가 있는 것: BGM·효과음 끄기, 전투 때 「전장 지도」 자동 표시, 장수 이동 속도(전투 걷기). 나머지(자동 최대화·대화창 유지·메시지 대기·
// 대화 상자 모양)는 값만 저장한다 — 쓰는 곳이 다른 브랜치(vid-dialog) 몫이거나 아직 없다.
const KEY = 'ekd5-game-settings';

export interface GameSettings {
  bgm: boolean;
  se: boolean;
  autoMaximize: boolean;
  autoMinimap: boolean;
  keepDialog: boolean;
  /** 0 길다 · 1 보통 · 2 짧다 */
  messageWait: 0 | 1 | 2;
  /** 0 빠름 · 1 보통 · 2 느림 */
  moveSpeed: 0 | 1 | 2;
  /** 0 = 타이프 1, 1 = 타이프 2 */
  dialogType: 0 | 1;
}

/** 영상 2385s 의 체크 상태를 기본값으로(BGM·효과음·전장도·대화창 유지 켬, 자동 최대화 끔, 보통/보통, 타이프 1). */
export const DEFAULT_SETTINGS: GameSettings = {
  bgm: true,
  se: true,
  autoMaximize: false,
  autoMinimap: true,
  keepDialog: true,
  messageWait: 1,
  moveSpeed: 1,
  dialogType: 0,
};

let current: GameSettings = { ...DEFAULT_SETTINGS };
try {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  if (raw) current = { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<GameSettings>) };
} catch {
  current = { ...DEFAULT_SETTINGS };
}

export function getSettings(): GameSettings {
  return current;
}

export function saveSettings(next: GameSettings): void {
  current = { ...next };
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    // 저장 실패는 무시(세션 동안은 메모리 값)
  }
}
