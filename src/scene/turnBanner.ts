// 전투 맵 위 「큰 글자」 연출의 순수 계획(그리기는 mapOverlay.ts). 원작은 모두 같은 틀이다:
//  1) `0x453cca(색)` 으로 48×48 체크무늬 마스크(한 칸 건너 한 픽셀 = 색, 나머지 투명)를 정하고, 맵 뷰를 열(48px)마다 다시
//     그리며(`0x455b28`) 맵 전체를 그 색으로 반쯤 덮는다. 끝나면 `0x453d8b` 로 마스크를 지우고 다시 열마다 그린다.
//  2) 글자는 굴림체 Bold(`0x420f64`, 높이 h·폭 h/2)를 (+2,+2) 그림자색 2 → (+1,+1) 그림자색 1 → 흰색(0x12) 순서로 찍는다
//     (`0x4212a8`). h 는 뷰 폭 < 720 이면 48(조건 창은 32), 아니면 64.
//  3) 글자 사각형 = 주 창 클라이언트(GetClientRect `0x4c11e0`). 가운데 정렬(DT_CENTER|DT_VCENTER) 줄은 그 세로 가운데에 놓인다.
//     마을·타이틀은 (0, 0)–(640, 440)(아래 CLIENT_*), 전투는 (0, 0)–(624, 440)(battleView.ts BATTLE_CLIENT_*).
// 영상 근거(s00-original.mp4): 249 s 「아군 차례 / 제 1턴」(붉은 갈색), 279.3 s 「적군 차례」(남보라), 693 s 「작전개시」(어둡게),
// 493 s 승리조건, 1051 s 「작전 종료 / 보상금 1000」.

import { TICK_MS } from './dialogLayout.js';

/** 글자 사각형(주 창 클라이언트, 캔버스 좌표). 영상 249 s: 1줄 가운데 y≈220, 2줄 y≈280. */
export const CLIENT_W = 640;
export const CLIENT_H = 440;

/** 맵을 다시 그리는 차례: 세로줄(왼→오, 오→왼, 양끝→가운데) 또는 가로줄(위→아래, 아래→위). */
export type SweepDir = 'ltr' | 'rtl' | 'edges' | 'ttb' | 'btt';

export interface OverlayText {
  text: string;
  /** 글자 높이(px). */
  size: number;
  /** 'center' = 사각형 가로 가운데·세로 가운데(DT_CENTER|DT_VCENTER), 'left' = 왼쪽 위(DT_LEFT|DT_TOP). */
  align: 'center' | 'left';
  /** 사각형 위쪽(캔버스 y). 사각형 아래쪽은 늘 CLIENT_H. align 'left' 면 이 값이 글자 윗변이다. */
  top: number;
  /** 팔레트 번호: (+2,+2) 그림자, (+1,+1) 그림자, 본 글자. */
  colors: [number, number, number];
}

export type OverlayStep =
  | { kind: 'tint'; color: number; sweep: SweepDir }
  | { kind: 'text'; item: OverlayText }
  | { kind: 'wait'; ms: number }
  /** 최소 대기 없이 ms 동안 기다리되 클릭하면 바로 끝(`0x42ec06`). */
  | { kind: 'waitClick'; ms: number }
  | { kind: 'restore'; sweep: SweepDir }
  | { kind: 'bgm'; track: number }
  /** 글자만 지운다(색조는 남김) — 전리품 화면이 「작전 종료 / 보상금」 글자를 걷을 때(`0x44d09c`). */
  | { kind: 'clearText' }
  /** 전리품 띠 한 줄(victoryScreen.ts lootStripPos, x·y 는 전투 창 클라이언트 기준). 그리기는 MapOverlayHooks.lootStrip. */
  | { kind: 'lootStrip'; name: string; x: number; y: number };

/** 뷰 폭에 따른 큰 글자 높이(`0x44cd6c`: 열 수 × 48 ≥ 0x2d0 이면 64, 아니면 48). */
export function bannerFontSize(viewW: number): number {
  return Math.trunc(viewW / 48) * 48 >= 0x2d0 ? 0x40 : 0x30;
}

const WHITE = 0x12;

/** CP949 바이트 수(ASCII 1, 그 밖 2)로 maxBytes 까지만 자른다(`0x44df55` 버퍼 30바이트). */
export function limitBytes(s: string, maxBytes: number): string {
  let n = 0;
  let out = '';
  for (const ch of s) {
    const w = ch.charCodeAt(0) < 0x80 ? 1 : 2;
    if (n + w > maxBytes) break;
    n += w;
    out += ch;
  }
  return out;
}

/**
 * 턴 배너(`0x44cc86(턴, 적군?, 이어하기)`). 아군: 진홍 체크(0x2d) 왼→오, 「아군 차례」(그림자 0x2a/0x24) → 10틱 →
 * 「제%2u턴」 또는 마지막 턴이면 「마지막 차례」(사각형 위쪽 + 2h+16) → 20틱. 적군: 남색 체크(0x3f) 오→왼, 「적군 차례」(그림자
 * 0x3a/0x35) → 20틱. 우군 페이즈는 배너가 없다(null). turn 은 0부터(화면 턴 = turn+1, 마지막 = turn+1 ≥ 제한).
 */
export function turnBannerPlan(kind: 'player' | 'ally' | 'enemy', turn: number, limit: number, viewW: number): OverlayStep[] | null {
  if (kind === 'ally') return null;
  const h = bannerFontSize(viewW);
  if (kind === 'enemy') {
    return [
      { kind: 'tint', color: 0x3f, sweep: 'rtl' },
      { kind: 'text', item: { text: '적군 차례', size: h, align: 'center', top: 0, colors: [0x3a, 0x35, WHITE] } },
      { kind: 'wait', ms: 20 * TICK_MS },
      { kind: 'restore', sweep: 'rtl' },
    ];
  }
  const shown = turn + 1;
  const sub = shown >= limit ? '마지막 차례' : `제${String(shown).padStart(2, ' ')}턴`;
  return [
    { kind: 'tint', color: 0x2d, sweep: 'ltr' },
    { kind: 'text', item: { text: '아군 차례', size: h, align: 'center', top: 0, colors: [0x2a, 0x24, WHITE] } },
    { kind: 'wait', ms: 10 * TICK_MS },
    { kind: 'text', item: { text: sub, size: h, align: 'center', top: 2 * h + 16, colors: [0x2a, 0x24, WHITE] } },
    { kind: 'wait', ms: 20 * TICK_MS },
    { kind: 'restore', sweep: 'ltr' },
  ];
}

/** 「작전개시」(0x5a BATTLE_START_BANNER, `0x44db19`, 문자열 `0x498a04`). 검정 체크(0x1f, 양끝→가운데) → 회색 그림자(0x18/0x15) → 20틱 → 위→아래로 걷기. */
export const BATTLE_START_TEXT = '작전개시';

export function startBannerPlan(viewW: number): OverlayStep[] {
  const h = bannerFontSize(viewW);
  return [
    { kind: 'tint', color: 0x1f, sweep: 'edges' },
    { kind: 'text', item: { text: BATTLE_START_TEXT, size: h, align: 'center', top: 0, colors: [0x18, 0x15, WHITE] } },
    { kind: 'wait', ms: 20 * TICK_MS },
    { kind: 'restore', sweep: 'ttb' },
  ];
}

/**
 * 승리 조건 창(SHOW_CONDITIONS_WND 0x1a → `0x44dd7e`). 테두리 상자가 아니다: 검정 체크(덮기·걷기 모두 위→아래) → 왼쪽 위(클라이언트 위 + 72)
 * 「승리조건」(그림자 0x2a/0x28) → 20틱 → 본문 줄마다(앞에 공백 2칸, 30바이트까지) h+16 아래로 내려 회색 그림자 → 20틱씩 →
 * h+64 아래 「제한 턴 수%3u」(그림자 0x1f/0x18) → 20틱 → 최대 2초(`0x42ec06(0x14)`, 누르면 끝). h = 뷰 폭 < 720 이면 32(`0x44de4d`).
 */
export function conditionsPlan(text: string, turnLimit: number, viewW: number): OverlayStep[] {
  const cols48 = Math.trunc(viewW / 48) * 48;
  const h = cols48 >= 0x3c0 ? 0x40 : cols48 >= 0x2d0 ? 0x30 : 0x20;
  const steps: OverlayStep[] = [{ kind: 'tint', color: 0x1f, sweep: 'ttb' }];
  let top = 0x48;
  steps.push({ kind: 'text', item: { text: '승리조건', size: h, align: 'left', top, colors: [0x2a, 0x28, WHITE] } });
  steps.push({ kind: 'wait', ms: 20 * TICK_MS });
  for (const line of text.split('\n')) {
    top += h + 16;
    steps.push({ kind: 'text', item: { text: limitBytes(`  ${line}`, 30), size: h, align: 'left', top, colors: [0x18, 0x15, WHITE] } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
  }
  top += h + 0x40;
  steps.push({ kind: 'text', item: { text: `제한 턴 수${String(turnLimit).padStart(3, ' ')}`, size: h, align: 'left', top, colors: [0x1f, 0x18, WHITE] } });
  steps.push({ kind: 'wait', ms: 20 * TICK_MS });
  steps.push({ kind: 'waitClick', ms: 2000 });
  steps.push({ kind: 'restore', sweep: 'ttb' });
  return steps;
}
