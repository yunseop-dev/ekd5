// 전투 결과 화면(BATTLE_REWARD 0x59 → `0x418f1d` → `0x44d5ff`)과 저장 묻기(`0x450da1`)의 순수 계획.
// 원작(영상 1051 s O14): 맵을 검정 체크로 어둡게 한 뒤 큰 흰 글자 「작전 종료」(회색 그림자) → 20틱 → 그 아래(사각형 위쪽 + 4h)
// 금색 「보상금 %5u」(그림자 0xad/0x25, 본 글자 0x43) → 20틱 → 최대 3초(`0x42ec06(0x1e)`, 누르면 끝) → 전리품 화면(`0x44d09c`, lootPlan) → 체크를 아래→위로 걷기(`0x44dac2`).
// 상자는 없다. 마지막 표시 플래그(tag38)가 켜진 전투는 「전작전 종료」 + 「Congratulations!」(`0x44d76a` 분기).
// 그 뒤 戦後処理가 끝나고 전투 끝 처리(`0x450c43` → `0x450da1`)가 「여기서 저장하겠습니까?」(`0x431c4c(1, …)`, 문자열
// `0x498a54`)를 묻고 예면 세이브 슬롯 창(`0x41c9e6`, 영상 1055 s 「데이터 보존」)을 연다.

import { TICK_MS } from './dialogLayout.js';
import { bannerFontSize, type OverlayStep } from './turnBanner.js';

export const VICTORY_TITLE = '작전 종료';
export const FINAL_VICTORY_TITLE = '전작전 종료';
/** 맵을 덮은 직후 거는 BGM(`0x44d711` `0x476824(9)`, 내부 번호 = 대본 번호 + 2). */
export const VICTORY_BGM = 7;
export const SAVE_PROMPT_TEXT = '여기서 저장하겠습니까?';

/** 「보상금 %5u」(`0x4989f8`). */
export function rewardText(gold: number): string {
  return `보상금 ${String(gold).padStart(5, ' ')}`;
}

/** 전리품 화면 제목(`0x4989c4`). */
export const LOOT_TITLE = '전리품';
/** 전리품 띠 크기: MARK.E5 0x18dc0 의 32×48 양피지 조각 8장(`0x44d2fe`~`0x44d339`). */
export const LOOT_STRIP_W = 0x100;
export const LOOT_STRIP_H = 0x30;

/**
 * 전리품 띠 왼쪽 위(전투 창 클라이언트 624×440 기준). 가로 = 가운데 − 128(`0x44d23b`~`0x44d252`). 세로 = 창 높이/2 − h(`0x44d226`~
 * `0x44d269`: 아래쪽을 H − 4h + 2h 로 두고 그 절반), 3개 미만이면 0x60 아래(`0x44d27b`), 띠마다 0x60 씩 내려간다(`0x44d5ae`).
 * [확인: 검각 영상의 2개 전리품 — 띠 위 268, 간격 96]
 */
export function lootStripPos(index: number, count: number, clientW: number, clientH: number): { x: number; y: number } {
  const x = Math.trunc(clientW / 2) - LOOT_STRIP_W / 2;
  const first = Math.trunc((clientH - 2 * bannerFontSize(clientW)) / 2) + (count >= 3 ? 0 : 0x60);
  return { x, y: first + index * 0x60 };
}

/**
 * 전리품 화면(`0x44d09c`, BATTLE_REWARD 결과 화면 끝): 색조는 남긴 채 글자를 걷고 큰 「전리품」(그림자 0x3a/0x37, 본 글자 0x12,
 * 「작전 종료」보다 사각형 위쪽 4h 위) → 띠마다 20틱 뒤 양피지 띠(아이템 그림 32×32 + 이름) → 20틱 → 최대 3초(누르면 끝).
 * [확인: 영상 2786~2789 s 「작전 종료 / 보상금 1100」 → 「전리품」 → 가죽투구 띠]
 */
export function lootPlan(loot: readonly string[], viewW: number, clientH: number): OverlayStep[] {
  if (loot.length === 0) return [];
  const h = bannerFontSize(viewW);
  const steps: OverlayStep[] = [{ kind: 'clearText' }];
  steps.push({ kind: 'text', item: { text: LOOT_TITLE, size: h, align: 'center', top: -4 * h, colors: [0x3a, 0x37, 0x12] } });
  const items = loot.slice(0, 3);
  items.forEach((name, i) => {
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'lootStrip', name, ...lootStripPos(i, items.length, viewW, clientH) });
  });
  steps.push({ kind: 'wait', ms: 20 * TICK_MS });
  steps.push({ kind: 'waitClick', ms: 3000 });
  return steps;
}

/**
 * 결과 화면 순서. loot = 전리품 이름(있으면 「작전 종료 / 보상금」 뒤 별도 「전리품」 화면 — lootPlan).
 * final = BATTLE_REWARD tag38 이 0·0xFFFF 가 아님.
 */
export function victoryPlan(gold: number, loot: readonly string[], final: boolean, viewW: number, clientH = 440): OverlayStep[] {
  const h = bannerFontSize(viewW);
  const grey: [number, number, number] = [0x18, 0x15, 0x12];
  const gold3: [number, number, number] = [0xad, 0x25, 0x43];
  const steps: OverlayStep[] = [{ kind: 'tint', color: 0x1f, sweep: 'edges' }, { kind: 'bgm', track: VICTORY_BGM }];
  if (final) {
    steps.push({ kind: 'text', item: { text: FINAL_VICTORY_TITLE, size: h, align: 'center', top: 0, colors: grey } });
    steps.push({ kind: 'wait', ms: 10 * TICK_MS });
    steps.push({ kind: 'text', item: { text: 'Congratulations!', size: h, align: 'center', top: 4 * h, colors: gold3 } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'waitClick', ms: 3000 });
  } else {
    steps.push({ kind: 'text', item: { text: VICTORY_TITLE, size: h, align: 'center', top: 0, colors: grey } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'text', item: { text: rewardText(gold), size: h, align: 'center', top: 4 * h, colors: gold3 } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'waitClick', ms: 3000 });
    steps.push(...lootPlan(loot, viewW, clientH));
  }
  steps.push({ kind: 'restore', sweep: 'btt' });
  return steps;
}

/** BATTLE_REWARD 마지막 인자(tag38)로 마지막 전투 표시인지(0xFFFF 는 생략값 = 0, S_00 은 0xFFFF 인데 「작전 종료」였다). */
export function isFinalReward(tag38: number): boolean {
  return tag38 !== 0 && tag38 !== 0xffff;
}

/** 개발 전용 결과 화면 기록 한 줄(debugOverlay().victories). 원작에는 없는 값이다. */
export interface VictoryScreenRecord {
  gold: number;
  loot: string[];
  final: boolean;
  mapView: boolean;
}

/**
 * 개발 전용: 한 전투에서 띄운 결과 화면(작전 종료·보상금) 기록. 결과 화면은 배속(?fast=)에 따라 0.2초 남짓이라 폴링으로 놓치기
 * 쉬워 戦後処理 동안은 남겨 두되, 전투 화면을 걷거나(장면 모드 0~2) 다음 전투가 시작되면 비운다 — 다음 마을·전투까지 남지
 * 않게. 화면 동작에는 쓰지 않는다.
 */
export class VictoryScreenLog {
  private readonly items: VictoryScreenRecord[] = [];

  push(rec: VictoryScreenRecord): void {
    this.items.push({ ...rec, loot: [...rec.loot] });
  }

  clear(): void {
    this.items.length = 0;
  }

  snapshot(): VictoryScreenRecord[] {
    return this.items.map((v) => ({ ...v, loot: [...v.loot] }));
  }
}
