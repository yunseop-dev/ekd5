// 환경 설정 「메시지 대기 시간」·「대화창 유지」가 정하는 대기 시간(순수). 원작 클릭 대기 `0x42ec06(n)` 은 n×100ms 이고, 도중에 누르면
// 바로 끝난다. 원작 값은 짧다 0 · 보통 1 · 길다 2 라 웹 설정(messageWait: 0 길다 · 2 짧다)과 순서가 반대다.
import type { GameSettings } from './hud/gameSettings.js';

type WaitSettings = Pick<GameSettings, 'messageWait' | 'keepDialog'>;

/** 원작 값: 짧다 0 · 보통 1 · 길다 2. */
export function waitLevel(s: Pick<GameSettings, 'messageWait'>): 0 | 1 | 2 {
  return (2 - s.messageWait) as 0 | 1 | 2;
}

/** 양피지 띠 자막(`0x431c20`~`0x431c31`): (값 + 1)초. */
export function stripWaitMs(s: Pick<GameSettings, 'messageWait'>): number {
  return (waitLevel(s) + 1) * 1000;
}

/** 대사창·가운데 창·전투 말풍선의 쪽 넘김(`0x43029d`, `0x42f960`). null = 대화창 유지(0x800)라 클릭을 기다린다. */
export function dialogWaitMs(s: WaitSettings): number | null {
  return s.keepDialog ? null : [1500, 1000, 2000][waitLevel(s)]!;
}

/** 하단 띠(내레이션 `0x434bf9`). null = 클릭을 기다린다. */
export function narrationWaitMs(s: WaitSettings): number | null {
  return s.keepDialog ? null : [500, 1000, 2000][waitLevel(s)]!;
}

/** 대사 글을 한 번에 찍는가: 메시지 대기가 「짧다」일 때(`0x42ffac`, `0x42f810`). 대화창 유지와는 상관없다. */
export function dialogTextAtOnce(s: Pick<GameSettings, 'messageWait'>): boolean {
  return waitLevel(s) === 0;
}
