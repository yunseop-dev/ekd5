// 툴바 단추의 이름 풍선(`0x477336` TTN_NEEDTEXT, 문구는 commands.ts 의 tip). 원작은 Windows 표준 풍선(TBSTYLE_TOOLTIPS)이라 보이는 때도 표준값이다:
// 단추 위에 0.5초 머물면 뜨고 5초 뒤 사라지며, 하나가 떠 있던 직후 옆 단추로 가면 0.1초 만에 뜬다. 누르면 사라지고, 본 창이 막혀 있으면 안 뜬다.
import { Container, Graphics } from 'pixi.js';
import { label, textWidth } from '../town/winKit.js';

/** 더블클릭 간격(500 ms) 기준의 표준값: TTDT_INITIAL = 1배, TTDT_AUTOPOP = 10배, TTDT_RESHOW = 1/5배. */
export const TIP_INITIAL_MS = 500;
export const TIP_AUTOPOP_MS = 5000;
export const TIP_RESHOW_MS = 100;

export interface TipTarget {
  id: number;
  text: string;
}

/** 언제 어느 글을 보일지만 정한다(그리기 없음). */
export class ToolTipTimer {
  private target: TipTarget | null = null;
  private at = 0;
  private hiddenAt = -Infinity;
  private shown = false;
  /** 눌렀거나 5초가 지나 닫힌 단추 — 벗어났다 와야 다시 뜬다. */
  private spent = false;

  /** 지금 보일 글(없으면 null). now = ms. */
  update(over: TipTarget | null, now: number): string | null {
    if (over?.id !== this.target?.id) {
      if (this.shown) this.hiddenAt = now;
      this.target = over;
      this.shown = false;
      this.spent = false;
      this.at = now + (now - this.hiddenAt < TIP_RESHOW_MS ? TIP_RESHOW_MS : TIP_INITIAL_MS);
    }
    if (!this.target || this.spent || now < this.at) return null;
    if (now >= this.at + TIP_AUTOPOP_MS) {
      this.press();
      return null;
    }
    this.shown = true;
    return this.target.text;
  }

  press(): void {
    this.spent = true;
    this.shown = false;
  }
}

/** 풍선 그림: 정보 바탕색(COLOR_INFOBK)·검은 테두리. 커서 아래에 놓고 화면 안으로 당긴다. */
export class ToolTipView {
  readonly container = new Container();
  private readonly bg = new Graphics();
  private readonly text = label('', 3, 2);
  private readonly timer = new ToolTipTimer();

  constructor() {
    this.container.eventMode = 'none';
    this.container.visible = false;
    this.container.addChild(this.bg, this.text);
  }

  update(over: TipTarget | null, pointer: { x: number; y: number } | null, now: number, screenW: number): void {
    const text = this.timer.update(over, now);
    if (text === null) {
      this.container.visible = false;
      return;
    }
    if (this.container.visible && this.text.text === text) return;
    this.text.text = text;
    const w = textWidth(text) + 7;
    this.bg.clear().rect(0, 0, w, 17).fill(0xffffe1).rect(0, 0, w, 17).stroke({ color: 0x000000, width: 1, alignment: 1 });
    this.container.position.set(Math.max(0, Math.min(screenW - w, Math.round(pointer?.x ?? 0))), Math.round((pointer?.y ?? 0) + 20));
    this.container.visible = true;
  }

  press(): void {
    this.timer.press();
    this.container.visible = false;
  }
}
