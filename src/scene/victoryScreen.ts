// 전투 결과 화면(BATTLE_REWARD 0x59 → `0x418f1d` → `0x44d5ff`)과 저장 묻기(`0x450da1`)의 순수 계획.
// 원작(영상 1051 s O14): 맵을 검정 체크로 어둡게 한 뒤 큰 흰 글자 「작전 종료」(회색 그림자) → 20틱 → 그 아래(사각형 위쪽 + 4h)
// 금색 「보상금 %5u」(그림자 0xad/0x25, 본 글자 0x43) → 20틱 → 30틱 또는 클릭 → 전리품 목록(`0x44d09c`) → 체크 걷기.
// 상자는 없다. 마지막 표시 플래그(tag38)가 켜진 전투는 「전작전 종료」 + 「Congratulations!」(`0x44d76a` 분기).
// 그 뒤 戦後処理가 끝나고 전투 끝 처리(`0x450c43` → `0x450da1`)가 「여기서 저장하겠습니까?」(`0x431c4c(1, …)`, 문자열
// `0x498a54`)를 묻고 예면 세이브 슬롯 창(`0x41c9e6`, 영상 1055 s 「데이터 보존」)을 연다.

import { TICK_MS } from './dialogLayout.js';
import { bannerFontSize, type OverlayStep } from './turnBanner.js';

export const VICTORY_TITLE = '작전 종료';
export const FINAL_VICTORY_TITLE = '전작전 종료';
export const SAVE_PROMPT_TEXT = '여기서 저장하겠습니까?';

/** 「보상금 %5u」(`0x4989f8`). */
export function rewardText(gold: number): string {
  return `보상금 ${String(gold).padStart(5, ' ')}`;
}

/**
 * 결과 화면 순서. loot = 전리품 이름(있으면 마지막에 「전리품」 글자로 보인다 — `0x44d09c` 의 정확한 그림은 미확인이라
 * 같은 글자 틀로 근사). final = BATTLE_REWARD tag38 이 0·0xFFFF 가 아님.
 */
export function victoryPlan(gold: number, loot: readonly string[], final: boolean, viewW: number): OverlayStep[] {
  const h = bannerFontSize(viewW);
  const grey: [number, number, number] = [0x18, 0x15, 0x12];
  const gold3: [number, number, number] = [0xad, 0x25, 0x43];
  const steps: OverlayStep[] = [{ kind: 'tint', color: 0x1f, sweep: 'edges' }];
  if (final) {
    steps.push({ kind: 'text', item: { text: FINAL_VICTORY_TITLE, size: h, align: 'center', top: 0, colors: grey } });
    steps.push({ kind: 'wait', ms: 10 * TICK_MS });
    steps.push({ kind: 'text', item: { text: 'Congratulations!', size: h, align: 'center', top: 4 * h, colors: gold3 } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'waitClick', ms: 30 * TICK_MS });
  } else {
    steps.push({ kind: 'text', item: { text: VICTORY_TITLE, size: h, align: 'center', top: 0, colors: grey } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'text', item: { text: rewardText(gold), size: h, align: 'center', top: 4 * h, colors: gold3 } });
    steps.push({ kind: 'wait', ms: 20 * TICK_MS });
    steps.push({ kind: 'waitClick', ms: 30 * TICK_MS });
    if (loot.length > 0) {
      steps.push({ kind: 'text', item: { text: `전리품 ${loot.join(', ')}`, size: Math.trunc(h / 2), align: 'center', top: 6 * h, colors: grey } });
      steps.push({ kind: 'waitClick', ms: 30 * TICK_MS });
    }
  }
  steps.push({ kind: 'restore', sweep: 'edges' });
  return steps;
}

/** BATTLE_REWARD 마지막 인자(tag38)로 마지막 전투 표시인지(0xFFFF 는 생략값 = 0, S_00 은 0xFFFF 인데 「작전 종료」였다). */
export function isFinalReward(tag38: number): boolean {
  return tag38 !== 0 && tag38 !== 0xffff;
}
