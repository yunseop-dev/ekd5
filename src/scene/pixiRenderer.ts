// PixiJS v8 기반 SceneRenderer 구현. ekd5-scene-notes.md 전체(좌표·대사창·시간 상수).
import { Application, BufferImageSource, Container, Graphics, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import type { GameFiles } from '../data/fs.js';
import { faceIndexFor, toRGBA, type RGB } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import { parseMaster } from '../data/master.js';
import { extractBitmapResource } from '../data/peResources.js';
import {
  type Dir,
  type PmapGrid,
  buildPath,
  decodeLinearBgFromEntries,
  decodeTownBgFromEntries,
  dirTowards,
  gridToBg,
  parsePmapFromEntries,
  personFrameFromEntries,
  poseFrames,
} from '../data/town.js';
import { shouldShowHoverTip } from './hoverTip.js';
import { narrationPutChar, narrationStart, narrationVisibleText } from './narration.js';
import type { SceneRenderer } from './renderer.js';
import type { BattleSession } from '../battle/session.js';
import type { BattlePhaseControls, FreeRoamSession } from '../vm/executor.js';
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

/** 개발 전용 연출 배속(main.ts `?fast=`). 1이면 원본과 같은 실시간, 커지면 WAIT/타이핑/걷기 등
 * 모든 sleep 기반 연출이 그만큼 빨리 끝난다. Playwright 등으로 장면을 빠르게 훑어볼 때만 쓴다 — 실제
 * 플레이 배속 조절 기능이 아니다. */
let devTimeScale = 1;
export function setDevTimeScale(scale: number): void {
  devTimeScale = Math.max(1, scale);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms / devTimeScale));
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
  private mapFaceLayer = new Container();
  private worldLayer = new Container(); // bgLayer+actorLayer+mapFaceLayer, 화면 (0,40)로 offset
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

  // ---- 마을 자유 행동(9절) ----
  private activeMoves = new Map<number, Promise<void>>();
  private talkOriginalDir = new Map<number, Dir>();
  private townPanelVisible = false;
  private townPanelContainer = new Container();
  private townButtons = new Map<string, Container>();
  private freeRoamSession: FreeRoamSession | null = null;
  private freeRoamResolve: (() => void) | null = null;
  private talkBusy = false;
  private sortieForcedIds: number[] = [];
  private exeBytes: Uint8Array | null | undefined; // undefined=아직 안 읽음, null=없음(폴백)
  private buttonTextureCache = new Map<number, Texture | null>();
  private hoverTipBg = new Graphics();
  private hoverTipText = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 13 }) });
  /** 대사창/선택지/출진 선택/장 전환/엔딩 같은 모달이 떠 있는 동안 1 이상(hoverTip.ts shouldShowHoverTip).
   * 출진 확정 시 선택 대화상자 안에서 TALK가 또 열리는 것처럼 중첩될 수 있어 카운터로 센다. */
  private modalDepth = 0;

  // ---- 중국 전도 얼굴(0x29~0x2b) ----
  private mapFaceSlots = new Map<number, { sprite: Sprite; x: number; y: number }>();

  readonly unimplementedLog: { op: number; name: string; at: number; count: number }[] = [];
  onUnimplemented: ((op: number, name: string, at: number) => void) | null = null;

  private readonly app: Application;
  private readonly files: GameFiles;
  private readonly state: GameState;

  constructor(app: Application, files: GameFiles, state: GameState) {
    this.app = app;
    this.files = files;
    this.state = state;
    this.worldLayer.addChild(this.bgLayer, this.actorLayer, this.mapFaceLayer);
    this.bgLayer.addChild(this.bgSprite);
    this.worldLayer.position.set(0, 40);
    this.app.stage.addChild(this.worldLayer, this.uiLayer, this.fadeOverlay);
    this.fadeOverlay.rect(0, 0, CANVAS_W, CANVAS_H).fill(0x000000);
    this.fadeOverlay.alpha = 0;
    this.fadeOverlay.eventMode = 'none';
    this.uiLayer.addChild(this.townPanelContainer, this.hoverTipBg, this.hoverTipText);
    this.hoverTipBg.visible = false;
    this.hoverTipText.visible = false;
    const canvas = this.app.canvas as HTMLCanvasElement;
    canvas.addEventListener('pointerdown', (e) => {
      this.clickSeq += 1;
      this.handleTownPointerDown(e);
    });
    canvas.addEventListener('pointermove', (e) => this.handleTownPointerMove(e));
  }

  /** DATA.E5/MMAP/PMPALET/PMAP/PMAPOBJ/FACE를 미리 읽어 둔다. */
  async preload(): Promise<void> {
    const dataE5 = await this.files.read('DATA.E5');
    const master = parseMaster(dataE5);
    this.state.loadPersons(master.persons);
    // 전투 HP·이동 범위용 병과/이동 표. 지형 격자(HEXZMAP)는 gameLoop 이 첫 S 파일 때 읽는다.
    this.state.loadBattleData(master.classes, master.moveTable, null);
    this.mmapEntries = load(await this.files.read('MMAP.E5'));
    this.pmpaletEntries = load(await this.files.read('PMPALET.E5'));
    this.pmapEntries = load(await this.files.read('PMAP.E5'));
    this.pmapobjEntries = load(await this.files.read('PMAPOBJ.E5'));
    this.faceEntries = load(await this.files.read('FACE.E5'));
  }

  // ---- 배경/맵 ----

  async sceneSetup(mode: number, vals: [number, number, number, number]): Promise<void> {
    this.hideHoverTip(); // 장면이 새로 그려지는 동안 이전 장면의 인물 위 말풍선이 남아있지 않게 한다(Track A 1번).
    const norm = (v: number) => (v === 0xffff ? 0 : v);
    // 모드 1(중국 전도) 재진입 시 8칸을 비운다(`0x43541a`). 다른 모드로 나갈 때도 배경이 통째로 다시 그려지며
    // 얼굴은 화면에 직접 그려진 것이라 사라진다 — 여기서는 스프라이트 레이어라 같은 효과를 내려면 직접 지워야 한다.
    for (const slot of this.mapFaceSlots.values()) slot.sprite.destroy();
    this.mapFaceSlots.clear();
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
    const promise = this.animateMove(a, path, (dir & 3) as Dir, token);
    this.activeMoves.set(personId, promise);
    void promise.finally(() => {
      if (this.activeMoves.get(personId) === promise) this.activeMoves.delete(personId);
    });
  }

  /** 0x1e YIELD_FRAME/마지막 0x32: 걷는 중인 액터가 모두 멈출 때까지 기다린다(ekd5-scene-notes.md 9.0). */
  async waitForActorsIdle(): Promise<void> {
    while (this.activeMoves.size > 0) {
      await Promise.all([...this.activeMoves.values()]);
    }
  }

  /** 말 건 인물을 조조 쪽으로 돌린다(걷지 않음, 방향만). Grid_DirFromTo(`0x42ac2f`). */
  turnTowardHero(personId: number): void {
    const a = this.actors.get(personId);
    if (!a) return;
    this.talkOriginalDir.set(personId, a.dir);
    const hero = this.actors.get(0);
    if (hero) {
      const d = dirTowards(a.x, a.y, hero.x, hero.y);
      if (d !== null) {
        a.dir = d;
        this.placeActorVisual(a, poseFrames(a.pose)[0]!);
      }
    }
  }

  restoreDir(personId: number): void {
    const orig = this.talkOriginalDir.get(personId);
    this.talkOriginalDir.delete(personId);
    const a = this.actors.get(personId);
    if (a && orig !== undefined) {
      a.dir = orig;
      this.placeActorVisual(a, poseFrames(a.pose)[0]!);
    }
  }

  /** 0x31 마을 모드: 인물 제거(`Town_RemovePerson`, 조조였으면 주인공 액터 해제도 겸한다 — Map에서 지우면 충분). */
  removePersonTown(personId: number): void {
    const a = this.actors.get(personId);
    if (a) a.sprite.destroy();
    this.actors.delete(personId);
    this.activeMoves.delete(personId);
    this.hideHoverTip(); // 지워진 인물 위에 말풍선이 남아 있을 수 있다(Track A 1번).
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

  private faceTexture(personId: number, transparent = false): Texture | undefined {
    const entry = this.faceEntries?.[this.faceIndexForPerson(personId)];
    if (!entry) return undefined;
    return indexedToTexture(entry.subarray(0, 64 * 80), this.curPalette.length ? this.curPalette : DEFAULT_PAL, 64, 80, transparent ? 0 : undefined);
  }

  async showDialog(speakerId: number | undefined, speakerName: string, body: string): Promise<void> {
    this.openModal();
    this.initDialogBox();
    const hasFace = speakerId !== undefined && speakerId !== null;
    // 좌우: ekd5-scene-notes.md 3.1. 왼쪽(1) = 창 x16·얼굴 창+8·이름 창+96·본문 창+112.
    // 오른쪽(0) = 창 x176·얼굴 창+376·이름 창+16·본문 창+32.
    const side = hasFace ? this.resolveDialogSide(speakerId) : this.dialogSide;
    const winX = side === 1 ? 16 : 176;
    // 위아래: 화자 액터의 화면 y > 200 → 창 y 56(위), 아니면 278/328(명령 버튼판이 떠 있으면 278, 아니면 328 — `0x41c632`).
    const actorY = hasFace ? this.actors.get(speakerId)?.sprite.y ?? 0 : 0;
    const winY = actorY > 200 ? 56 : this.townPanelVisible ? 278 : 328;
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
    this.closeModal();
  }

  /** 개발 전용 디버그 헬퍼(main.ts window.__ekd5)용: 현재 대사창 텍스트. */
  debugDialogText(): { name: string; body: string } {
    return { name: this.dialogName.text, body: this.dialogBody.text };
  }

  /** 개발 전용 디버그 헬퍼: 인물 이름 말풍선이 지금 보이는지(Track A 1번, Playwright 확인용). */
  debugHoverTipVisible(): boolean {
    return this.hoverTipBg.visible && this.hoverTipText.visible;
  }

  async showCenterDialog(body: string): Promise<void> {
    this.openModal();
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
    this.closeModal();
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
    this.openModal();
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
    this.closeModal();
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
    this.openModal();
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
    this.closeModal();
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

  // ---- 마을 명령 버튼판(0x06 SORTIE_DLG/TOWN_PANEL, ekd5-scene-notes.md 9.0) ----

  /** EKD5.EXE(PE 리소스)에서 버튼 그림을 읽는다. 없으면 null(호출 쪽이 텍스트로 대체). */
  private async getButtonTexture(resId: number): Promise<Texture | null> {
    if (this.buttonTextureCache.has(resId)) return this.buttonTextureCache.get(resId)!;
    try {
      if (this.exeBytes === undefined) {
        try {
          this.exeBytes = await this.files.read('EKD5.EXE');
        } catch {
          this.exeBytes = null;
        }
      }
      const bmp = this.exeBytes ? extractBitmapResource(this.exeBytes, resId, 1042) : null;
      if (!bmp) {
        this.buttonTextureCache.set(resId, null);
        return null;
      }
      const source = new BufferImageSource({
        resource: new Uint8Array(bmp.rgba.buffer, bmp.rgba.byteOffset, bmp.rgba.byteLength),
        width: bmp.width,
        height: bmp.height,
        scaleMode: 'nearest',
      });
      const tex = new Texture({ source });
      this.buttonTextureCache.set(resId, tex);
      return tex;
    } catch {
      this.buttonTextureCache.set(resId, null);
      return null;
    }
  }

  /**
   * 버튼 4개 스펙: 오른쪽→왼쪽(매각 590·구입 540·장비 490·출진 440), y 390~440, 50×50(그림 48×48).
   * 비트맵 리소스 id 341~344는 EKD5.EXE에서 직접 읽어 확인(각 그림에 한글 라벨이 그려져 있다):
   * 341=출진, 342=매각, 343=구입, 344=장비 — 오름차순이 버튼 순서(출진·장비·구입·매각)와 일치하지 않는다[확인, 실제 비트맵으로 대조].
   */
  private readonly townButtonSpecs: { key: string; x: number; resId: number; label: string }[] = [
    { key: 'sell', x: 590, resId: 342, label: '매각' },
    { key: 'buy', x: 540, resId: 343, label: '구입' },
    { key: 'equip', x: 490, resId: 344, label: '장비' },
    { key: 'sortie', x: 440, resId: 341, label: '출진' },
  ];

  private async buildTownButton(spec: { key: string; x: number; resId: number; label: string }): Promise<Container> {
    const c = new Container();
    c.position.set(spec.x, 390);
    const bg = new Graphics().rect(0, 0, 50, 50).fill({ color: 0x1a1a2e, alpha: 0.9 }).stroke({ color: 0xffe08a, width: 1 });
    c.addChild(bg);
    const tex = await this.getButtonTexture(spec.resId);
    if (tex) {
      const sp = new Sprite(tex);
      sp.position.set(1, 1);
      c.addChild(sp);
    } else {
      const t = new Text({ text: spec.label, style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 13 }) });
      t.anchor.set(0.5);
      t.position.set(25, 25);
      c.addChild(t);
    }
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.on('pointerdown', (e) => {
      e.stopPropagation();
      this.onTownButtonClick(spec.key);
    });
    return c;
  }

  /** SORTIE_DLG(0x06): 표시(오른쪽→왼쪽 200ms 간격으로 나타남) 또는 제거. */
  async setTownPanel(visible: boolean, _maxCount: number, forced: number[], _excluded: number[]): Promise<void> {
    this.sortieForcedIds = forced;
    this.hideHoverTip(); // 패널이 사라지거나(히트 테스트 자체가 꺼짐) 새로 뜨는 중에는 말풍선을 보여주지 않는다(Track A 1번).
    if (!visible) {
      this.townPanelVisible = false;
      this.townPanelContainer.removeChildren();
      this.townButtons.clear();
      return;
    }
    this.townPanelVisible = true;
    this.townPanelContainer.removeChildren();
    this.townButtons.clear();
    for (const spec of this.townButtonSpecs) {
      const btn = await this.buildTownButton(spec);
      btn.visible = false;
      this.townPanelContainer.addChild(btn);
      this.townButtons.set(spec.key, btn);
    }
    for (const spec of this.townButtonSpecs) {
      const btn = this.townButtons.get(spec.key)!;
      btn.visible = true;
      await sleep(200);
    }
  }

  private onTownButtonClick(key: string): void {
    if (key === 'sortie') {
      void this.openSortieDialog();
      return;
    }
    const label = this.townButtonSpecs.find((s) => s.key === key)?.label ?? key;
    void this.showCaptionText(`(${label}: 미구현)`);
  }

  /** 출진 버튼 → "장수 선택"(결정/취소). 결정이면 session.sortie()까지 기다려 enterFreeRoam을 resolve한다. */
  private async openSortieDialog(): Promise<void> {
    if (!this.freeRoamSession) return;
    this.openModal();
    this.townPanelContainer.eventMode = 'none';
    const overlay = new Container();
    const bg = new Graphics().rect(0, 0, 320, 220).fill({ color: 0x0b1540, alpha: 1 }).stroke({ color: 0xffe08a, width: 2 });
    const title = new Text({ text: '장수 선택', style: new TextStyle({ fill: 0xffe08a, fontFamily, fontSize: 18 }) });
    title.position.set(16, 12);
    const candidateIds = this.sortieForcedIds.filter((id) => id !== 0 && id !== 0xffff);
    const names = candidateIds.length ? candidateIds.map((id) => this.state.personName(id)).join(', ') : '(목록 없음)';
    const body = new Text({ text: names, style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 14, wordWrap: true, wordWrapWidth: 288 }) });
    body.position.set(16, 48);
    const okBtn = new Text({ text: '[ 결정 ]', style: new TextStyle({ fill: 0x9effa0, fontFamily, fontSize: 16 }) });
    okBtn.position.set(48, 170);
    okBtn.eventMode = 'static';
    okBtn.cursor = 'pointer';
    const cancelBtn = new Text({ text: '[ 취소 ]', style: new TextStyle({ fill: 0xff9e9e, fontFamily, fontSize: 16 }) });
    cancelBtn.position.set(190, 170);
    cancelBtn.eventMode = 'static';
    cancelBtn.cursor = 'pointer';
    overlay.addChild(bg, title, body, okBtn, cancelBtn);
    overlay.position.set(CANVAS_W / 2 - 160, CANVAS_H / 2 - 110);
    this.app.stage.addChild(overlay);
    const decided = await new Promise<boolean>((resolve) => {
      okBtn.on('pointerdown', () => resolve(true));
      cancelBtn.on('pointerdown', () => resolve(false));
    });
    overlay.destroy({ children: true });
    if (!decided) {
      this.townPanelContainer.eventMode = 'static';
      this.closeModal();
      return;
    }
    const session = this.freeRoamSession;
    this.freeRoamSession = null;
    await session!.sortie();
    this.closeModal();
    this.freeRoamResolve?.();
    this.freeRoamResolve = null;
  }

  /** 자유 행동 섹션 진입: 출진 다이얼로그가 session.sortie()를 끝낼 때까지 resolve하지 않는다. */
  async enterFreeRoam(session: FreeRoamSession): Promise<void> {
    this.freeRoamSession = session;
    return new Promise((resolve) => {
      this.freeRoamResolve = resolve;
    });
  }

  private canvasToStage(e: PointerEvent): { x: number; y: number } {
    const canvas = this.app.canvas as HTMLCanvasElement;
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
    const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  }

  /** 모달을 여는 쪽에서 호출: 다음 mousemove를 기다리지 않고 즉시 이름 말풍선을 숨긴다(Track A 1번). */
  private hideHoverTip(): void {
    this.hoverTipBg.visible = false;
    this.hoverTipText.visible = false;
  }

  /** 대사창/선택지/출진 선택/장 전환/엔딩 같은 모달을 열 때 호출(중첩 가능 — 카운터를 올린다). */
  private openModal(): void {
    this.modalDepth += 1;
    this.hideHoverTip();
  }

  private closeModal(): void {
    this.modalDepth = Math.max(0, this.modalDepth - 1);
  }

  /** 48×64 사각형 히트 테스트, 앞쪽(zIndex 큰 쪽)부터. 말풍선 표시 여부는 hoverTip.ts(순수 로직)가 정한다. */
  private hitTestActorAtStage(x: number, y: number): number | null {
    if (!this.townPanelVisible) return null;
    let best: { id: number; z: number } | null = null;
    for (const [id, a] of this.actors) {
      if (id === 0) continue;
      const sx = a.sprite.x;
      const sy = a.sprite.y + 40; // worldLayer offset
      if (x >= sx && x < sx + 48 && y >= sy && y < sy + 64) {
        if (!best || a.sprite.zIndex > best.z) best = { id, z: a.sprite.zIndex };
      }
    }
    const candidate = best?.id ?? null;
    const show = shouldShowHoverTip({ townPanelVisible: this.townPanelVisible, modalOpen: this.modalDepth > 0, hoveredPersonId: candidate });
    return show ? candidate : null;
  }

  private handleTownPointerMove(e: PointerEvent): void {
    const { x, y } = this.canvasToStage(e);
    const hit = this.hitTestActorAtStage(x, y);
    const canvas = this.app.canvas as HTMLCanvasElement;
    if (hit !== null) {
      canvas.style.cursor = 'pointer';
      const a = this.actors.get(hit)!;
      const name = this.state.personName(hit);
      this.hoverTipText.text = name;
      let tipX = a.sprite.x + 48 + 32 - 8;
      if (tipX + this.hoverTipText.width + 8 > CANVAS_W) tipX = a.sprite.x - this.hoverTipText.width - 48;
      let tipY = a.sprite.y + 40 - 32;
      if (tipY < 4) tipY = a.sprite.y + 40 + 68;
      this.hoverTipBg.clear().rect(0, 0, this.hoverTipText.width + 8, 20).fill({ color: 0x000000, alpha: 0.8 });
      this.hoverTipBg.position.set(tipX, tipY);
      this.hoverTipText.position.set(tipX + 4, tipY + 3);
      this.hoverTipBg.visible = true;
      this.hoverTipText.visible = true;
    } else {
      canvas.style.cursor = 'default';
      this.hoverTipBg.visible = false;
      this.hoverTipText.visible = false;
    }
  }

  private handleTownPointerDown(e: PointerEvent): void {
    if (this.talkBusy || !this.freeRoamSession || this.state.gameMode === 0) return;
    const { x, y } = this.canvasToStage(e);
    const hit = this.hitTestActorAtStage(x, y);
    if (hit === null) return;
    const session = this.freeRoamSession;
    this.talkBusy = true;
    void session.talkTo(hit).finally(() => {
      this.talkBusy = false;
    });
  }

  // ---- 중국 전도 얼굴(0x29~0x2b, ekd5-scene-notes.md 9.5) ----

  async mapFaceShow(personId: number, x: number, y: number): Promise<void> {
    if (this.mapFaceSlots.size >= 8) return; // 칸이 다 차면 표시 무시
    const texture = this.faceTexture(personId, true);
    const sprite = new Sprite(texture);
    sprite.position.set(x, y);
    sprite.alpha = 0;
    this.mapFaceLayer.addChild(sprite); // 나중에 표시한 얼굴이 위에 온다(자식 추가 순서 = 그리기 순서)
    this.mapFaceSlots.set(personId, { sprite, x, y });
    const steps = 15;
    for (let i = 1; i <= steps; i++) {
      sprite.alpha = i / steps;
      await sleep(FADE_STEP_MS);
    }
    sprite.alpha = 1;
  }

  async mapFaceMove(personId: number, x: number, y: number): Promise<void> {
    const slot = this.mapFaceSlots.get(personId);
    if (!slot) return;
    const dx = x - slot.x;
    const dy = y - slot.y;
    const n = Math.max(Math.floor(Math.abs(dx) / 4), Math.floor(Math.abs(dy) / 4));
    if (n <= 0) {
      slot.x = x;
      slot.y = y;
      slot.sprite.position.set(x, y);
      return;
    }
    const stepX = dx / n;
    const stepY = dy / n;
    for (let i = 1; i <= n; i++) {
      slot.x += stepX;
      slot.y += stepY;
      slot.sprite.position.set(Math.round(slot.x), Math.round(slot.y));
      await sleep(FADE_STEP_MS);
    }
    slot.x = x;
    slot.y = y;
    slot.sprite.position.set(x, y);
  }

  async mapFaceHide(personId: number): Promise<void> {
    const slot = this.mapFaceSlots.get(personId);
    if (!slot) return;
    const steps = 16;
    for (let i = steps - 1; i >= 0; i--) {
      slot.sprite.alpha = i / steps;
      await sleep(FADE_STEP_MS);
    }
    slot.sprite.destroy();
    this.mapFaceSlots.delete(personId);
  }

  // ---- 동영상/엔딩(0x22 PLAY_MOVIE, 0x0f GAME_END) ----

  /** AVI 파일이 없어 짧은 자막으로 대신한다. */
  async playMovie(n: number): Promise<void> {
    const names = ['LOGO.AVI', 'OPEN.AVI', 'END.AVI'];
    await this.showCaptionText(`(동영상: ${names[n] ?? 'AVI'})`);
  }

  /** GAME_END(0x0f): 엔딩 화면 + "타이틀로" 버튼(실제 AVI·스태프롤은 M1 범위 밖 — 버튼은 새로고침으로 대신한다). */
  async showEnding(n: number): Promise<void> {
    this.openModal(); // 새로고침으로 끝나 closeModal은 필요 없다.
    const overlay = new Container();
    const bg = new Graphics().rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x000000, alpha: 0.92 });
    const title = new Text({ text: `엔딩 ${n}`, style: new TextStyle({ fill: 0xffe08a, fontFamily, fontSize: 28, fontWeight: 'bold' }) });
    title.anchor.set(0.5);
    title.position.set(CANVAS_W / 2, CANVAS_H / 2 - 20);
    const btn = new Text({ text: '[ 타이틀로 ]', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 18 }) });
    btn.anchor.set(0.5);
    btn.position.set(CANVAS_W / 2, CANVAS_H / 2 + 40);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    overlay.addChild(bg, title, btn);
    this.app.stage.addChild(overlay);
    await new Promise<void>((resolve) => {
      btn.on('pointerdown', () => {
        resolve();
        location.reload();
      });
    });
  }

  // ---- 전투(스텁) ----

  async showBattleResultOverlay(): Promise<'win' | 'lose'> {
    this.openModal();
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
    this.closeModal();
    return result;
  }

  // ---- 전투 루프(phase 1 자리표시) ----
  // TODO(다음 단계): 실제 전투 화면(HM 배경·유닛 스프라이트·이동 범위·행동 메뉴·턴 종료 버튼·디버그 즉시 승패 버튼)으로 바꾼다.
  // 지금은 예전 스텁과 똑같이 아군 페이즈 첫머리에 승리/패배 오버레이를 띄우고, 고른 결과를 controls.forceOutcome 으로
  // 넘긴다(= "즉시 승리/패배" 디버그 경로). AI 페이즈는 유닛을 행동 끝으로만 표시한다.

  /** 진행 중인 전투 세션(beginBattle~endBattle). 다음 단계 화면이 그릴 대상. */
  battleSession: BattleSession | null = null;
  /** 현재 페이즈의 조작 핸들 — 디버그 패널/콘솔에서 debugForceBattleOutcome 으로 즉시 승패를 걸 때 쓴다. */
  private battleControls: BattlePhaseControls | null = null;

  beginBattle(session: BattleSession): void {
    this.battleSession = session;
  }

  endBattle(_outcome: 'win' | 'lose'): void {
    this.battleSession = null;
    this.battleControls = null;
  }

  async runBattlePlayerPhase(_session: BattleSession, controls: BattlePhaseControls): Promise<void> {
    this.battleControls = controls;
    try {
      const result = await this.showBattleResultOverlay();
      controls.forceOutcome(result);
    } finally {
      this.battleControls = null;
    }
  }

  async runBattleAiPhase(kind: 'ally' | 'enemy', session: BattleSession, _controls: BattlePhaseControls): Promise<void> {
    session.finishAiUnits(kind);
  }

  /** 디버그 훅: 진행 중인 전투 페이즈에 즉시 승리/패배를 건다(페이즈 밖이면 false). */
  debugForceBattleOutcome(result: 'win' | 'lose'): boolean {
    if (!this.battleControls) return false;
    this.battleControls.forceOutcome(result);
    return true;
  }

  /** GAME_OVER(0x0e, BattleDefeatSignal): "재시작"(같은 전투 스텁을 다시 선택) 또는 "그만두기"(halt). */
  async showGameOver(): Promise<'retry' | 'quit'> {
    this.openModal();
    const overlay = new Container();
    const bg = new Graphics().rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x200000, alpha: 0.9 });
    const title = new Text({ text: 'GAME OVER', style: new TextStyle({ fill: 0xff4040, fontFamily, fontSize: 28 }) });
    title.anchor.set(0.5);
    title.position.set(CANVAS_W / 2, 200);
    const retryBtn = new Text({ text: '[ 재시작 ]', style: new TextStyle({ fill: 0x9effa0, fontFamily, fontSize: 18 }) });
    retryBtn.position.set(CANVAS_W / 2 - 100, 260);
    retryBtn.eventMode = 'static';
    retryBtn.cursor = 'pointer';
    const quitBtn = new Text({ text: '[ 그만두기 ]', style: new TextStyle({ fill: 0xff9e9e, fontFamily, fontSize: 18 }) });
    quitBtn.position.set(CANVAS_W / 2 + 20, 260);
    quitBtn.eventMode = 'static';
    quitBtn.cursor = 'pointer';
    overlay.addChild(bg, title, retryBtn, quitBtn);
    this.app.stage.addChild(overlay);
    const result = await new Promise<'retry' | 'quit'>((resolve) => {
      retryBtn.on('pointerdown', () => resolve('retry'));
      quitBtn.on('pointerdown', () => resolve('quit'));
    });
    overlay.destroy({ children: true });
    this.closeModal();
    return result;
  }
}

const DEFAULT_PAL: RGB[] = new Array(256).fill([0, 0, 0]) as RGB[];
