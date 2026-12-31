// 환경설정(RT_DIALOG "KANKYOU") 값. 원작처럼 시작 메뉴를 열 때마다 기본값이 되고(`0x41e503` → `0x40cfef`), 세이브에 들어가 불러오면
// 같이 돌아온다(`0x40d3d8`). 창 무늬(dialogType)만 세이브 밖 공용이다(시스템 기록 0x6b, `0x40b367`). 시작 메뉴를 거치지 않는 길(데이터 선택
// 화면의 이어하기·개발용 이동)을 위해 나머지 값도 localStorage 에 둔다(실패해도 메모리 값으로 동작).
// 자동 최대화는 웹에 대응하는 동작이 없어 값만 저장한다.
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
  /** 0~3 = 타이프 1~4(LOGO.E5[8~11] 무늬), 4 = 무늬 없음 */
  dialogType: DialogType;
}

export type DialogType = 0 | 1 | 2 | 3 | 4;
/** 콤보 줄(대화상자 KANKYOU 1488). */
export const DIALOG_TYPE_NAMES = ['타이프 1', '타이프 2', '타이프 3', '타이프 4', '무늬 없음'] as const;

/** 원작 초기값(`0x40cfef`): 체크 상자 다섯 개 모두 켬(0xf800), 대기·이동 속도 보통(1). [영상 2385 s 는 자동 최대화만 꺼져 있다 — 방송자가 끈 값으로 본다] */
export const DEFAULT_SETTINGS: GameSettings = {
  bgm: true,
  se: true,
  autoMaximize: true,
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
  if (!DIALOG_TYPE_NAMES[current.dialogType]) current.dialogType = 0;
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

/** 세이브에 들어가는 설정(창 무늬 빼고 전부). */
export type SavedSettings = Omit<GameSettings, 'dialogType'>;

export function savedSettings(): SavedSettings {
  const { dialogType: _shared, ...rest } = current;
  return rest;
}

/** 불러온 세이브의 설정을 건다. 설정이 없는 옛 세이브는 기본값이다. */
export function applySavedSettings(saved: Partial<SavedSettings> | undefined): void {
  saveSettings({ ...DEFAULT_SETTINGS, ...saved, dialogType: current.dialogType });
}

/** 시작 메뉴를 열 때(`0x40cfef`): 창 무늬만 남기고 기본값으로. */
export function resetSettings(): void {
  applySavedSettings(undefined);
}
