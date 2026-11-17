// NARRATION(0x2c) 하단 띠의 줄 계산. 원본 0x43498f Narration_Print(ekd5-scene-notes.md 3.3·3.3.1).
// 줄 배열 한 칸 = 띠 한 줄(y 368/392/416, 간격 24). 띠는 3줄까지 보인다.

export const NARRATION_VISIBLE_LINES = 3;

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
