// 전투 맵 위 「체크무늬 색조 + 큰 그림자 글자」 연출 엔진(턴 배너·작전개시·승리 조건·작전 종료). 계획은 turnBanner.ts /
// victoryScreen.ts(순수), 여기는 그리기와 대기만. 원작 근거는 turnBanner.ts 머리 주석.
import { BufferImageSource, Container, Text, TextStyle, Texture, TilingSprite } from 'pixi.js';
import type { RGB } from '../data/gfx.js';
import { CLIENT_H, CLIENT_W, type OverlayStep, type OverlayText, type SweepDir } from './turnBanner.js';

/** 굴림체 Bold(`0x420f64` CreateFontA "굴림체", 굵기 700). 없으면 비슷한 고딕으로. */
export const BIG_FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];

export interface MapOverlayHooks {
  sleep(ms: number): Promise<void>;
  clickSeq(): number;
  palette(): RGB[];
  /** 맵 뷰 사각형(캔버스 좌표) — 체크무늬가 덮는 곳. */
  view(): TextRect;
  /** 본 창 클라이언트(툴바 포함, 캔버스 좌표) — 글자·전리품 띠 자리의 기준(GetClientRect `0x48f2f8`). */
  client(): TextRect;
  /** 개발용 시간 배율(빨리 감기). 1 = 원작 시간. sleep 은 이미 배율을 반영한다고 보고, 시계로 재는 대기에만 쓴다. */
  timeScale?(): number;
  /** 전리품 띠(256×48, 왼쪽 위 = (0,0)) 그림. 없거나 null 이면 그 띠는 건너뛴다(victoryScreen.ts). */
  lootStrip?(name: string): Promise<Container | null>;
}

/** 열 하나를 다시 그리는 데 드는 시간 [추정: `0x455b28` 한 열 + `0x480ea6` 메시지 처리]. */
const SWEEP_COL_MS = 20;

const hex = (c: RGB | undefined): number => (c ? (c[0] << 16) | (c[1] << 8) | c[2] : 0);

/** 체크무늬 2×2: (x+y) 짝수 칸 = 색, 홀수 = 투명(`0x453d25`~`0x453d77`). */
function checkerTexture(rgb: number): Texture {
  const px = new Uint8Array(16);
  const put = (i: number) => {
    px[i * 4] = (rgb >> 16) & 0xff;
    px[i * 4 + 1] = (rgb >> 8) & 0xff;
    px[i * 4 + 2] = rgb & 0xff;
    px[i * 4 + 3] = 255;
  };
  put(0);
  put(3);
  return new Texture({ source: new BufferImageSource({ resource: px, width: 2, height: 2, scaleMode: 'nearest' }) });
}

/** 글자 사각형(캔버스 좌표). 기본값은 turnBanner.ts 의 원래 가정(0,0)-(CLIENT_W,CLIENT_H) — 화면 전체를 쓰는
 * 장 화면(battleTitleCard.ts)·전투 타이틀 카드는 이 기본값을 그대로 쓴다. 전투 맵 위 연출(MapOverlay)은 전투 창 클라이언트
 * (hooks.client(), 624×440)를 넘긴다 — 맵 뷰가 아니다: 원작 영상에서 「작전 종료」·「아군 차례」 가운데는 y 220(맵 가운데 248 이 아님). */
export interface TextRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DEFAULT_RECT: TextRect = { x: 0, y: 0, w: CLIENT_W, h: CLIENT_H };

/** 글자 하나의 draw 위치(순수). item.top 은 rect 위쪽 기준, rect 아래쪽은 항상 rect.y + rect.h(OverlayText 규칙). */
export function textPosition(item: OverlayText, rect: TextRect, offset: number): { x: number; y: number } {
  if (item.align === 'center') return { x: rect.x + rect.w / 2 + offset, y: rect.y + (item.top + rect.h) / 2 + offset };
  return { x: rect.x + 4 + offset, y: rect.y + item.top + offset };
}

/** 그림자 두 겹 + 본 글자를 담은 컨테이너. align/top 은 OverlayText 규칙(rect 사각형 기준, 기본은 CLIENT_* 전체 화면). */
export function shadowText(item: OverlayText, pal: RGB[], rect: TextRect = DEFAULT_RECT): Container {
  const c = new Container();
  const offsets = [2, 1, 0];
  item.colors.forEach((color, i) => {
    const t = new Text({
      text: item.text,
      // 굴림체는 고정폭(한글 = 글자 높이만큼 폭)이라 비례 글꼴보다 넓다 — 자간으로 근사(영상 249 s 「아군 차례」 폭 ≈ 216px).
      style: new TextStyle({ fill: hex(pal[color]), fontFamily: BIG_FONT, fontSize: item.size, fontWeight: 'bold', letterSpacing: Math.round(item.size * 0.15) }),
    });
    const d = offsets[i]!;
    const p = textPosition(item, rect, d);
    if (item.align === 'center') t.anchor.set(0.5);
    t.position.set(p.x, p.y);
    c.addChild(t);
  });
  return c;
}

export class MapOverlay {
  readonly layer = new Container();
  private readonly tintLayer = new Container();
  private readonly textLayer = new Container();
  private cols: TilingSprite[] = [];
  private readonly hooks: MapOverlayHooks;

  constructor(hooks: MapOverlayHooks) {
    this.hooks = hooks;
    this.layer.addChild(this.tintLayer, this.textLayer);
    this.layer.visible = false;
    this.layer.eventMode = 'none';
  }

  get visible(): boolean {
    return this.layer.visible;
  }

  /** 시계(performance.now)로 재는 대기 길이. */
  private clockMs(n: number): number {
    return n / (this.hooks.timeScale?.() ?? 1);
  }

  private order(sweep: SweepDir, n: number): number[][] {
    const idx = [...Array(n).keys()];
    if (sweep === 'ltr') return idx.map((i) => [i]);
    if (sweep === 'rtl') return idx.reverse().map((i) => [i]);
    const out: number[][] = [];
    for (let i = 0; i < Math.ceil(n / 2); i++) out.push(i === n - 1 - i ? [i] : [i, n - 1 - i]);
    return out;
  }

  private async tint(color: number, sweep: SweepDir): Promise<void> {
    this.clearTint();
    const v = this.hooks.view();
    const tex = checkerTexture(hex(this.hooks.palette()[color]));
    const n = Math.ceil(v.w / 48);
    for (let i = 0; i < n; i++) {
      const w = Math.min(48, v.w - i * 48);
      const s = new TilingSprite({ texture: tex, width: w, height: v.h });
      s.position.set(v.x + i * 48, v.y);
      s.visible = false;
      this.tintLayer.addChild(s);
      this.cols.push(s);
    }
    for (const group of this.order(sweep, n)) {
      for (const i of group) this.cols[i]!.visible = true;
      await this.hooks.sleep(SWEEP_COL_MS);
    }
  }

  private async untint(sweep: SweepDir): Promise<void> {
    this.textLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    for (const group of this.order(sweep, this.cols.length)) {
      for (const i of group) if (this.cols[i]) this.cols[i]!.visible = false;
      await this.hooks.sleep(SWEEP_COL_MS);
    }
    this.clearTint();
  }

  private clearTint(): void {
    for (const s of this.cols) s.destroy();
    this.cols = [];
    this.tintLayer.removeChildren();
  }

  /** 계획을 처음부터 끝까지 재생한다. 도중에 예외가 나도 화면을 걷는다. */
  async play(steps: readonly OverlayStep[]): Promise<void> {
    this.layer.visible = true;
    try {
      for (const st of steps) {
        switch (st.kind) {
          case 'tint':
            await this.tint(st.color, st.sweep);
            break;
          case 'text':
            this.textLayer.addChild(shadowText(st.item, this.hooks.palette(), this.hooks.client()));
            break;
          case 'wait':
            await this.hooks.sleep(st.ms);
            break;
          case 'waitClick': {
            const seq = this.hooks.clickSeq();
            const until = performance.now() + this.clockMs(st.ms);
            while (this.hooks.clickSeq() === seq && performance.now() < until) await this.hooks.sleep(16);
            break;
          }
          case 'restore':
            await this.untint(st.sweep);
            break;
          case 'clearText':
            this.textLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
            break;
          case 'lootStrip': {
            const strip = await this.hooks.lootStrip?.(st.name);
            if (strip) {
              const v = this.hooks.client();
              strip.position.set(v.x + st.x, v.y + st.y);
              this.textLayer.addChild(strip);
            }
            break;
          }
        }
      }
    } finally {
      this.textLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
      this.clearTint();
      this.layer.visible = false;
    }
  }
}
