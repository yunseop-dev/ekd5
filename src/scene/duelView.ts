// 일기토 화면(Pixi). PixiRenderer.duel(명령)이 그대로 넘긴다. 그림·시간 계산은 duelPlan.ts(순수), 여기는 그리기와 대기만.
// 원작 화면(`0x44a874` 시작, `0x44532f` 말풍선, `0x4456b4` "VS", `0x4457d3` "승 부", `0x4458f3` 이름, `0x445b8d` 얼굴):
//  틀 624×384(맵 뷰 가운데) — 오른쪽·아래 12px 그림자, 왼쪽·위 8px 테두리. 배경 = LOGO.E5[5](624×384, 전투 팔레트).
//  왼쪽 위 = 0번 편(적 쪽) 얼굴·이름(파랑), 오른쪽 아래 = 1번 편(아군 쪽) 얼굴·이름(빨강). 가운데 띠에 두 장수(원본 2배).
//  말풍선 = MARK.E5 흰 모서리 조각(0x197c0/0x19bc0, 꼬리 0x195c0/0x196c0) + 흰 바탕(색 18) + 검은 글자 3줄.
import { Container, Graphics, Sprite, Text, TextStyle, Texture, TilingSprite } from 'pixi.js';
import type { DuelCommand, DuelFighterInfo, DuelSide } from '../battle/duel.js';
import type { GameFiles } from '../data/fs.js';
import { HybridText, type FontData } from './bitmapFont.js';
import { rgbaTexture } from './dissolve.js';
import { brightenRgba, greyRgba } from '../data/fxBlend.js';
import { type RGB, SCREEN_WHITE, spriteSet, toRGBA, unitGfx } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import {
  DUEL_BALLOON,
  DUEL_BALLOON_H,
  DUEL_BALLOON_W,
  DUEL_BOX,
  DUEL_FACE,
  DUEL_FIGHTER_Y,
  DUEL_TICK,
  type DuelFrame,
  type DuelImg,
  type DuelStage,
  balloonPageWaitMs,
  balloonPages,
  drawX,
  imgSize,
  initialStage,
  planAct,
  planAppear,
  planClash,
  planResult,
} from './duelPlan.js';

export interface DuelViewHooks {
  sleep(ms: number): Promise<void>;
  playSe(id: number, mode: number): void;
  playBgm(track: number): void;
  /** 지금 BGM(스크립트 값, 없으면 −1). 끝날 때 되돌린다. */
  currentBgm(): number;
  /** FACE.E5 엔트리(얼굴 플래그·나이 반영). */
  faceEntry(personId: number): Uint8Array | undefined;
  personName(personId: number): string;
  /** 클릭 횟수(대기 건너뛰기용). */
  clickSeq(): number;
  /** 메시지 속도 0/1/2(없으면 1). */
  messageSpeed(): number;
  /** 시작 화면 바탕 무늬(없으면 MARK.E5 조각). */
  windowTile?(): { key: string; data: Uint8Array } | null;
  /** 원본 비트맵 글꼴(없으면 null). */
  fonts(): FontData | null;
  log(msg: string): void;
}

const fontFamily = ['Malgun Gothic', 'Gulim', 'sans-serif'];
/** 원작 BGM 번호(내부 = 스크립트 값 + 2): 일기토 10, 자세 14 = 21, 자세 15 = 20. */
const BGM_DUEL = 8;
const BGM_ACT14 = 19;
const BGM_ACT15 = 18;

/** 일기토 시작 화면 바탕 타일의 MARK.E5 오프셋(`0x475302`: 0x18dc0 + 0x1b00). */
export const DUEL_PATTERN_OFFSET = 0x1a8c0;

const rgbHex = (c: RGB | undefined): number => (c ? (c[0] << 16) | (c[1] << 8) | c[2] : 0);

/** 인덱스 그림 → 텍스처. flash = 밝히기(`0x432970`), grey = 회색(`0x432e2a`). 0 은 투명(transparent 일 때). */
function makeTexture(indexed: Uint8Array, pal: RGB[], w: number, h: number, transparent: boolean, flash = 0, grey = false): Texture {
  const px = toRGBA(indexed.subarray(0, w * h), pal, transparent ? 0 : undefined);
  let out: Uint8Array = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
  if (grey) out = greyRgba(out, pal);
  if (flash > 0) out = brightenRgba(out, flash, pal);
  return rgbaTexture(out, w, h);
}

interface SideVisual {
  info: DuelFighterInfo;
  setIdx: number;
  face: Sprite;
  name: Text;
  fighter: Sprite;
  balloon: Container;
  balloonText: HybridText;
}

export class DuelView {
  readonly layer = new Container();
  private readonly frameGfx = new Graphics();
  private readonly bg = new Sprite();
  /** 시작 화면(VS) 바탕 무늬: MARK.E5 0x1a8c0 의 48×48 타일(밝은 회색 새 문양)을 틀 안에 깐다(C09). */
  private readonly patternBg = new TilingSprite({ texture: Texture.EMPTY, width: DUEL_BOX.x1 - DUEL_BOX.x0, height: DUEL_BOX.y1 - DUEL_BOX.y0 });
  private readonly vsText: Text;
  private readonly bannerText: Text;
  private pal: RGB[] = [];
  private logo: Uint8Array | null = null;
  private mark: Uint8Array | null = null;
  private mov: Uint8Array[] | null = null;
  private spc: Uint8Array[] | null = null;
  private atk: Uint8Array[] | null = null;
  private loading: Promise<void> | null = null;
  private readonly tex = new Map<string, Texture>();
  private sides: [SideVisual, SideVisual] | null = null;
  private stage: DuelStage | null = null;
  private savedBgm = -1;

  private readonly files: GameFiles;
  private readonly hooks: DuelViewHooks;

  constructor(files: GameFiles, hooks: DuelViewHooks) {
    this.files = files;
    this.hooks = hooks;
    const big = (size: number) =>
      new TextStyle({ fill: SCREEN_WHITE, fontFamily, fontSize: size, fontWeight: 'bold', stroke: { color: 0x000000, width: 6 }, dropShadow: { color: 0x909090, distance: 3, blur: 0, angle: Math.PI / 4, alpha: 1 } });
    this.vsText = new Text({ text: 'VS', style: big(64) });
    this.vsText.anchor.set(0.5);
    this.vsText.position.set((DUEL_BOX.x0 + DUEL_BOX.x1) / 2, (DUEL_BOX.y0 + DUEL_BOX.y1) / 2);
    this.bannerText = new Text({ text: '승 부', style: big(96) });
    this.bannerText.anchor.set(0.5);
    this.bannerText.position.set((DUEL_BOX.x0 + DUEL_BOX.x1) / 2, (DUEL_BOX.y0 + DUEL_BOX.y1) / 2);
    this.bg.position.set(DUEL_BOX.x0, DUEL_BOX.y0);
    this.patternBg.position.set(DUEL_BOX.x0, DUEL_BOX.y0);
    this.patternBg.visible = false;
    this.layer.visible = false;
  }

  /** 개발용(Playwright): 일기토 화면이 떠 있는지. */
  get visible(): boolean {
    return this.layer.visible;
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        const tryLoad = async <T>(name: string, f: (b: Uint8Array) => T): Promise<T | null> => {
          try {
            return f(await this.files.read(name));
          } catch (err) {
            this.hooks.log(`${name} 읽기 실패: ${String(err)}`);
            return null;
          }
        };
        this.logo = await tryLoad('LOGO.E5', (b) => load(b)[5] ?? null);
        this.mark = await tryLoad('MARK.E5', (b) => b);
        this.mov = await tryLoad('UNIT_MOV.E5', load);
        this.spc = await tryLoad('UNIT_SPC.E5', load);
        this.atk = await tryLoad('UNIT_ATK.E5', load);
      })();
    }
    return this.loading;
  }

  private cached(key: string, make: () => Texture | null): Texture | null {
    const hit = this.tex.get(key);
    if (hit) return hit;
    const t = make();
    if (t) this.tex.set(key, t);
    return t;
  }

  private fighterTexture(setIdx: number, img: DuelImg, flash: number, grey: boolean): Texture | null {
    const entries = img.file === 'mov' ? this.mov : img.file === 'spc' ? this.spc : this.atk;
    const size = img.file === 'atk' ? 64 : 48;
    const set = entries?.[setIdx];
    if (!set || set.length < (img.frame + 1) * size * size) return null;
    return this.cached(`${img.file}:${setIdx}:${img.frame}:${flash}:${grey ? 1 : 0}`, () =>
      makeTexture(set.subarray(img.frame * size * size, (img.frame + 1) * size * size), this.pal, size, size, true, flash, grey),
    );
  }

  private faceTexture(personId: number, grey: boolean): Texture | null {
    const entry = this.hooks.faceEntry(personId);
    if (!entry) return null;
    return this.cached(`face:${personId}:${grey ? 1 : 0}`, () => makeTexture(entry.subarray(0, 64 * 80), this.pal, 64, 80, false, 0, grey));
  }

  private patternTexture(): Texture | null {
    const tile = this.hooks.windowTile?.(); // 환경설정에서 고른 창 무늬
    if (tile) return this.cached(`duelPattern:${tile.key}`, () => makeTexture(tile.data, this.pal, 48, 48, false));
    const m = this.mark;
    if (!m || DUEL_PATTERN_OFFSET + 48 * 48 > m.length) return null;
    return this.cached('duelPattern', () => makeTexture(m.subarray(DUEL_PATTERN_OFFSET, DUEL_PATTERN_OFFSET + 48 * 48), this.pal, 48, 48, false));
  }

  private markTexture(offset: number, w: number, h: number): Texture | null {
    const m = this.mark;
    if (!m || offset + w * h > m.length) return null;
    return this.cached(`mark:${offset}`, () => makeTexture(m.subarray(offset, offset + w * h), this.pal, w, h, true));
  }

  private async wait(ms: number): Promise<void> {
    if (ms > 0) await this.hooks.sleep(ms);
  }

  /** 클릭하면 바로 끝나는 대기(`0x42ec06`). */
  private async waitSkippable(ms: number): Promise<void> {
    if (ms <= 0) return;
    const seq = this.hooks.clickSeq();
    let done = false;
    const poll = (async () => {
      while (!done && this.hooks.clickSeq() === seq) await this.hooks.sleep(16);
    })();
    await Promise.race([this.hooks.sleep(ms), poll]);
    done = true;
  }

  // ---- 틀 ----

  /**
   * 틀: 오른쪽·아래 12px 그림자(phase 1 은 `0x19 − i/2`, 배경 뒤는 `0x1f − i`), 왼쪽·위 8px 테두리.
   * 시작 화면 바탕(`0x44a8d6` → `0x4752f2(x, y, 624, 384, 1, 0)`): 다섯째 인자가 1 이면 MARK.E5(버퍼 `0x4b92c8`) 오프셋
   * 0x18dc0 + 0x1b00 = 0x1a8c0 의 48×48 조각을 48 px 간격으로 깐다(`0x4753a0`~`0x4753bf`) [확인: 영상 2371 s 밝은 회색 새 문양].
   */
  private drawFrame(withBackground: boolean): void {
    const g = this.frameGfx.clear();
    const { x0, y0, x1, y1 } = DUEL_BOX;
    const tile = withBackground ? null : this.patternTexture();
    this.patternBg.visible = tile !== null;
    if (tile) this.patternBg.texture = tile;
    else if (!withBackground) g.rect(x0, y0, x1 - x0, y1 - y0).fill({ color: 0x0b1540 });
    for (let i = 0; i < 12; i++) {
      const c = rgbHex(this.pal[withBackground ? 0x1f - i : 0x19 - (i >> 1)]);
      g.rect(x0, y1 - 12 + i, x1 - x0, 1).fill({ color: c });
      g.rect(x1 - 12 + i, y0, 1, y1 - y0).fill({ color: c });
    }
    for (let i = 0; i < 8; i++) {
      const idx = i < 3 ? 0x13 : i < 5 ? 0x11 + i : (i - 5) * 3 + 0x16;
      const c = rgbHex(this.pal[idx]);
      const cut = i >= 5 ? (i - 4) * 3 : 0;
      g.rect(x0 + i, y0 + i, x1 - 1 - cut - (x0 + i), 1).fill({ color: c });
      g.rect(x0 + i, y0 + i, 1, y1 - 1 - cut - (y0 + i)).fill({ color: c });
    }
  }

  // ---- 시작/끝 ----

  private async start(sides: [DuelFighterInfo, DuelFighterInfo]): Promise<void> {
    await this.ensureLoaded();
    this.clear();
    this.layer.visible = true;
    this.stage = initialStage([sides[0].classId, sides[1].classId]);
    const mk = (info: DuelFighterInfo): SideVisual => {
      const face = new Sprite(this.faceTexture(info.personId, false) ?? Texture.EMPTY);
      face.position.set(DUEL_FACE[info.side].x, DUEL_FACE[info.side].y);
      face.visible = false;
      const name = new Text({ text: this.hooks.personName(info.personId), style: new TextStyle({ fill: SCREEN_WHITE, fontFamily, fontSize: 16 }) });
      name.visible = false;
      const fighter = new Sprite();
      fighter.visible = false;
      const balloon = new Container();
      // 원작은 맵 대사와 같은 비트맵 글꼴(영상 2588 s). 글꼴 파일이 없으면 Pixi Text.
      const ink = rgbHex(this.pal[0x1f]);
      const balloonText = new HybridText(this.hooks.fonts(), new TextStyle({ fill: ink, fontFamily, fontSize: 16, lineHeight: 20 }), { fill: ink, lineHeight: 20 });
      balloon.visible = false;
      return { info, setIdx: spriteSet(unitGfx(info.personId, info.classId), info.faction), face, name, fighter, balloon, balloonText };
    };
    this.sides = [mk(sides[0]), mk(sides[1])];
    this.bg.visible = false;
    this.patternBg.visible = false;
    this.layer.addChild(this.patternBg, this.bg, this.frameGfx);
    for (const s of this.sides) {
      this.buildBalloon(s);
      this.layer.addChild(s.face, s.name, s.fighter, s.balloon);
    }
    this.vsText.visible = false;
    this.bannerText.visible = false;
    this.layer.addChild(this.vsText, this.bannerText);

    // `0x44a874`: 틀(무늬 바탕) → BGM → 10틱 → 0번 얼굴·큰 이름 → 20틱 → "VS" → 20틱 → 1번 얼굴·큰 이름 → 75틱.
    this.drawFrame(false);
    this.savedBgm = this.hooks.currentBgm();
    this.hooks.playBgm(BGM_DUEL);
    await this.wait(10 * DUEL_TICK);
    this.showFace(0, true);
    await this.wait(20 * DUEL_TICK);
    this.vsText.visible = true;
    await this.wait(20 * DUEL_TICK);
    this.showFace(1, true);
    await this.wait(75 * DUEL_TICK);
    // 배경(LOGO.E5[5]) → 틀 다시 → 얼굴 둘 → 작은 이름 둘.
    this.vsText.visible = false;
    if (this.logo) {
      this.bg.texture = this.cached('logo5', () => makeTexture(this.logo!, this.pal, 624, 384, false)) ?? Texture.EMPTY;
      this.bg.visible = true;
    }
    this.drawFrame(true);
    this.showFace(0, false);
    this.showFace(1, false);
  }

  /** 얼굴 + 이름(`0x445b8d` + `0x4458f3`). big = 시작 화면의 64px 이름(말풍선 자리), 아니면 얼굴 옆 작은 이름. */
  private showFace(side: DuelSide, big: boolean): void {
    const s = this.sides?.[side];
    if (!s) return;
    s.face.visible = true;
    const nameColor = side === 0 ? [0x3a, 0x3c] : [0x28, 0x2a];
    s.name.style = new TextStyle({
      fill: rgbHex(this.pal[nameColor[0]!]),
      fontFamily,
      fontSize: big ? 56 : 16,
      fontWeight: 'bold',
      stroke: { color: big ? rgbHex(this.pal[0x18]) : SCREEN_WHITE, width: big ? 6 : 3 },
    });
    if (big) {
      s.name.anchor.set(side === 0 ? 0 : 1, 0);
      s.name.position.set(side === 0 ? DUEL_BALLOON[0].x : DUEL_FACE[1].x - 32, DUEL_BALLOON[side].y);
    } else {
      // 얼굴 가운데 아래(0번, 얼굴 y + 88) / 위(1번, 얼굴 y − 24).
      s.name.anchor.set(0.5, 0);
      s.name.position.set(DUEL_FACE[side].x + 32, side === 0 ? DUEL_FACE[0].y + 88 : DUEL_FACE[1].y - 24);
    }
    s.name.visible = true;
  }

  private async end(): Promise<void> {
    // `0x44ba60`~`0x44ba96`: 최대 3초(`0x42ec06(0x1e)`, 누르면 끝) → 맵 다시 그림 → BGM 복귀.
    await this.waitSkippable(3000);
    this.clear();
    this.layer.visible = false;
    this.hooks.playBgm(this.savedBgm >= 0 ? this.savedBgm : 255);
  }

  private clear(): void {
    for (const c of this.layer.removeChildren()) {
      if (c !== this.bg && c !== this.patternBg && c !== this.frameGfx && c !== this.vsText && c !== this.bannerText) c.destroy({ children: true });
    }
    this.frameGfx.clear();
    this.sides = null;
    this.stage = null;
  }

  // ---- 장수 ----

  private async play(frames: DuelFrame[]): Promise<void> {
    for (const fr of frames) {
      for (const se of fr.se ?? []) this.hooks.playSe(se, 1);
      this.drawFighters(fr);
      await this.wait(fr.ms);
    }
  }

  private drawFighters(fr: DuelFrame): void {
    if (!this.sides) return;
    for (const side of [0, 1] as const) {
      const snap = fr.f[side];
      const sp = this.sides[side].fighter;
      if (!snap.img) {
        sp.visible = false;
        continue;
      }
      const t = this.fighterTexture(this.sides[side].setIdx, snap.img, snap.flash, snap.grey);
      if (!t) {
        sp.visible = false;
        continue;
      }
      const size = imgSize(snap.img);
      const x = drawX(snap.x, snap.img);
      const y = snap.img.file === 'atk' ? DUEL_FIGHTER_Y - 16 : DUEL_FIGHTER_Y;
      sp.texture = t;
      sp.scale.set(snap.img.flip ? -2 : 2, 2);
      sp.position.set(snap.img.flip ? x + size : x, y);
      sp.visible = true;
    }
  }

  /** 지금 모습 그대로 한 번 그린다(회색 반영 등). */
  private redraw(): void {
    const st = this.stage;
    if (!st) return;
    this.drawFighters({ f: [0, 1].map((i) => ({ x: st.f[i]!.x, img: st.f[i]!.img, flash: 0, grey: st.f[i]!.grey })) as DuelFrame['f'], ms: 0 });
  }

  // ---- 말풍선 ----

  private buildBalloon(s: SideVisual): void {
    const side = s.info.side;
    const { x, y } = DUEL_BALLOON[side];
    const b = s.balloon;
    b.position.set(x, y);
    const fill = new Graphics().rect(16, 0, DUEL_BALLOON_W - 32, DUEL_BALLOON_H).fill({ color: rgbHex(this.pal[0x12]) || 0xffffff });
    b.addChild(fill);
    const piece = (offset: number, w: number, h: number, px: number, py: number) => {
      const t = this.markTexture(offset, w, h);
      if (!t) return;
      const sp = new Sprite(t);
      sp.position.set(px, py);
      b.addChild(sp);
    };
    piece(0x197c0, 16, 64, 0, 0);
    piece(0x19bc0, 16, 64, DUEL_BALLOON_W - 16, 0);
    // 꼬리: 0번은 왼쪽(얼굴 쪽) x − 16, 1번은 오른쪽 x + 320. 둘 다 y + 24.
    piece(side === 0 ? 0x195c0 : 0x196c0, 16, 16, side === 0 ? -16 : DUEL_BALLOON_W, 24);
    s.balloonText.position.set(16, 5);
    b.addChild(s.balloonText);
  }

  /** `0x44532f`: 빈 글이면 말풍선을 지운다. 3줄씩, 글자마다 1틱(클릭하면 페이지를 바로 채움), 페이지 뒤 자동 대기. */
  private async say(side: DuelSide, text: string, auto: boolean): Promise<void> {
    const s = this.sides?.[side];
    if (!s) return;
    if (text === '') {
      s.balloon.visible = false;
      return;
    }
    s.balloon.visible = true;
    const pages = balloonPages(text);
    for (const page of pages) {
      const full = page.join('\n');
      const seq = this.hooks.clickSeq();
      s.balloonText.text = '';
      for (let i = 1; i <= full.length; i++) {
        if (this.hooks.clickSeq() !== seq) {
          s.balloonText.text = full;
          break;
        }
        s.balloonText.text = full.slice(0, i);
        if (full[i - 1] !== '\n') await this.wait(DUEL_TICK);
      }
      await this.waitSkippable(balloonPageWaitMs(auto, this.hooks.messageSpeed()));
    }
  }

  // ---- 명령 ----

  async run(cmd: DuelCommand, pal: RGB[]): Promise<void> {
    if (cmd.kind === 'start') {
      if (this.pal !== pal) {
        for (const t of this.tex.values()) t.destroy(true);
        this.tex.clear();
        this.pal = pal;
      }
      await this.start(cmd.sides);
      return;
    }
    const st = this.stage;
    if (!st || !this.sides) return;
    switch (cmd.kind) {
      case 'talk':
        // `0x44b600`: 등장(하얗게 → 원래 색 16틱) → 5틱 → 자세(≠0) → 말풍선(자동).
        await this.play(planAppear(st, cmd.side));
        if (cmd.act !== 0) await this.act(cmd.side, cmd.act);
        await this.say(cmd.side, cmd.text, true);
        break;
      case 'say':
        await this.say(cmd.side, cmd.text, cmd.auto);
        break;
      case 'banner':
        // `0x44b175`: 20틱 → "승 부" → 20틱 → 지움 → 10틱.
        await this.wait(20 * DUEL_TICK);
        for (const s of this.sides) s.balloon.visible = false;
        this.bannerText.visible = true;
        await this.wait(20 * DUEL_TICK);
        this.bannerText.visible = false;
        await this.wait(10 * DUEL_TICK);
        break;
      case 'act':
        await this.act(cmd.side, cmd.act);
        break;
      case 'clash':
        await this.play(planClash(st, cmd.side, cmd.family, cmd.k, cmd.s));
        break;
      case 'result': {
        // `0x44b25a`: 20틱 → 진 쪽 장수·얼굴 회색(말풍선은 배경으로 덮여 사라짐) → 20틱.
        const frames = planResult(st, cmd.winner);
        await this.wait(frames[0]?.ms ?? 0);
        const loser: DuelSide = cmd.winner === 0 ? 1 : 0;
        for (const s of this.sides) s.balloon.visible = false;
        const face = this.faceTexture(this.sides[loser].info.personId, true);
        if (face) this.sides[loser].face.texture = face;
        this.redraw();
        await this.wait(frames[1]?.ms ?? 0);
        break;
      }
      case 'end':
        await this.end();
        break;
    }
  }

  private async act(side: DuelSide, act: number): Promise<void> {
    const st = this.stage;
    if (!st) return;
    if (act === 14) this.hooks.playBgm(BGM_ACT14);
    if (act === 15) this.hooks.playBgm(BGM_ACT15);
    await this.play(planAct(st, side, act));
  }
}
