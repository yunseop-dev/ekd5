// 창을 제목 막대로 끌어 옮기기(표준 대화상자). 가운데에 뜨지 않는 창(턴 종료 확인)이 자기 자리를 정한 뒤 붙인다.
import { Container, Rectangle, type FederatedPointerEvent } from 'pixi.js';
import { TITLE_H } from '../town/winKit.js';

/** frame(root 안의 창 틀)을 제목 막대로 끈다. 제목이 화면 밖으로 다 나가지 않게만 막는다. */
export function dragByTitle(root: Container, frame: Container, w: number, screenW = 640, screenH = 480): void {
  const grip = new Container();
  grip.eventMode = 'static';
  grip.hitArea = new Rectangle(3, 3, w - 6, TITLE_H);
  let grab: { x: number; y: number } | null = null;
  grip.on('pointerdown', (e: FederatedPointerEvent) => {
    const p = root.toLocal(e.global);
    if (e.button === 0) grab = { x: p.x - frame.x, y: p.y - frame.y };
  });
  grip.on('globalpointermove', (e: FederatedPointerEvent) => {
    if (!grab) return;
    const p = root.toLocal(e.global);
    frame.position.set(Math.round(Math.max(40 - w, Math.min(screenW - 40, p.x - grab.x))), Math.round(Math.max(0, Math.min(screenH - TITLE_H - 2, p.y - grab.y))));
  });
  const drop = (): void => void (grab = null);
  grip.on('pointerup', drop);
  grip.on('pointerupoutside', drop);
  frame.addChild(grip);
}
