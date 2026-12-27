// 마을·전투 화면 아래에 남는 띠(D-T4) 없애기.
// 원작 창은 마을에서 띠 40 + 배경 640×400 = 클라이언트 높이 440 이고(영상 2~44 s·1614 s: 배경이 창 아래 끝까지, 명령 단추
// 아래 끝 = 클라이언트 ≈ 443), 전투에서는 띠 56 + 맵 400 = 456 이다(영상 사수관 345 s: 맵이 창 아래 끝까지). 우리 캔버스는 640×480 고정이라
// 마을에서는 아래 40 px, 전투에서는 24 px 가 남는다.
// 캔버스 크기·좌표는 그대로 두고(클릭 좌표·개발 훅이 640×480 을 전제한다) CSS clip-path 로 아래를 잘라 창이 배경 끝에서 끝나게 한다.
// 원작 대화상자(출진 236 등)는 최상위 창이라 게임 창 밖으로 넘칠 수 있다 — 그런 창이 떠 있으면 그 아래 끝까지는 보인다.

export const TOWN_CLIENT_H = 440;
export const BATTLE_CLIENT_H = 456;

/**
 * 보일 캔버스 높이(캔버스 px). 전투(battle)는 456, 마을·CG 는 440, 떠 있는 창(winKit makeWindow)의 아래 끝이 그보다 아래면 거기까지.
 */
export function visibleCanvasHeight(battle: boolean, windowBottoms: readonly number[], canvasH = 480): number {
  const lowest = windowBottoms.reduce((m, b) => Math.max(m, b), 0);
  return Math.min(canvasH, Math.max(battle ? BATTLE_CLIENT_H : TOWN_CLIENT_H, Math.ceil(lowest)));
}

/** 캔버스 아래를 잘라 레이아웃 높이도 줄인다(cssScale = CSS px / 캔버스 px). 값이 같으면 손대지 않는다. */
export function applyCanvasClip(canvas: HTMLCanvasElement, visibleH: number, canvasH = 480, cssScale = 1.5): void {
  const cut = Math.max(0, canvasH - visibleH) * cssScale;
  const clip = cut > 0 ? `inset(0px 0px ${cut}px 0px)` : '';
  if (canvas.style.clipPath === clip) return;
  canvas.style.clipPath = clip;
  canvas.style.marginBottom = cut > 0 ? `-${cut}px` : '';
}
