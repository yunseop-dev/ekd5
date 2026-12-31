// 전투 진입 타이틀(돌 문양 + 「OO 전투」)과 장 화면(「제1장」 → 부제)의 순수 계획. 그리기는 pixiRenderer.
//
// 전투 타이틀(`0x44f481` 전투 준비): 커서를 표 14(모래시계)로 바꾸고(`0x44f4c0`) LOGO.E5[4](640×400 돌 문양)를 (0, 56)에
// 그린 뒤(`0x44f629`~`0x44f660`) 전투 이름(`0x451930`, IMSG 250+k 를 `0x44bfc3` 이 복사해 둔 것)을 높이 64(폭 32) 굴림체로
// 회색 그림자(0x18 → 0x15) 뒤 흰 글자로 가운데에 찍는다(사각형 위쪽 = 클라이언트 위 + 56). 밝아짐(`0x4209b5`) → 유닛 그림 읽기 →
// 30틱(`0x44f892`) → 어두워짐(`0x420b72`) → 맵 준비. 전체 시간은 읽기 시간에 따라 다르다: 영상 160~161.5 s 약 1.5초, 1680~1683.75 s
// 약 3.75초(B12). 그동안 BGM 은 꺼지고 SE04 가 되풀이된다(`0x44f4e3`, 맵이 준비되면 `0x44fa57` 이 멈춤).
// 그동안 위 띠는 덮지 않는다 — 전투 툴바 12개(전부 회색)와 빈 라벨 칸이 보인다(B12, 영상 1681 s).
//
// 장 화면(CHAPTER_SCREEN 0x67 → `0x415f3c` → `0x40bd20`): 검은 화면에 장 이름(표 `0x495220`: 서장/제1장/제2장/제3장/종장)을
// 같은 64px 글자로 → 밝아짐 → 최대 2초(`0x42ec06(0x14)`, 처음부터 클릭으로 넘긴다) → 어두워짐 → 부제 → 밝아짐 → 최대 4초 → 어두워짐.
// 영상 1133~1136 s 두 장면.

import { TICK_MS } from './dialogLayout.js';
import type { OverlayStep } from './turnBanner.js';

/** 전투 준비 화면이 보이는 전체 시간(페이드 포함) [추정: 영상 1680~1683.75 s 약 3.75 s]. */
export const BATTLE_TITLE_MS = 3750;
/** 그 가운데 다 밝은 채 머무는 시간. 밝아짐 13틱·어두워짐 11틱을 뺀다. 원작의 최소는 30틱 + 읽기 시간이다. */
export const BATTLE_TITLE_HOLD_MS = BATTLE_TITLE_MS - (13 + 11) * TICK_MS;
/** 준비하는 동안 되풀이하는 소리. */
export const BATTLE_PREPARE_SE = 4;
/** 돌 문양 그림 LOGO.E5 엔트리 번호, 그리는 y. */
export const BATTLE_TITLE_LOGO = 4;
export const BATTLE_TITLE_Y = 0x38;

const TITLE_SIZE = 0x40;
const GREY: [number, number, number] = [0x18, 0x15, 0x12];

/** 전투 타이틀 글자(가운데, 사각형 위쪽 56). */
export function battleTitleText(title: string): OverlayStep {
  return { kind: 'text', item: { text: title, size: TITLE_SIZE, align: 'center', top: BATTLE_TITLE_Y, colors: GREY } };
}

/** 장 이름 표(`0x40bd26`~`0x40bd42`). 범위 밖은 「제N장」. */
export function chapterLabel(chapter: number): string {
  const table = ['서장', '제1장', '제2장', '제3장', '종장'];
  return table[chapter] ?? `제${chapter}장`;
}

/** 장 화면 두 장면(장 이름 → 부제). 부제가 비면 한 장면. clickMs = 최대 대기(누르면 바로 넘어간다). */
export function chapterScreenPlan(chapter: number, subtitle: string): { text: OverlayStep; clickMs: number }[] {
  const scene = (text: string, clickMs: number) => ({
    text: { kind: 'text', item: { text, size: TITLE_SIZE, align: 'center', top: BATTLE_TITLE_Y, colors: GREY } } as OverlayStep,
    clickMs,
  });
  const out = [scene(chapterLabel(chapter), 2000)];
  if (subtitle.trim().length > 0) out.push(scene(subtitle, 4000));
  return out;
}
