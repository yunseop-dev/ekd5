// 마을·전투 화면 밖에 남는 띠(D-T4) 없애기.
// 원작 창은 마을에서 띠 40 + 배경 640×400 = 클라이언트 640×440 이고(영상 2~44 s·1614 s: 배경이 창 아래 끝까지, 명령 단추 아래 끝 =
// 클라이언트 ≈ 443), 전투를 시작하면 띠 56 + 맵 624×384 = 624×440 으로 준다(`0x47ddbf`, battleView.ts). 전투 타이틀(돌 문양 640×400)은
// 아직 줄기 전이라 640×456 까지 보인다. 우리 캔버스는 640×480 고정이라 나머지가 남는다.
// 캔버스 크기·좌표는 그대로 두고(클릭 좌표·개발 훅이 640×480 을 전제한다) CSS clip-path 로 오른쪽·아래를 잘라 창이 그림 끝에서 끝나게 한다.
// 원작 대화상자(출진 236 등)는 최상위 창이라 게임 창 밖으로 넘칠 수 있다 — 그런 창이 떠 있으면 그 끝까지는 보인다.
import { BATTLE_CLIENT_H, BATTLE_CLIENT_W } from '../battleView.js';

export type ClipMode = 'town' | 'title' | 'battle';

/** 떠 있는 창이 없을 때 보이는 크기. */
export const CLIENT_SIZE: Record<ClipMode, { w: number; h: number }> = {
  town: { w: 640, h: 440 },
  title: { w: 640, h: 456 },
  battle: { w: BATTLE_CLIENT_W, h: BATTLE_CLIENT_H },
};

/** 보일 캔버스 크기(캔버스 px). 떠 있는 창(winKit makeWindow 등)의 오른쪽·아래 끝이 본 창 밖이면 거기까지. */
export function visibleCanvasSize(mode: ClipMode, windows: readonly { right: number; bottom: number }[], canvasW = 640, canvasH = 480): { w: number; h: number } {
  const base = CLIENT_SIZE[mode];
  const right = windows.reduce((m, b) => Math.max(m, b.right), base.w);
  const bottom = windows.reduce((m, b) => Math.max(m, b.bottom), base.h);
  return { w: Math.min(canvasW, Math.ceil(right)), h: Math.min(canvasH, Math.ceil(bottom)) };
}

/**
 * 캔버스 오른쪽·아래를 자르고 레이아웃 크기도 줄인다(cssScale = CSS px / 캔버스 px). 폭은 떠 있는 창과 상관없이 본 창 폭(clientW)이라
 * 바깥 틀(부모 요소)·메뉴바가 본 창과 같은 폭으로 끝난다 — 넘친 창은 틀 밖으로 나와 보인다. 값이 같으면 손대지 않는다.
 */
export function applyCanvasClip(canvas: HTMLCanvasElement, visible: { w: number; h: number }, clientW: number, canvasW = 640, canvasH = 480, cssScale = 1.5): void {
  const cutR = Math.max(0, canvasW - visible.w) * cssScale;
  const cutB = Math.max(0, canvasH - visible.h) * cssScale;
  const clip = cutR > 0 || cutB > 0 ? `inset(0px ${cutR}px ${cutB}px 0px)` : '';
  const frame = canvas.parentElement;
  const frameW = `${clientW * cssScale}px`;
  if (frame && frame.style.width !== frameW) frame.style.width = frameW;
  if (canvas.style.clipPath === clip) return;
  canvas.style.clipPath = clip;
  canvas.style.marginBottom = cutB > 0 ? `-${cutB}px` : '';
}
