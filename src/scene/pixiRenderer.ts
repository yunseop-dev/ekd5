// PixiJS v8 기반 SceneRenderer 구현. ekd5-scene-notes.md 전체(좌표·대사창·시간 상수).
import { Application, BufferImageSource, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import type { GameFiles } from '../data/fs.js';
import { faceIndexFor, toRGBA, type RGB } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import { parseMaster } from '../data/master.js';
import {
  type Dir,
  type PmapGrid,
  buildPath,
  decodeLinearBgFromEntries,
  decodeTownBgFromEntries,
  gridToBg,
  parsePmapFromEntries,
  personFrameFromEntries,
  poseFrames,
} from '../data/town.js';
import { narrationPutChar, narrationStart, narrationVisibleText } from './narration.js';
import type { SceneRenderer } from './renderer.js';
import type { GameState } from '../vm/state.js';

/** 마을 프레임 주기(기본값) 50ms. ekd5-scene-notes.md 6절 미해결#2 — 기본값을 상수로 둔다. */
export const TOWN_FRAME_MS = 50;
const TYPE_MS = 50; // 글자당 1틱
const FADE_STEP_MS = 50;
const FADE_STEPS = 10;

const BG_W = 640;
const BG_H = 400;
const CANVAS_W = 640;
const CANVAS_H = 480;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** PMPALET.E5 엔트리(이미 Ls12 unpack됨, B,R,G 3바이트×n) -> RGB[256]. gfx.ts palette()와 같은 변환. */
function paletteFromEntry(entry: Uint8Array): RGB[] {
  const n = Math.floor(entry.length / 3);
  const out: RGB[] = [];
  for (let i = 0; i < n; i++) out.push([entry[i * 3 + 1]!, entry[i * 3 + 2]!, entry[i * 3]!]);
  while (out.length < 256) out.push([0, 0, 0]);
  return out;
}

function indexedToTexture(indexed: Uint8Array, pal: RGB[], w: number, h: number, transparentIndex?: number): Texture {
  const rgba = toRGBA(indexed, pal, transparentIndex);
  const source = new BufferImageSource({
    resource: new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength),
    width: w,
    height: h,
    scaleMode: 'nearest',
  });
  return new Texture({ source });
}

interface ActorVisual {
  id: number;
  sprite: Sprite;
  x: number;
  y: number;
  dir: Dir;
  pose: number;
  gfx: number;
  moveToken: number;
}

const fontFamily = ['Malgun Gothic', 'Gulim', 'sans-serif'];

export class PixiRenderer implements SceneRenderer {
  private bgLayer = new Container();
  private bgSprite = new Sprite();
  private actorLayer = new Container({ sortableChildren: true });
  private worldLayer = new Container(); // bgLayer+actorLayer, 화면 (0,40)로 offset
  private uiLayer = new Container();
  private fadeOverlay = new Graphics();

  private mmapEntries: Uint8Array[] | null = null;
  private pmpaletEntries: Uint8Array[] | null = null;
  private pmapEntries: Uint8Array[] | null = null;
  private pmapobjEntries: Uint8Array[] | null = null;
  private faceEntries: Uint8Array[] | null = null;

  private bgCache = new Map<string, Uint8Array>();
  private curPalette: RGB[] = [];
  private curGrid: PmapGrid | null = null;
  private actors = new Map<number, ActorVisual>();
  private personGfxOverride = new Map<number, number>();
  private clickSeq = 0;
  private audioCache = new Map<string, HTMLAudioElement>();
  private bgmTrack: HTMLAudioElement | null = null;
  private bgmTrackNo = -1;

  readonly unimplementedLog: { op: number; name: string; at: number; count: number }[] = [];
  onUnimplemented: ((op: number, name: string, at: number) => void) | null = null;

  private readonly app: Application;
  private readonly files: GameFiles;
  private readonly state: GameState;

  constructor(app: Application, files: GameFiles, state: GameState) {
    this.app = app;
    this.files = files;
    this.state = state;
    this.worldLayer.addChild(this.bgLayer, this.actorLayer);
    this.bgLayer.addChild(this.bgSprite);
    this.worldLayer.position.set(0, 40);
    this.app.stage.addChild(this.worldLayer, this.uiLayer, this.fadeOverlay);
    this.fadeOverlay.rect(0, 0, CANVAS_W, CANVAS_H).fill(0x000000);
    this.fadeOverlay.alpha = 0;
    this.fadeOverlay.eventMode = 'none';
    (this.app.canvas as HTMLCanvasElement).addEventListener('pointerdown', () => {
      this.clickSeq += 1;
    });
  }

  /** DATA.E5/MMAP/PMPALET/PMAP/PMAPOBJ/FACE를 미리 읽어 둔다. */
  async preload(): Promise<void> {
    const dataE5 = await this.files.read('DATA.E5');
    const master = parseMaster(dataE5);
    this.state.loadPersons(master.persons);
    this.mmapEntries = load(await this.files.read('MMAP.E5'));
    this.pmpaletEntries = load(await this.files.read('PMPALET.E5'));
    this.pmapEntries = load(await this.files.read('PMAP.E5'));
    this.pmapobjEntries = load(await this.files.read('PMAPOBJ.E5'));
    this.faceEntries = load(await this.files.read('FACE.E5'));
  }

  // ---- 배경/맵 ----

  async sceneSetup(mode: number, vals: [number, number, number, number]): Promise<void> {
    const norm = (v: number) => (v === 0xffff ? 0 : v);
    if (mode === 0) {
      const v = norm(vals[0]);
      this.drawBackground(`cg:${v}`, () => decodeLinearBgFromEntries(this.mmapEntries!, v), paletteFromEntry(this.pmpaletEntries![v]!));
      this.curGrid = null;
    } else if (mode === 1) {
      const v = norm(vals[1]);
      this.drawBackground(`china:${v}`, () => decodeLinearBgFromEntries(this.mmapEntries!, 114), paletteFromEntry(this.pmpaletEntries![114]!));
      this.curGrid = null;
    } else if (mode === 2) {
      const v = norm(vals[2]);
      this.drawBackground(`town:${v}`, () => decodeTownBgFromEntries(this.mmapEntries!, v), paletteFromEntry(this.pmpaletEntries![v + 40]!));
      this.curGrid = parsePmapFromEntries(this.pmapEntries!, v);
    } else {
      // mode === 3: 전투 맵 — M1 범위 밖, 로그만
      this.logUnimplemented(0x27, 'SCENE_SETUP(전투맵)', -1);
    }
  }

  private drawBackground(key: string, decode: () => Uint8Array, pal: RGB[]): void {
    this.curPalette = pal;
    let indexed = this.bgCache.get(key);
    if (!indexed) {
      indexed = decode();
      this.bgCache.set(key, indexed);
    }
    this.bgSprite.texture = indexedToTexture(indexed, pal, BG_W, BG_H);
  }

  // ---- 인물 ----

  private actorG(personId: number): number {
    const override = this.personGfxOverride.get(personId);
    if (override !== undefined) return override;
    return this.state.persons[personId]?.gfxByte ?? 0;
  }

  private actorTexture(g: number, dir: Dir, frame: number): Texture {
    const indexed = personFrameFromEntries(this.pmapobjEntries!, g, dir, frame);
    return indexedToTexture(indexed, this.curPalette, 48, 64, 0);
  }

  private ensureActor(personId: number, x: number, y: number, dir: Dir, pose: number): ActorVisual {
    let a = this.actors.get(personId);
    if (!a) {
      const sprite = new Sprite();
      sprite.anchor.set(0, 0);
      this.actorLayer.addChild(sprite);
      a = { id: personId, sprite, x, y, dir, pose, gfx: this.actorG(personId), moveToken: 0 };
      this.actors.set(personId, a);
    }
    return a;
  }

  private placeActorVisual(a: ActorVisual, frame: number): void {
    const [bx, by] = gridToBg(a.x, a.y);
    a.sprite.texture = this.actorTexture(a.gfx, a.dir, frame);
    a.sprite.position.set(bx, by - 64);
    a.sprite.zIndex = a.x + a.y;
  }

  placePerson(personId: number, x: number, y: number, dir: number, pose: number): void {
    const d = (dir & 3) as Dir;
    const p = pose > 18 ? 0 : pose;
    const a = this.ensureActor(personId, x, y, d, p);
    a.x = x;
    a.y = y;
    a.dir = d;
    a.pose = p;
    a.gfx = this.actorG(personId);
    this.placeActorVisual(a, poseFrames(p)[0]!);
  }

  personDir(personId: number, dir: number, pose?: number): void {
    const a = this.actors.get(personId);
    if (!a) return;
    a.dir = (dir & 3) as Dir;
    if (pose !== undefined) a.pose = pose;
    this.placeActorVisual(a, poseFrames(a.pose)[0]!);
  }

  personPose(personId: number, pose: number): void {
    const a = this.actors.get(personId);
    if (!a) return;
    a.pose = pose;
    this.placeActorVisual(a, poseFrames(pose)[0]!);
  }

  setPersonGfx(personId: number, gfxByte: number): void {
    this.personGfxOverride.set(personId, gfxByte);
    const a = this.actors.get(personId);
    if (a) {
      a.gfx = gfxByte;
      this.placeActorVisual(a, poseFrames(a.pose)[0]!);
    }
  }

  /** PERSON_MOVE: 양보(블로킹 아님) — 호출 즉시 반환하고, 걷기는 비동기로 진행한다. */
  movePerson(personId: number, x: number, y: number, dir: number): void {
    const a = this.actors.get(personId) ?? this.ensureActor(personId, x, y, (dir & 3) as Dir, 0);
    const token = (a.moveToken += 1);
    const grid = this.curGrid;
    const path = grid ? buildPath(grid, a.x, a.y, x, y) : [];
    void this.animateMove(a, path, (dir & 3) as Dir, token);
  }

  private async animateMove(a: ActorVisual, path: { x: number; y: number; dir: Dir }[], finalDir: Dir, token: number): Promise<void> {
    const frames = [0, 1, 0, 2];
    let fi = 0;
    for (const step of path) {
      if (a.moveToken !== token) return;
      a.x = step.x;
      a.y = step.y;
      a.dir = step.dir;
      a.pose = 0;
      this.placeActorVisual(a, frames[fi % frames.length]!);
      fi += 1;
      await sleep(TOWN_FRAME_MS);
    }
    if (a.moveToken !== token) return;
    a.dir = finalDir;
    this.placeActorVisual(a, 0);
  }

  clearActors(): void {
    for (const a of this.actors.values()) a.sprite.destroy();
    this.actors.clear();
    this.personGfxOverride.clear();
  }

  // ---- 대사/자막 ----

  private dialogBox = new Container();
  private dialogBg = new Graphics();
  private dialogName = new Text({ text: '', style: new TextStyle({ fill: 0xffe08a, fontFamily, fontSize: 16 }) });
  private dialogBody = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 16, lineHeight: 20 }) });
  private dialogFace = new Sprite();
  private dialogInit = false;

  private initDialogBox(): void {
    if (this.dialogInit) return;
    this.dialogInit = true;
    this.dialogBox.addChild(this.dialogBg, this.dialogFace, this.dialogName, this.dialogBody);
    this.uiLayer.addChild(this.dialogBox);
    this.dialogBox.visible = false;
  }

  private async typeInto(textObj: Text, full: string): Promise<void> {
    const startSeq = this.clickSeq;
    textObj.text = '';
    for (let i = 1; i <= full.length; i++) {
      if (this.clickSeq > startSeq) {
        textObj.text = full;
        return;
      }
      textObj.text = full.slice(0, i);
      await sleep(TYPE_MS);
    }
  }

  private async waitAdvance(): Promise<void> {
    const seq = this.clickSeq;
    while (this.clickSeq <= seq) await sleep(16);
  }

  /** 좌우 전역 토글(0x496b68): 화자가 바뀔 때마다 뒤집힌다. 조조(0)는 항상 1(왼쪽). 1=왼쪽, 0=오른쪽. */
  private dialogSide = 1;
  private lastDialogSpeaker: number | undefined;

  private resolveDialogSide(speakerId: number): number {
    if (speakerId === 0) {
      this.dialogSide = 1;
    } else if (this.lastDialogSpeaker !== undefined && speakerId !== this.lastDialogSpeaker) {
      this.dialogSide = this.dialogSide === 1 ? 0 : 1;
    }
    this.lastDialogSpeaker = speakerId;
    return this.dialogSide;
  }

  /** 장수 ID -> FACE.E5 인덱스(faceIndexFor, state.faceFlags/ageStage 반영). */
  private faceIndexForPerson(personId: number): number {
    const base = this.state.persons[personId]?.faceBase ?? 0;
    return faceIndexFor(personId, base, this.state.faceFlags, this.state.ageStage);
  }

  private faceTexture(personId: number): Texture | undefined {
    const entry = this.faceEntries?.[this.faceIndexForPerson(personId)];
    if (!entry) return undefined;
    return indexedToTexture(entry.subarray(0, 64 * 80), this.curPalette.length ? this.curPalette : DEFAULT_PAL, 64, 80);
  }

  async showDialog(speakerId: number | undefined, speakerName: string, body: string): Promise<void> {
    this.initDialogBox();
    const hasFace = speakerId !== undefined && speakerId !== null;
    // 좌우: ekd5-scene-notes.md 3.1. 왼쪽(1) = 창 x16·얼굴 창+8·이름 창+96·본문 창+112.
    // 오른쪽(0) = 창 x176·얼굴 창+376·이름 창+16·본문 창+32.
    const side = hasFace ? this.resolveDialogSide(speakerId) : this.dialogSide;
    const winX = side === 1 ? 16 : 176;
    // 위아래: 화자 액터의 화면 y > 200 → 창 y 56(위), 아니면 278(0x41c632의 328 분기는 [미확인]이라 278 고정).
    const actorY = hasFace ? this.actors.get(speakerId)?.sprite.y ?? 0 : 0;
    const winY = actorY > 200 ? 56 : 278;
    this.dialogBg.clear().rect(0, 0, 448, 96).fill({ color: 0x0b1540, alpha: 1 }).stroke({ color: 0xffe08a, width: 2 });
    this.dialogBox.position.set(winX, winY);
    this.dialogFace.visible = hasFace;
    if (hasFace) {
      const texture = this.faceTexture(speakerId);
      if (texture) this.dialogFace.texture = texture;
      this.dialogFace.position.set(side === 1 ? 8 : 376, 8);
      this.dialogName.position.set(side === 1 ? 96 : 16, 6);
      this.dialogBody.position.set(side === 1 ? 112 : 32, 30);
    } else {
      // 화자를 못 찾은 경우(이름 ID 0xFFFF): 얼굴 없는 기본 오프셋.
      this.dialogName.position.set(16, 6);
      this.dialogBody.position.set(32, 30);
    }
    this.dialogName.text = speakerName;
    this.dialogBox.visible = true;
    await this.typeInto(this.dialogBody, body);
    await this.waitAdvance();
    this.dialogBox.visible = false;
  }

  /** 개발 전용 디버그 헬퍼(main.ts window.__ekd5)용: 현재 대사창 텍스트. */
  debugDialogText(): { name: string; body: string } {
    return { name: this.dialogName.text, body: this.dialogBody.text };
  }

  async showCenterDialog(body: string): Promise<void> {
    this.initDialogBox();
    this.dialogBg.clear().rect(0, 0, 352, 144).fill({ color: 0x0b1540, alpha: 1 }).stroke({ color: 0xffe08a, width: 2 });
    this.dialogBox.position.set(CANVAS_W / 2 - 176, (CANVAS_H - 40 - 90) / 2 - 16);
    this.dialogFace.visible = false;
    this.dialogName.text = '';
    this.dialogBody.position.set(20, 20);
    this.dialogBox.visible = true;
    await this.typeInto(this.dialogBody, body);
    await this.waitAdvance();
    this.dialogBox.visible = false;
  }

  private narrationText = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 16, lineHeight: 24 }) });
  private narrationBg = new Graphics();
  private narrationInit = false;
  private narrationLines: string[] = [''];

  private initNarration(): void {
    if (this.narrationInit) return;
    this.narrationInit = true;
    this.narrationBg.rect(0, 320, CANVAS_W, 80).fill({ color: 0x000000, alpha: 0.6 });
    this.narrationBg.visible = false;
    this.narrationText.position.set(64, 328);
    this.uiLayer.addChild(this.narrationBg, this.narrationText);
  }

  /**
   * NARRATION(0x2c) 띠 한 번. 원본 0x43498f Narration_Print(ekd5-scene-notes.md 3.3.1):
   * - 줄바꿈 ≠ 0 → 먼저 다음 줄(y += 24)
   * - 이어쓰기 = 0, 또는 줄바꿈 뒤 y ≥ 440(4번째 줄) → 띠를 빈 상태로 되돌리고 첫 줄부터
   * - 본문 안 \n은 줄만 바꾼다(넘침 검사 없음). 띠는 3줄(y 368/392/416)만 보인다.
   * 띠 자체는 여기서 지우지 않는다 — SCENE_SETUP(clearNarration)까지 남는다.
   */
  async narrationBand(text: string, continuation: boolean, linebreak: boolean, wait: boolean): Promise<void> {
    this.initNarration();
    this.narrationBg.visible = true;
    this.narrationText.visible = true;
    this.narrationLines = narrationStart(this.narrationLines, continuation, linebreak);
    this.narrationText.text = narrationVisibleText(this.narrationLines);
    const startSeq = this.clickSeq;
    for (const ch of text.replace(/\\n/g, '\n')) {
      narrationPutChar(this.narrationLines, ch);
      if (ch !== '\n' && this.clickSeq === startSeq) await sleep(TYPE_MS);
      this.narrationText.text = narrationVisibleText(this.narrationLines);
    }
    if (wait) await this.waitAdvance();
  }

  /** 띠·글자를 지우고 커서를 첫 줄로. 원본은 SCENE_SETUP이 장면 모드 루프를 다시 들어가며 화면을 새로 그릴 때 사라진다. */
  clearNarration(): void {
    this.narrationLines = [''];
    if (!this.narrationInit) return;
    this.narrationBg.visible = false;
    this.narrationText.visible = false;
    this.narrationText.text = '';
  }

  /** 개발 전용 디버그 헬퍼(main.ts window.__ekd5)용: 하단 띠 상태. */
  debugNarration(): { visible: boolean; text: string } {
    return { visible: this.narrationInit && this.narrationBg.visible, text: this.narrationInit && this.narrationText.visible ? this.narrationText.text : '' };
  }

  private captionText = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 18 }) });
  private captionBg = new Graphics();
  private captionInit = false;

  private initCaption(): void {
    if (this.captionInit) return;
    this.captionInit = true;
    this.uiLayer.addChild(this.captionBg, this.captionText);
    this.captionText.anchor.set(0.5);
    this.captionText.position.set(CANVAS_W / 2, 160);
    this.captionBg.visible = false;
    this.captionText.visible = false;
  }

  private async showCaptionText(text: string): Promise<void> {
    this.initCaption();
    this.captionText.text = text;
    this.captionBg.clear().rect(CANVAS_W / 2 - 120, 136, 240, 48).fill({ color: 0x000000, alpha: 0.7 });
    this.captionBg.visible = true;
    this.captionText.visible = true;
    await sleep(1000);
    this.captionBg.visible = false;
    this.captionText.visible = false;
  }

  async placeCaption(text: string): Promise<void> {
    await this.showCaptionText(text);
  }
  async chapterTitle(text: string): Promise<void> {
    await this.showCaptionText(text);
  }
  async timeCaption(text: string): Promise<void> {
    await this.showCaptionText(text);
  }

  // ---- 장 전환 화면(0x67 CHAPTER_SCREEN) ----

  private chapterScreenBox = new Container();
  private chapterScreenBg = new Graphics();
  private chapterScreenTitle = new Text({ text: '', style: new TextStyle({ fill: 0xffe08a, fontFamily, fontSize: 40, fontWeight: 'bold' }) });
  private chapterScreenSubtitle = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 18 }) });
  private chapterScreenInit = false;

  private initChapterScreen(): void {
    if (this.chapterScreenInit) return;
    this.chapterScreenInit = true;
    this.chapterScreenBg.rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x000000, alpha: 0.92 });
    this.chapterScreenTitle.anchor.set(0.5);
    this.chapterScreenSubtitle.anchor.set(0.5);
    this.chapterScreenTitle.position.set(CANVAS_W / 2, CANVAS_H / 2 - 20);
    this.chapterScreenSubtitle.position.set(CANVAS_W / 2, CANVAS_H / 2 + 28);
    this.chapterScreenBox.addChild(this.chapterScreenBg, this.chapterScreenTitle, this.chapterScreenSubtitle);
    this.chapterScreenBox.visible = false;
    this.app.stage.addChild(this.chapterScreenBox);
  }

  /** CHAPTER_SCREEN(0x67): "제N장" + 부제. 클릭하거나 약 3초가 지나면 닫힌다. */
  async chapterScreen(chapter: number, subtitle: string): Promise<void> {
    this.initChapterScreen();
    this.chapterScreenTitle.text = `제${chapter}장`;
    this.chapterScreenSubtitle.text = subtitle;
    this.chapterScreenBox.visible = true;
    const startSeq = this.clickSeq;
    const deadline = Date.now() + 3000;
    while (this.clickSeq === startSeq && Date.now() < deadline) {
      await sleep(16);
    }
    this.chapterScreenBox.visible = false;
  }

  // ---- 선택지 ----

  private choiceBox = new Container();
  private choiceBg = new Graphics();
  private choiceFace = new Sprite();
  private choiceLabels: Text[] = [];
  private choiceInit = false;

  private initChoice(): void {
    if (this.choiceInit) return;
    this.choiceInit = true;
    this.choiceBox.addChild(this.choiceBg, this.choiceFace);
    this.uiLayer.addChild(this.choiceBox);
    this.choiceBox.position.set(104, (CANVAS_H - 40) / 2 - 48);
    this.choiceBox.visible = false;
  }

  /** 화자 얼굴 15단계 × 50ms 페이드인(ekd5-scene-notes.md 3.5). */
  private async fadeInChoiceFace(): Promise<void> {
    const steps = 15;
    for (let i = 1; i <= steps; i++) {
      this.choiceFace.alpha = i / steps;
      await sleep(FADE_STEP_MS);
    }
    this.choiceFace.alpha = 1;
  }

  async showChoice(lines: string[], speakerId: number): Promise<number> {
    this.initChoice();
    for (const l of this.choiceLabels) l.destroy();
    this.choiceLabels = [];
    this.choiceBg.clear().rect(0, 0, 432, 96).fill({ color: 0x0b1540, alpha: 1 }).stroke({ color: 0xffe08a, width: 2 });
    this.choiceFace.visible = false;
    this.choiceFace.alpha = 0;
    const faceTexture = this.state.persons[speakerId] ? this.faceTexture(speakerId) : undefined;
    if (faceTexture) {
      this.choiceFace.texture = faceTexture;
      this.choiceFace.position.set(8, 8);
      this.choiceFace.visible = true;
      void this.fadeInChoiceFace();
    }
    this.choiceBox.visible = true;
    let resolveChoice!: (i: number) => void;
    const result = new Promise<number>((resolve) => (resolveChoice = resolve));
    lines.slice(0, 3).forEach((line, i) => {
      const label = new Text({ text: `${i + 1}. ${line}`, style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 16 }) });
      label.position.set(112, 30 + i * 20);
      label.eventMode = 'static';
      label.cursor = 'pointer';
      label.on('pointerdown', () => resolveChoice(i));
      this.choiceBox.addChild(label);
      this.choiceLabels.push(label);
    });
    const idx = await result;
    this.choiceBox.visible = false;
    return idx;
  }

  async showMessage(text: string): Promise<void> {
    await this.showCaptionText(text);
  }

  // ---- 시간/페이드 ----

  async wait(ms: number): Promise<void> {
    await sleep(ms);
  }

  async fadeIn(): Promise<void> {
    for (let i = FADE_STEPS; i >= 0; i--) {
      this.fadeOverlay.alpha = i / FADE_STEPS;
      await sleep(FADE_STEP_MS);
    }
    this.fadeOverlay.alpha = 0;
    await sleep(150);
  }

  async fadeOut(): Promise<void> {
    for (let i = 0; i <= FADE_STEPS; i++) {
      this.fadeOverlay.alpha = i / FADE_STEPS;
      await sleep(FADE_STEP_MS);
    }
    this.fadeOverlay.alpha = 1;
  }

  // ---- 소리 ----

  private async loadAudio(name: string): Promise<HTMLAudioElement | null> {
    const cached = this.audioCache.get(name);
    if (cached) return cached;
    try {
      const bytes = await this.files.read(name);
      const blob = new Blob([new Uint8Array(bytes)]);
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      this.audioCache.set(name, audio);
      return audio;
    } catch {
      return null;
    }
  }

  playBgm(track: number): void {
    if (track === 255) {
      this.bgmTrack?.pause();
      this.bgmTrackNo = -1;
      return;
    }
    if (track === this.bgmTrackNo) return;
    this.bgmTrackNo = track;
    void (async () => {
      const name = `track_${String(track).padStart(2, '0')}.ogg`;
      const audio = (await this.loadAudio(name)) ?? (await this.loadAudio(`track_${String(track).padStart(2, '0')}.mp3`));
      this.bgmTrack?.pause();
      if (!audio) return;
      this.bgmTrack = audio;
      audio.loop = true;
      void audio.play().catch(() => undefined);
    })();
  }

  playSe(id: number, mode: number): void {
    const file = id <= 42 ? `SE${String(id).padStart(2, '0')}.WAV` : id <= 136 ? `SE_M_${String(id - 100).padStart(2, '0')}.WAV` : `SE_E_${String(id - 200).padStart(2, '0')}.WAV`;
    if (mode === 255) return; // 정지(개별 채널 추적은 M1 범위 밖)
    void (async () => {
      const audio = await this.loadAudio(file);
      if (!audio) return;
      const el = mode === 0 || mode === 1 || mode === 255 ? audio : (audio.cloneNode(true) as HTMLAudioElement);
      el.loop = mode === 0;
      void el.play().catch(() => undefined);
    })();
  }

  logUnimplemented(op: number, name: string, at: number): void {
    const found = this.unimplementedLog.find((e) => e.op === op);
    if (found) found.count += 1;
    else this.unimplementedLog.push({ op, name, at, count: 1 });
    this.onUnimplemented?.(op, name, at);
  }

  // ---- 전투(스텁) ----

  async showBattleResultOverlay(): Promise<'win' | 'lose'> {
    const overlay = new Container();
    const bg = new Graphics().rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x000000, alpha: 0.85 });
    const title = new Text({ text: '전투 결과 (M1 스텁)', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 20 }) });
    title.position.set(CANVAS_W / 2 - 100, 160);
    const winBtn = new Text({ text: '[ 승리 ]', style: new TextStyle({ fill: 0x9effa0, fontFamily, fontSize: 20 }) });
    winBtn.position.set(CANVAS_W / 2 - 100, 220);
    winBtn.eventMode = 'static';
    winBtn.cursor = 'pointer';
    const loseBtn = new Text({ text: '[ 패배 ]', style: new TextStyle({ fill: 0xff9e9e, fontFamily, fontSize: 20 }) });
    loseBtn.position.set(CANVAS_W / 2 + 20, 220);
    loseBtn.eventMode = 'static';
    loseBtn.cursor = 'pointer';
    overlay.addChild(bg, title, winBtn, loseBtn);
    this.app.stage.addChild(overlay);
    const result = await new Promise<'win' | 'lose'>((resolve) => {
      winBtn.on('pointerdown', () => resolve('win'));
      loseBtn.on('pointerdown', () => resolve('lose'));
    });
    overlay.destroy({ children: true });
    return result;
  }

  showGameOver(): void {
    const overlay = new Container();
    const bg = new Graphics().rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x200000, alpha: 0.9 });
    const title = new Text({ text: 'GAME OVER', style: new TextStyle({ fill: 0xff4040, fontFamily, fontSize: 28 }) });
    title.position.set(CANVAS_W / 2 - 90, 220);
    overlay.addChild(bg, title);
    this.app.stage.addChild(overlay);
  }
}

const DEFAULT_PAL: RGB[] = new Array(256).fill([0, 0, 0]) as RGB[];
