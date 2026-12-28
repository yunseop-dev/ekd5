// NARRATION(0x2c) 하단 띠의 줄 계산. 원본 0x43498f Narration_Print(ekd5-scene-notes.md 3.3·3.3.1).
// 줄 배열 한 칸 = 띠 한 줄(y 368/392/416, 간격 24). 띠는 3줄까지 보인다.

/**
 * 띠 자리(`0x4349cb`: y 0x168, 640×0x50)와 글자 첫 줄(`0x434b04`: y 0x170). 게임 화면 좌표라 툴바 40px 를 포함한다 — 마을·지도 배경은
 * y 40~440(`0x434ce7`), 전투 맵은 56~440 이므로 어느 장면에서나 띠가 맨 아래에 붙는다.
 */
export const NARRATION_Y = 360;
export const NARRATION_H = 80;
export const NARRATION_TEXT_Y = 368;
export const NARRATION_VISIBLE_LINES = 3;

/**
 * 띠가 처음 뜰 때 단계마다 4비트 성분에서 빼는 값(`0x4349da`~`0x434a4c` → `0x432a30(띠, 640, 80, i)`). 단계마다 저장해 둔 원래 화면에서 새로
 * 빼므로 첫 단계는 그대로이고, 마지막 −4 가 남는다.
 */
export const NARRATION_DIM_LEVELS: readonly number[] = [0, 1, 2, 3, 4];
/** 한 단계 간격(ms). 원본 2틱(50ms/틱) = 100ms. */
export const NARRATION_DARKEN_STEP_MS = 100;

/**
 * 본문을 찍기 전 커서 처리:
 * - 줄바꿈 ≠ 0 → 먼저 다음 줄(y += 24) [0x434ac0]
 * - 이어쓰기 = 0, 또는 줄바꿈 뒤 y ≥ 440(=4번째 줄) → 띠를 빈 상태로 되돌리고 첫 줄 [0x434adf–0x434b2a]
 */
export function narrationStart(lines: readonly string[], continuation: boolean, linebreak: boolean): string[] {
  const next = [...lines];
  if (linebreak) next.push('');
  if (!continuation || (linebreak && next.length > NARRATION_VISIBLE_LINES)) return [''];
  return next;
}

/** 본문 한 글자를 붙인다. 본문 안 줄바꿈은 줄만 바꾼다(넘침 검사 없음, 0x434b62 루프). */
export function narrationPutChar(lines: string[], ch: string): void {
  if (ch === '\n') lines.push('');
  else lines[lines.length - 1] += ch;
}

/** 띠에 보이는 글자(3줄까지). */
export function narrationVisibleText(lines: readonly string[]): string {
  return lines.slice(0, NARRATION_VISIBLE_LINES).join('\n');
}

/** 한 번의 NARRATION을 즉시(타자 효과 없이) 반영한 결과. 테스트·계산용. */
export function applyNarration(lines: readonly string[], text: string, continuation: boolean, linebreak: boolean): string[] {
  const next = narrationStart(lines, continuation, linebreak);
  for (const ch of text.replace(/\\n/g, '\n')) narrationPutChar(next, ch);
  return next;
}
