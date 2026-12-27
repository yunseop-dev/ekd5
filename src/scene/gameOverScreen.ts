// 게임 오버 화면과 시작 메뉴(원작 흐름, EKD5.EXE).
//
// 바깥 루프 `0x42e544`: 시작 메뉴 `0x41e503` → 게임 진행 `0x42e7dd` → 결과 코드 & 0x60 이면 게임 오버 화면 `0x42e65c` →
// 「예」면 타이틀 그림 `0x42e352` 를 그리고 `0x42e551` 로 돌아가 시작 메뉴부터, 「아니오」면 루프를 빠져나가 프로그램이 끝난다.
// 처음 켤 때도 같은 순서다(`0x42e10b` LOGO.AVI → `0x42e110` 타이틀 그림 → `0x42e054` 바깥 루프).
//
// 게임 오버 화면 `0x42e65c` 순서 [확인]:
//   진행 번호(상태+7) = 0(`0x41b290(0)`) → 상태+5 = 0 → BGM 정지(`0x47683f`) → 효과음 정지 후 SE40(`0x4768a0(0x28, 1)`)
//   → 팔레트 페이드 아웃(`0x420b72` → `0x4207e1`, 10단계 × 1틱) → 화면 지움 → 팔레트 LOGO_P.E5[2](`0x420600(2, 2)`)
//   → LOGO.E5[7](640×400, 「GAME OVER」 칼 그림)을 (0, 40)에 → 페이드 인(`0x4209b5`, 10단계 × 1틱) → 50틱(2.5 s) 대기
//   → 「한번 더 플레이하시겠습니까?」(`0x496b48`, `0x431c4c(1, …)` = 대화상자 340 「三國志曹操傳」 예/아니오) → 페이드 아웃.
// 타이틀 그림 `0x42e352` [확인]: 팔레트 LOGO_P.E5[0] → LOGO.E5[0](「三國志 曹操傳」 640×400)을 (0, 40)에, 엔딩을 본 번호 i(0~2)마다
//   LOGO.E5[1+i](64×64)를 (188 + 100i, 340)에(`0x41c804(i)`) → 페이드 인.
// 시작 메뉴 `0x41e503` [확인]: BGM 내부 18(`0x476824(0x12)`, 스크립트 값 16) → 대화상자 193 「三國志曹操傳」(135×95 DLU, DS_CENTER,
//   닫기 단추 없음, 굴림체 9pt) 단추 4개(117×20 DLU, x 8, y 7/27/47/67). 단추 0x403 = 새 게임, 0x404 = 불러오기(`0x41c8c7` →
//   「데이터 불러오기」 337), 0x422 = 환경 설정(KANKYOU), 0x423 = 게임 종료(0xffff → 바깥 루프 탈출). 불러오기·환경 설정이 끝나면
//   (불러오지 않았으면) 다시 메뉴. 메뉴를 고르면 페이드 아웃(`0x42e593` `0x420b72`)하고 게임을 시작한다(게임 종료는 페이드 없이).
import type { Container } from 'pixi.js';
import { button, dx, dy, makeWindow, openGuard } from './town/winKit.js';

/** 1틱 = 50 ms. */
export const TICK_MS = 50;
/** 게임 오버 그림이 다 밝아진 뒤 질문까지 기다리는 시간(`0x4036a0(0x32)` + `0x42eaa0`, 50틱). */
export const GAME_OVER_WAIT_MS = 50 * TICK_MS;
/** 게임 오버 그림·팔레트(LOGO.E5[7], LOGO_P.E5[2]). */
export const GAME_OVER_PICTURE = { entry: 7, palette: 2 } as const;
/** 타이틀 그림·팔레트(LOGO.E5[0], LOGO_P.E5[0]). */
export const TITLE_PICTURE = { entry: 0, palette: 0 } as const;
/** 그림을 그리는 y(맵 자리 (0, 40) 640×400, `0x480345(0, 0x28, 0x280, 0x190, …)`). */
export const LOGO_PICTURE_Y = 40;
/** 게임 오버 효과음(SE40.WAV). */
export const GAME_OVER_SE = 40;
/** 시작 메뉴 BGM(내부 18 = 스크립트 값 16 — 전투 BGM 표와 같은 2 차이, battle-notes-map 일기토 「내부 10 = 스크립트 값 8」). */
export const START_MENU_BGM = 16;
export const GAME_OVER_TEXT = '한번 더 플레이하시겠습니까?';
export const APP_TITLE = '三國志曹操傳';

/** 대화상자 193 단추 글(위에서부터). */
export const START_MENU_ITEMS = ['새로운 게임을 시작한다', '저장 데이터를 불러온다', '환경 설정', '게임 종료'] as const;
export const StartMenuItem = { NewGame: 0, Load: 1, Settings: 2, Quit: 3 } as const;
export type StartMenuItem = (typeof StartMenuItem)[keyof typeof StartMenuItem];

export interface StartMenuWindow {
  answer: Promise<StartMenuItem>;
  /** 단추를 누른 것처럼(헤드리스 확인용 — 연 직후 누름 막기를 거치지 않는다). */
  choose(i: StartMenuItem): void;
}

/** 시작 메뉴 대화상자(RT_DIALOG 193). 닫기(×) 단추가 없어 단추 넷 중 하나를 눌러야 닫힌다. */
export function openStartMenuWindow(stage: Container): StartMenuWindow {
  const win = makeWindow(stage, APP_TITLE, 135, 95, 640, 480, { veilAlpha: 0, enter: () => choose(StartMenuItem.NewGame) }); // Esc 는 받는 단추가 없다(`0x41e71e`)
  let resolve!: (i: StartMenuItem) => void;
  const answer = new Promise<StartMenuItem>((r) => (resolve = r));
  const choose = (i: StartMenuItem): void => {
    if (win.root.destroyed) return;
    win.destroy();
    resolve(i);
  };
  const accepts = openGuard();
  const buttons = START_MENU_ITEMS.map((text, i) =>
    button(win.body, dx(8), dy(7 + 20 * i), dx(117), dy(20), text, () => choose(i as StartMenuItem), accepts),
  );
  win.setFocus(() => buttons.map((b, i) => b.focus(String(i), 1)));
  return { answer, choose };
}
