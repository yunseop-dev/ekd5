// 원작 창 위쪽 띠(툴바 + 전투 이름·턴 수 라벨·날씨 그림 / 마을 장소 라벨 2개·간웅도 게이지)를 Pixi 로 그린다.
// 좌표는 원작 창 영상(1.5배 녹화, 클라이언트 원점 = 메뉴바 바로 아래)에서 잰 값 [근사: 영상 실측]:
//   전투(267s·711s): 툴바 y 4~33, 전투 이름 라벨 (33,34)~(192,52), 턴 라벨 (240,34)~(367,52) 왼쪽 빨간 표, 날씨 그림 216×50 오른쪽 위,
//   맵 뷰 y 56~(`0x44f660` blit (0,0x38)).
//   마을(73s·1227s·2385s): 툴바 y 4~37, 라벨 (267,5)~(428,24)·(444,5)~(620,24), 게이지 (339,27)~(539,35) 양 끝 새 그림, 배경 y 40~.
// 띠 바탕은 Win32 버튼 면 색(C0C0C0). 전투 전 이벤트 동안은 라벨·날씨가 비어 있다(D17, 영상 162~246s) — setBattleReady(false).
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, type Texture } from 'pixi.js';
import { type CmdId, GAUGE_W, gaugeSplit, toolbarLayout, turnBarWidth, turnLabelText, type ToolbarRect } from './commands.js';
import { BATTLE_CLIENT_W } from '../battleView.js';

export const TOWN_BAND_H = 40;
export const BATTLE_BAND_H = 56;
const FACE = 0xc0c0c0;
const LIGHT = 0xffffff;
const SHADOW = 0x808080;
const DARK = 0x000000;
const FONT = ['GulimChe', '굴림체', 'Gulim', '굴림', 'Malgun Gothic', 'sans-serif'];

export interface FrameIcons {
  toolbarIcon(battle: boolean, image: number, disabled: boolean): Texture | null;
  bird(red: boolean): Texture | null;
}

/** 파란 라벨(SS_SUNKEN 틀 + 남색 그러데이션 + 흰 글자). */
export function drawBlueLabel(g: Graphics, x: number, y: number, w: number, h: number): void {
  g.rect(x, y, w, h).fill(0x000060);
  const rows = h - 2;
  for (let i = 0; i < rows; i++) {
    const t = i / Math.max(1, rows - 1);
    // 위·아래가 진하고 가운데가 밝은 남색(영상 2385s 라벨).
    const k = 1 - Math.abs(t - 0.45) * 1.6;
    const b = Math.round(0x70 + Math.max(0, k) * 0x60);
    const gg = Math.round(Math.max(0, k) * 0x18);
    g.rect(x + 1, y + 1 + i, w - 2, 1).fill((gg << 8) | b);
  }
  g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: SHADOW, width: 1, alignment: 0 });
  g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: LIGHT, width: 1, alignment: 0 });
}

/** 빈 SS_SUNKEN 칸(버튼 면 색 + 왼쪽·위 어두운 선, 오른쪽·아래 밝은 선). */
export function drawSunkenCell(g: Graphics, x: number, y: number, w: number, h: number): void {
  g.rect(x, y, w, h).fill(FACE);
  g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: SHADOW, width: 1, alignment: 0 });
  g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: LIGHT, width: 1, alignment: 0 });
}

/** 날씨 그림 왼쪽 x: 전투 창(폭 624) 오른쪽 끝에서 2px 안쪽(양평관 영상 실측 406~622). */
const BATTLE_WEATHER_X = BATTLE_CLIENT_W - 216 - 2;

/** 전투 띠가 비어 있을 때 보이는 칸: 전투 이름·턴 라벨 자리 + 날씨 그림 자리(216×50, 오른쪽 위) [근사: 영상 1686 s]. */
export function battleEmptyCells(): { x: number; y: number; w: number; h: number }[] {
  return [
    { x: 33, y: 35, w: 160, h: 18 },
    { x: 240, y: 35, w: 128, h: 18 },
    { x: BATTLE_WEATHER_X, y: 2, w: 216, h: 50 },
  ];
}

function spacedText(s: string): string {
  // 원작 라벨은 한 칸씩 띄어 쓴 굴림체(「영천 전투」 → 「영 천  전 투」처럼 보인다).
  return s;
}

export class FrameView {
  readonly container = new Container();
  private readonly band = new Graphics();
  private readonly toolbar = new Container();
  private readonly townStrip = new Container();
  private readonly battleStrip = new Container();
  private readonly labelGfx = new Graphics();
  private readonly gaugeGfx = new Graphics();
  private readonly blankGfx = new Graphics();
  private readonly townLeft = this.makeLabelText();
  private readonly townRight = this.makeLabelText();
  private readonly battleName = this.makeLabelText();
  private readonly battleTurn = this.makeLabelText();
  private readonly birdRed = new Sprite();
  private readonly birdBlue = new Sprite();
  private battle = false;
  private toolbarSig = '';
  private rects: ToolbarRect[] = [];
  private pressed: CmdId | null = null;
  private enabled = new Map<CmdId, boolean>();
  private kanyuudo = -1;
  /** 날씨 그림 컨테이너(weatherView.container) — 전투 띠에 붙인다. */
  private weather: Container | null = null;
  private battleReady = false;
  /** 턴 라벨의 빨간 칸(턴/제한 비례, turnBarWidth). 라벨 배경 위·글자 아래. */
  private readonly turnBar = new Graphics();
  private turnBarW = -1;

  private readonly icons: FrameIcons;
  constructor(icons: FrameIcons) {
    this.icons = icons;
    this.container.addChild(this.band, this.toolbar, this.townStrip, this.battleStrip);
    this.townStrip.addChild(this.labelGfx, this.gaugeGfx, this.townLeft, this.townRight, this.birdRed, this.birdBlue);
    this.battleStrip.addChild(this.turnBar, this.battleName, this.battleTurn);
    this.drawTownLabels();
    this.setMode(false);
  }

  private makeLabelText(): Text {
    const t = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily: FONT, fontSize: 13, letterSpacing: 2 }) });
    t.resolution = 2;
    t.anchor.set(0.5, 0.5);
    return t;
  }

  get bandHeight(): number {
    return this.battle ? BATTLE_BAND_H : TOWN_BAND_H;
  }

  get isBattle(): boolean {
    return this.battle;
  }

  attachWeather(c: Container): void {
    this.weather = c;
    c.position.set(BATTLE_WEATHER_X, 2);
    this.battleStrip.addChild(c);
    c.visible = this.battleReady;
  }

  /** 전투 띠 ↔ 마을 띠. */
  setMode(battle: boolean): void {
    if (battle === this.battle && this.band.width > 0) return;
    this.battle = battle;
    const h = this.bandHeight;
    this.band.clear().rect(0, 0, 640, h).fill(FACE);
    // 띠 아래 홈(원작 툴바 아래 경계선).
    this.band.moveTo(0, h - 2).lineTo(640, h - 2).stroke({ color: SHADOW, width: 1, alignment: 0 });
    this.band.moveTo(0, h - 1).lineTo(640, h - 1).stroke({ color: LIGHT, width: 1, alignment: 0 });
    this.townStrip.visible = !battle;
    this.battleStrip.visible = battle;
    this.toolbarSig = '';
    this.rects = toolbarLayout(battle);
    if (battle) this.drawBattleLabels();
  }

  /** 명령 켜짐 상태가 바뀌었을 때만 툴바를 다시 그린다. */
  setEnabled(isEnabled: (cmd: CmdId) => boolean): void {
    let sig = this.battle ? 'b' : 't';
    for (const r of this.rects) {
      const on = isEnabled(r.cmd);
      this.enabled.set(r.cmd, on);
      sig += on ? '1' : '0';
    }
    sig += String(this.pressed);
    if (sig === this.toolbarSig) return;
    this.toolbarSig = sig;
    this.drawToolbar();
  }

  private drawToolbar(): void {
    for (const c of this.toolbar.removeChildren()) c.destroy({ children: true });
    for (const r of this.rects) {
      const on = this.enabled.get(r.cmd) ?? false;
      const down = this.pressed === r.cmd && on;
      const g = new Graphics();
      const { x, y, w, h } = r;
      g.rect(x, y, w, h).fill(FACE);
      if (down) {
        g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: DARK, width: 1, alignment: 0 });
        g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: LIGHT, width: 1, alignment: 0 });
      } else {
        g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: LIGHT, width: 1, alignment: 0 });
        g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: DARK, width: 1, alignment: 0 });
        g.moveTo(x + w - 2, y + 1).lineTo(x + w - 2, y + h - 2).lineTo(x + 1, y + h - 2).stroke({ color: SHADOW, width: 1, alignment: 0 });
      }
      this.toolbar.addChild(g);
      const tex = this.icons.toolbarIcon(this.battle, r.image, !on);
      if (tex) {
        const sp = new Sprite(tex);
        sp.position.set(x + Math.floor((w - tex.width) / 2) + (down ? 1 : 0), y + Math.floor((h - tex.height) / 2) + (down ? 1 : 0));
        this.toolbar.addChild(sp);
      }
    }
  }

  /** 그림(툴바 아이콘·새)이 나중에 읽혔을 때 다음 프레임에 다시 그리게 한다. */
  invalidateArt(): void {
    this.toolbarSig = '';
    this.kanyuudo = -1;
  }

  /** 화면 좌표의 툴바 단추(없으면 null). */
  hitButton(x: number, y: number): ToolbarRect | null {
    return this.rects.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) ?? null;
  }

  isEnabled(cmd: CmdId): boolean {
    return this.enabled.get(cmd) ?? false;
  }

  /** 누름 표시(포인터 다운~업). */
  setPressed(cmd: CmdId | null): void {
    this.pressed = cmd;
    this.toolbarSig = '';
  }

  buttonRects(): readonly ToolbarRect[] {
    return this.rects;
  }

  // ---- 마을 띠 ----

  /** 라벨·게이지가 빈 회색 칸인 띠(승리 뒤 저장 묻기, 영상 1243~1248 s: 칸 테두리만 남는다). */
  setTownBlank(blank: boolean): void {
    if (blank && this.blankGfx.parent !== this.townStrip) {
      const g = this.blankGfx;
      for (const [x, y, w, h] of [[267, 5, 162, 20], [444, 5, 177, 20], [339, 27, GAUGE_W, 8]] as const) {
        g.moveTo(x, y + h - 1).lineTo(x, y).lineTo(x + w - 1, y).stroke({ color: SHADOW, width: 1, alignment: 0 });
        g.moveTo(x + w - 1, y).lineTo(x + w - 1, y + h - 1).lineTo(x, y + h - 1).stroke({ color: LIGHT, width: 1, alignment: 0 });
      }
      this.townStrip.addChild(g);
    }
    this.blankGfx.visible = blank;
    for (const c of [this.labelGfx, this.gaugeGfx, this.townLeft, this.townRight, this.birdRed, this.birdBlue]) c.visible = !blank;
  }

  private drawTownLabels(): void {
    const g = this.labelGfx.clear();
    drawBlueLabel(g, 267, 5, 162, 20);
    drawBlueLabel(g, 444, 5, 177, 20);
    this.townLeft.position.set(267 + 81, 15);
    this.townRight.position.set(444 + 88, 15);
    this.birdRed.position.set(320, 23);
    this.birdBlue.position.set(542, 23);
    this.birdRed.width = this.birdRed.height = 16;
    this.birdBlue.width = this.birdBlue.height = 16;
  }

  /** 마을 라벨: 왼쪽 = 장 제목(0x18 CHAPTER_TITLE), 오른쪽 = 장소(0x17 PLACE_CAPTION). */
  setTownLabels(left: string, right: string): void {
    this.townLeft.text = spacedText(left);
    this.townRight.text = spacedText(right);
  }

  townLabels(): { left: string; right: string } {
    return { left: this.townLeft.text, right: this.townRight.text };
  }

  setKanyuudo(v: number): void {
    if (v === this.kanyuudo) return;
    this.kanyuudo = v;
    const { red } = gaugeSplit(v);
    const x = 339;
    const y = 28;
    const h = 7;
    const g = this.gaugeGfx.clear();
    g.rect(x - 1, y - 1, GAUGE_W + 2, h + 2).fill(SHADOW);
    for (let i = 0; i < h; i++) {
      const k = 1 - Math.abs(i - 2) / 5;
      const r = Math.round(0xb0 + k * 0x4f);
      g.rect(x, y + i, red, 1).fill((r << 16) | (Math.round(0x40 + k * 0x50) << 8) | 0x10);
      g.rect(x + red, y + i, GAUGE_W - red, 1).fill((Math.round(0x20 + k * 0x40) << 16) | (Math.round(0x60 + k * 0x60) << 8) | Math.round(0xc0 + k * 0x3f));
    }
    const rt = this.icons.bird(true);
    const bt = this.icons.bird(false);
    if (rt) this.birdRed.texture = rt;
    if (bt) this.birdBlue.texture = bt;
    this.birdRed.width = this.birdRed.height = 16;
    this.birdBlue.width = this.birdBlue.height = 16;
  }

  // ---- 전투 띠 ----

  private drawBattleLabels(): void {
    const g = new Graphics();
    if (this.battleReady) {
      drawBlueLabel(g, 33, 35, 160, 18);
      drawBlueLabel(g, 240, 35, 128, 18);
    } else {
      // 전투 전 이벤트 동안(라벨·날씨가 비어 있을 때)은 색 없는 회색 움푹한 칸만 남는다(C03·D-B2, 영상 1686 s).
      for (const c of battleEmptyCells()) drawSunkenCell(g, c.x, c.y, c.w, c.h);
    }
    for (const c of this.battleStrip.children.filter((c) => (c as Container & { isLabelBg?: boolean }).isLabelBg)) c.destroy();
    (g as Graphics & { isLabelBg?: boolean }).isLabelBg = true;
    this.battleStrip.addChildAt(g, 0);
    this.battleName.position.set(33 + 80, 44);
    this.battleTurn.position.set(240 + 68, 44);
  }

  /** 첫 「아군 차례」 배너 전에는 라벨·날씨를 비워 둔다(D17). */
  setBattleReady(ready: boolean): void {
    const changed = ready !== this.battleReady;
    this.battleReady = ready;
    if (changed && this.battle) this.drawBattleLabels();
    if (this.weather) this.weather.visible = ready;
    if (!ready) {
      this.battleName.text = '';
      this.battleTurn.text = '';
      this.setTurnBar(0);
    }
  }

  /** 빨간 칸을 폭 w 로 다시 그린다(폭이 바뀔 때만). 라벨 안쪽 왼쪽(241, 36)부터, 높이 16. */
  private setTurnBar(w: number): void {
    if (w === this.turnBarW) return;
    this.turnBarW = w;
    const g = this.turnBar.clear();
    if (w > 0) g.rect(241, 36, w, 16).fill(0xd01010);
  }

  /** 지금 그려진 빨간 칸 폭(px) — 검사용. */
  get turnBarPixels(): number {
    return Math.max(0, this.turnBarW);
  }

  get isBattleReady(): boolean {
    return this.battleReady;
  }

  setBattleInfo(name: string, turn: number, limit: number): void {
    if (!this.battleReady) return;
    this.battleName.text = name;
    this.battleTurn.text = turnLabelText(turn, limit);
    this.setTurnBar(turnBarWidth(turn, limit));
  }

  battleLabels(): { name: string; turn: string } {
    return { name: this.battleName.text, turn: this.battleTurn.text };
  }

  /** 띠 위 클릭을 가로챌 영역(띠 전체). */
  hitArea(): Rectangle {
    return new Rectangle(0, 0, 640, this.bandHeight);
  }
}
