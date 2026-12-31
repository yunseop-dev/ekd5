// 장비 레벨 상승 창(`0x4087df` 뒷부분)의 순수 배치. 양피지 창(종류 0) 256×96, 게임 비트맵 글꼴. 색은 팔레트 번호다.
// [확인: 코드 + 영상 s05 500 s · s06 662.6 s — 장수 이름 파랑(0x3a), 새 값 빨강(0x2a)]
import { BATTLE_VIEW_H, BATTLE_VIEW_W } from './battleView.js';

export const EQUIP_LEVEL_WINDOW = {
  /** 뷰 가운데 − (128, 48). 뷰 높이 기준이지만 자리는 툴바를 포함한 창 좌표라 맵 가운데보다 위다(띠 자막과 같다). */
  x: BATTLE_VIEW_W / 2 - 0x80,
  y: BATTLE_VIEW_H / 2 - 0x30,
  w: 0x100,
  h: 0x60,
  icon: { x: 0x10, y: 0x10 },
  /** 못 넘기는 10틱 뒤 최대 4초(`0x42ec06(0x28)`, 누르면 닫힌다). */
  holdTicks: 10,
  clickMs: 4000,
} as const;

export interface EquipLevelText {
  text: string;
  x: number;
  y: number;
  color: number;
}

const INK = 0x1f;
/** CP949 바이트 수 = 반각 칸 수. */
const cells = (s: string): number => [...s].reduce((n, ch) => n + (ch.charCodeAt(0) < 0x80 ? 1 : 2), 0);

/** 글 조각들(창 왼쪽 위 기준). 글 자리는 8px 칸 단위다. */
export function equipLevelTexts(v: { item: string; level: number; person: string; stat: string; before: number; after: number }): EquipLevelText[] {
  return [
    { text: v.item, x: 72, y: 12, color: INK },
    { text: `Lv ${v.level}`, x: 72 + (cells(v.item) + 2) * 8, y: 12, color: INK },
    { text: v.person, x: 72, y: 36, color: 0x3a },
    { text: '장비중', x: 72 + (cells(v.person) + 1) * 8, y: 36, color: INK },
    { text: v.stat, x: 48, y: 68, color: INK },
    { text: `+${v.before} ->`, x: 112, y: 68, color: INK },
    { text: `+${v.after}`, x: 168, y: 68, color: 0x2a },
  ];
}
