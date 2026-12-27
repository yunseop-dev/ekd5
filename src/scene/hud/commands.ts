// 원작 창 틀(메뉴바 「파일/기능/정보」·툴바)의 명령 표와 켜짐 규칙. Pixi·DOM 의존 없는 순수 모듈(테스트 가능).
// 근거:
// - 메뉴: EKD5.EXE RT_MENU "APPMENU"(언어 1042) [확인: 리소스 덤프] — 파일(불러오기 102·저장 101·게임 종료 104),
//   기능(환경 설정 107·미실행 부대 검색 110·턴 종료 109), 정보(장수 일람 105·소유 아이템 일람 40147·지형 정보 일람 40150·
//   보물 도감 40151·승리 조건 106·전장 지도 108·버전 정보 40073).
// - 툴바: TBBUTTON 표(파일 오프셋 0x96c88, 20바이트 × n) [확인: 바이트 덤프]. 마을·드라마 = 8개(그림 0~7) + 구분자 1,
//   전투 = 같은 8개 + 구분자 + 턴 종료(그림 8)·승리 조건(9)·전장 지도(10)·미실행 부대 검색(11). 그림 = 비트맵 106(288×28,
//   24×28 × 12, 마을) / 302(288×24, 24×24 × 12, 전투 — 영상에서 전투 툴바 버튼이 마을보다 낮다).
// - 켜짐: scene-notes 9.0 「게임 모드 ≠ 0 일 때만 메뉴·툴바 활성, 전투 전용 4개는 전투에서만」(`0x477bac`/`0x477d07`).
//   영상(전 구간)에서 「게임 종료」(성 그림)만은 연출 중에도 색이 들어가 있다 [확인: 영상 73s·267s·711s].

export const Cmd = {
  Load: 102,
  Save: 101,
  Quit: 104,
  Settings: 107,
  FindIdle: 110,
  TurnEnd: 109,
  Generals: 105,
  Items: 40147,
  Terrain: 40150,
  Treasure: 40151,
  Victory: 106,
  Minimap: 108,
  Version: 40073,
} as const;
export type CmdId = (typeof Cmd)[keyof typeof Cmd];

export interface MenuItemDef {
  cmd: CmdId | null; // null = 구분선
  label: string;
}
export interface MenuDef {
  title: string;
  items: MenuItemDef[];
}

/** APPMENU 그대로(순서·글자). */
export const APP_MENU: readonly MenuDef[] = [
  {
    title: '파일',
    items: [
      { cmd: Cmd.Load, label: '불러오기' },
      { cmd: Cmd.Save, label: '저장' },
      { cmd: null, label: '' },
      { cmd: Cmd.Quit, label: '게임 종료' },
    ],
  },
  {
    title: '기능',
    items: [
      { cmd: Cmd.Settings, label: '환경 설정' },
      { cmd: Cmd.FindIdle, label: '미실행 부대 검색' },
      { cmd: Cmd.TurnEnd, label: '턴 종료' },
    ],
  },
  {
    title: '정보',
    items: [
      { cmd: Cmd.Generals, label: '장수 일람' },
      { cmd: Cmd.Items, label: '소유 아이템 일람' },
      { cmd: Cmd.Terrain, label: '지형 정보 일람' },
      { cmd: Cmd.Treasure, label: '보물 도감' },
      { cmd: Cmd.Victory, label: '승리 조건' },
      { cmd: Cmd.Minimap, label: '전장 지도' },
      { cmd: null, label: '' },
      { cmd: Cmd.Version, label: '버전 정보' },
    ],
  },
];

export interface ToolbarSlot {
  /** null = 구분자(TBSTYLE_SEP, 폭 8px). */
  cmd: CmdId | null;
  /** 비트맵 안 그림 번호(24px 간격). */
  image: number;
  tip: string;
}

// 말풍선 글자는 메뉴 글자와 조금 다르다(소지 아이템 일람·보물도감·승리조건) [확인: 문자열].
const COMMON: ToolbarSlot[] = [
  { cmd: Cmd.Quit, image: 0, tip: '게임 종료' },
  { cmd: Cmd.Save, image: 1, tip: '저장' },
  { cmd: Cmd.Load, image: 2, tip: '불러오기' },
  { cmd: Cmd.Settings, image: 3, tip: '환경 설정' },
  { cmd: null, image: 0, tip: '' },
  { cmd: Cmd.Generals, image: 4, tip: '장수 일람' },
  { cmd: Cmd.Items, image: 5, tip: '소지 아이템 일람' },
  { cmd: Cmd.Terrain, image: 6, tip: '지형 정보 일람' },
  { cmd: Cmd.Treasure, image: 7, tip: '보물도감' },
  { cmd: null, image: 0, tip: '' },
];
const BATTLE_EXTRA: ToolbarSlot[] = [
  { cmd: Cmd.TurnEnd, image: 8, tip: '턴 종료' },
  { cmd: Cmd.Victory, image: 9, tip: '승리조건' },
  { cmd: Cmd.Minimap, image: 10, tip: '전장 지도' },
  { cmd: Cmd.FindIdle, image: 11, tip: '미실행 부대 검색' },
  { cmd: null, image: 0, tip: '' },
];

/** 마을·드라마 8개 / 전투 12개(구분자 포함 슬롯 배열). */
export function toolbarSlots(battle: boolean): ToolbarSlot[] {
  return battle ? [...COMMON, ...BATTLE_EXTRA] : [...COMMON];
}

/** 버튼 크기(px). 마을 = 비트맵 106(24×28) + 테두리, 전투 = 302(24×24) + 테두리 [근사: 영상 실측 30×33 / 30×29]. */
export const TOOLBAR_BUTTON_W = 30;
export function toolbarButtonH(battle: boolean): number {
  return battle ? 29 : 33;
}
export const TOOLBAR_SEP_W = 8;
export const TOOLBAR_X = 2;
export function toolbarY(battle: boolean): number {
  return battle ? 4 : 4;
}

export interface ToolbarRect {
  cmd: CmdId;
  image: number;
  x: number;
  y: number;
  w: number;
  h: number;
  tip: string;
}

/** 버튼 사각형(화면 좌표). 구분자는 폭만 차지한다. */
export function toolbarLayout(battle: boolean): ToolbarRect[] {
  const out: ToolbarRect[] = [];
  let x = TOOLBAR_X;
  const y = toolbarY(battle);
  const h = toolbarButtonH(battle);
  for (const s of toolbarSlots(battle)) {
    if (s.cmd === null) {
      x += TOOLBAR_SEP_W;
      continue;
    }
    out.push({ cmd: s.cmd, image: s.image, x, y, w: TOOLBAR_BUTTON_W, h, tip: s.tip });
    x += TOOLBAR_BUTTON_W + 1;
  }
  return out;
}

/** 지금 화면 상태. 렌더러가 매번 만들어 넘긴다. */
export interface UiModeInput {
  /** 전투 화면이 보이는 중. */
  battle: boolean;
  /** 아군 차례에서 부대를 고르기 전. 부대를 누른 때부터 행동이 끝날 때까지는 꺼진다(`0x450424` `0x44bf57(0)` → `0x43fef3` → `0x44bf57(1)`). */
  playerInput: boolean;
  /** 마을 자유 행동 입력 대기(버튼판이 떠 있고 모달이 없음). */
  freeRoam: boolean;
  /** 대사창·마을 대화상자·장수 정보 같은 모달이 떠 있다. */
  modal: boolean;
}

const BATTLE_ONLY = new Set<CmdId>([Cmd.FindIdle, Cmd.TurnEnd, Cmd.Victory, Cmd.Minimap]);

/** 명령 켜짐 규칙(메뉴·툴바 공통). */
export function commandEnabled(cmd: CmdId, m: UiModeInput): boolean {
  if (cmd === Cmd.Quit || cmd === Cmd.Version) return true;
  if (m.modal) return false;
  const interactive = m.battle ? m.playerInput : m.freeRoam;
  if (!interactive) return false;
  if (BATTLE_ONLY.has(cmd)) return m.battle;
  return true;
}

/** 메뉴바 제목(파일/기능/정보)은 명령 하나라도 켜져 있으면 검은 글씨, 아니면 회색이고 눌러도 열리지 않는다(`0x477bac` 가 맨 위 메뉴 셋을 끈다, 영상 267s). */
export function menuTitleEnabled(menu: MenuDef, m: UiModeInput): boolean {
  return menu.items.some((it) => it.cmd !== null && it.cmd !== Cmd.Quit && it.cmd !== Cmd.Version && commandEnabled(it.cmd, m));
}

/** 「턴 수%3d/%2d」(`0x47850d`, 포맷 `0x499488`) — C printf 폭 그대로(공백 채움). */
export function turnLabelText(turn: number, limit: number): string {
  return `턴 수${String(turn).padStart(3, ' ')}/${String(limit).padStart(2, ' ')}`;
}

/** 턴 라벨 빨간 칸의 폭(px). 원작 `0x47850d` 가 `MulDiv(turn, 128, limit)`(KERNEL32, `[0x48f0e4]`, 반올림)로 폭을
 * 구해 라벨 면(폭 128)을 파랑(브러시 `0x1b1c0`)으로 채운 뒤 왼쪽부터 그 폭만큼 빨강(`0x1b250`)으로 덧칠한다 —
 * 턴이 갈수록 빨강이 늘어난다(동탁 추격전 영상 545 s 1/20 ≈ 6px, 1855 s 13/20 ≈ 83px [확인: 프레임 실측]).
 * 제한 턴이 없으면(0 이하 — 원작 데이터 S_00~57 은 전부 20~40 이라 실제로는 없다) MulDiv 가 -1 을 돌려주니 0 으로
 * 본다. 라벨 안쪽 칸(테두리 1px 안, 126px)을 넘지 않게 자른다. */
export const TURN_BAR_FULL = 128;
export const TURN_BAR_INNER = 126;
export function turnBarWidth(turn: number, limit: number): number {
  if (!(limit > 0) || !(turn > 0)) return 0;
  const w = Math.round((turn * TURN_BAR_FULL) / limit);
  return Math.max(0, Math.min(TURN_BAR_INNER, w));
}

/** 간웅도 게이지(빨강|파랑, 폭 200px = 간웅도 0~100 × 2). 빨강 = 간웅도, 왼쪽부터 [확인: 영상 73s 50% → 1227s 60%,
 * R_00 선택지 1 이 VAR_OP(2) +10]. */
export const GAUGE_W = 200;
export function gaugeSplit(kanyuudo: number): { red: number; blue: number } {
  const v = Math.max(0, Math.min(100, Math.round(kanyuudo)));
  const red = v * 2;
  return { red, blue: GAUGE_W - red };
}
