// 전투 진입 타이틀(돌 문양 + 「OO 전투」)과 장 화면(「제1장」 → 부제)의 순수 계획. 그리기는 pixiRenderer.
//
// 전투 타이틀(`0x44f481` 전투 준비): 커서를 표 14(모래시계)로 바꾸고(`0x44f4c0`) LOGO.E5[4](640×400 돌 문양)를 (0, 56)에
// 그린 뒤(`0x44f629`~`0x44f660`) 전투 이름(`0x451930`, IMSG 250+k 를 `0x44bfc3` 이 복사해 둔 것)을 높이 64(폭 32) 굴림체로
// 회색 그림자(0x18 → 0x15) 뒤 흰 글자로 가운데에 찍는다(사각형 위쪽 = 클라이언트 위 + 56). 대기 없이 맵 읽기를 이어가고,
// 맵이 그려지면 사라진다 — `0x44f481`~`0x44f960` 호출 목록에 타이머·Sleep 대기는 없다(외부 호출은 IsWindowVisible·
// GetClientRect 뿐). 그래서 보이는 시간은 맵 읽기 시간이다: 영상 160~161.5 s 약 1.5초, 1680~1683.75 s 약 3.75초(B12).
// 그동안 위 띠는 덮지 않는다 — 전투 툴바 12개(전부 회색)와 빈 라벨 칸이 보인다(B12, 영상 1681 s).
//
// 장 화면(CHAPTER_SCREEN 0x67 → `0x415f3c` → `0x40bd20`): 검은 화면에 장 이름(표 `0x495220`: 서장/제1장/제2장/제3장/종장)을
// 같은 64px 글자로 → 최소 20틱 + 20틱 또는 클릭 → 지우고 부제 → 최소 20틱 + 40틱 또는 클릭. 영상 1133~1136 s 두 장면.

import { TICK_MS } from './dialogLayout.js';
import type { OverlayStep } from './turnBanner.js';

/** 전투 타이틀이 보이는 시간(원작은 맵 읽는 동안, 고정 대기 없음) [추정: 영상 1680~1683.75 s 약 3.75 s]. */
export const BATTLE_TITLE_MS = 3750;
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

/** 장 화면 두 장면(장 이름 → 부제). 부제가 비면 한 장면. */
export function chapterScreenPlan(chapter: number, subtitle: string): { text: OverlayStep; minMs: number; clickMs: number }[] {
  const scene = (text: string, clickTicks: number) => ({
    text: { kind: 'text', item: { text, size: TITLE_SIZE, align: 'center', top: BATTLE_TITLE_Y, colors: GREY } } as OverlayStep,
    minMs: 20 * TICK_MS,
    clickMs: clickTicks * TICK_MS,
  });
  const out = [scene(chapterLabel(chapter), 20)];
  if (subtitle.trim().length > 0) out.push(scene(subtitle, 40));
  return out;
}
