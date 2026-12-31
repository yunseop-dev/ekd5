// PixiJS v8 기반 SceneRenderer 구현. ekd5-scene-notes.md 전체(좌표·대사창·시간 상수).
import { Application, BufferImageSource, Container, Graphics, Rectangle, Sprite, Text, TextStyle, Texture } from 'pixi.js';
import type { GameFiles } from '../data/fs.js';
import { attackCells, attackEffectArea } from '../battle/attackRange.js';
import { runAiPhase, itemUseReject, resolveItemUse, resolveTacticCast, type AiHooks, type TacticCastResult } from '../battle/battleActions.js';
import { type AttackResult, type StrikeResult, attackCommand } from '../battle/combat.js';
import { computeCombatStats, terrainEffect } from '../battle/combatStats.js';
import { atkFrame, facingToward, spcFacingFrame } from '../battle/facing.js';
import { resolveConsumable, equipEffectValue, isBattleUsableItem, itemPowerAtLevel, statOf } from '../battle/items.js';
import type { MoveRangeResult } from '../battle/move.js';
import { MSG_RECALL_SELF, RECALL_TACTIC_ID, mpCost, tacticCastReject, tacticFiltersByFaction, tacticNoCandidateMessage, tacticPickCell, tacticPicksAllies, tacticTargetCells, tacticTargetTerrainReject } from '../battle/tactics.js';
import { PickMode, noPickCandidateMessage, pickCellsWithSelf, pickModeTargetsAllies, pickTargetCell } from '../battle/targetPick.js';
import { AILMENT_NAMES, Ailment, type BattleUnit, type Direction, Faction, NO_PERSON, UnitStatus, isAllySide } from '../battle/types.js';
import { TERRAIN_NAMES, expandBattleMap, hmFileName } from '../data/battleMap.js';
import { decodeItemIconFromEntries, faceIndexFor, SCREEN_WHITE, screenPalette, spriteSet, toRGBA, unitGfx, type RGB } from '../data/gfx.js';
import { FADE_FULL } from '../data/fxBlend.js';
import { load } from '../data/ls12.js';
import { parseMaster } from '../data/master.js';
import { extractBitmapResource, extractIconResource, imageListMaskedRgba } from '../data/peResources.js';
import { readExeOnce } from '../data/exeFile.js';
import { conditionsMenuText } from './conditionsText.js';
import { type MessageBox, messageBox, openLoadDialog, openSaveDialog, type SaveDialogStore } from './saveDialog.js';
import { APP_TITLE, GAME_OVER_PICTURE, GAME_OVER_SE, GAME_OVER_TEXT, GAME_OVER_WAIT_MS, LOGO_PICTURE_Y, START_MENU_BGM, StartMenuItem, TITLE_PICTURE, openStartMenuWindow } from './gameOverScreen.js';
import { CLOSING_PICTURE, ENDING_BGM, ENDING_WAIT, type EndingPerson, PRODUCER_TEXTS, STAFF_PICTURE, STAFF_SUBTITLE, STAFF_TITLE, endingPersonOrder, staffPages } from './endingPlan.js';
import { EndingView } from './endingView.js';
import { buildSortieRoster } from '../town/sortieModel.js';
import { CLASS_NAMES } from '../town/personSheet.js';
import type { TownScreenHost } from './town/host.js';
import { openSortieScreen } from './town/sortieScreen.js';
import { withTownInputBlocked } from './town/townInputGate.js';
import { STORAGE_FULL_TEXT, type UnstoredCopy, openBuyScreen, openForcedSellScreen, openSellScreen } from './town/shopScreen.js';
import { TownOrderFlags, type TownOrderKind } from '../town/shop.js';
import { openEquipScreen } from './town/equipScreen.js';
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
import {
  BATTLE_CLIENT_H,
  BATTLE_CLIENT_W,
  BATTLE_VIEW_H,
  BATTLE_VIEW_W,
  BATTLE_VIEW_X,
  BATTLE_VIEW_Y,
  CELL_PX,
  EDGE_SCROLL_STEP_MS,
  type SpriteFrame,
  battlePalette,
  cellToStage,
  cellVisible,
  walkFollowScroll,
  clampScroll,
  edgeCursorGroup,
  edgeScrollDir,
  edgeScrollStep,
  lPath,
  phaseStartFocusCell,
  scrollStepToward,
  scrollToCenter,
  scrollToInclude,
  stageToCell,
  stepDirection,
  turnCounterText,
  unitStillFrame,
  unitWalkFrame,
} from './battleView.js';
import { BattleFxView } from './battleFxView.js';
import { GateView } from './gateView.js';
import { type CoverMark, UnitCover, boatMark } from './unitCover.js';
import { UnitColor, unitDimmed } from './unitColor.js';
import { BattleClock } from './battleClock.js';
import { type FxFrame, UnitPresenceView } from './unitPresenceView.js';
import { APPEAR_LEVELS, VANISH_LEVELS, dissolve } from './dissolve.js';
import { DuelView } from './duelView.js';
import { createDimFilter, createFadeFilter, setDim, setFadeStep } from './fxBlendFilter.js';
import { isArcherClass, walkSe, walkTicks } from './duelPlan.js';
import { WeatherView } from './weatherView.js';
import { DialogSkin } from './dialogWindows.js';
import { type BalloonTailKind, CHOICE_INNER, DIALOG_COLORS, WAIT_CURSOR, battleBalloonLayout, centerDialogPos, choiceLineText, choiceWindowPos, dialogInnerLayout, SpeakerSide, stripBannerLayout, talkIconPlacement, townDialogWindowY } from './dialogLayout.js';
import { displayName } from './displayName.js';
import { MapOverlay, shadowText } from './mapOverlay.js';
import { conditionsPlan, startBannerPlan, turnBannerPlan } from './turnBanner.js';
import { SAVE_PROMPT_TEXT, VictoryScreenLog, victoryPlan } from './victoryScreen.js';
import { BATTLE_PREPARE_SE, BATTLE_TITLE_HOLD_MS, BATTLE_TITLE_LOGO, BATTLE_TITLE_Y, battleTitleText, chapterScreenPlan } from './battleTitleCard.js';
import { CURSOR_GROUPS, gameCursor } from './gameCursor.js';
import { ToolTipView } from './hud/toolTip.js';
import { cursorCss, extractGroupCursor } from './waitCursor.js';
import { currentWeatherKind, hasLearnedTactic, learnedTacticIds, type WeatherChange } from '../battle/weather.js';
import { type TargetArea, targetAreaCenter, targetAreaOf } from '../vm/battleMiscOps.js';
import { paginateDialogBody } from '../vm/dialog.js';
import { audioSettings } from './audioSettings.js';
import { SeChannel, type SeMode } from './seChannel.js';
import { getUserBgmFiles, userBgmFileCandidates } from './bgmFolder.js';
import { HybridText, loadFontData, type FontData } from './bitmapFont.js';
import { presentClassUp, presentLevelUps } from '../vm/levelUpFx.js';
import { itemUseMeff, presentItemUse } from '../vm/itemUseFx.js';
import { attackDisplayStart, presentAttackExp, presentGrowth, presentStrikeResult, withDisplayState } from '../vm/resultFx.js';
import { NAME_TIP_H, NAME_TIP_STYLE, nameTipPosition, shouldShowHoverTip } from './hoverTip.js';
import { applyCanvasClip, CLIENT_SIZE, visibleCanvasSize } from './hud/canvasClip.js';
import { buildLootStrip, lootTileTexture } from './hud/lootStrip.js';
import { poisonTintOn, scrollToCellCentered } from './unitAnim.js';
import { NARRATION_H, NARRATION_TEXT_Y, NARRATION_Y, NARRATION_DARKEN_STEP_MS, NARRATION_DIM_LEVELS, narrationPutChar, narrationStart, narrationVisibleText } from './narration.js';
import type { BattleViewState, ResultGains, SceneRenderer, StartMenuChoice, TacticFxStep, TownViewState, TutorialDemo, UnitFxStep } from './renderer.js';
import { presentTactic, presentTacticCaster, tacticDisplayStart } from '../vm/tacticFx.js';
import { presentStrikeLead, swingSe } from '../vm/attackFx.js';
import { type StrikeReaction, strikePlan } from './strikePlan.js';
import type { BattleSession } from '../battle/session.js';
import type { DuelCommand } from '../battle/duel.js';
import type { BattlePhaseControls, FreeRoamSession } from '../vm/executor.js';
import type { GameState } from '../vm/state.js';
import { ENDING_COUNT } from '../vm/systemRecord.js';
import { HudAssets, rgbaTexture } from './hud/assets.js';
import { type TacticInfoHost, openTacticInfo, tacticInfoData } from './tacticInfo.js';
import { openTerrainListWindow } from './terrainList.js';
import { Cmd, type CmdId, commandEnabled, type UiModeInput } from './hud/commands.js';
import { FrameView } from './hud/frameView.js';
import { battleTitleFor } from './battleTitle.js';
import { type DialogType, getSettings, resetSettings } from './hud/gameSettings.js';
import { MinimapView, type MinimapHost } from './hud/minimapView.js';
import { MinimapWindow, type Rect } from './hud/minimapWindow.js';
import { openGeneralListWindow, openItemListWindow, openSettingsWindow, openTreasureWindow, openVersionWindow, type WindowHost } from './hud/windows.js';
import { type GeneralInfoHost, GeneralInfoWindow, generalInfoData, partyInfoData } from './battleUi/generalInfo.js';
import { itemInfoData, openItemInfo } from './itemInfo.js';
import type { GeneralRow } from '../town/generalList.js';
import { rosterIds } from '../town/personSheet.js';
import { ACTION_MENU_H, ACTION_MENU_W, battleMenuPosition, buildActionMenu, buildTableWindow, type MenuArt, type MenuChild, type TableWindow, tacticEffectName } from './battleUi/menus.js';
import { attackPreview, itemPreview, tacticPreview } from './battleUi/preview.js';
import { POPUP_CELLS_W, popupCell, popupCellsH, popupContent, resultExpValues, resultFrames, type PopupContent, type PopupKind } from './battleUi/unitPopup.js';
import { UnitPopupView } from './battleUi/unitPopupView.js';
import { BattleArt } from './battleUi/battleArt.js';
import { popupText } from './battleUi/popupText.js';
import { TerrainPopupView } from './battleUi/terrainPopupView.js';
import { terrainPopupContent, terrainPopupPosition } from './battleUi/terrainPopup.js';
import { cursorAreaCells, rangeColorIndex, type RangeKind } from './battleUi/rangeTint.js';
import { EQUIP_LEVEL_WINDOW, equipLevelTexts } from './equipLevelWindow.js';
import { dialogTextAtOnce, dialogWaitMs, narrationWaitMs, stripWaitMs, waitLevel } from './messageWait.js';
import { moveClickOutcome, reachedCells, unitRefuseMessage } from './battleUi/moveClick.js';
import { INITIAL_SORT, type SortedColumn, compareItems, compareTactics, sortByColumn } from '../town/listSort.js';
import { BATTLE_ITEM_COLUMNS, BATTLE_ITEM_WIN_W, battleItemRows } from './battleUi/itemList.js';
import { loadSmlmap } from '../data/battleMap.js';
import { LoadGameSignal } from '../vm/loadGame.js';
import { DialogFocus, type FocusControl } from './town/dialogFocus.js';
import { cancelTopInfoWindow, isDraggingInfoWindow, listKeyTarget, setDialogPointer, setDialogSound, setDialogWait, setGaugeTile, setModelessWindow, setRowPattern, setTextShadow, setWindowClientWidth, setWindowPattern } from './town/winKit.js';

/** 마을 프레임 주기(기본값) 50ms. ekd5-scene-notes.md 6절 미해결#2 — 기본값을 상수로 둔다. */
export const TOWN_FRAME_MS = 50;
const TYPE_MS = 50; // 글자당 1틱
const FADE_STEP_MS = 50;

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

/** 팔레트 번호 → 0xRRGGBB(없으면 fallback). */
function rgbOf(pal: RGB[], idx: number, fallback: number): number {
  const c = pal[idx];
  return c ? (c[0] << 16) | (c[1] << 8) | c[2] : fallback;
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

/** 전투 유닛 화면 상태. anim 이 있으면(걷는 중) 모델 대신 이 위치·걷기 프레임으로 그린다. */
interface BattleUnitVisual {
  sprite: Sprite;
  /** cell = 유닛이 아직 서 있는 칸(한 칸을 다 걸은 뒤에 바뀐다). 지형 가림(unitCover.ts)이 이 칸을 본다. */
  anim: { px: number; py: number; dir: Direction; step: number; cell: { x: number; y: number } } | null;
  /** 대하 위 나룻배(유닛 바로 앞에 겹친다). */
  boat: Sprite | null;
  /** 마지막으로 정지 상태로 그린 칸(스크립트 이동 연출의 출발점). */
  lastX: number;
  lastY: number;
}

interface BattleHitArea {
  x: number;
  y: number;
  w: number;
  h: number;
  /** 단추·목록 줄·스크롤 막대. null = 창 바탕. */
  child: MenuChild | null;
}

/**
 * 아군 페이즈 UI 상태(phase 2b 로 tactic-pick/tactic-target/item-pick/item-target 추가):
 * idle(유닛 고르기) → selected(이동 범위) → moving → menu(행동 메뉴)
 *   ↔ attack(공격 범위, 클릭한 칸에 적이 있으면 즉시 실행)
 *   ↔ tactic-pick(책략 목록) → tactic-target(사정 범위 표시, 클릭하면 바로 시전)
 *   ↔ item-pick(주머니 목록) → item-target(아군 범위, 클릭하면 바로 사용)
 * → busy(실행·연출 중, 페이즈 루프가 markActionDone + unitActionDone 처리. 행동 없이 놓으면 unitDeselected 만 처리).
 */
interface PlayerPhaseUi {
  mode: 'idle' | 'terrain' | 'inspect' | 'selected' | 'moving' | 'menu' | 'attack' | 'tactic-pick' | 'tactic-target' | 'item-pick' | 'item-target' | 'busy';
  slot: number | null;
  range: MoveRangeResult | null;
  /** 이동 전 자리(메뉴에서 취소하면 되돌린다). */
  origin: { x: number; y: number; dir: Direction; moveDone: boolean } | null;
  /** "대기"를 고른 유닛(페이즈 루프가 markActionDone + unitActionDone 처리). */
  pendingWait: number | null;
  /** 행동 없이 놓은 유닛(취소·살펴보기 끝). 페이즈 루프가 unitDeselected(트리거 한 번)를 처리한 뒤 다시 입력을 받는다. */
  pendingDeselect: number | null;
  endRequested: boolean;
  /** 「불러오기」에서 고른 슬롯. 입력 대기를 LoadGameSignal 로 끝낸다. */
  loadSlot: number | null;
  /** tactic-pick/tactic-target 동안 고른 책략 id. */
  tacticId: number | null;
  /** item-pick/item-target 동안 고른 아이템 id. */
  itemId: number | null;
  /** attack/tactic-target 에서 지금 보여주는 사정 범위(클릭 유효성 검사용). */
  actionCells: { x: number; y: number }[] | null;
}

/** 대상 칸을 고르는 상태(`0x45731d`). 끝나면 커서를 지운다(`0x4576a0`). */
const TARGET_MODES: ReadonlySet<string> = new Set(['attack', 'tactic-target', 'item-target']);

/** 메시지 상자 아이콘(대화상자 339·340 의 「#137」). 전장 지도 창의 제목 그림도 같다(`0x461c78`). */
const MESSAGE_ICON_ID = 137;

/** 전투 걷기 한 틱(`0x4036a0(1)`). */
const BATTLE_WALK_TICK_MS = 50;

const fontFamily = ['Malgun Gothic', 'Gulim', 'sans-serif'];

export class PixiRenderer implements SceneRenderer {
  private bgLayer = new Container();
  private bgSprite = new Sprite();
  private actorLayer = new Container({ sortableChildren: true });
  private mapFaceLayer = new Container();
  private worldLayer = new Container(); // bgLayer+actorLayer+mapFaceLayer, 화면 (0,40)로 offset
  private uiLayer = new Container();
  /** 화면 전체 페이드. 보이는 동안 밑의 화면을 읽어 어둡게 바꾼다(setFade). */
  private fadeOverlay = new Graphics();
  private readonly fadeFilter = createFadeFilter();

  private mmapEntries: Uint8Array[] | null = null;
  private pmpaletEntries: Uint8Array[] | null = null;
  private pmapEntries: Uint8Array[] | null = null;
  private pmapobjEntries: Uint8Array[] | null = null;
  private faceEntries: Uint8Array[] | null = null;

  private bgCache = new Map<string, Uint8Array>();
  // preload()가 PMPALET.E5 0번으로 바로 채운다 — drawBackground(마을/중국 배경)가 아직 한 번도 안 불렸어도
  // (예: "이어하기"로 전투 시나리오 경계에서 바로 재개) 얼굴 텍스처가 DEFAULT_PAL(검정)로 폴백하지 않게.
  private curPalette: RGB[] = [];
  private curGrid: PmapGrid | null = null;
  private actors = new Map<number, ActorVisual>();
  private personGfxOverride = new Map<number, number>();
  private clickSeq = 0;
  /** 마우스 단추를 누르고 있는 중(`0x42ebc0` 이 떼기를 기다린다). */
  private pointerHeld = false;
  private audioCache = new Map<string, HTMLAudioElement>();
  /** 데이터 폴더에 없던 소리 파일 이름(BGM track_NN.ogg/mp3 등). 데이터 폴더는 세션 동안 바뀌지 않으니 다시 묻지 않는다 —
   * 예전에는 PLAY_BGM 이 트랙을 바꿀 때마다 같은 404 를 되풀이했다(영천~사수관 한 판에 28건). */
  private readonly missingAudio = new Set<string>();
  private readonly seChannel = new SeChannel((file) => this.loadAudio(file), () => getSettings().se);
  private bgmTrack: HTMLAudioElement | null = null;
  private bgmTrackNo = -1;
  /** playBgm 요청 세대 번호(소리 섹션 경쟁 상태 방지 — 아래 playBgm 주석). */
  private bgmRequestId = 0;

  // ---- 마을 자유 행동(9절) ----
  private activeMoves = new Map<number, Promise<void>>();
  private talkOriginalDir = new Map<number, Dir>();
  private townPanelVisible = false;
  private townPanelContainer = new Container();
  private townButtons = new Map<string, Container>();
  private freeRoamSession: FreeRoamSession | null = null;
  private freeRoamResolve: (() => void) | null = null;
  private freeRoamReject: ((signal: LoadGameSignal) => void) | null = null;
  private talkBusy = false;
  private exeBytes: Uint8Array | null | undefined; // undefined=아직 안 읽음, null=없음(폴백)
  private buttonTextureCache = new Map<number, Texture | null>();
  // ---- 구입/매각/장비(town-shop M2, ekd5-scene-notes.md 9.8) ----
  private itemE5Entries: Uint8Array[] | null = null;
  private itemIconTextureCache = new Map<number, Texture | null>();
  private hoverTipBg = new Graphics();
  private hoverTipText = new Text({ text: '', style: new TextStyle({ fill: NAME_TIP_STYLE.text, fontFamily, fontSize: 13 }) });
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

  // ---- 원작 창 틀(D16~D19): 툴바·전투/마을 띠·전장 지도·유닛 팝업 ----
  private readonly hudAssets: HudAssets;
  readonly frame: FrameView;
  private readonly minimap: MinimapView;
  private readonly minimapWindow: MinimapWindow;
  private readonly unitPopup: UnitPopupView;
  /** 빈 칸 커서 지형 팝업(D-B3). */
  private readonly terrainPopup: TerrainPopupView;
  /** 전투 맵 UI 그림(범위 체크 무늬·MARK 아이콘·MgcIcon.dll). */
  private readonly battleArt: BattleArt;
  /** UNIT_BLINK·튜토리얼 등 연출이 띄운 팝업(마우스 이동으로 덮어쓰지 않는다). */
  private popupLock = false;
  private popupHideTimer: ReturnType<typeof setTimeout> | null = null;
  private blinkGfx = new Graphics();
  /** 장소 라벨(D19): 왼쪽 = 장 제목, 오른쪽 = 장소. */
  private townLabelLeft = '';
  private townLabelRight = '';
  /** 첫 「아군 차례」 배너 전에는 전투 띠를 비워 둔다(D17). */
  private battleStripReady = false;
  /** 메뉴·툴바에서 연 창이 떠 있다. */
  private hudWindowOpen = false;
  /** 마지막 아이템 획득 유닛(아이템 획득 양피지 띠 자리, D30). */

  constructor(app: Application, files: GameFiles, state: GameState) {
    this.app = app;
    this.files = files;
    this.state = state;
    this.dialogSkin = new DialogSkin((name) => this.files.read(name));
    this.mapOverlay = new MapOverlay({
      sleep,
      clickSeq: () => this.clickSeq,
      palette: () => (this.battlePal.length ? this.battlePal : this.windowPalette()),
      view: () => ({ x: BATTLE_VIEW_X, y: BATTLE_VIEW_Y, w: BATTLE_VIEW_W, h: BATTLE_VIEW_H }),
      client: () => ({ x: 0, y: 0, w: BATTLE_CLIENT_W, h: BATTLE_CLIENT_H }),
      timeScale: () => devTimeScale,
      lootStrip: (name) => this.lootStripView(name),
      playBgm: (track) => this.playBgm(track),
    });
    this.worldLayer.addChild(this.bgLayer, this.actorLayer, this.mapFaceLayer);
    this.bgLayer.addChild(this.bgSprite);
    this.worldLayer.position.set(0, 40);
    this.hudAssets = new HudAssets(files);
    this.frame = new FrameView({
      toolbarIcon: (battle, image, disabled) => this.hudAssets.toolbarIcon(battle, image, disabled),
      bird: (red) => this.hudAssets.bird(red),
      strip: () => ({ fonts: this.fontData ?? null, pal: this.windowPalette(), mark: this.hudAssets.markBytes() }),
    });
    const minimapHost: MinimapHost = {
      grid: () => this.battleGrid(),
      scroll: () => this.battleScroll,
      units: () => this.battleViewSession?.units ?? [],
      setScroll: (x, y) => this.setBattleScroll(x, y),
      screen: () => this.minimapWindow.screen(),
      acceptsInput: () => this.minimapAcceptsInput(),
    };
    this.minimap = new MinimapView(minimapHost);
    this.minimapWindow = new MinimapWindow(this.app.canvas as HTMLCanvasElement, this.minimap, minimapHost, () => {
      audioSettings.unlock();
      this.generalInfo.setActive(false);
    }, () => this.handleMinimapRightClick());
    this.unitPopup = new UnitPopupView({
      icon: (name) => this.hudAssets.markIcon(name),
      barTile: (kind) => this.battleArt.barTile(kind),
      fonts: () => this.fontData,
      palette: () => this.windowPalette(),
    });
    this.battleArt = new BattleArt(files);
    setDialogSound((se, mode) => this.playSe(se, mode));
    setDialogWait(sleep);
    this.generalInfo = new GeneralInfoWindow({ onPress: () => this.onGeneralInfoPress(), covered: (x, y) => this.battleTopRaised && this.overBattleMenu({ x, y }) });
    setModelessWindow({ contains: (x, y) => this.generalInfo.contains(x, y), active: () => this.generalInfo.active, release: () => this.generalInfo.setActive(false) });
    this.terrainPopup = new TerrainPopupView({
      icon: (off, grey) => this.battleArt.markIcon16(off, grey),
      fonts: () => this.fontData,
      palette: () => this.windowPalette(),
    });
    // 창 틀은 페이드(게임 화면 팔레트 페이드)에 덮이지 않는다 — 원작 툴바는 Win32 자식 창이다.
    this.app.stage.addChild(this.worldLayer, this.battleLayer, this.uiLayer, this.fadeOverlay, this.frame.container);
    this.fadeOverlay.rect(0, 0, CANVAS_W, CANVAS_H).fill(0x000000);
    this.setFade(FADE_FULL);
    this.fadeOverlay.eventMode = 'none';
    this.uiLayer.addChild(this.townPanelContainer, this.hoverTipBg, this.hoverTipText);
    this.hoverTipBg.visible = false;
    this.hoverTipText.visible = false;
    const canvas = this.app.canvas as HTMLCanvasElement;
    canvas.addEventListener('pointerdown', (e) => {
      audioSettings.unlock(); // 브라우저 오토플레이 정책: 첫 사용자 제스처에서 한 번 해제 시도(소리 섹션 참고)
      this.minimap.active = false;
      this.toolTip.press();
      // 떠 있는 「장수 정보」 창을 누르면 그 창만 활성이 된다. 다른 곳을 누르면 본 창이 활성으로 돌아오고, 그 누름이 그대로 먹는다.
      if (this.generalInfoPressed) {
        this.generalInfoPressed = false;
        return;
      }
      this.generalInfo.setActive(false);
      // 툴바 위 클릭은 게임(대사 넘김·맵 클릭)으로 새지 않는다.
      if (this.hudPointerDown(e)) return;
      this.clickSeq += 1;
      this.pointerHeld = e.buttons !== 0; // 개발용으로 만든 pointerdown(buttons 0)은 떼는 신호가 오지 않는다
      setDialogPointer(this.canvasToStage(e));
      this.handleTownPointerDown(e);
      this.handleBattlePointerDown(e);
    });
    canvas.addEventListener('pointermove', (e) => {
      const hp = this.canvasToStage(e);
      setDialogPointer(hp);
      this.battlePointer = hp;
      if (this.pressedCmd !== null) this.frame.setPressed(this.frame.hitButton(hp.x, hp.y)?.cmd === this.pressedCmd ? this.pressedCmd : null);
      this.handleTownPointerMove(e);
      this.handleBattlePointerMove(e);
    });
    // 전투 화면 전용 입력: 우클릭 취소(브라우저 메뉴 막기), 포인터가 캔버스를 떠나면 가장자리 스크롤 중지.
    canvas.addEventListener('contextmenu', (e) => {
      // 마을 창의 목록도 오른쪽 단추로 정보 창을 연다(`0x46728d`).
      e.preventDefault();
    });
    canvas.addEventListener('wheel', (e) => {
      if (!this.battleTable || this.modalDepth > 0 || !this.battleViewVisible) return;
      this.scrollBattleTable(e.deltaY > 0 ? 3 : -3);
      e.preventDefault();
    }, { passive: false });
    canvas.addEventListener('pointerleave', () => {
      this.battlePointer = null;
      this.townHover = null;
      if (this.pressedCmd !== null) this.frame.setPressed(null);
    });
    window.addEventListener('pointerup', (e) => {
      this.handlePointerUp(e);
      this.handleBattlePointerUp(e);
    });
    const cancelPress = (): void => {
      this.pointerHeld = false;
      this.battleLeftHeld = false;
      this.battleTableDrag = null;
      this.pressedCmd = null;
      this.frame.setPressed(null);
      this.townButtonPress = null;
      this.releaseMenuPress();
      this.menuRightPress = false;
    };
    window.addEventListener('pointercancel', cancelPress);
    window.addEventListener('blur', cancelPress);
    // 단추 위에서도 커서는 바뀌지 않는다(gameCursor.ts). Pixi 가 직접 바꾸지 못하게 빈 함수를 넣는다.
    Object.assign(this.app.renderer.events.cursorStyles, { default: () => undefined, pointer: () => undefined, move: () => undefined });
    document.addEventListener('visibilitychange', () => this.handleVisibilityChange());
    window.addEventListener('keydown', (e) => this.handleBattleKey(e, true));
    window.addEventListener('keyup', (e) => this.handleBattleKey(e, false));
    this.app.ticker.add((ticker) => this.tickBattle(ticker.deltaMS));
    this.app.ticker.add(() => this.tickFrame());
    this.gateView = new GateView(
      (name) => files.read(name),
      (px, w, h) => indexedToTexture(px, this.battlePal, w, h),
      (m) => this.logUnimplemented(0x58, m, -1),
    );
    this.battleFx = new BattleFxView(files, {
      sleep,
      playSe: (id, mode) => this.playSe(id, mode),
      log: (msg) => this.logUnimplemented(0x27, msg, -1),
      clickSeq: () => this.clickSeq,
    });
    this.unitPresence = new UnitPresenceView({
      sleep,
      session: () => this.battleViewSession,
      still: (slot) => this.presenceFrame(slot, null),
      mov: (slot, frame) => this.presenceFrame(slot, frame),
      spc: (slot, frame, classId) => {
        const u = this.battleViewSession?.units[slot];
        const t = u ? this.battleFx.spcTexture(spriteSet(unitGfx(u.personId, classId ?? u.classId), u.faction), frame) : null;
        return t ? { texture: t, flip: false, size: CELL_PX } : null;
      },
      reveal: (x, y) => this.glideBattleScroll(scrollToInclude({ x, y }, this.battleScroll)),
      cover: (slot, texture, flip) => {
        const u = this.battleViewSession?.units[slot];
        return u ? this.unitCover.apply(texture, this.battleViewSession!.terrainAt(u.x, u.y), u.dir, this.battleTick(), flip) : texture;
      },
      boat: (slot) => {
        const u = this.battleViewSession?.units[slot];
        const m = u ? boatMark(this.battleViewSession!.terrainAt(u.x, u.y), u.dir, this.battleTick()) : null;
        const t = m ? this.battleArt.boat(m.offset) : null;
        return m && t ? { texture: t, flip: m.flip, size: CELL_PX } : null;
      },
      palette: () => this.battlePal,
      readFile: (name) => this.files.read(name),
      log: (msg) => this.logUnimplemented(0x27, msg, -1),
    });
    this.duelView = new DuelView(files, {
      sleep,
      playSe: (id, mode) => this.playSe(id, mode),
      playBgm: (track) => this.playBgm(track),
      currentBgm: () => this.bgmTrackNo,
      faceEntry: (personId) => this.faceEntries?.[this.faceIndexForPerson(personId)],
      personName: (personId) => displayName(this.state.personName(personId)),
      clickSeq: () => this.clickSeq,
      messageSpeed: () => waitLevel(getSettings()),
      windowTile: () => this.hudAssets.windowTile(),
      fonts: () => this.fontData,
      log: (msg) => this.logUnimplemented(0x68, msg, -1),
    });
  }

  /** DATA.E5/MMAP/PMPALET/PMAP/PMAPOBJ/FACE를 미리 읽어 둔다. */
  async preload(): Promise<void> {
    const dataE5 = await this.files.read('DATA.E5');
    const master = parseMaster(dataE5);
    this.state.loadPersons(master.persons);
    this.state.loadItems(master.items);
    this.state.loadShops(master.shops);
    this.state.loadTactics(master.tactics);
    // 전투 HP·이동 범위용 병과/이동 표. 지형 격자(HEXZMAP)는 gameLoop 이 첫 S 파일 때 읽는다.
    this.state.loadBattleData(master.classes, master.moveTable, null);
    this.mmapEntries = load(await this.files.read('MMAP.E5'));
    this.pmpaletEntries = load(await this.files.read('PMPALET.E5'));
    // curPalette 는 원래 drawBackground(SCENE_SETUP mode 0/2)가 처음 불릴 때까지 비어([]) 있었다.
    // mode 3(전투 맵)은 curPalette를 건드리지 않는다 — 평소 진행(R_00부터 시작)은 전투 전에 항상 마을/중국
    // 배경을 한 번 거치므로 늘 값이 있었지만, "이어하기"로 전투 시나리오 파일 경계(S_xx 막 시작)에서 바로
    // 재개하면 이 새 렌더러 인스턴스는 그 전에 어떤 배경도 그린 적이 없어 curPalette가 계속 []로 남는다.
    // faceTexture는 그럴 때 DEFAULT_PAL(전부 검정)로 폴백해 대사창 얼굴이 새까맣게 나왔다(저장·이어하기 병합이
    // 드러낸 결함). 저위 인덱스(얼굴·유닛 색)는 어느 맵 팔레트든 같으므로(ekd5-analysis.md 3.9, 989행과 같은
    // 패턴) PMPALET.E5 0번으로 미리 채워 두면 어떤 진입 경로든 검정 얼굴이 나오지 않는다.
    this.curPalette = screenPalette(this.pmpaletEntries[0]!);
    this.pmapEntries = load(await this.files.read('PMAP.E5'));
    this.pmapobjEntries = load(await this.files.read('PMAPOBJ.E5'));
    this.faceEntries = load(await this.files.read('FACE.E5'));
    // 원본 비트맵 글꼴(ALL_FONT.16P/ANKFONT.DAT, bitmapFont.ts). 없으면 null — 대사/자막/선택지는
    // Pixi Text로 폴백한다(HybridText).
    this.fontData = await loadFontData(this.files);
    // 창 틀 그림(툴바·대리석·양피지·아이콘): EKD5.EXE·CMDICON.DLL·LOGO.E5·MARK.E5. 없으면 그림 없이 그린다.
    await this.hudAssets.preload();
    this.hudAssets.setPalette(this.curPalette);
    this.applyWindowType(getSettings().dialogType);
    setRowPattern((color) => this.hudAssets.rowPattern(color));
    setGaugeTile((off) => this.hudAssets.gaugeTile(off));
    this.frame.attachWeather(this.weatherView.container);
    this.frame.invalidateArt();
    this.weatherView.setChrome(false);
    this.dialogName.setFonts(this.fontData);
    this.dialogBody.setFonts(this.fontData);
    void this.readExe().then((exe) => this.minimapWindow.setIcon(exe && extractIconResource(exe, MESSAGE_ICON_ID, 16)));
    // 창 조각(MARK.E5)·클릭 대기 커서(EKD5.EXE RT_CURSOR)는 기다리지 않고 미리 읽는다(못 읽으면 단색 창·기본 커서).
    void this.dialogSkin.load();
    void this.loadCursors();
    this.narrationText.setFonts(this.fontData);
  }

  private fontData: FontData | null = null;

  // ---- 배경/맵 ----

  /** 마지막 SCENE_SETUP(마을 저장에 담는다). */
  private lastScene: TownViewState['scene'] = { mode: 0, vals: [0, 0, 0, 0] };

  async sceneSetup(mode: number, vals: [number, number, number, number]): Promise<void> {
    this.lastScene = { mode, vals };
    this.closeGeneralInfo();
    this.hideHoverTip(); // 장면이 새로 그려지는 동안 이전 장면의 인물 위 말풍선이 남아있지 않게 한다(Track A 1번).
    const norm = (v: number) => (v === 0xffff ? 0 : v);
    // 모드 1(중국 전도) 재진입 시 8칸을 비운다(`0x43541a`). 다른 모드로 나갈 때도 배경이 통째로 다시 그려지며
    // 얼굴은 화면에 직접 그려진 것이라 사라진다 — 여기서는 스프라이트 레이어라 같은 효과를 내려면 직접 지워야 한다.
    for (const slot of this.mapFaceSlots.values()) slot.sprite.destroy();
    this.mapFaceSlots.clear();
    if (mode !== 3) {
      this.hideBattleView(); // 戦後処理(모드 0 등)로 넘어가면 전투 화면을 걷는다.
      // 장면 모드 루프 `0x42e7e3` 은 전투(3)가 아닌 장면에 들어갈 때마다 장소 칸을 빈 글로 다시 찍는다(`0x42e854` → `0x478a72`).
      // 다음 PLACE_CAPTION(0x17)이 올 때까지 빈칸이다. 장 제목 칸은 그대로 남는다.
      this.townLabelRight = '';
    }
    if (mode === 0) {
      const v = norm(vals[0]);
      this.drawBackground(`cg:${v}`, () => decodeLinearBgFromEntries(this.mmapEntries!, v), screenPalette(this.pmpaletEntries![v]!));
      this.curGrid = null;
    } else if (mode === 1) {
      const v = norm(vals[1]);
      this.drawBackground(`china:${v}`, () => decodeLinearBgFromEntries(this.mmapEntries!, 114), screenPalette(this.pmpaletEntries![114]!));
      this.curGrid = null;
    } else if (mode === 2) {
      const v = norm(vals[2]);
      this.drawBackground(`town:${v}`, () => decodeTownBgFromEntries(this.mmapEntries!, v), screenPalette(this.pmpaletEntries![v + 40]!));
      this.curGrid = parsePmapFromEntries(this.pmapEntries!, v);
    } else if (this.battleViewSession) {
      // mode === 3: 전투 맵. 세션·그래픽은 바로 앞 beginBattle 이 준비했다(맵 번호 = session.mapIndex = tag21).
      this.curGrid = null;
      this.showBattleView();
    } else {
      // 배치 없이 모드 3 만 온 경우(전투 세션 없음): 그릴 맵 정보가 없어 로그만 남긴다.
      this.logUnimplemented(0x27, 'SCENE_SETUP(전투맵, 세션 없음)', -1);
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
    if (this.battleViewVisible) {
      this.moveBattleUnitScripted(personId);
      return;
    }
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
  /** 창 그림(양피지 바탕·그림자·흰 글상자·꼬리, dialogWindows.ts). 창을 띄울 때마다 다시 만든다. */
  private dialogFrame = new Container();
  // 대사 이름·본문은 원본 비트맵 글꼴(bitmapFont.ts HybridText)로 그린다. 폰트 파일이 없거나(ANKFONT.DAT/
  // ALL_FONT.16P 못 읽음) 매핑 안 되는 글자(한자 등)가 섞이면 자동으로 Pixi Text로 폴백한다.
  // 색은 원작대로 이름 파랑(0x3a)·본문 검정(0x1f) — 창마다 setFill 로 다시 맞춘다(가운데 창 본문은 남색 0xac).
  private dialogName = new HybridText(null, new TextStyle({ fill: 0x0000ff, fontFamily, fontSize: 16 }), { fill: 0x0000ff, lineHeight: 20 });
  private dialogBody = new HybridText(null, new TextStyle({ fill: 0x000000, fontFamily, fontSize: 16, lineHeight: 20 }), { fill: 0x000000, lineHeight: 20 });
  private dialogFace = new Sprite();
  private dialogInit = false;
  /** MARK.E5 창 조각(D01·D02·D03·D05). */
  private readonly dialogSkin: DialogSkin;
  /** 마을 대사 중 말하는 인물 머리 위 「....」(D03, `0x42fcb8`). 인물과 같은 좌표계(worldLayer). */
  private talkIcon = new Sprite();

  private initDialogBox(): void {
    if (this.dialogInit) return;
    this.dialogInit = true;
    this.dialogBox.addChild(this.dialogFrame, this.dialogFace, this.dialogName, this.dialogBody);
    this.uiLayer.addChild(this.dialogBox);
    this.dialogBox.visible = false;
    this.talkIcon.visible = false;
    this.worldLayer.addChild(this.talkIcon);
  }

  /** 창 그림용 팔레트: 전투 화면이면 전투 팔레트, 아니면 지금 장면 팔레트. */
  private windowPalette(): RGB[] {
    if (this.battleViewVisible && this.battlePal.length) return this.battlePal;
    return this.curPalette.length ? this.curPalette : DEFAULT_PAL;
  }

  private resetFrame(c: Container): void {
    for (const ch of c.removeChildren()) ch.destroy({ children: true });
  }

  /**
   * 화자 있는 대사창(448×96) 그림: 양피지 바탕 → 흰 글상자 + 모서리 → 얼굴 쪽 안쪽 꼬리 → (전투 말풍선이면) 바깥 꼬리.
   * tail 은 창 왼쪽 위 기준 좌표.
   */
  private buildDialogFrame(side: 0 | 1, tail: { x: number; y: number; kind: BalloonTailKind } | null): void {
    const pal = this.windowPalette();
    const L = dialogInnerLayout(side);
    this.resetFrame(this.dialogFrame);
    this.dialogFrame.addChild(this.dialogSkin.frame(pal, 0, 448, 96));
    this.dialogFrame.addChild(this.dialogSkin.panel(pal, L.panel, L.cornerLeft, L.cornerRight));
    const inner = this.dialogSkin.innerTail(pal, L.innerTail.x, L.innerTail.y, L.innerTail.left);
    if (inner) this.dialogFrame.addChild(inner);
    if (tail) {
      const outer = this.dialogSkin.outerTail(pal, tail.kind, tail.x, tail.y);
      if (outer) this.dialogFrame.addChild(outer);
    }
  }

  /** EKD5.EXE 를 한 번 읽어 둔다(버튼 그림·커서 공용). 없으면 null. */
  private async readExe(): Promise<Uint8Array | null> {
    if (this.exeBytes === undefined) {
      this.exeBytes = await readExeOnce(this.files);
    }
    return this.exeBytes ?? null;
  }

  /** 게임 커서(EKD5.EXE RT_GROUP_CURSOR, 번호는 gameCursor.ts)를 CSS 값으로 만든다. */
  private async loadCursors(): Promise<void> {
    if (this.cursorCss.size) return;
    const exe = await this.readExe();
    for (const g of exe ? CURSOR_GROUPS : []) {
      const img = extractGroupCursor(exe!, g);
      const c = img ? cursorCss(img) : null;
      if (c) this.cursorCss.set(g, c);
    }
  }
  private readonly cursorCss = new Map<number, string>();

  /** 클릭 대기 동안 마우스 커서를 원작 대기 커서 두 장으로 6틱마다 번갈아 건다(`0x42ecf3`). 돌려준 함수로 끝낸다. */
  private startWaitCursor(): () => void {
    this.waitCursorOn = true;
    this.waitCursorFrame = 0;
    const timer = setInterval(() => (this.waitCursorFrame ^= 1), WAIT_CURSOR.swapMs);
    return () => {
      clearInterval(timer);
      this.waitCursorOn = false;
    };
  }

  private waitCursorFrame = 0;
  private cursorNow = '';
  private loadingDepth = 0;
  /** 대화상자(winKit 창·확인 상자)가 떠 있는가 — updateCanvasClip 이 프레임마다 채운다. */
  private dialogOpen = false;

  /** 읽는 동안 모래시계(`0x42df22(0xe)`). 원작은 전투 준비(타이틀 그림 포함, `0x44f0e9`)·배경·저장·불러오기에서 건다 — 여기서 시간이 걸리는 것은 전투 준비뿐이다. */
  private async withLoadingCursor<T>(run: () => Promise<T>): Promise<T> {
    this.loadingDepth += 1;
    this.syncCursor();
    try {
      return await run();
    } finally {
      this.loadingDepth -= 1;
    }
  }

  /** 매 프레임 지금 상태에 맞는 커서를 건다. Pixi 가 단추 위에서 바꾸려는 것은 cursorStyles 로 막아 둔다. */
  private syncCursor(): void {
    const canvas = this.app.canvas as HTMLCanvasElement;
    const p = this.battlePointer ?? { x: 0, y: CANVAS_H };
    const band = p.y < this.frame.bandHeight;
    const c = gameCursor({
      loading: this.loadingDepth > 0 || this.battleResuming,
      dragging: this.menuPress?.kind === 'drag' || isDraggingInfoWindow(),
      mainActive: this.mainActive(),
      overWindow: band || this.dialogOpen || (this.battleViewVisible && (this.battleMenu.visible || this.battleConfirm.visible || this.minimap.contains(p.x, p.y))) || this.overGeneralInfo(p),
      waiting: this.waitCursorOn ? this.waitCursorFrame : null,
      edge: edgeCursorGroup(this.edgeDir()),
      hand: this.townHover !== null && this.townHover !== 0 && this.modalDepth === 0,
    });
    const css = typeof c === 'string' ? c : (this.cursorCss.get(c) ?? 'default');
    if (css === this.cursorNow) return;
    this.cursorNow = css;
    canvas.style.cursor = css;
  }

  private waitCursorOn = false;

  /** 개발 전용: 지금 대기 커서가 걸려 있는지(브라우저 확인용). */
  debugWaitCursor(): boolean {
    return this.waitCursorOn;
  }

  private async typeInto(textObj: Text | HybridText, full: string): Promise<void> {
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

  /**
   * 대사 한 쪽 뒤의 대기. autoMs 가 null 이면 클릭을 기다렸다가 단추를 뗄 때까지(`0x42ecf3` → `0x42ebc0`), 아니면(대화창 유지를 끔)
   * 그 시간 동안만 기다리고 누르면 바로 끝난다(`0x42ec06`).
   */
  private async waitAdvance(autoMs: number | null): Promise<void> {
    if (autoMs !== null) return this.waitClickFor(autoMs);
    const seq = this.clickSeq;
    const stopCursor = this.startWaitCursor();
    try {
      while (this.clickSeq <= seq) await sleep(16);
      await this.waitRelease();
    } finally {
      stopCursor();
    }
  }

  /** 최대 ms 동안 기다리되 누르면 바로 끝난다(`0x42ec06`). */
  private async waitClickFor(ms: number): Promise<void> {
    const seq = this.clickSeq;
    const until = performance.now() + ms / devTimeScale;
    while (this.clickSeq === seq && performance.now() < until) await sleep(16);
  }

  /** 누른 단추를 뗄 때까지(`0x42ebc0`). */
  private async waitRelease(): Promise<void> {
    while (this.pointerHeld) await sleep(16);
  }

  /** 마을 대사창·전투 말풍선 좌우 전역(dialogLayout.ts SpeakerSide). 1=왼쪽, 0=오른쪽. */
  private readonly townSide = new SpeakerSide();
  private readonly balloonSide = new SpeakerSide();

  /**
   * 전투 말풍선 자리(캔버스 좌표, dialogLayout.ts battleBalloonLayout). 화자 유닛이 맵 위면 그 칸 기준(꼬리 포함), 아니면
   * 꼬리 없이 뷰 가운데 근처. 원작 스크롤은 칸 단위라 칸 기준 계산 뒤 픽셀 나머지만큼 함께 옮긴다.
   */
  private battleBalloonFor(personId: number): { x: number; y: number; tail: { x: number; y: number; kind: BalloonTailKind } | null } {
    const u = this.battleViewSession?.unitOfPerson(personId);
    if (!u || u.status !== UnitStatus.OnMap) {
      const l = battleBalloonLayout(null, BATTLE_VIEW_W, BATTLE_VIEW_H);
      return { x: BATTLE_VIEW_X + l.x, y: BATTLE_VIEW_Y + l.y, tail: null };
    }
    this.scrollCellIntoView(u.x, u.y);
    const px = u.x * CELL_PX - this.battleScroll.x;
    const py = u.y * CELL_PX - this.battleScroll.y;
    const cx = Math.round(px / CELL_PX);
    const cy = Math.round(py / CELL_PX);
    const ox = BATTLE_VIEW_X + px - cx * CELL_PX;
    const oy = BATTLE_VIEW_Y + py - cy * CELL_PX;
    const l = battleBalloonLayout({ x: cx, y: cy }, BATTLE_VIEW_W, BATTLE_VIEW_H);
    return { x: l.x + ox, y: l.y + oy, tail: l.tail ? { ...l.tail, x: l.tail.x + ox, y: l.tail.y + oy } : null };
  }

  /** 마을 대사: 말하는 인물 머리 위 「....」(D03). */
  private showTalkIcon(personId: number): void {
    const a = this.actors.get(personId);
    if (!a || this.battleViewVisible) return;
    const p = talkIconPlacement(a.sprite.x, a.sprite.y, a.dir);
    const t = this.dialogSkin.talkIcon(this.windowPalette(), p.mark);
    if (!t) return;
    this.talkIcon.texture = t;
    this.talkIcon.position.set(p.x, p.y);
    this.talkIcon.visible = true;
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
    const hasFace = speakerId !== undefined && speakerId !== null;
    // 화자를 못 찾은 대사(ID 0xFFFF)는 원작 Dialog_Show 도 화자 없는 가운데 창(352×144, 4줄)으로 그린다(scene-notes 3.1).
    if (!hasFace) {
      await this.showCenterDialog(body);
      return;
    }
    this.openModal();
    this.initDialogBox();
    await this.dialogSkin.load();
    let side: 0 | 1;
    let winX: number;
    let winY: number;
    let tail: { x: number; y: number; kind: BalloonTailKind } | null = null;
    if (this.battleViewVisible && this.battleViewSession) {
      // 전투 중(`0x40bd02`)이면 Dialog_Show(`0x42fa65`)가 말풍선(`0x42efde`)으로 보낸다: 화자 유닛 바로 위·아래(끝 칸이면 옆)에
      // 창을 두고 바깥 꼬리가 유닛을 가리킨다(D02, 영상 165·175·239·281 s).
      side = this.balloonSide.next(speakerId);
      const b = this.battleBalloonFor(speakerId);
      winX = b.x;
      winY = b.y;
      if (b.tail) tail = { kind: b.tail.kind, x: b.tail.x - winX, y: b.tail.y - winY };
    } else {
      // 좌우: ekd5-scene-notes.md 3.1. 왼쪽(1) = 창 x16, 오른쪽(0) = 창 x176.
      side = this.townSide.next(speakerId);
      winX = side === 1 ? 16 : 176;
      // 위아래: 화자 액터의 화면 y > 200 → 창 y 56(위), 아니면 278/328(`0x41c632`). 액터 y 는 worldLayer 좌표(+40 = 화면).
      winY = townDialogWindowY(this.actors.get(speakerId)?.sprite.y ?? 0, this.townPanelVisible);
      this.showTalkIcon(speakerId);
    }
    this.buildDialogFrame(side, tail);
    this.dialogBox.position.set(winX, winY);
    const L = dialogInnerLayout(side);
    this.dialogFace.visible = true;
    const texture = this.faceTexture(speakerId);
    if (texture) this.dialogFace.texture = texture;
    this.dialogFace.position.set(L.face.x, L.face.y);
    this.dialogName.position.set(L.name.x, L.name.y);
    this.dialogBody.position.set(L.body.x, L.body.y);
    this.dialogName.setFill(rgbOf(this.windowPalette(), DIALOG_COLORS.name, 0x0000ff));
    this.dialogBody.setFill(rgbOf(this.windowPalette(), DIALOG_COLORS.body, 0x000000));
    // 이름은 원작 표시 규칙(`0x407b47`: 숫자 지움, D08)으로.
    this.dialogName.text = displayName(speakerName);
    this.dialogName.visible = true;
    this.dialogBox.visible = true;
    try {
      // 사용자 보고 14: 긴 대사가 창을 넘치던 결함 — 화자 있는 창은 한 페이지 3줄(3.1), 페이지마다
      // 타자 효과 뒤 클릭을 기다리고 다음 페이지로 넘어간다(자동 줄바꿈 없음, 본문의 \n 만으로 나눈다).
      for (const page of paginateDialogBody(body, 3)) {
        if (dialogTextAtOnce(getSettings())) this.dialogBody.text = page;
        else await this.typeInto(this.dialogBody, page);
        await this.waitAdvance(dialogWaitMs(getSettings()));
      }
    } finally {
      // try/finally: 도중에 예외(BattleDefeatSignal 등)가 나도 modalDepth 가 영원히 남지 않게 한다 —
      // 그러면 handleBattlePointerDown(modalDepth>0 가드)이 이후 모든 클릭을 조용히 막아 "조조가 조작 불가"
      // 처럼 보이는 결함으로 이어진다(S_01 조사, integ 병합).
      this.dialogBox.visible = false;
      this.talkIcon.visible = false;
      this.closeModal();
    }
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
    await this.dialogSkin.load();
    this.townSide.next(null); // 화자 없는 창도 좌우 전역을 건드린다(`0x42fb01`, 화자 0xFFFF → 0).
    // 화자 없는 가운데 창(`0x42fca9`): 양피지 352×144(흰 글상자 없음), 본문 남색(0xac, `0x430182`). 영상 1137 s(D40 계열).
    this.resetFrame(this.dialogFrame);
    this.dialogFrame.addChild(this.dialogSkin.frame(this.windowPalette(), 0, 352, 144));
    // 뷰 크기는 `0x457e24`/`0x457e4b`(뷰 +0x14/+0x18) — 선택지 창과 같은 값이라 전투에서는 전투 뷰 기준이다.
    const pos = this.battleViewVisible ? centerDialogPos(BATTLE_VIEW_W, BATTLE_VIEW_H) : centerDialogPos(CANVAS_W, CANVAS_H - 40);
    this.dialogBox.position.set(pos.x, pos.y);
    this.dialogFace.visible = false;
    this.dialogName.text = '';
    this.dialogName.visible = false;
    this.dialogBody.setFill(rgbOf(this.windowPalette(), DIALOG_COLORS.centerBody, 0x001f7b));
    this.dialogBody.position.set(20, 20);
    this.dialogBox.visible = true;
    try {
      // 화자 없는 가운데 창은 한 페이지 4줄(3.1/3.2) — showDialog와 같은 페이지 넘김 규칙.
      for (const page of paginateDialogBody(body, 4)) {
        if (dialogTextAtOnce(getSettings())) this.dialogBody.text = page;
        else await this.typeInto(this.dialogBody, page);
        await this.waitAdvance(dialogWaitMs(getSettings()));
      }
    } finally {
      this.dialogBox.visible = false;
      this.closeModal();
    }
  }

  private narrationText = new HybridText(null, new TextStyle({ fill: SCREEN_WHITE, fontFamily, fontSize: 16, lineHeight: 24 }), { fill: SCREEN_WHITE, lineHeight: 24 });
  private narrationBg = new Graphics();
  private narrationInit = false;
  private narrationLines: string[] = [''];
  /** 띠가 지금 보이는 중인지(= 다음 narrationBand 호출이 "첫 호출"인지 판정용, 3.3.1). */
  private narrationBandShown = false;

  private initNarration(): void {
    if (this.narrationInit) return;
    this.narrationInit = true;
    this.narrationBg.rect(0, NARRATION_Y, CANVAS_W, NARRATION_H).fill(0x000000); // 색은 쓰지 않는다 — darkenNarrationBand 의 필터가 밑의 화면으로 바꾼다
    this.narrationBg.visible = false;
    this.narrationText.position.set(64, NARRATION_TEXT_Y);
    this.uiLayer.addChild(this.narrationBg, this.narrationText);
  }

  /** 띠가 처음 뜰 때(`0x4349da`~`0x434a8a`): 저장해 둔 화면 띠를 단계마다 새로 `0x432a30(i)` 로 어둡게 해 붙이고 2틱. 마지막 단계(−4)가 남는다. */
  private async darkenNarrationBand(): Promise<void> {
    const f = createDimFilter(this.windowPalette(), 0);
    this.narrationBg.filters = [f];
    for (const n of NARRATION_DIM_LEVELS) {
      setDim(f, n);
      await sleep(NARRATION_DARKEN_STEP_MS);
    }
  }

  /**
   * NARRATION(0x2c) 띠 한 번. 원본 0x43498f Narration_Print(ekd5-scene-notes.md 3.3.1):
   * - 처음 호출이면 먼저 띠를 5단계로 어둡게 만든다(darkenNarrationBand)
   * - 줄바꿈 ≠ 0 → 먼저 다음 줄(y += 24)
   * - 이어쓰기 = 0, 또는 줄바꿈 뒤 y ≥ 440(4번째 줄) → 띠를 빈 상태로 되돌리고 첫 줄부터
   * - 본문 안 \n은 줄만 바꾼다(넘침 검사 없음). 띠는 3줄(y 368/392/416)만 보인다.
   * 띠 자체는 여기서 지우지 않는다 — SCENE_SETUP(clearNarration)까지 남는다.
   */
  async narrationBand(text: string, continuation: boolean, linebreak: boolean, wait: boolean): Promise<void> {
    this.initNarration();
    this.narrationBg.visible = true;
    this.narrationText.visible = true;
    if (!this.narrationBandShown) {
      this.narrationBandShown = true;
      await this.darkenNarrationBand();
    }
    this.narrationLines = narrationStart(this.narrationLines, continuation, linebreak);
    this.narrationText.text = narrationVisibleText(this.narrationLines);
    const startSeq = this.clickSeq;
    for (const ch of text.replace(/\\n/g, '\n')) {
      narrationPutChar(this.narrationLines, ch);
      if (ch !== '\n' && this.clickSeq === startSeq) await sleep(TYPE_MS);
      this.narrationText.text = narrationVisibleText(this.narrationLines);
    }
    if (wait) await this.waitAdvance(narrationWaitMs(getSettings()));
  }

  /** 띠·글자를 지우고 커서를 첫 줄로. 원본은 SCENE_SETUP이 장면 모드 루프를 다시 들어가며 화면을 새로 그릴 때 사라진다. */
  clearNarration(): void {
    this.narrationLines = [''];
    this.narrationBandShown = false; // 다음 narrationBand가 다시 "첫 호출"로 5단계 어둡게부터 시작한다.
    if (!this.narrationInit) return;
    this.narrationBg.visible = false;
    this.narrationText.visible = false;
    this.narrationText.text = '';
  }

  /** 개발 전용 디버그 헬퍼(main.ts window.__ekd5)용: 하단 띠 상태. */
  debugNarration(): { visible: boolean; text: string } {
    return { visible: this.narrationInit && this.narrationBg.visible, text: this.narrationInit && this.narrationText.visible ? this.narrationText.text : '' };
  }

  // PLACE_CAPTION(0x17)·CHAPTER_TITLE(0x18)·TIME_CAPTION(0x69): 위 띠의 라벨을 갈고(왼쪽 = 장 제목, 오른쪽 = 장소) 양피지 띠 자막을 띄운다
  // (`0x40bf4e`, `0x40bf7e`, `0x415e48` 이 모두 `0x431c4c(2, …)`. D19·D38, 영상 1227s 「조조 거병」, 1905s 「진류 조조군 본진」).
  async placeCaption(text: string): Promise<void> {
    this.townLabelRight = text;
    await this.showStripBanner(text);
  }
  async chapterTitle(text: string): Promise<void> {
    this.townLabelLeft = text;
    await this.showStripBanner(text);
  }
  async timeCaption(text: string): Promise<void> {
    await this.showStripBanner(text);
  }

  // ---- 장 전환 화면(0x67 CHAPTER_SCREEN) ----

  private chapterScreenBox = new Container();
  private chapterScreenBg = new Graphics();
  private chapterScreenText = new Container();
  private chapterScreenInit = false;

  private initChapterScreen(): void {
    if (this.chapterScreenInit) return;
    this.chapterScreenInit = true;
    this.chapterScreenBg.rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x000000 });
    this.chapterScreenBox.addChild(this.chapterScreenBg, this.chapterScreenText);
    this.chapterScreenBox.visible = false;
    this.app.stage.addChildAt(this.chapterScreenBox, this.app.stage.getChildIndex(this.fadeOverlay)); // 툴바는 그대로 보인다(영상 1133 s)
  }

  /**
   * CHAPTER_SCREEN(0x67, `0x40bd20`): 검은 화면에 「제N장」(표: 서장/제1장/제2장/제3장/종장)을 64px 흰 글자(회색 그림자)로 밝아지며
   * 보였다가(최대 2초, 누르면 바로) 어두워지고, 부제도 같은 식으로 최대 4초(D39, 영상 1133~1136 s). 끝나면 화면은 검은 채다 — 0x67 을
   * 쓰는 R 파일 다섯 개 모두 뒤에 SCENE_SETUP·FADE_IN 이 와서 밝힌다.
   */
  async chapterScreen(chapter: number, subtitle: string): Promise<void> {
    this.openModal();
    this.townLabelLeft = ''; // `0x40bd69`: 마을 띠의 장 제목·장소를 비우고 시작한다
    this.townLabelRight = ''; // `0x40bd6e`
    this.initChapterScreen();
    this.setFade(0);
    this.chapterScreenBox.visible = true;
    const pal = this.curPalette.length ? this.curPalette : DEFAULT_PAL;
    try {
      for (const scene of chapterScreenPlan(chapter, subtitle)) {
        this.resetFrame(this.chapterScreenText);
        if (scene.text.kind === 'text') this.chapterScreenText.addChild(shadowText(scene.text.item, pal));
        await this.fadeIn(); // `0x4209b5`
        await this.waitClickFor(scene.clickMs);
        await this.fadeOut(); // `0x420b72`
      }
    } finally {
      this.resetFrame(this.chapterScreenText);
      this.chapterScreenBox.visible = false;
      this.closeModal();
    }
  }

  // ---- 선택지 ----

  private choiceBox = new Container();
  private choiceFrame = new Container();
  private choiceFace = new Sprite();
  private choiceLabels: HybridText[] = [];
  private choiceBars: Graphics[] = [];
  private choiceInit = false;

  private initChoice(): void {
    if (this.choiceInit) return;
    this.choiceInit = true;
    this.choiceBox.addChild(this.choiceFrame, this.choiceFace);
    this.uiLayer.addChild(this.choiceBox);
    this.choiceBox.visible = false;
  }

  /** 화자 얼굴이 배경 비율 15 → 1 로 15틱 동안 나타난다(`0x4304f5`). */
  private async fadeInChoiceFace(): Promise<void> {
    await dissolve(this.choiceFace, this.windowPalette(), APPEAR_LEVELS, () => sleep(FADE_STEP_MS));
  }

  /**
   * CHOICE(0x12, `0x43037f`): 회색 무늬 창(종류 1, 432×96)을 뷰 가운데(choiceWindowPos)에 그리고 → 얼굴 15단계 페이드인 →
   * 흰 글상자·모서리·안쪽 꼬리 → 줄마다 한 번에 찍고 10틱(`0x4306f7`). 마우스를 올린 줄은 파란 띠(0x3a) + 흰 글자(`0x430998`,
   * 288×18), 누르면 그 띠가 빨강(0x28)으로 바뀌고 2틱 뒤 확정(`0x4308fa`~`0x430971`)(D05, 영상 575·1801 s). 위치는 화자를 따라가지 않는다(D06 — 영상 95·575·1711 s 모두 같은 자리).
   */
  async showChoice(lines: string[], speakerId: number, viaScript = true): Promise<number> {
    // 전투 모드(SCENE_SETUP 3) 선택지는 전장 지도를 띄운 채 고르게 하고, 원래 닫혀 있었으면 고른 뒤 닫는다(`0x4142e2~0x41436c`,
    // S_18 戦前処理 「총공격/군량고/허유」 선택지 등). 튜토리얼 선택지(`0x435590`·`0x435660`)는 `0x43037f` 를 바로 불러 지도를 열지 않는다.
    if (this.battleViewVisible && viaScript) return this.minimap.duringChoice(() => this.showChoiceWindow(lines, speakerId));
    return this.showChoiceWindow(lines, speakerId);
  }

  private async showChoiceWindow(lines: string[], speakerId: number): Promise<number> {
    this.openModal();
    this.initChoice();
    await this.dialogSkin.load();
    for (const l of this.choiceLabels) l.destroy();
    for (const b of this.choiceBars) b.destroy();
    this.choiceLabels = [];
    this.choiceBars = [];
    const pal = this.windowPalette();
    const pos = this.battleViewVisible ? choiceWindowPos(BATTLE_VIEW_W, BATTLE_VIEW_H) : choiceWindowPos(CANVAS_W, CANVAS_H - 40);
    this.choiceBox.position.set(pos.x, pos.y);
    this.resetFrame(this.choiceFrame);
    this.choiceFrame.addChild(this.dialogSkin.frame(pal, 1, 432, 96));
    this.choiceFace.visible = false;
    this.choiceBox.visible = true;
    let resolveChoice!: (i: number) => void;
    const result = new Promise<number>((resolve) => (resolveChoice = resolve));
    try {
      const faceTexture = this.state.persons[speakerId] ? this.faceTexture(speakerId) : undefined;
      if (faceTexture) {
        this.choiceFace.texture = faceTexture;
        this.choiceFace.position.set(CHOICE_INNER.face.x, CHOICE_INNER.face.y);
        this.choiceFace.visible = true;
        await this.fadeInChoiceFace();
      }
      this.choiceFrame.addChild(this.dialogSkin.panel(pal, CHOICE_INNER.panel, CHOICE_INNER.cornerLeft, CHOICE_INNER.cornerRight));
      const tail = this.dialogSkin.innerTail(pal, CHOICE_INNER.innerTail.x, CHOICE_INNER.innerTail.y, true);
      if (tail) this.choiceFrame.addChild(tail);
      const black = rgbOf(pal, DIALOG_COLORS.body, 0x000000);
      const white = rgbOf(pal, DIALOG_COLORS.panel, 0xffffff);
      const blue = rgbOf(pal, DIALOG_COLORS.highlight, 0x0000ff);
      for (const [i, line] of lines.slice(0, 3).entries()) {
        const y = CHOICE_INNER.lineY + i * CHOICE_INNER.lineStep;
        const bar = new Graphics().rect(CHOICE_INNER.lineX, y - 1, CHOICE_INNER.barW, CHOICE_INNER.barH).fill({ color: blue });
        bar.visible = false;
        const label = new HybridText(this.fontData, new TextStyle({ fill: black, fontFamily, fontSize: 16 }), { fill: black, lineHeight: 20 });
        label.position.set(CHOICE_INNER.lineX, y);
        this.choiceBox.addChild(bar, label);
        this.choiceBars.push(bar);
        this.choiceLabels.push(label);
        label.text = choiceLineText(i, line); // 줄은 한 번에 찍는다(`0x42ee70` 마지막 인자 0)
        await sleep(10 * TYPE_MS);
      }
      this.choiceLabels.forEach((label, i) => {
        const bar = this.choiceBars[i]!;
        label.eventMode = 'static';
        label.cursor = 'pointer';
        // 줄 전체(288×18)를 히트 영역으로 — 글자 사이·끝 여백을 눌러도 고를 수 있게.
        label.hitArea = new Rectangle(0, -1, CHOICE_INNER.barW, CHOICE_INNER.barH + 2);
        label.on('pointerover', () => {
          bar.visible = true;
          label.setFill(white);
        });
        label.on('pointerout', () => {
          bar.visible = false;
          label.setFill(black);
        });
        label.on('pointerdown', () => resolveChoice(i));
      });
      const picked = await result;
      const bar = this.choiceBars[picked];
      const label = this.choiceLabels[picked];
      if (bar && label) {
        label.setFill(white);
        bar.clear().rect(CHOICE_INNER.lineX, CHOICE_INNER.lineY + picked * CHOICE_INNER.lineStep - 1, CHOICE_INNER.barW, CHOICE_INNER.barH).fill({ color: rgbOf(pal, DIALOG_COLORS.picked, 0xff0000) });
        bar.visible = true;
      }
      for (const l of this.choiceLabels) l.eventMode = 'none';
      await sleep(2 * TYPE_MS);
      return picked;
    } finally {
      this.choiceBox.visible = false;
      this.closeModal();
    }
  }

  /** 개발 전용: 선택지 i번 줄만 강조(마우스 올림과 같은 그림, i < 0 이면 모두 끔). 지금 선택지 줄 수를 돌려준다(창이 닫혀 있으면 0). */
  debugHoverChoice(i: number): number {
    if (!this.choiceBox.visible) return 0;
    this.choiceLabels.forEach((label, k) => label.emit(k === i ? 'pointerover' : 'pointerout', undefined as never));
    return this.choiceLabels.length;
  }

  /** 개발 전용: 선택지 i번 줄을 누른다(헤드리스 진행용). */
  debugPickChoice(i: number): boolean {
    const label = this.choiceLabels[i];
    if (!this.choiceBox.visible || !label || label.eventMode !== 'static') return false;
    label.emit('pointerdown', undefined as never);
    return true;
  }

  async showMessage(text: string): Promise<void> {
    await this.showStripBanner(text);
  }

  private stripBox = new Container();

  /**
   * 화면 위 가운데 양피지 띠(`0x431c4c` 모드 2 → `0x431a4d`/`0x431bb3`: 장소·시간 자막, 아이템 획득, 레벨업, 이동 범위 밖 알림 등). 창 그림은 대사창과 같은 종류 0,
   * 글자는 비트맵 글꼴 남색(0xac). (메시지 대기+1)초 보이고(보통이면 2초 [영상 s00 1005 s 등 2.00초]) 누르면 바로 닫는다(`0x431c1b`~`0x431c31`).
   * 다음 진행은 단추를 뗄 때까지 기다린다(`0x42ebc0`).
   */
  private async showStripBanner(text: string): Promise<void> {
    this.openModal();
    await this.dialogSkin.load();
    const box = this.stripBox;
    for (const c of box.removeChildren()) c.destroy({ children: true });
    const L = stripBannerLayout(text, this.battleViewVisible);
    const color = rgbOf(this.windowPalette(), DIALOG_COLORS.centerBody, 0x001f7b);
    const label = new HybridText(this.fontData, new TextStyle({ fill: color, fontFamily, fontSize: 16 }), { fill: color, lineHeight: 20 });
    label.text = text;
    label.position.set(L.textX, L.textY);
    box.addChild(this.dialogSkin.frame(this.windowPalette(), 0, L.w, L.h), label);
    box.position.set(L.x, L.y);
    if (!box.parent) this.uiLayer.addChild(box);
    box.visible = true;
    try {
      await this.waitClickFor(stripWaitMs(getSettings()));
      box.visible = false;
      await this.waitRelease();
    } finally {
      box.visible = false;
      this.closeModal();
    }
  }

  setBattleConditions(text: string): void {
    this.conditionsText = text;
  }

  /**
   * SHOW_CONDITIONS_WND(0x1a, `0x44dd7e`): 테두리 상자가 아니라 맵을 검정 체크로 어둡게 하고 왼쪽 위 「승리조건」 → 큰 글자
   * 본문 → 「제한 턴 수 N」(turnBanner.ts conditionsPlan, D28 — 영상 491~495 s). 전투 화면이 없으면 아무것도 안 한다.
   */
  async showConditionsWindow(text: string): Promise<void> {
    if (!this.battleViewVisible) return;
    const limit = this.battleViewSession?.setup.turnLimit ?? 0;
    this.battleConditionsWinText.text = text;
    await this.mapOverlay.play(conditionsPlan(text, limit, BATTLE_VIEW_W));
    this.battleConditionsWinText.text = '';
  }

  // ---- 시간/페이드 ----

  async wait(ms: number): Promise<void> {
    await sleep(ms);
  }

  private fadeStep = FADE_FULL;

  /** 화면 밝기 단계 0(검정)~10(그대로). 원작은 팔레트 10~245 번을 이 단계로 다시 올린다(data/fxBlend.ts fadeLevel). */
  private setFade(step: number): void {
    this.fadeStep = step;
    this.fadeOverlay.visible = step < FADE_FULL;
    this.fadeOverlay.filters = step === 0 ? [] : [this.fadeFilter]; // 0 은 검은 칠 그대로
    setFadeStep(this.fadeFilter, step);
  }

  /** 밝아짐 `0x4209b5`: 0~9 단계 1틱씩 → 원래 팔레트 + 3틱. 256색 화면의 시간을 따른다(그 밖의 색 깊이에서는 원작이 기다리지 않는다). */
  async fadeIn(): Promise<void> {
    for (let i = 0; i < FADE_FULL; i++) {
      this.setFade(i);
      await sleep(FADE_STEP_MS);
    }
    this.setFade(FADE_FULL);
    await sleep(3 * FADE_STEP_MS);
  }

  /** 어두워짐 `0x4207e1(1)`: 10 → 0 단계 1틱씩. */
  async fadeOut(): Promise<void> {
    for (let i = FADE_FULL; i >= 0; i--) {
      this.setFade(i);
      await sleep(FADE_STEP_MS);
    }
  }

  // ---- 소리 ----
  // 볼륨/음소거/오토플레이 잠금 해제는 audioSettings.ts(전역 싱글턴)가 맡는다 — 여기서는 새로 만든
  // HTMLAudioElement를 registerAudio()에 등록만 해 주면 이후 변경이 자동 반영된다.

  /** altFiles가 있으면(사용자 BGM 폴더, bgmFolder.ts) 기본 데이터 폴더에서 못 찾았을 때 거기서도 찾는다. */
  private async loadAudio(name: string, altFiles?: GameFiles | null): Promise<HTMLAudioElement | null> {
    const cacheKey = altFiles ? `alt:${name}` : name;
    const cached = this.audioCache.get(cacheKey);
    if (cached) return cached;
    const sources: GameFiles[] = altFiles ? [this.files, altFiles] : [this.files];
    for (const src of sources) {
      if (src === this.files && this.missingAudio.has(name)) continue;
      try {
        const bytes = await src.read(name);
        const blob = new Blob([new Uint8Array(bytes)]);
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audioSettings.registerAudio(audio);
        this.audioCache.set(cacheKey, audio);
        return audio;
      } catch {
        if (src === this.files) this.missingAudio.add(name);
        continue;
      }
    }
    return null;
  }

  /** 디버그 패널용(getAudioDebugInfo 대신 PixiRenderer를 직접 참조하는 쪽이 읽는다, main.ts). */
  get currentBgmTrack(): number {
    return this.bgmTrackNo;
  }

  /**
   * PLAY_BGM(0x24, ekd5-scene-notes.md 5절). 버그 g5-16/24 원인: 파일 찾기(loadAudio)가 비동기라, 스크립트가
   * 대기 없이 BGM을 연달아 바꾸면(예: 16 → 255 정지 → 11 → …, 실측 whole-story 순서) 먼저 건 요청이 나중 요청보다
   * "늦게" 끝날 수 있었다 — await 없이 fire-and-forget 하던 예전 코드는 그러면 그 늦게 끝난(실제로는 낡은) 오디오를
   * 그대로 틀어 버려 그 뒤로 어떤 트랙을 불러도 안 바뀐 것처럼 들렸다(트랙 16이 우연히 먼저 걸렸다가 가장 늦게
   * 풀리면 그걸로 눌러앉는 식). bgmRequestId로 "가장 최근 요청"만 적용되게 막는다 — 응답이 늦게 온 요청은
   * (이미 더 새 요청이 bgmTrackNo/bgmRequestId를 바꿔 놨으면) 조용히 버린다.
   */
  playBgm(track: number): void {
    const requestId = ++this.bgmRequestId;
    if (track === 255) {
      this.bgmTrack?.pause();
      this.bgmTrackNo = -1;
      return;
    }
    if (track === this.bgmTrackNo) return;
    this.bgmTrackNo = track;
    void (async () => {
      const userBgm = getUserBgmFiles();
      let audio: HTMLAudioElement | null = null;
      // 사용자가 BGM 폴더를 골랐으면 그 쪽 파일명 규칙(Track02.mp3 등, bgmFolder.ts)을 먼저 시도한다.
      if (userBgm) {
        for (const name of userBgmFileCandidates(track)) {
          audio = await this.loadAudio(name, userBgm);
          if (audio) break;
        }
      }
      if (!audio) {
        const name = `track_${String(track).padStart(2, '0')}.ogg`;
        audio = (await this.loadAudio(name)) ?? (await this.loadAudio(`track_${String(track).padStart(2, '0')}.mp3`));
      }
      if (requestId !== this.bgmRequestId) return; // 그 사이 더 최근 PLAY_BGM(정지 포함)이 와서 이 응답은 낡았다.
      this.bgmTrack?.pause();
      this.bgmTrack = audio;
      if (!audio) return; // BGM은 원작 CD-DA라 데이터 폴더/사용자 폴더 둘 다 없으면 조용히 무음(ekd5-scene-notes.md 5절)
      audio.loop = true;
      this.startBgm();
    })();
  }

  /** 걸린 BGM 을 울린다. 환경설정 「게임 중의 BGM을 듣는다」가 꺼졌거나 화면이 숨어 있으면 울리지 않는다. */
  private startBgm(): void {
    if (this.bgmTrackNo < 0 || !getSettings().bgm || document.hidden) return;
    void this.bgmTrack?.play().catch(() => undefined);
  }

  /** 창 최소화(`0x47df46`)·되돌리기(`0x47dfbd`): BGM 과 되풀이하는 효과음을 멈췄다가 잇는다. 웹에서는 탭이 숨는 것을 최소화로 본다. */
  private handleVisibilityChange(): void {
    if (document.hidden) {
      this.bgmTrack?.pause();
      this.seChannel.suspend();
    } else {
      this.startBgm();
      this.seChannel.resume();
    }
  }

  /** 효과음(PLAY_SE 0x23 과 화면·창·전투 연출). 한 번에 하나만 울린다 — 방식은 seChannel.ts. */
  playSe(id: number, mode: SeMode): void {
    this.seChannel.play(id, mode);
  }

  logUnimplemented(op: number, name: string, at: number): void {
    const found = this.unimplementedLog.find((e) => e.op === op);
    if (found) found.count += 1;
    else this.unimplementedLog.push({ op, name, at, count: 1 });
    this.onUnimplemented?.(op, name, at);
  }

  // ---- 원작 창 틀: 메뉴·툴바 명령(D16)·띠(D17·D19)·전장 지도(D18)·메뉴 창(D20) ----

  private pressedCmd: CmdId | null = null;

  /** 지금 화면 상태(메뉴·툴바 켜짐 규칙 commands.ts commandEnabled 입력). */
  modeInput(): UiModeInput {
    const ui = this.bp;
    return {
      battle: this.battleViewVisible,
      playerInput: !!ui && ui.mode === 'idle' && !this.battleConfirm.visible,
      freeRoam: this.freeRoamSession !== null && this.state.gameMode !== 0 && this.townPanelVisible && !this.talkBusy,
      modal: this.modalDepth > 0 || this.hudWindowOpen,
    };
  }

  /**
   * 전장 지도의 흰 사각형을 잡을 수 있는가. 원작은 아군 차례(전투 상태 +0x520)이고 `0x44bf57` 이 켠 동안만 받는다(`0x462479`~`0x462493`).
   * 메뉴·툴바와 같은 스위치라 부대·빈 칸을 누른 때부터 행동 뒤 이벤트까지(`0x450424`~`0x450507`, `0x450642`~`0x450733`), 턴 종료
   * 확인(`0x4505e7`~`0x450617`), 승리조건 상자(`0x44be81`~`0x44befb`) 동안 꺼진다. 환경 설정·장수 정보 같은 다른 창은 끄지 않는다.
   */
  private minimapAcceptsInput(): boolean {
    return this.modeInput().playerInput && !this.victoryWindowOpen;
  }

  /** 툴바 위 포인터 다운. true 면 게임 쪽으로 넘기지 않는다. */
  private hudPointerDown(e: PointerEvent): boolean {
    const p = this.canvasToStage(e);
    // 전장 지도 위 클릭은 그 창(minimapWindow.ts)이 받는다. 지도와 겹친 자리의 클릭이 캔버스로 오는 것은 그 위에 다른 창이 떠 구멍이
    // 난 때뿐이다: 행동 메뉴·목록·확인 상자는 나중에 열린 모달 대화상자라 먼저 받고, 유닛·지형 팝업 자리면 밑의 칸으로 새지 않게 막는다.
    const m = this.battleMenu;
    // 전투를 한 번도 띄우지 않았으면 빈 메뉴가 (0, 0) 에 보임 상태로 있어 툴바 앞 세 단추를 가렸다 — 전투 화면일 때만 본다.
    const overMenu = this.battleViewVisible && m.visible && p.x >= m.x && p.x < m.x + this.battleMenuSize.w && p.y >= m.y && p.y < m.y + this.battleMenuSize.h;
    if (this.battleViewVisible && !overMenu && !this.battleConfirm.visible && this.minimap.contains(p.x, p.y)) return true;
    if (overMenu) return false;
    // 툴바 단추 위만 가로챈다(띠의 빈 곳 클릭은 예전처럼 대사 넘김 — 개발 훅 advance() 가 (0,0) 을 누른다).
    const b = this.frame.hitButton(p.x, p.y);
    if (!b) return false;
    if (this.frame.isEnabled(b.cmd) && e.button === 0 && !this.hudWindowOpen) {
      this.playSe(0, 'idle'); // 툴바 창 처리 `0x465671`: 0x201 뒤 눌린 단추(TB_ISBUTTONPRESSED)가 있으면 `0x4657b3`. 메뉴 막대는 조용하다
      this.pressedCmd = b.cmd;
      this.frame.setPressed(b.cmd);
    }
    return true;
  }

  /** 단추를 뗐다. 툴바 단추는 그 단추 위에서 떼야 실행된다(Win32 도구 모음, 밖이면 취소). */
  private handlePointerUp(e: PointerEvent): void {
    this.pointerHeld = false;
    this.battleLeftHeld = false;
    this.battleTableDrag = null;
    this.townButtonPress = null; // 단추 위에서 뗀 것은 Pixi pointerup 이 먼저 처리했다
    const cmd = this.pressedCmd;
    if (cmd === null || e.button !== 0) return;
    this.pressedCmd = null;
    this.frame.setPressed(null);
    const p = this.canvasToStage(e);
    if (this.frame.hitButton(p.x, p.y)?.cmd === cmd && this.frame.isEnabled(cmd)) this.runCommand(cmd);
  }

  /** 매 프레임: 띠 모드·툴바 켜짐·간웅도·전투 라벨·전장 지도. */
  private tickFrame(): void {
    this.syncGeneralInfo();
    const above = this.updateCanvasClip();
    this.updateFrame();
    // 전장 지도는 전투 층과 함께 보이고 사라진다. 페이드 동안에도 보인다.
    if (!this.battleLayer.visible) this.minimap.setSuppressed(true);
    this.minimapWindow.sync(above);
    this.syncToolTip();
    this.syncCursor();
  }

  private readonly toolTip = new ToolTipView();
  /** 툴바 단추의 이름 풍선. 꺼진 단추에도 뜨고, 창이 떠 본 창이 막혔거나 활성이 아니면 뜨지 않는다. */
  private syncToolTip(): void {
    const stage = this.app.stage;
    if (this.toolTip.container.parent !== stage) stage.addChild(this.toolTip.container);
    const p = this.battlePointer;
    const blocked = this.dialogOpen || (this.battleViewVisible && (this.battleMenu.visible || this.battleConfirm.visible)) || !this.mainActive() || (p !== null && this.overGeneralInfo(p));
    const b = p && !blocked ? this.frame.hitButton(p.x, p.y) : null;
    this.toolTip.update(b && { id: b.cmd, text: b.tip }, p, performance.now(), CANVAS_W);
    if (this.toolTip.container.visible) stage.setChildIndex(this.toolTip.container, stage.children.length - 1);
  }

  private updateFrame(): void {
    // 화면 페이드는 게임 창에 다시 찍는 그림(팔레트)에만 걸린다: 유닛 팝업은 게임 창에 그린 것이라 함께 어두워지고, 따로 뜬 전장 지도·장수 정보는 그대로다.
    this.battleTopLayer.visible = this.battleLayer.visible && !this.fadeOverlay.visible;
    this.popupLayer.visible = this.battleLayer.visible;
    if (this.titleCardBox) {
      // 전투 타이틀 동안 원작은 전투 툴바(끝내기 말고 회색)와 빈 띠가 보인다(B12, 영상 1680~1683.75 s).
      this.frame.setMode(true);
      this.frame.setBattleReady(false);
      const tm = { ...this.modeInput(), battle: true, modal: true };
      this.frame.setEnabled((cmd) => commandEnabled(cmd, tm)); // 끝내기·버전 정보만 켜짐(영상 1681 s 첫 단추만 색)
      return;
    }
    this.frame.setMode(this.battleViewVisible);
    const m = this.modeInput();
    // 메뉴·툴바로 연 창(환경설정 등 Win32 모달 대화상자)이 떠 있는 동안 원작 툴바는 색이 그대로다(B05, 영상 1614 s) —
    // 그림만 열기 전 상태로 두고, 실행은 commandEnabled(modal) 가 막는다.
    // 「게임 종료」의 끝맺음 그림은 명령이 도는 중이지만 띠가 바뀌므로 다시 그린다(`0x478057(0)`: 모두 회색).
    if (!this.hudWindowOpen || this.logoScreen) this.frame.setEnabled((cmd) => commandEnabled(cmd, m));
    if (!this.battleViewVisible) {
      this.frame.setKanyuudo(this.state.kanyuudo);
      this.frame.setTownLabels(this.townLabelLeft, this.townLabelRight);
    } else {
      const s = this.battleViewSession;
      this.frame.setBattleReady(this.battleStripReady && !!s);
      if (s) this.frame.setBattleInfo(battleTitleFor(s.mapIndex, this.state.battleNames), s.shownTurn + 1, s.setup.turnLimit);
      // 일기토 화면·전투 루프가 끝난 뒤에는 전장 지도를 가린다(D-B12·C09). 작전 종료·보상금 화면(BATTLE_REWARD 는 전투 루프
      // 안에서 돈다)에서는 가리지 않는다 — 영천 영상 1051 s(O14)에 전장 지도가 그대로 떠 있다. 예전 C11 의 「가림」은 사수관
      // 영상 2786 s 기준이었는데, 그 방송은 결과 화면 전부터 전장 지도를 닫아 둔 상태였다(compare-s01 part-c 49행).
      this.minimap.setSuppressed(this.duelView.visible || !this.battleSession);
    }
  }

  /**
   * 원작 창처럼 마을·CG 는 배경(y 40~440) 아래, 전투는 맵(624×384) 오른쪽·아래를 잘라 검은 띠를 없앤다(D-T4, hud/canvasClip.ts). 떠 있는 winKit 창(화면 전체
   * 덮개 + 창 틀 두 자식)이 그보다 아래로 내려가면 그 끝까지 보인다. 떠 있는 창들의 자리를 돌려준다(전장 지도가 그 밑으로 간다).
   */
  private updateCanvasClip(): Rect[] {
    const windows: Rect[] = [];
    for (const c of this.app.stage.children) {
      if (!c.visible || !(c instanceof Container) || c.children.length !== 2) continue;
      const [veil, frame] = c.children;
      if (!(veil instanceof Graphics) || !(frame instanceof Container) || frame instanceof Graphics) continue;
      const vb = veil.getLocalBounds();
      if (vb.width < CANVAS_W || vb.height < CANVAS_H) continue;
      windows.push({ x: frame.x, y: frame.y, w: frame.width, h: frame.height });
    }
    this.dialogOpen = windows.length > 0;
    // 행동 메뉴·확인 상자도 원작에서는 최상위 창이라 게임 창 밖으로 넘칠 수 있다.
    for (const c of [this.battleMenu, this.battleConfirm]) if (this.battleViewVisible && c.visible) windows.push({ x: c.x, y: c.y, w: c.width, h: c.height });
    const info = this.generalInfo.rect; // 따로 뜬 창이라 게임 창 밖으로 넘칠 수 있다
    if (info) windows.push(info);
    const mode = this.titleCardBox !== null ? 'title' : this.battleViewVisible ? 'battle' : 'town';
    setWindowClientWidth(CLIENT_SIZE[mode].w);
    const ends = windows.map((r) => ({ right: r.x + r.w, bottom: r.y + r.h }));
    applyCanvasClip(this.app.canvas as HTMLCanvasElement, visibleCanvasSize(mode, ends, CANVAS_W, CANVAS_H), CLIENT_SIZE[mode].w, CANVAS_W, CANVAS_H);
    // 커서 옆 팝업도 전장 지도 위에 뜬다(D-B5). 캔버스를 넓히지는 않는다.
    for (const c of [this.unitPopup.container, this.terrainPopup.container]) if (this.battleViewVisible && c.visible) windows.push({ x: c.x, y: c.y, w: c.width, h: c.height });
    return windows;
  }

  private windowHost(): WindowHost {
    return { stage: this.app.stage, state: this.state, itemIcon: (id, size) => this.townItemIcon(id, size), messageIcon: () => this.messageIcon(), battle: this.battleSession, generalInfo: (r) => this.openGeneralInfoOf(r), previewWindowType: (t) => this.applyWindowType(t) };
  }

  /** 메뉴·툴바로 연 창(모달). 닫힐 때까지 다른 명령·맵 입력을 막는다. */
  private async runHudWindow(open: () => Promise<unknown>): Promise<void> {
    if (this.hudWindowOpen) return;
    this.hudWindowOpen = true;
    try {
      await withTownInputBlocked(this.townPanelContainer, this.modalCounter, open);
    } finally {
      this.hudWindowOpen = false;
    }
  }

  /**
   * 메뉴·툴바 명령 실행. 기능이 분명한 것만 연결하고 나머지는 안내만 한다:
   * - 저장: 「데이터 보존」 창(saveDialog.ts). 불러오기: 「데이터 불러오기」 창(337). 파일 가져오기·내보내기는 캔버스 밖 저장 패널(saveUI.ts)이 맡는다.
   * - 게임 종료: 확인 뒤 타이틀(새로고침).
   */
  runCommand(cmd: CmdId): void {
    if (!commandEnabled(cmd, this.modeInput())) return;
    const host = this.windowHost();
    switch (cmd) {
      case Cmd.Save:
        void this.runHudWindow(() => this.openSaveWindow());
        return;
      case Cmd.Load:
        void this.runHudWindow(() => this.openLoadWindow());
        return;
      case Cmd.Quit:
        void this.runHudWindow(async () => {
          const quit = messageBox(this.app.stage, { title: '三國志曹操傳 종료', text: '三國志曹操傳을 종료하겠습니까?', buttons: ['예', '아니오'], icon: await this.messageIcon() });
          if ((await quit.answer) === 0) {
            await this.showClosing();
            location.reload();
          }
        });
        return;
      case Cmd.Settings:
        void this.runHudWindow(async () => {
          const s = await openSettingsWindow(host);
          if (s) this.applyGameSettings();
        });
        return;
      case Cmd.Generals:
        void this.runHudWindow(() => openGeneralListWindow(host));
        return;
      case Cmd.Items:
        void this.runHudWindow(() => openItemListWindow(host));
        return;
      case Cmd.Treasure:
        void this.runHudWindow(() => openTreasureWindow(host));
        return;
      case Cmd.Terrain:
        void this.runHudWindow(async () => {
          await this.battleArt.loadIcons();
          const tactics = this.state.tactics;
          await openTerrainListWindow({
            stage: this.app.stage,
            moveTable: this.state.moveTable,
            terrainIcon: (t) => this.battleArt.terrainIcon(t),
            tacticIcon: (id) => (tactics[id] ? this.battleArt.tacticIcon(tactics[id]!.animation) : null),
          });
        });
        return;
      case Cmd.Version:
        void this.runHudWindow(() => openVersionWindow(host));
        return;
      case Cmd.TurnEnd:
        this.onBattleTurnEnd();
        return;
      case Cmd.Minimap:
        this.minimap.openFromMenu();
        return;
      case Cmd.FindIdle: {
        // 미실행 부대 검색(`0x45075d`): 행동하지 않은(혼란 제외) 아군 부대를 차례로 화면 가운데로. 없으면 문구 뒤 턴 종료 확인(이벤트 6).
        const list = this.battleSession?.remainingCommandableAllies() ?? [];
        if (!list.length) {
          void this.runHudWindow(async () => {
            await messageBox(this.app.stage, { title: '확인', text: '행동 가능한 부대가 없습니다.', buttons: ['OK'], icon: await this.messageIcon() }).answer;
          }).then(() => this.onBattleTurnEnd());
          return;
        }
        // 전투를 시작할 때 0(`0x450ff2`)이고 먼저 하나를 더해 쓴다(`0x450860`) — 첫 검색은 둘째 부대다.
        this.findIdleCursor = this.findIdleCursor + 1 < list.length ? this.findIdleCursor + 1 : 0;
        const u = list[this.findIdleCursor]!;
        void this.focusBattleUnit(u.slot);
        return;
      }
      case Cmd.Victory: {
        // `0x44be6c`: 0x19 가 보관한 글을 제목 「승리조건」 메시지 상자(`0x476d79`, RT_DIALOG 339)로 보인다. 비었거나 250바이트
        // 이상이면 「현재는 표시할 수 없습니다.」(`0x49897c`). 0x1a 의 큰 글자 화면을 다시 띄우지 않는다.
        void this.runHudWindow(async () => {
          this.victoryWindowOpen = true;
          try {
            await messageBox(this.app.stage, { title: '승리조건', text: conditionsMenuText(this.conditionsText), buttons: ['OK'], icon: await this.messageIcon(), align: 'left' }).answer;
            // 상자를 닫으면 목표 지역이 정해져 있고 계속 표시(B+8)인 전투만 다시 세 번 깜빡인다(`0x44beed` → `0x45c0c7(0)`).
            const area = this.battleSession ? targetAreaOf(this.battleSession) : null;
            if (area?.persistent) await this.battleTargetArea(area);
          } finally {
            this.victoryWindowOpen = false;
          }
        });
        return;
      }
    }
  }

  private findIdleCursor = 0;
  /** 마우스가 맵 칸 위로 올 때까지 네모 커서를 그 자리에 둔다. */
  private cursorPinned = false;

  /** 부대로 옮겨 가기(`0x457278`, 「미실행 부대 검색」·장수 일람의 줄): 화면을 그 칸 가운데로 → 네모 커서(`0x4564b3`) → 부대 창(`0x4425ff`). */
  private async focusBattleUnit(slot: number): Promise<void> {
    const u = this.battleViewSession?.units[slot];
    if (!u || u.status !== UnitStatus.OnMap || !this.battleViewVisible) return;
    await this.battleScrollTo(u.x, u.y);
    if (this.bp?.mode !== 'idle') return;
    this.battleHover = { x: u.x, y: u.y };
    this.cursorPinned = true;
    this.drawBattleCursor();
    this.showUnitPopup(u);
    this.followGeneralInfo(slot);
  }

  private conditionsText = '';
  /** 「승리조건」 상자부터 뒤따르는 목표 지역 깜빡임까지(`0x44be81`~`0x44befb`). */
  private victoryWindowOpen = false;

  /** 환경설정 값 반영(BGM·효과음 끄기). */
  private applyGameSettings(): void {
    const s = getSettings();
    if (!s.se) this.seChannel.stop(); // `0x41dfbc`
    if (!s.bgm) this.bgmTrack?.pause();
    else this.startBgm();
    this.applyWindowType(s.dialogType);
  }

  /** 「대화 상자의 상태」(`0x40b367`): 이제부터 만드는 창·선택지·일기토의 바탕 무늬와 창 글자의 그림자. */
  private applyWindowType(type: DialogType): void {
    this.hudAssets.setWindowType(type);
    setWindowPattern(this.hudAssets.windowPattern());
    setTextShadow(type === 1);
    this.dialogSkin.marbleTile = this.hudAssets.windowTile();
    this.generalInfo.repaint();
  }

  /** 개발 전용: 창 틀 상태(Playwright 확인용). */
  debugHud(): {
    band: number;
    battle: boolean;
    toolbar: { cmd: number; enabled: boolean; x: number; y: number; w: number; h: number }[];
    town: { left: string; right: string };
    battleLabels: { name: string; turn: string };
    minimap: ReturnType<MinimapView['debugState']>;
    popup: PopupContent | null;
    generalInfo: boolean;
  } {
    return {
      band: this.frame.bandHeight,
      battle: this.frame.isBattle,
      toolbar: this.frame.buttonRects().map((r) => ({ cmd: r.cmd, enabled: this.frame.isEnabled(r.cmd), x: r.x, y: r.y, w: r.w, h: r.h })),
      town: this.frame.townLabels(),
      battleLabels: this.frame.battleLabels(),
      minimap: this.minimap.debugState(),
      popup: this.unitPopup.current,
      generalInfo: this.generalInfo.visible,
    };
  }

  // ---- 마을 명령 버튼판(0x06 SORTIE_DLG/TOWN_PANEL, ekd5-scene-notes.md 9.0) ----

  /** EKD5.EXE(PE 리소스)에서 버튼 그림을 읽는다. 없으면 null(호출 쪽이 텍스트로 대체). */
  private async getButtonTexture(resId: number): Promise<Texture | null> {
    if (this.buttonTextureCache.has(resId)) return this.buttonTextureCache.get(resId)!;
    try {
      const exe = await this.readExe();
      const bmp = exe ? extractBitmapResource(exe, resId, 1042) : null;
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

  /** ITEM.E5(32×32 아이콘, PMPALET.E5 0번 팔레트, gfx.ts decodeItemIconFromEntries) → 텍스처. 없으면 null. */
  private async getItemIconTexture(itemId: number): Promise<Texture | null> {
    if (this.itemIconTextureCache.has(itemId)) return this.itemIconTextureCache.get(itemId)!;
    try {
      if (!this.itemE5Entries) this.itemE5Entries = load(await this.files.read('ITEM.E5'));
      const item = this.state.items[itemId];
      const icon = item ? item.icon : itemId;
      const indexed = decodeItemIconFromEntries(this.itemE5Entries, icon);
      const pal = this.pmpaletEntries ? screenPalette(this.pmpaletEntries[0]!) : DEFAULT_PAL;
      const tex = indexedToTexture(indexed, pal, 32, 32, 0);
      this.itemIconTextureCache.set(itemId, tex);
      return tex;
    } catch {
      this.itemIconTextureCache.set(itemId, null);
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
    // 원작 버튼(대화상자 297, BS_OWNERDRAW 53×56 DLU)은 Win32 볼록 테두리 안에 그림 — 금색 테두리는 없다(영상 2385s).
    const bg = new Graphics();
    c.addChild(bg);
    const tex = await this.getButtonTexture(spec.resId);
    let face: Container;
    if (tex) face = new Sprite(tex);
    else {
      const t = new Text({ text: spec.label, style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 13 }) });
      t.anchor.set(0.5);
      t.pivot.set(-24, -24);
      face = t;
    }
    c.addChild(face);
    // 눌린 그림(`0x473a93`): 테두리가 움푹해지고 그림이 (1, 1) 옮겨 간다.
    const paint = (down: boolean): void => {
      const [a, b] = down ? [0x000000, 0xffffff] : [0xffffff, 0x000000];
      bg.clear().rect(0, 0, 50, 50).fill(0xc0c0c0);
      bg.moveTo(0, 49).lineTo(0, 0).lineTo(49, 0).stroke({ color: a, width: 1, alignment: 0 });
      bg.moveTo(49, 0).lineTo(49, 49).lineTo(0, 49).stroke({ color: b, width: 1, alignment: 0 });
      face.position.set(down ? 2 : 1, down ? 2 : 1);
    };
    paint(false);
    c.eventMode = 'static';
    c.cursor = 'pointer';
    // Win32 누름 단추: 누르면 SE00 과 눌린 그림(그린 순간 `0x473da7`), 단추 위에서 떼야 실행된다. 밖으로 나가면 그림이 돌아오고 거기서 떼면 취소.
    c.on('pointerdown', (e) => {
      e.stopPropagation();
      if (e.button !== 0 || !this.townButtonsEnabled()) return;
      this.townButtonPress = spec.key;
      this.playSe(0, 'idle');
      paint(true);
    });
    c.on('pointerover', () => this.townButtonPress === spec.key && paint(true));
    c.on('pointerout', () => paint(false));
    c.on('pointerup', (e) => {
      if (e.button !== 0 || this.townButtonPress !== spec.key) return;
      this.townButtonPress = null;
      paint(false);
      this.onTownButtonClick(spec.key);
    });
    return c;
  }

  /** SORTIE_DLG(0x06): 표시(오른쪽→왼쪽 200ms 간격으로 나타남) 또는 제거. */
  async setTownPanel(visible: boolean, _maxCount: number, _forced: number[], _excluded: number[]): Promise<void> {
    this.hideHoverTip(); // 패널이 사라지거나(히트 테스트 자체가 꺼짐) 새로 뜨는 중에는 말풍선을 보여주지 않는다(Track A 1번).
    if (!visible) {
      this.closeGeneralInfo();
      this.townPanelVisible = false;
      this.townPanelContainer.removeChildren();
      this.townButtons.clear();
      return;
    }
    this.townPanelVisible = true;
    this.resetPartyOrder();
    this.townOrderFlags.reset();
    // 버튼판을 새로 띄울 때는 입력을 연다(앞 장면에서 막힌 채 남은 상태를 끌고 오지 않게). 대화상자가 떠 있는 동안의
    // 클릭은 onTownButtonClick 의 talkBusy·modalDepth 가드가 막는다.
    this.townPanelContainer.eventMode = 'static';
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

  /** 누르고 있는 마을 단추. 뗀 자리와 상관없이 창의 pointerup 에서 지운다. */
  private townButtonPress: string | null = null;
  /** 막힌 동안(`0x41c5b6`)은 단추가 눌리지 않고 소리도 없다. */
  private townButtonsEnabled(): boolean {
    return !this.talkBusy && this.modalDepth === 0;
  }

  private onTownButtonClick(key: string): void {
    // 장수와 대화 중(talkBusy)이거나 대사창·대화상자가 떠 있으면(modalDepth) 버튼을 무시한다. 예전에는 대화 도중 「구입」을
    // 누르면 대화 대사와 첫 클릭 대사(「악진, 물자를 조달하라!」)가 같은 대사창을 번갈아 덮어 첫 대사가 사라지고, 그 버튼의
    // 「처음 한 번」 표시(TownOrderFlags)만 소비돼 다음 클릭에도 대사가 안 나왔다(R_02 플레이, 재현: 대화 중 구입 클릭).
    // 원작은 대사창이 클릭을 기다리는 동안 버튼판을 누를 수 없다 [추정: 대사 대기 루프가 입력을 가져간다, 미확인].
    if (!this.townButtonsEnabled()) return;
    if (key === 'sortie') {
      void this.openSortieDialog();
      return;
    }
    if (key === 'buy') {
      void this.openBuyDialog();
      return;
    }
    if (key === 'sell') {
      void this.openSellDialog();
      return;
    }
    if (key === 'equip') {
      void this.openEquipDialog();
      return;
    }
    const label = this.townButtonSpecs.find((s) => s.key === key)?.label ?? key;
    void this.showStripBanner(`(${label}: 미구현)`);
  }

  /**
   * 출진 버튼 → 「장수 선택」 대화상자(RT_DIALOG 236, scene/town/sortieScreen.ts). 후보·강제·제외 규칙은
   * town/sortieModel.ts(`0x41aac4`). 최대 출진 수 = 강제 인원 수면 대화상자 없이 강제 명단으로 바로 출진한다.
   */
  private async openSortieDialog(): Promise<void> {
    if (!this.freeRoamSession) return;
    // 출진한 뒤에도 버튼판 입력을 되돌린다(withTownInputBlocked 의 finally). 예전에는 취소했을 때만 'static' 으로 돌려,
    // 출진 → 전투 → 다음 R 파일 마을에서 버튼판이 eventMode 'none' 그대로 남아 출진·장비·구입·매각이 모두 먹통이었다
    // (말 걸기는 캔버스 핸들러라 됐다). 메뉴·툴바 창(runHudWindow)을 한 번 열고 닫아야만 풀렸다 — R_06 보고,
    // 재현: R_01 출진 → 승리 → R_02 구입 클릭.
    const sortied = await withTownInputBlocked(this.townPanelContainer, this.modalCounter, async () => {
      const roster = buildSortieRoster(this.state);
      const picked = roster.skipDialog ? roster.candidates.slice(0, roster.forcedCount) : await openSortieScreen(this.townHost(), roster);
      if (!picked || !this.freeRoamSession) {
        this.resetPartyOrder();
        return false;
      }
      this.closeGeneralInfo();
      const session = this.freeRoamSession;
      this.freeRoamSession = null;
      await session.sortie(picked);
      return true;
    });
    if (!sortied) return;
    this.freeRoamResolve?.();
    this.freeRoamResolve = null;
  }

  /** 구입(327)·매각(329)·장비(328) 대화상자 공통: 모달 표시 동안 버튼판·말풍선을 막는다. */
  private async runTownModal(open: (host: TownScreenHost) => Promise<void>, order?: TownOrderKind): Promise<void> {
    await withTownInputBlocked(this.townPanelContainer, this.modalCounter, async () => {
      // 버튼판을 띄운 뒤 그 버튼의 첫 클릭이면 조조 「%s, 물자를 조달하라!」 → 담당 장수 「예!」(`0x41bd57`~`0x41bef4`, town/shop.ts).
      if (order) {
        for (const l of this.townOrderFlags.take(order, this.state.shops, this.state.scenarioN, (id) => this.state.personName(id))) {
          await this.showDialog(l.speakerId, this.state.personName(l.speakerId), l.text);
        }
      }
      await open(this.townHost());
    });
  }

  private async openBuyDialog(): Promise<void> {
    await this.runTownModal(openBuyScreen, 'buy');
  }

  private async openSellDialog(): Promise<void> {
    await this.runTownModal(openSellScreen, 'sell');
  }

  /** 창고가 가득 찼을 때: 안내 상자(`0x431c4c` 모드 0) → 하나를 팔아야 닫히는 매각 창. */
  async sellForFullStorage(copy: UnstoredCopy): Promise<boolean> {
    let soldNew = false;
    await this.runTownModal(async (host) => {
      await messageBox(host.stage, { title: '확인', text: STORAGE_FULL_TEXT, buttons: ['OK'], icon: await this.messageIcon() }).answer;
      soldNew = await openForcedSellScreen(host, copy);
    });
    return soldNew;
  }

  private async openEquipDialog(): Promise<void> {
    await this.runTownModal(openEquipScreen, 'equip');
  }

  /** 구입·매각·장비 첫 클릭 대사 표시(버튼판을 띄울 때마다 다시 켠다, `0x41c2b2`). */
  private readonly townOrderFlags = new TownOrderFlags();
  private itemIconDll: Uint8Array | null | undefined;
  private townIconCache = new Map<string, Texture | null>();
  private townUnitTexCache = new Map<number, Texture | null>();

  /** 마을 대화상자(scene/town/*.ts)에 넘기는 그림·상태 창구. */
  private townHost(): TownScreenHost {
    return {
      stage: this.app.stage,
      state: this.state,
      itemIcon: (itemId, size) => this.townItemIcon(itemId, size),
      faceTexture: (personId) => this.faceTexture(personId),
      unitTexture: (personId) => this.townUnitTexture(personId),
      unitPalette: () => (this.curPalette.length ? this.curPalette : DEFAULT_PAL),
      paletteColor: (idx) => {
        const c = this.curPalette[idx];
        return c ? (c[0] << 16) | (c[1] << 8) | c[2] : null;
      },
      sortieArt: (i) => this.hudAssets.sortieArt(i),
      commandIcon: (i) => this.hudAssets.commandIcon(i),
      personInfo: (id, order) => this.openPartyInfo(id, order),
      messageIcon: () => this.messageIcon(),
      dialogArt: () => ({ skin: this.dialogSkin, pal: this.windowPalette() }),
    };
  }

  /** ItemIcon.dll 비트맵(작은 그림 = 100+2×그림번호, 큰 그림 = 101+2×그림번호, 이미지 목록 `0x40bb4a`) [확인: 리소스 크기 16/32]. */
  private async townItemIcon(itemId: number, size: 16 | 32): Promise<Texture | null> {
    const key = `${itemId}:${size}`;
    if (this.townIconCache.has(key)) return this.townIconCache.get(key)!;
    let tex: Texture | null = null;
    try {
      if (this.itemIconDll === undefined) {
        try {
          this.itemIconDll = await this.files.read('ITEMICON.DLL');
        } catch {
          this.itemIconDll = null;
        }
      }
      const item = this.state.items[itemId];
      const icon = item ? item.icon : itemId;
      const bmp = this.itemIconDll ? extractBitmapResource(this.itemIconDll, 100 + icon * 2 + (size === 32 ? 1 : 0)) : null;
      if (bmp) {
        // 이미지 목록 마스크 = 8bpp 팔레트 번호 0 인 점(`0x40a97a(0)` → ImageList_Add, peResources.imageListMaskedRgba).
        // 예전처럼 왼쪽 위 점 색을 지우면 테두리가 모서리에 닿는 그림 15개(돌보검 등)에서 검은 테두리가 지워지고 자홍 바탕이 남았다.
        const rgba = imageListMaskedRgba(bmp);
        tex = new Texture({ source: new BufferImageSource({ resource: new Uint8Array(rgba.buffer), width: bmp.width, height: bmp.height, scaleMode: 'nearest' }) });
      } else {
        tex = await this.getItemIconTexture(itemId);
      }
    } catch {
      tex = null;
    }
    this.townIconCache.set(key, tex);
    return tex;
  }

  /** 장수의 전투 유닛 그림(UNIT_MOV, 아래 보기 0번 프레임, PMPALET 0번 팔레트) [추정: 원작 출진 칸의 프레임·팔레트]. */
  private async townUnitTexture(personId: number): Promise<Texture | null> {
    if (this.townUnitTexCache.has(personId)) return this.townUnitTexCache.get(personId)!;
    let tex: Texture | null = null;
    try {
      if (!this.unitMovEntries) this.unitMovEntries = load(await this.files.read('UNIT_MOV.E5'));
      const classId = this.state.personProgress.get(personId)?.classId ?? this.state.persons[personId]?.classId ?? 0;
      const set = this.unitMovEntries[spriteSet(unitGfx(personId, classId), 0)];
      const size = CELL_PX * CELL_PX;
      if (set && set.length >= size) tex = indexedToTexture(set.subarray(0, size), this.curPalette.length ? this.curPalette : DEFAULT_PAL, CELL_PX, CELL_PX, 0);
    } catch {
      tex = null;
    }
    this.townUnitTexCache.set(personId, tex);
    return tex;
  }

  /** 자유 행동 섹션 진입: 출진 다이얼로그가 session.sortie()를 끝낼 때까지 resolve하지 않는다. */
  async enterFreeRoam(session: FreeRoamSession): Promise<void> {
    this.freeRoamSession = session;
    return new Promise((resolve, reject) => {
      this.freeRoamResolve = resolve;
      this.freeRoamReject = reject;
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

  /** withTownInputBlocked 에 넘기는 모달 카운터(openModal/closeModal). */
  private readonly modalCounter = { open: () => this.openModal(), close: () => this.closeModal() };

  /** 48×64 사각형 히트 테스트, 앞쪽(zIndex 큰 쪽)부터. 말풍선 표시 여부는 hoverTip.ts(순수 로직)가 정한다. */
  private hitTestActorAtStage(x: number, y: number): number | null {
    if (!this.townPanelVisible) return null;
    let best: { id: number; z: number } | null = null;
    for (const [id, a] of this.actors) {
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
    const hit = this.mainActive() && !this.generalInfo.contains(x, y) ? this.hitTestActorAtStage(x, y) : null;
    this.townHover = hit;
    if (hit !== null) {
      const a = this.actors.get(hit)!;
      const name = displayName(this.state.personName(hit));
      this.hoverTipText.text = name;
      const tipW = this.hoverTipText.width + 8;
      const tip = nameTipPosition({ spriteLeft: a.sprite.x, spriteTop: a.sprite.y + 40, width: tipW, screenW: CANVAS_W });
      this.hoverTipBg.clear().rect(0, 0, tipW, NAME_TIP_H).fill({ color: NAME_TIP_STYLE.bg }).stroke({ color: NAME_TIP_STYLE.border, width: NAME_TIP_STYLE.borderWidth, alignment: 1 });
      this.hoverTipBg.position.set(tip.x, tip.y);
      this.hoverTipText.position.set(tip.x + 4, tip.y + 3);
      this.hoverTipBg.visible = true;
      this.hoverTipText.visible = true;
    } else {
      this.hoverTipBg.visible = false;
      this.hoverTipText.visible = false;
    }
  }

  /** 마우스가 올라간 마을 사람(손 모양 커서용). 조조도 이름표는 뜬다(`0x42c600`). */
  private townHover: number | null = null;

  /** 왼쪽 단추 = 말 걸기(조조 제외), 오른쪽 단추 = 장수 정보(조조 포함, `0x42c2e4` → `0x47bbb6`). */
  private handleTownPointerDown(e: PointerEvent): void {
    if (this.talkBusy || !this.freeRoamSession || this.state.gameMode === 0 || this.townButtonPress) return;
    const { x, y } = this.canvasToStage(e);
    const hit = this.hitTestActorAtStage(x, y);
    if (hit === null) return;
    if (e.button === 2) {
      this.openTownPersonInfo(hit);
      return;
    }
    if (e.button !== 0 || hit === 0) return;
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
    this.mapFaceLayer.addChild(sprite); // 나중에 표시한 얼굴이 위에 온다(자식 추가 순서 = 그리기 순서)
    this.mapFaceSlots.set(personId, { sprite, x, y });
    await dissolve(sprite, this.windowPalette(), APPEAR_LEVELS, () => sleep(FADE_STEP_MS)); // `0x435175`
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
    await dissolve(slot.sprite, this.windowPalette(), VANISH_LEVELS, () => sleep(FADE_STEP_MS)); // `0x4352d4`
    slot.sprite.destroy();
    this.mapFaceSlots.delete(personId);
  }

  // ---- 동영상/엔딩(0x22 PLAY_MOVIE, 0x0f GAME_END) ----

  /**
   * PLAY_MOVIE(0x22, `0x431d07`): 단추를 떼기를 기다렸다가 BGM·효과음을 끄고 화면을 검게 한 뒤 AVI 를 튼다. AVI 는 원본 데이터 폴더에
   * 없으므로(CD 쪽 파일) 상자 없이 건너뛴다. 쓰는 대본은 R_01 하나이고 바로 뒤에 BGM 과 장 화면이 온다.
   */
  async playMovie(_n: number): Promise<void> {
    await this.waitRelease();
    this.playBgm(255);
    this.seChannel.stop();
    this.setFade(0);
  }

  /** 지금 떠 있는 엔딩 장면(헤드리스 확인용). */
  private endingPhase: string | null = null;

  /**
   * GAME_END(0x0f) 엔딩(`0x42ded0`, 순서·근거는 endingPlan.ts 머리). 연출은 엔딩 번호와 상관없이 같다 — 번호는 executor 가 공용 기록에
   * 적는다. END.AVI 는 원본 데이터 폴더에 없어(CD 쪽 파일) LOGO.AVI 처럼 건너뛴다. 끝나면 화면이 검은 채로 돌아온다(원작은 프로그램 종료).
   */
  async showEnding(_n: number): Promise<void> {
    this.openModal();
    const { state } = this;
    try {
      this.seChannel.stop(); // `0x42dee2`
      this.playBgm(255); // `0x47683f`
      this.setFade(0); // `0x420c3f` + `0x4207d2`: 페이드 없이 바로 검게
      this.clearSceneForLogo();
      await this.ensureLogo();
      this.playBgm(ENDING_BGM);
      const pal = this.logoPalettes[STAFF_PICTURE.palette] ?? this.windowPalette();
      const view = new EndingView(pal, this.fontData, sleep);

      this.showLogoPicture(STAFF_PICTURE);
      this.logoScreen!.addChild(view.root);
      view.addBig(STAFF_TITLE);
      this.endingPhase = 'title';
      await this.fadeIn();
      await sleep(ENDING_WAIT.title);
      view.addBig(STAFF_SUBTITLE);
      await sleep(ENDING_WAIT.staff);

      const order = endingPersonOrder((id) => state.battleRecord(id).sorties);
      const pages = staffPages(state.imsg);
      for (const [i, lines] of pages.entries()) {
        await sleep(ENDING_WAIT.beforePage);
        this.endingPhase = `page${i}`;
        const id = order[i]!;
        const person: EndingPerson = {
          id,
          name: state.personName(id),
          joined: state.partyMembers.has(id),
          ...state.battleRecord(id),
          level: state.personLevel(id),
          className: CLASS_NAMES[state.personClassId(id)] ?? '',
        };
        await view.page(lines, person, this.faceEntries?.[this.faceIndexForPerson(id)]);
      }

      await sleep(ENDING_WAIT.beforeProducer);
      await this.fadeOut();
      view.clear();
      this.showLogoPicture({ entry: -1, palette: STAFF_PICTURE.palette }); // `0x420c3f`: 그림 없이 검은 화면
      const producer = new EndingView(pal, this.fontData, sleep);
      this.logoScreen!.addChild(producer.root);
      for (const t of PRODUCER_TEXTS) producer.addBig(t);
      this.endingPhase = 'producer';
      await sleep(ENDING_WAIT.producerDark);
      await this.fadeIn();
      await sleep(ENDING_WAIT.producer);
      await this.fadeOut();
      await sleep(ENDING_WAIT.producerDark);

      producer.clear();
      this.showLogoPicture(CLOSING_PICTURE);
      this.endingPhase = 'closing';
      await this.fadeIn();
      await sleep(ENDING_WAIT.closing);
      this.endingPhase = 'closingClick';
      await this.waitClickFor(ENDING_WAIT.closingClick);
      this.playBgm(255);
      await this.fadeOut(); // `0x42dcf0` → `0x42dd1f`
      this.endingPhase = 'end';
    } finally {
      this.clearLogoPicture();
      this.closeModal();
    }
  }

  /**
   * 게임을 끝낼 때의 끝맺음 그림(`0x42dcf0(1)` → `0x42ddbc`): 어두워짐 → 소리 끔 → LOGO.E5[6] 이 밝아짐 → 최대 6초(누르면 바로) → 어두워짐.
   * 메뉴 「게임 종료」, 시작 메뉴 「게임 종료」, 게임 오버 「아니오」가 모두 지난다. 엔딩은 제 끝에 같은 그림을 보였으므로 부르지 않는다(인자 0).
   */
  async showClosing(): Promise<void> {
    this.openModal();
    if (this.townPanelVisible) await this.setTownPanel(false, 0, [], []); // `0x41c64e`
    if (this.fadeStep > 0) await this.fadeOut();
    this.playBgm(255);
    this.seChannel.stop();
    await this.waitRelease();
    this.clearSceneForLogo();
    await this.ensureLogo();
    this.showLogoPicture(CLOSING_PICTURE);
    this.endingPhase = 'closing';
    await this.fadeIn();
    await this.waitClickFor(6000); // `0x42eb00(2)`
    await this.fadeOut();
  }

  /** 개발 전용: 엔딩 장면 이름(null = 엔딩 아님). */
  debugEnding(): string | null {
    return this.endingPhase;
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

  // ---- 전투 화면(S 파일, executor.ts runBattleSection) ----
  // 레이어: battleLayer(화면 전체, worldLayer 대신 보임) ⊃ battleView(0,56 640×400 마스크) ⊃ battleMapLayer(스크롤:
  // 지형 그림 + 범위 칸 + 유닛 + 커서), 그 위에 HUD(위 띠·아래 띠·턴 종료 버튼)·행동 메뉴·확인 창·배너.
  // 유닛은 매 프레임(app.ticker) session.units 를 읽어 그린다 — 스크립트 op(등장·퇴장·이동)가 모델을 직접 바꾸기 때문.
  // 플레이어 입력(포인터·키)은 캔버스 DOM 이벤트로 받고(마을과 같은 방식), 실제 "행동 끝" 처리(markActionDone +
  // controls.unitActionDone)는 runBattlePlayerPhase 의 루프 안에서 돌려 BattleDefeatSignal 등이 그대로 전파되게 한다.

  /** 진행 중인 전투 세션(beginBattle~endBattle). */
  battleSession: BattleSession | null = null;
  /** 현재 페이즈의 조작 핸들 — 디버그 패널/콘솔에서 debugForceBattleOutcome 으로 즉시 승패를 걸 때 쓴다. */
  private battleControls: BattlePhaseControls | null = null;
  /** 화면에 그리는 세션. endBattle 뒤에도 戦後処理가 다른 장면(모드 0~2)을 그릴 때까지 마지막 모습을 유지한다. */
  private battleViewSession: BattleSession | null = null;
  private battleViewVisible = false;
  private battleLayer = new Container();
  /** 툴바(frame) 위: 전장 지도·커서 팝업. 전투 층이 보일 때만, 화면 페이드 중에는 숨긴다. */
  private battleTopLayer = new Container();
  private popupLayer = new Container();
  private battleView = new Container();
  private battleViewMask = new Graphics();
  private battleMapLayer = new Container();
  private battleMapSprite = new Sprite();
  private battleRangeGfx = new Graphics();
  private battleUnitLayer = new Container({ sortableChildren: true });
  private battleCursorGfx = new Graphics();
  private battleHudBg = new Graphics();
  private battleTurnText = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 16 }) });
  private battlePhaseText = new Text({ text: '', style: new TextStyle({ fill: 0xffe08a, fontFamily, fontSize: 16 }) });
  private battleInfoText = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 14, lineHeight: 20 }) });
  private battleTurnEndBtn = new Container();
  private battleMenu = new Container();
  private battleConfirm = new Container();
  private battleBanner = new Container();
  private battleBannerBg = new Graphics();
  private battleBannerTitle = new Text({ text: '', style: new TextStyle({ fill: 0xffe08a, fontFamily, fontSize: 28, fontWeight: 'bold' }) });
  private battleBannerSub = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 18 }) });
  /** 승리 목표 창(SHOW_CONDITIONS_WND 0x1a, `0x44dd7e`). 테두리 있는 창 + 가운데 정렬 본문(줄바꿈은 \n 그대로). */
  private battleConditionsWin = new Container();
  private battleConditionsWinBg = new Graphics();
  private battleConditionsWinText = new Text({
    text: '',
    style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 16, align: 'center' }),
  });
  /** 유닛 정보 창(0x4425ff, 닫기 0x455e12) — 사용자 보고 9. battleView 오른쪽 위 구석(근사 — 원작 정확한 위치 미확인). */
  private battleInfoPanel = new Container();
  private battleInfoPanelBg = new Graphics();
  private battleInfoPanelText = new Text({ text: '', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 13, lineHeight: 17 }) });
  private battleInfoPanelSlot: number | null = null;
  /** 이동할 칸·범위 보기를 시작할 때 커서 밑에 있던 부대. 커서가 벗어날 때까지 부대 창을 띄우지 않는다. */
  private popupSkip: number | null = null;
  private battleInit = false;
  /** 메뉴·버튼 클릭 영역(앞에 있는 것부터). 화면 좌표. */
  private battleHits: BattleHitArea[] = [];
  /** 지금 마우스가 올라간 목록 줄. */
  private menuHover: MenuChild | null = null;
  private battleUnitVisuals = new Map<number, BattleUnitVisual>();
  private battleUnitTexCache = new Map<string, Texture>();
  private battleMapTexture: { mapIndex: number; texture: Texture } | null = null;
  private unitMovEntries: Uint8Array[] | null = null;
  private spaletEntries: Uint8Array[] | null = null;
  private smlmapEntries: Uint8Array[] | null = null;
  private battlePal: RGB[] = [];
  private battleScroll = { x: 0, y: 0 };
  private battleHover: { x: number; y: number } | null = null;
  private battlePointer: { x: number; y: number } | null = null;
  private battlePhaseToken = 0;
  /** 현재 아군 페이즈 UI 상태(runBattlePlayerPhase 동안만). */
  private bp: PlayerPhaseUi | null = null;
  /** 전투 연출(맵 오브젝트·상태 아이콘·UNIT_ANIM·MEFF/MCALL 효과). */
  private readonly battleFx: BattleFxView;
  private readonly gateView: GateView;
  /** 유닛 등장·퇴장·아이템 획득·필살 준비 그림(unitPresenceView.ts, map 노트 11절). */
  private readonly unitPresence: UnitPresenceView;
  private readonly unitColor = new UnitColor(() => this.battlePal);
  private readonly unitCover = new UnitCover(() => this.battleArt.markBytes());
  /** 일기토 화면(op 0x68·0x60~0x66·0x5f, duelView.ts). */
  private readonly duelView: DuelView;
  /** 날씨 그림(WEATHER.E5, weatherView.ts). 그림은 전투 시작과 battleWeatherChanged 에서만 바꾼다. */
  private readonly weatherView = new WeatherView();
  private weatherSession: BattleSession | null = null;
  /** 목표 지역(0x5b) 깜빡임. */
  private readonly targetAreaGfx = new Graphics();
  /** 맵 위 색조 + 큰 글자 연출(턴 배너·작전개시·승리 조건·작전 종료, mapOverlay.ts). */
  private readonly mapOverlay: MapOverlay;
  private battleScrollToken = 0;
  /** 데미지/회복/명중 안내 글자(phase 2b). 지형·유닛보다 위, 범위 칸보다는 위(battleMapLayer 맨 끝에 둔다). */
  private battleFloatLayer = new Container();
  // 유닛 머리 위 HP 막대(phase 2b 보조 표시)는 원작에 없어 지웠다(C12/D-B1, 영상 S_01 46s~ — HP 는 커서 팝업에서만 보인다).
  /** 개발용 AI 페이즈 빨리 감기(phase 2b 6번 요구사항). true 면 AI 행동 사이 대기를 생략한다. */
  battleAiFastForward = false;

  private initBattleLayer(): void {
    if (this.battleInit) return;
    this.battleInit = true;
    this.battleViewMask.rect(0, 0, BATTLE_VIEW_W, BATTLE_VIEW_H).fill(0xffffff);
    this.battleView.position.set(BATTLE_VIEW_X, BATTLE_VIEW_Y);
    this.battleView.addChild(this.battleMapLayer, this.battleViewMask);
    this.battleView.mask = this.battleViewMask;
    this.battleMapLayer.addChild(
      // 그리는 차례(`0x45416f`): 지형 → 범위 칸 → 지도 물체 → 효과 범위 테두리·네모 커서 → 부대 → 효과.
      this.battleMapSprite,
      this.battleRangeGfx,
      this.gateView.layer,
      this.battleFx.objectLayer,
      this.targetAreaGfx,
      this.battleCursorGfx,
      this.battleUnitLayer,
      this.unitPresence.layer,
      this.battleFx.overlayLayer,
      this.blinkGfx,
      this.battleFloatLayer,
    );
    // 위 띠(0~56)는 원작 창 틀(FrameView: 툴바·전투 이름·턴 수·날씨, D16/D17)이 그린다. 맵 아래(456~480)는 창 밖이라 잘라 낸다
    // (hud/canvasClip.ts) — 원작에는 조작 안내 줄이 없다.
    this.battleTurnText.position.set(12, 6);
    this.battlePhaseText.position.set(12, 30);
    this.battleInfoText.position.set(150, 6);
    const btnBg = new Graphics().rect(0, 0, 92, 34).fill({ color: 0x1a1a2e }).stroke({ color: 0xffe08a, width: 2 });
    const btnText = new Text({ text: '턴 종료', style: new TextStyle({ fill: 0xffffff, fontFamily, fontSize: 16 }) });
    btnText.anchor.set(0.5);
    btnText.position.set(46, 17);
    this.battleTurnEndBtn.addChild(btnBg, btnText);
    this.battleTurnEndBtn.position.set(CANVAS_W - 104, 11);
    this.battleBannerTitle.anchor.set(0.5);
    this.battleBannerSub.anchor.set(0.5);
    this.battleBanner.addChild(this.battleBannerBg, this.battleBannerTitle, this.battleBannerSub);
    this.battleBanner.visible = false;
    this.battleConditionsWinText.anchor.set(0.5);
    this.battleConditionsWin.addChild(this.battleConditionsWinBg, this.battleConditionsWinText);
    this.battleConditionsWin.visible = false;
    this.battleInfoPanelText.position.set(10, 10);
    this.battleInfoPanel.addChild(this.battleInfoPanelBg, this.battleInfoPanelText);
    this.battleInfoPanel.visible = false;
    this.battleMenu.visible = false;
    this.battleConfirm.visible = false;
    // 예전 위 띠 글자(턴 수·차례·칸 정보)와 「턴 종료」 단추는 원작에 없다 — 띠는 FrameView, 칸 정보는 유닛 팝업(D21),
    // 턴 종료는 툴바(D27)가 맡는다. 객체는 디버그 훅 호환을 위해 남기되 화면에는 올리지 않는다.
    this.battleLayer.addChild(
      this.battleView,
      this.battleHudBg,
      // 맵 위 색조 + 큰 글자(턴 배너·승리 조건·작전 종료)는 맵만 덮는다. 전장 지도는 원작에서 별도 자식 창이라 그 위에 밝게 남는다
      // (영천 영상 339 s 턴 배너·493 s 승리 조건·1051 s 작전 종료 모두 전장 지도가 물들지 않았다).
      this.mapOverlay.layer,
      this.battleBanner,
      this.battleConditionsWin,
    );
    this.battleLayer.visible = false;
    // 커서 팝업은 게임 창에 그린 것(`0x455bf7`)이라 페이드 덮개 밑에 둔다(지도와 함께 어두워진다). 행동 메뉴·확인 상자는 따로 뜬 창이라 툴바(frame)보다 위 층에 둔다. 보이는 때는 전투 층과 같다(tickFrame). 전장 지도는
    // 캔버스 밖 요소(minimapWindow.ts)이고, 이 층의 창들과 겹치면 지도 쪽을 뚫는다.
    this.battleTopLayer.addChild(this.battleMenu, this.battleConfirm);
    this.popupLayer.addChild(this.unitPopup.container, this.terrainPopup.container);
    this.app.stage.addChildAt(this.popupLayer, this.app.stage.getChildIndex(this.fadeOverlay));
    this.popupLayer.visible = false;
    this.app.stage.addChildAt(this.battleTopLayer, this.app.stage.getChildIndex(this.frame.container) + 1);
    this.battleTopLayer.visible = false;
  }

  /** UNIT_MOV/SPALET/HMxx 를 읽어 팔레트·지형 그림을 준비한다. 못 읽으면 지형 그림 없이(검정) 진행한다. */
  private async loadBattleAssets(session: BattleSession): Promise<void> {
    const k = session.mapIndex;
    try {
      if (!this.unitMovEntries) this.unitMovEntries = load(await this.files.read('UNIT_MOV.E5'));
      if (!this.spaletEntries) this.spaletEntries = load(await this.files.read('SPALET.E5'));
      const spal = this.spaletEntries[k];
      const base = this.pmpaletEntries?.[0];
      this.battlePal = base && spal ? battlePalette(base, spal) : spal ? battlePalette(new Uint8Array(768), spal) : DEFAULT_PAL;
      if (!this.weatherView.loaded) this.weatherView.loadFromBytes(await this.files.read('WEATHER.E5'), this.battlePal);
    } catch (err) {
      this.logUnimplemented(0x27, `전투 그래픽 읽기 실패: ${String(err)}`, -1);
      this.battlePal = DEFAULT_PAL;
    }
    for (const t of this.battleUnitTexCache.values()) t.destroy(true);
    this.battleUnitTexCache.clear();
    const grid = session.grid;
    if (this.battleMapTexture && this.battleMapTexture.mapIndex !== k) {
      this.battleMapTexture.texture.destroy(true);
      this.battleMapTexture = null;
    }
    if (!this.battleMapTexture && grid) {
      try {
        const hm = await this.files.read(hmFileName(k));
        const indexed = expandBattleMap(hm, grid.w, grid.h);
        this.battleMapTexture = { mapIndex: k, texture: indexedToTexture(indexed, this.battlePal, grid.w * CELL_PX, grid.h * CELL_PX) };
      } catch (err) {
        this.logUnimplemented(0x27, `전투 맵 ${hmFileName(k)} 읽기 실패: ${String(err)}`, -1);
      }
    }
    this.battleMapSprite.texture = this.battleMapTexture?.texture ?? Texture.EMPTY;
    // 「전장 지도」(D18): SMLMAP.E5[k] (w·6)×(h·6) 를 전투 팔레트로.
    try {
      if (!this.smlmapEntries) this.smlmapEntries = loadSmlmap(await this.files.read('SMLMAP.E5'));
      const e = this.smlmapEntries[k];
      if (e && grid) this.minimapWindow.setMap({ rgba: toRGBA(e.subarray(0, grid.w * 6 * grid.h * 6), this.battlePal), width: grid.w * 6, height: grid.h * 6 });
    } catch (err) {
      this.logUnimplemented(0x27, `SMLMAP.E5 읽기 실패: ${String(err)}`, -1);
    }
    await this.battleArt.load(this.battlePal);
    this.unitCover.clear();
    this.unitColor.clear();
    await this.battleFx.begin(this.battlePal);
    await this.gateView.load();
    this.unitPresence.setPalette();
  }

  /** UNIT_MOV 세트 setIdx 의 프레임(48×48) 텍스처. gfx.ts unitFrame 과 같은 자르기를 미리 풀어 둔 엔트리로 한다. */
  private battleUnitTexture(setIdx: number, frame: number): Texture {
    const key = `${setIdx}:${frame}`;
    let t = this.battleUnitTexCache.get(key);
    if (!t) {
      const set = this.unitMovEntries?.[setIdx];
      const size = CELL_PX * CELL_PX;
      const indexed = set && set.length >= (frame + 1) * size ? set.subarray(frame * size, (frame + 1) * size) : new Uint8Array(size);
      t = indexedToTexture(indexed, this.battlePal, CELL_PX, CELL_PX, 0);
      this.battleUnitTexCache.set(key, t);
    }
    return t;
  }

  /** 유닛 세트의 UNIT_MOV 프레임(frame null = 지금 평소 모습) — 등장·퇴장 그림(unitPresenceView.ts)용. */
  private presenceFrame(slot: number, frame: number | null): FxFrame | null {
    const u = this.battleViewSession?.units[slot];
    if (!u) return null;
    const setIdx = spriteSet(unitGfx(u.personId, u.classId), u.faction);
    const f = frame === null ? unitStillFrame(u, this.battleTick()) : { frame, flip: false };
    const texture = this.battleUnitTexture(setIdx, f.frame);
    return { texture: frame === null ? this.stillColor(u, texture, this.battleTick()) : texture, flip: f.flip, size: CELL_PX };
  }

  /** 대기 모습의 상태 색(`0x440c8f`, unitColor.ts). */
  private stillColor(u: BattleUnit, texture: Texture, tick: number): Texture {
    return this.unitColor.apply(texture, { dim: unitDimmed(u), poison: poisonTintOn(u.ailments, tick) });
  }

  private resetBattleVisuals(): void {
    for (const v of this.battleUnitVisuals.values()) {
      v.sprite.destroy();
      v.boat?.destroy();
    }
    this.battleUnitVisuals.clear();
    this.battleRangeGfx.clear();
    this.battleCursorGfx.clear();
    this.findIdleCursor = 0;
    for (const c of this.battleFloatLayer.removeChildren()) c.destroy();
    this.closeBattleMenu();
    this.closeBattleConfirm();
    this.battleBanner.visible = false;
    this.battleHover = null;
    this.tutorialCursorLock = false;
    this.clearTutorialPanel();
    this.battleFx.reset();
    this.gateView.reset();
    this.unitPresence.reset();
    this.blinkGfx.clear();
    this.popupLock = false;
    this.unitPopup.hide();
    this.terrainPopup.hide();
  }

  /**
   * 칸 (x, y) 의 피해·회복 숫자(`0x451ad1(유닛, 값, 색, 0x18)`): 값이 0 이면 그리지 않는다. 형식 `"%u"`(`0x498ac8`) 그대로 —
   * 기호·「필살!」 같은 말머리 없음. 위치는 칸 왼쪽 위(x 는 8px 글자 칸에 맞춤), 색은 팔레트 0x12(HP)·0x45(MP).
   * 떠오르거나 흐려지지 않고, 다음 화면 다시 그리기(공격 27단계의 마무리, 책략은 대상 평소 모습 되돌리기)까지 그대로 남는다.
   * 물리 공격 반응 단계(`0x4046b9`/`0x404717`)와 책략 명중 콜백(`0x4249ed` 등)이 같은 함수·같은 인자(0x18)를 쓴다.
   */
  private drawCellNumber(x: number, y: number, value: number, mp: boolean): Container | null {
    if (value <= 0) return null;
    const t = popupText(this.fontData, this.battlePal, String(value), mp ? 0x45 : 0x12, 0x18);
    t.position.set(Math.floor((x * CELL_PX) / 8) * 8, y * CELL_PX);
    this.battleFloatLayer.addChild(t);
    return t;
  }

  /** 전투 세션 시작(戦前処理 SCENE_SETUP 모드 3 직전): 그래픽을 읽고 첫 아군 유닛 쪽으로 화면을 맞춘다. */
  async beginBattle(session: BattleSession): Promise<void> {
    if (!this.battleResuming) this.seChannel.stop(); // 전투 준비(`0x44f14c`)
    this.initBattleLayer();
    this.closeGeneralInfo();
    this.battleSession = session;
    this.battleViewSession = session;
    this.resetBattleVisuals();
    // 전투 전 이벤트 동안은 띠 라벨·날씨가 비어 있고(D17), 전장 지도는 戦前処理가 끝나면 뜬다(battleEntered).
    this.battleStripReady = false;
    this.conditionsText = ''; // 앞 전투의 승리 조건이 남지 않게(이 전투의 0x19 나 복원이 채운다)
    this.minimap.reset();
    this.victoryScreens.clear(); // 앞 전투의 결과 화면 기록(개발 전용)이 남지 않게
    await this.withLoadingCursor(() => this.loadBattleAssets(session));
    // 추정: 시작 화면 위치는 미확인 — 아군 출진 슬롯 첫 유닛(보통 조조)을 가운데 둔다.
    const first = session.units.find((u) => u.slot < 15 && u.status === UnitStatus.OnMap) ?? session.units.find((u) => u.status === UnitStatus.OnMap);
    if (first && session.grid) this.battleScroll = scrollToCenter(first.x, first.y, session.grid.w, session.grid.h);
    else this.battleScroll = { x: 0, y: 0 };
  }

  /**
   * 전투 루프가 끝났다(戦後処理 직전). 조작만 끊고 화면(스크롤 자리 포함)은 다음 SCENE_SETUP(모드 0~2)까지 남긴다.
   * 원작 `0x450c43` 은 승패와 상관없이 먼저 띠의 전투 이름·턴 수 라벨을 감추고(`0x478366(0)`) 메뉴·툴바를 끄고(`0x477bac(0)`) 날씨 그림을 멈춘
   * 뒤(`0x44c592`) 전장 지도·날씨 창을 감춘다(`0x47bdf7`). 맵은 그대로라 戦後処理 의 FADE_OUT 까지 빈 띠 아래 전장이 보인다(영상 S_44 끝).
   * 툴바를 마을 모양으로(`0x4786a8`), 창 크기를 되돌리는(`0x47d717`) 것은 승리한 戦後処理 가 끝난 다음이다(battleSavePrompt).
   */
  endBattle(_outcome: 'win' | 'lose'): void {
    this.closeGeneralInfo();
    this.battleSession = null;
    this.battleStripReady = false; // 띠 라벨·날씨를 비운다. 전장 지도는 battleSession 이 없어 숨는다(updateFrame)
    this.battleControls = null;
    this.bp = null;
    this.battlePhaseToken += 1;
    this.battleRangeGfx.clear();
    this.closeBattleMenu();
    this.closeBattleConfirm();
    this.battleBanner.visible = false;
    this.clearBattleCursor(); // 아군 차례 루프를 나올 때 `0x45074a`. 결과 화면 뒤 전장에 네모 칸이 없다(영상 S_44 끝)
    // 유닛 팝업·지형 팝업·정보 창도 걷는다 — 전투 뒤 대사·보상 화면 위에 남지 않게(호로관 승리 장면 결함).
    this.popupLock = false;
    this.hideUnitPopup();
    this.battleInfoPanelSlot = null;
    this.battleInfoPanel.visible = false;
    // 원작 승리 화면은 戦後処理의 BATTLE_REWARD(`0x44d5ff`, battleVictory)가 그린다 — 예전 「승리!」 보강 배너는 그것과
    // 겹쳐 지웠다(D15). 패배는 GAME_OVER 화면이 이어진다.
  }

  /** SCENE_SETUP 모드 3: 전투 맵을 보인다(마을 레이어는 숨긴다). */
  private showBattleView(): void {
    this.initBattleLayer();
    // 원작은 전투 모드로 들어가며 마을 인물을 다시 그리지 않는다. 남겨 두면 戦後処理 CG(모드 0) 위에 마을 인물이 겹친다.
    for (const a of this.actors.values()) a.sprite.destroy();
    this.actors.clear();
    this.activeMoves.clear();
    this.worldLayer.visible = false;
    this.battleLayer.visible = true;
    this.battleViewVisible = true;
    this.updateBattleHud();
  }

  /** 다른 장면 모드(0~2)로 갈 때: 전투 화면을 걷고 마을 레이어를 되돌린다. */
  private hideBattleView(): void {
    if (!this.battleViewVisible) return;
    this.battleViewVisible = false;
    this.battleLayer.visible = false;
    this.worldLayer.visible = true;
    this.resetBattleVisuals();
    this.victoryScreens.clear(); // 결과 화면 기록(개발 전용)은 전투 화면과 함께 걷는다
    if (!this.battleSession) this.battleViewSession = null;
  }

  private battleGrid(): { w: number; h: number } | null {
    return this.battleViewSession?.grid ?? null;
  }

  private setBattleScroll(x: number, y: number): void {
    const g = this.battleGrid();
    this.battleScroll = g ? clampScroll(x, y, g.w, g.h) : { x: 0, y: 0 };
  }

  /** 칸이 화면 밖(가장자리 1칸 여유)이면 가운데로 옮긴다. */
  private scrollCellIntoView(x: number, y: number): void {
    const g = this.battleGrid();
    if (!g || cellVisible(x, y, this.battleScroll, 1)) return;
    this.battleScroll = scrollToCenter(x, y, g.w, g.h);
  }

  /**
   * 전투 중 PERSON_MOVE(0x32): executor 가 먼저 session.moveUnitTo 로 모델을 옮겨 두므로, 화면은 마지막으로 그린 칸에서
   * 새 칸까지 걷는 연출만 한다(블로킹 아님 — activeMoves 에 넣어 YIELD_FRAME 이 기다리게 한다).
   */
  async battleScriptWalk(slot: number, path: readonly { x: number; y: number }[]): Promise<void> {
    if (!this.battleViewVisible || path.length < 2) return;
    const v = this.battleUnitVisuals.get(slot);
    const start = path[0]!;
    // 모델은 이미 도착 칸이다 — 화면을 맞추는 동안 그림이 도착 칸으로 튀지 않게 출발 칸에 묶어 둔다.
    if (v) {
      v.anim = { px: start.x * CELL_PX, py: start.y * CELL_PX, dir: this.battleViewSession?.units[slot]?.dir ?? 2, step: 0, cell: start };
      v.lastX = start.x;
      v.lastY = start.y;
    }
    await this.battleScrollTo(start.x, start.y);
    await this.animateBattleWalk(slot, path);
  }

  private moveBattleUnitScripted(personId: number): void {
    const u = this.battleViewSession?.unitOfPerson(personId);
    if (!u || u.status !== UnitStatus.OnMap) return;
    const v = this.battleUnitVisuals.get(u.slot);
    if (!v || (v.lastX === u.x && v.lastY === u.y)) return;
    const path = lPath(v.lastX, v.lastY, u.x, u.y);
    // 첫 프레임이 새 칸으로 튀지 않게 출발 칸에 먼저 묶어 둔다.
    v.anim = { px: v.lastX * CELL_PX, py: v.lastY * CELL_PX, dir: u.dir, step: 0, cell: { x: v.lastX, y: v.lastY } };
    const promise = this.animateBattleWalk(u.slot, path);
    this.activeMoves.set(personId, promise);
    void promise.finally(() => {
      if (this.activeMoves.get(personId) === promise) this.activeMoves.delete(personId);
    });
  }

  // ---- 매 프레임 ----

  /** 전투 틱(B+5). 입력을 기다리는 동안과 정해진 연출에서만 오른다(battleClock.ts). */
  private readonly battleClock = new BattleClock();
  private battleTick(): number {
    return this.battleClock.tick;
  }

  private tickBattle(deltaMs: number): void {
    if (!this.battleViewVisible) return;
    this.tickBattleScroll();
    this.syncBattleCursor();
    if (this.mapLoopActive() || this.bp?.mode === 'terrain') {
      const d = this.edgeDir();
      this.battleClock.poll(performance.now(), d.dx !== 0 || d.dy !== 0, devTimeScale);
    }
    const s = this.battleViewSession;
    this.battleMapLayer.position.set(-this.battleScroll.x, -this.battleScroll.y);
    if (!s) return;
    const tick = this.battleTick();
    this.gateView.sync(s);
    this.battleFx.syncMapObjects(s, tick);
    this.battleFx.syncHighlight(s, tick);
    if (this.weatherSession !== s) {
      this.weatherSession = s;
      this.weatherView.start(currentWeatherKind(s.setup));
    }
    this.weatherView.tick(deltaMs);
    for (const u of s.units) {
      let v = this.battleUnitVisuals.get(u.slot);
      const onMap = u.status === UnitStatus.OnMap && u.personId !== NO_PERSON;
      if (!onMap && !v?.anim) {
        this.unitPresence.hides(u.slot, false); // 퇴장 연출이 남긴 숨김을 푼다
        if (v) v.sprite.visible = false;
        if (v?.boat) v.boat.visible = false;
        this.battleFx.syncUnitIcon(u.slot, 0, 0, 0, tick, false);
        continue;
      }
      if (!v) {
        const sprite = new Sprite();
        this.battleUnitLayer.addChild(sprite);
        v = { sprite, anim: null, boat: null, lastX: u.x, lastY: u.y };
        this.battleUnitVisuals.set(u.slot, v);
      }
      const setIdx = spriteSet(unitGfx(u.personId, u.classId), u.faction);
      let px: number;
      let py: number;
      let f: SpriteFrame;
      if (v.anim) {
        px = v.anim.px;
        py = v.anim.py;
        f = unitWalkFrame(v.anim.dir, v.anim.step);
      } else {
        px = u.x * CELL_PX;
        py = u.y * CELL_PX;
        f = unitStillFrame(u, tick);
        v.lastX = u.x;
        v.lastY = u.y;
      }
      v.sprite.visible = !this.unitPresence.hides(u.slot, true);
      const at = v.anim?.cell ?? u;
      const terrain = s.terrainAt(at.x, at.y);
      const dir = v.anim?.dir ?? u.dir;
      const ov = v.anim ? null : this.battleFx.override(u.slot, battleUnitKey(u));
      if (ov) {
        // UNIT_ANIM(0x50) 이 덮어쓴 모습(SPC/ATK/MOV 프레임, 64×64 공격 그림은 −8 px).
        const pose = ov.dim ? this.unitColor.apply(ov.texture, { dim: unitDimmed(u), poison: false }) : ov.texture;
        v.sprite.texture = this.unitCover.apply(pose, terrain, dir, tick, ov.flip);
        v.sprite.scale.x = ov.flip ? -1 : 1;
        v.sprite.position.set(px + ov.dx + (ov.flip ? ov.size : 0), py + ov.dy);
      } else {
        const plain = this.battleUnitTexture(setIdx, f.frame);
        v.sprite.texture = this.unitCover.apply(v.anim ? plain : this.stillColor(u, plain, tick), terrain, dir, tick, f.flip);
        v.sprite.scale.x = f.flip ? -1 : 1;
        v.sprite.position.set(px + (f.flip ? CELL_PX : 0), py);
      }
      v.sprite.zIndex = py;
      // 밀림·깡충(ov.dx·dy)은 그림과 함께 배도 옮긴다: 64×64 그림이면 가운데 48×48(+8).
      const lift = ov ? (ov.size - CELL_PX) / 2 : 0;
      this.syncBoat(v, boatMark(terrain, dir, tick), px + (ov?.dx ?? 0) + lift, py + (ov?.dy ?? 0) + lift, py);
      this.battleFx.syncUnitIcon(u.slot, u.ailments, px, py, tick, !v.anim);
    }
  }

  /** 유닛 그림 바로 앞의 나룻배. mark 가 null 이면 숨긴다. */
  private syncBoat(v: BattleUnitVisual, mark: CoverMark | null, x: number, y: number, z: number): void {
    const t = mark ? this.battleArt.boat(mark.offset) : null;
    if (!mark || !t) {
      if (v.boat) v.boat.visible = false;
      return;
    }
    if (!v.boat) v.boat = this.battleUnitLayer.addChild(new Sprite());
    v.boat.texture = t;
    v.boat.scale.x = mark.flip ? -1 : 1;
    v.boat.position.set(x + (mark.flip ? CELL_PX : 0), y);
    v.boat.zIndex = z + 0.5;
    v.boat.visible = v.sprite.visible;
  }

  /**
   * 맵 입력 루프가 도는가: 부대 고르기 `0x450130` 과 칸·대상 고르기 `0x456189`. 가장자리 스크롤(`0x4566e9`)과 네모 커서(`0x455fe3`)는 이 두
   * 루프에서만 불리므로 대사·선택지·결과 화면·메뉴·적 차례에는 화면이 움직이지도, 커서가 따라오지도 않는다.
   */
  private mapLoopActive(): boolean {
    const m = this.bp?.mode;
    if (m !== 'idle' && m !== 'selected' && m !== 'inspect' && !(m && TARGET_MODES.has(m))) return false;
    return this.battleViewVisible && this.modalDepth === 0 && !this.hudWindowOpen && !this.battleMenu.visible && !this.battleConfirm.visible;
  }

  /** 지금 가장자리 스크롤 방향(전장 지도 창 위면 없음, `0x47e376`). */
  private edgeDir(): { dx: number; dy: number } {
    const g = this.battleGrid();
    const p = this.battlePointer;
    if (!g || !p || !this.mapLoopActive() || !this.mainActive() || this.minimap.contains(p.x, p.y) || this.overGeneralInfo(p)) return { dx: 0, dy: 0 };
    return edgeScrollDir(p, this.battleScroll, g.w, g.h);
  }

  private edgeScrollAt = 0;
  private battleLeftHeld = false;

  /** 가장자리 스크롤(`0x4566e9`): 한 걸음 = 한 칸(왼쪽 단추를 누르고 있으면 8칸), 2틱마다. 방향키 스크롤은 원작에 없다. */
  private tickBattleScroll(): void {
    const dir = this.edgeDir();
    const now = performance.now();
    if ((dir.dx === 0 && dir.dy === 0) || now < this.edgeScrollAt) return;
    this.edgeScrollAt = now + EDGE_SCROLL_STEP_MS / devTimeScale;
    const g = this.battleGrid()!;
    this.battleScroll = edgeScrollStep(dir, this.battleScroll, g.w, g.h, this.battleLeftHeld);
    this.hideUnitPopup(); // `0x456b3a`
  }

  // ---- HUD ----

  private updateBattleHud(): void {
    if (!this.battleInit) return;
    const s = this.battleViewSession;
    if (!s) return;
    // 디버그 호환용 글자(화면에는 없음). 띠 표시는 tickFrame → FrameView.
    this.battleTurnText.text = turnCounterText(s.shownTurn, s.setup.turnLimit);
    this.battlePhaseText.text = s.phase === 0 ? '아군 차례' : s.phase === 1 ? '우군 차례' : '적군 차례';
    this.battleTurnEndBtn.visible = false;
    this.refreshBattleInfo();
    this.rebuildBattleHits();
  }

  /**
   * 커서 칸 정보 = 유닛 팝업(D21). 원작은 위 띠에 칸 정보를 쓰지 않고, 유닛에 커서를 올리면 유닛 옆에 짙은 녹색 작은 창을
   * 띄운다(영상 547s). 공격 대상 고르기 중 사정 안의 적이면 「손해·명중」 미리보기(D23, 영상 277s).
   * 디버그 호환을 위해 예전 한 줄 글자(battleInfoText, 화면에는 없음)도 채운다.
   */
  private refreshBattleInfo(): void {
    const s = this.battleViewSession;
    const h = this.battleHover;
    if (!s || !h || !s.grid) {
      this.battleInfoText.text = '';
      if (!this.popupLock) this.hideUnitPopup();
      return;
    }
    const terrainId = s.grid.terrain[h.y * s.grid.w + h.x]!;
    const terrain = TERRAIN_NAMES[terrainId] ?? '?';
    const u = s.unitAt(h.x, h.y);
    let line2 = '';
    if (u) {
      const side = u.faction === Faction.Player ? '아군' : u.faction === Faction.Ally ? '우군' : '적군';
      const eff = terrainEffect(u.classId, terrainId, s.getMoveTable());
      const ailments = AILMENT_NAMES.filter(([bit]) => (u.ailments & bit) !== 0)
        .map(([, name]) => name)
        .join('·');
      line2 =
        `${this.state.personName(u.personId)} (${side}) Lv${u.level}  HP ${u.hp}/${u.maxHp}  MP ${u.mp}/${u.maxMp}` +
        `  지형보정 ${eff * 10}%` +
        (u.actionDone ? '  [행동 끝]' : '') +
        (ailments ? `  [${ailments}]` : '');
    }
    this.battleInfoText.text = `(${h.x}, ${h.y}) ${terrain}\n${line2}`;
    if (this.popupLock || this.bp?.mode === 'terrain') return;
    const ui = this.bp;
    // 칸 고르기(`0x456189`)는 커서 밑 부대가 바뀔 때만 창을 띄우고, 이동할 칸·범위 보기로 들어올 때는 이미 커서 밑에 있는 부대를 「지금 부대」로 넣고
    // 시작한다(열려 있던 창은 `0x455e12` 로 닫는다). 그래서 고른 부대는 커서가 한 번 벗어났다 돌아와야 뜬다(영상 S_01 158~174 s).
    if (this.popupSkip !== null && u?.slot !== this.popupSkip) this.popupSkip = null;
    // 화면이 움직일 수 있는 가장자리에서는 띄우지 않는다(`0x45034b`).
    const edge = this.edgeDir();
    const hoverable = !!ui && this.modalDepth === 0 && !this.battleMenu.visible && !this.battleConfirm.visible && ui.mode !== 'busy' && ui.mode !== 'moving' && edge.dx === 0 && edge.dy === 0;
    if (!u || !hoverable || this.popupSkip !== null) {
      this.hideUnitPopup();
      return;
    }
    if (ui.mode === 'attack' && ui.slot !== null && ui.actionCells?.some((c) => c.x === u.x && c.y === u.y) && isAllySide(u.slot) !== isAllySide(ui.slot)) {
      const a = s.units[ui.slot]!;
      this.showUnitPopup(u, { preview: attackPreview(s, a.slot, u.slot), attacker: a });
      return;
    }
    // 책략·도구 대상 고르기도 같은 창이다(`0x456189` → `0x44261e`): 표시 칸 안에서 편이 맞는 유닛(아군 고르기면 자기 자신 포함)만.
    const picks = ui.mode === 'tactic-target' ? tacticPicksAllies(s.getTactics()[ui.tacticId!]!) : ui.mode === 'item-target' ? true : null;
    if (picks !== null && ui.slot !== null && ui.actionCells?.some((c) => c.x === u.x && c.y === u.y) && (isAllySide(u.slot) === isAllySide(ui.slot)) === picks) {
      const a = s.units[ui.slot]!;
      this.showUnitPopup(u, { preview: ui.mode === 'item-target' ? itemPreview(s, u.slot, ui.itemId!) : tacticPreview(s, a.slot, u.slot, ui.tacticId!), attacker: a });
      return;
    }
    this.showUnitPopup(u);
  }

  /** 유닛 옆 팝업(정보·미리보기·결과 창). attacker = 맞은편 유닛 — 창이 그 칸을 덮지 않게 비킨다(`0x451c2b` 마지막 인자). */
  private showUnitPopup(u: BattleUnit, opts: { kind?: PopupKind; preview?: ReturnType<typeof attackPreview>; attacker?: BattleUnit | null; exp?: PopupContent['exp'] } = {}): void {
    const s = this.battleViewSession;
    if (!s || !this.battleViewVisible) return;
    if (this.popupHideTimer) {
      clearTimeout(this.popupHideTimer);
      this.popupHideTimer = null;
    }
    this.terrainPopup.hide();
    const c = popupContent(s, u, this.state.personName(u.personId), { kind: opts.kind, preview: opts.preview ?? null, exp: opts.exp ?? null });
    const at = this.popupCellOf(u, popupCellsH(c.kind), opts.attacker ?? null);
    this.unitPopup.show(c, BATTLE_VIEW_X + at.x * CELL_PX, BATTLE_VIEW_Y + at.y * CELL_PX);
  }

  /** 유닛 팝업의 자리(맵 뷰 안 칸 번호). */
  private popupCellOf(u: BattleUnit, h: number, other: BattleUnit | null): { x: number; y: number } {
    const inView = (v: BattleUnit): { x: number; y: number } => ({ x: v.x - Math.floor(this.battleScroll.x / CELL_PX), y: v.y - Math.floor(this.battleScroll.y / CELL_PX) });
    return popupCell(inView(u), h, other && inView(other));
  }

  /** 빈 칸 지형 팝업(terrainPopup.ts): 칸 맵 그림 + 지형 이름 + 책략 속성 아이콘 4개. */
  private showTerrainPopup(x: number, y: number, terrainId: number): void {
    if (!this.battleViewVisible) return;
    this.unitPopup.hide();
    const c = terrainPopupContent(terrainId);
    const src = this.battleMapTexture?.texture;
    let pic: Texture | null = null;
    if (src) {
      const key = `${x},${y}`;
      if (this.terrainPicKey !== key || !this.terrainPic) {
        // 맵 그림(RGBA 버퍼)에서 칸 48×48 을 복사한다.
        const res = src.source.resource as Uint8Array | undefined;
        const mw = src.source.width;
        if (res && res.length >= mw * src.source.height * 4) {
          const out = new Uint8Array(CELL_PX * CELL_PX * 4);
          for (let row = 0; row < CELL_PX; row++) {
            const o = ((y * CELL_PX + row) * mw + x * CELL_PX) * 4;
            out.set(res.subarray(o, o + CELL_PX * 4), row * CELL_PX * 4);
          }
          this.terrainPic?.destroy(true);
          this.terrainPic = new Texture({ source: new BufferImageSource({ resource: out, width: CELL_PX, height: CELL_PX, scaleMode: 'nearest' }) });
          this.terrainPicKey = key;
        }
      }
      pic = this.terrainPic;
    }
    const cell = cellToStage(x, y, this.battleScroll);
    const pos = terrainPopupPosition(cell, { x: BATTLE_VIEW_X, y: BATTLE_VIEW_Y }, CELL_PX);
    this.terrainPopup.show(c, pic, pos.x, pos.y);
  }
  /**
   * 빈 칸 지형 창(`0x4504d8` → `0x45774d(칸, 1)`): 단추를 뗀 뒤 다음 클릭(어느 단추든)까지 대기 커서로 멈춰 있고, 그 클릭은 창을 닫는 데만
   * 쓰인다. 닫히는 것은 그 단추를 뗄 때(`0x457bf6`), 닫히면 SE01(`0x450500`).
   */
  private async inspectTerrain(x: number, y: number): Promise<void> {
    const ui = this.bp;
    const g = this.battleGrid();
    if (!ui || !g) return;
    ui.mode = 'terrain';
    this.terrainArmed = false;
    this.showTerrainPopup(x, y, this.battleViewSession!.grid!.terrain[y * g.w + x]!);
    const stop = this.startWaitCursor();
    await new Promise<void>((resolve) => {
      this.closeTerrain = resolve;
    });
    this.closeTerrain = null;
    stop();
    this.terrainPopup.hide();
    this.playSe(1, 1);
    if (this.bp === ui && ui.mode === 'terrain') ui.mode = 'idle';
  }
  /** 지형 창이 떠 있는 동안 창을 닫는 함수. */
  private closeTerrain: (() => void) | null = null;
  /** 지형 창을 닫을 단추를 눌렀다. 뗄 때 닫힌다. */
  private terrainArmed = false;
  private terrainPic: Texture | null = null;
  private terrainPicKey = '';

  private hideUnitPopup(): void {
    this.unitPopup.hide();
    this.terrainPopup.hide();
  }

  /** 지금 대상을 고르는 중이면 그 공격·책략의 효과 범위 번호(뷰 +0x61, `0x457491`~`0x4574ef`), 아니면 0. */
  private pickingAreaPattern(): number {
    const ui = this.bp;
    const s = this.battleSession;
    if (ui?.mode === 'busy' && this.pickAreaHeld) return this.pickAreaHeld;
    if (!ui || !s || ui.slot === null) return 0;
    const u = s.units[ui.slot]!;
    if (ui.mode === 'attack') return attackEffectArea(u.classId, computeCombatStats(u, s.getClasses(), s.getItems()).equipment);
    if (ui.mode === 'tactic-target' && ui.tacticId !== null) return s.getTactics()[ui.tacticId]?.areaPattern ?? 0;
    return 0;
  }

  /** 잘못 고른 대상의 문구가 떠 있는 동안에는 고르기 루틴 안이라 범위 번호가 남는다(지우는 곳은 끝 `0x4576d4` 하나). */
  private pickAreaHeld = 0;
  /** 마지막으로 돈 입력 루프의 상태. 루프 밖이면 null. */
  private cursorMode: string | null = null;
  /** 마지막으로 그린 효과 범위 번호. */
  private drawnAreaPattern = 0;

  /**
   * 고르기가 끝나면(취소·확정·대상 없음·페이즈 종료) 범위 번호가 0 이 되고(`0x4576d4`) 커서를 다시 그린다. 상태를 바꾸는 곳이 많아
   * 매 프레임 견줘 달라졌을 때만 다시 그린다 — 예전에는 커서가 다른 칸으로 옮겨 갈 때까지 초록 테두리가 남았다.
   */
  private syncBattleCursor(): void {
    const mode = this.bp?.mode ?? null;
    if (this.mapLoopActive()) {
      this.syncHover();
      this.cursorMode = mode;
    } else if (this.cursorMode !== null && this.modalDepth === 0) {
      // 대상 고르기(`0x4576a0`)와 아군 차례(`0x45074a`)가 끝날 때, 확인 상자 앞(`0x4505f4`)에서 커서를 지운다. 이동할 칸을 고른 뒤
      // (`0x43fa92`~)에는 지우지 않아 고른 칸에 남는다.
      if (!this.bp || TARGET_MODES.has(this.cursorMode) || this.battleConfirm.visible) this.clearBattleCursor();
      this.cursorMode = null;
    }
    if (this.pickingAreaPattern() !== this.drawnAreaPattern) this.drawBattleCursor();
  }

  private drawBattleCursor(): void {
    this.battleCursorGfx.clear();
    this.drawnAreaPattern = this.pickingAreaPattern();
    const h = this.battleHover;
    if (!h) return;
    // 대상 고르기 중에는 효과 범위 칸에 초록 체크 테두리를 함께 그린다(`0x454516` → `0x453ead`, rangeTint.ts cursorAreaCells).
    const g = this.battleSession?.grid;
    const frame = this.battleArt.areaFrame();
    for (const c of g ? cursorAreaCells(this.drawnAreaPattern, h.x, h.y, g.w, g.h) : []) {
      if (frame) this.battleCursorGfx.rect(c.x * CELL_PX, c.y * CELL_PX, CELL_PX, CELL_PX).fill({ texture: frame });
      else this.battleCursorGfx.rect(c.x * CELL_PX + 4, c.y * CELL_PX + 4, CELL_PX - 8, CELL_PX - 8).stroke({ color: 0x00a000, width: 8 });
    }
    // 원작 커서 테두리는 흰색(D-B4, 영상 S_01 154s: 흰 선 + 안쪽 연회색 선).
    this.battleCursorGfx.rect(h.x * CELL_PX + 1, h.y * CELL_PX + 1, CELL_PX - 2, CELL_PX - 2).stroke({ color: SCREEN_WHITE, width: 2 });
    this.battleCursorGfx.rect(h.x * CELL_PX + 2.5, h.y * CELL_PX + 2.5, CELL_PX - 5, CELL_PX - 5).stroke({ color: 0xa8a8a8, width: 1 });
  }

  /** 범위 칸(D-B6): 이동 = 파랑 체크(팔레트 0x3c), 공격·책략·도구 = 빨강 체크(0x28). 격자선·출발 칸 테두리 없음(rangeTint.ts). */
  private drawBattleRange(cells: readonly { x: number; y: number }[], kind: 'move' | 'attack' | 'tactic'): void {
    this.paintBattleRange(cells, kind);
  }

  /**
   * 범위 칠하기 공용(rangeTint.ts): fill 칸 = kind 색 체크 무늬, frames 칸 = MARK.E5 0xcc0 빨간 체크 테두리(이동 범위와 함께
   * 보일 때의 공격 닿는 칸, `0x45440f`). 그림을 못 읽었으면 반투명 단색으로 대신한다.
   */
  private paintBattleRange(fill: readonly { x: number; y: number }[], kind: RangeKind, frames: readonly { x: number; y: number }[] = []): void {
    const g = this.battleRangeGfx.clear();
    const tex = this.battleArt.checker(rangeColorIndex(kind));
    for (const c of fill) {
      g.rect(c.x * CELL_PX, c.y * CELL_PX, CELL_PX, CELL_PX);
      if (tex) g.fill({ texture: tex });
      else g.fill({ color: kind === 'move' ? 0x0000c0 : kind === 'aiMove' ? 0x00a000 : 0xf00000, alpha: 0.5 });
    }
    const fr = this.battleArt.attackFrame();
    for (const c of frames) {
      if (fr) g.rect(c.x * CELL_PX, c.y * CELL_PX, CELL_PX, CELL_PX).fill({ texture: fr });
      else g.rect(c.x * CELL_PX + 4, c.y * CELL_PX + 4, CELL_PX - 8, CELL_PX - 8).stroke({ color: 0xd02010, width: 8 });
    }
  }

  // ---- 유닛 정보 창(0x4425ff, 닫기 0x455e12) — 사용자 보고 9 ----

  /**
   * 아군/우군/적군 어느 쪽 유닛을 클릭해도 정보(장수열전·능력치·장비) + 이동/공격 범위를 보여준다.
   * 위치는 battleView 오른쪽 위 구석에 고정(근사 — 원작의 정확한 창 좌표는 미확인). 이동 범위 색은
   * 튜토리얼 시연과 같은 규칙(아군 청색 `0x453be3`/우군 녹색 `0x437290`) + 적군은 [추정]으로 경고색(빨강).
   */
  private renderUnitInfoPanel(u: BattleUnit): void {
    // 고른 순간 부대 창은 닫히고(`0x455e12`), 떠 있는 「장수 정보」 창은 그 부대로 바뀐다(`0x43f648`).
    if (!this.battleSession) return;
    this.battleInfoPanelSlot = u.slot;
    this.popupSkip = u.slot;
    if (!this.popupLock) this.hideUnitPopup();
    this.followGeneralInfo(u.slot);
  }

  /** 조작할 수 없는(다른 편·행동 끝·상태이상) 유닛을 클릭했을 때: 정보 창 + 이동/공격 범위를 함께 보여준다. */
  private showUnitInfoAndRange(u: BattleUnit): void {
    const s = this.battleSession;
    if (!s) return;
    this.renderUnitInfoPanel(u);
    const range = s.moveRangeOf(u.slot);
    const g = s.grid;
    // 색: 조작할 수 있는 부대 = 파랑(0x3c), 그 밖 = 초록(0x5a) — 튜토리얼 대사 「녹색」「청색」, `0x4543c6`(뷰 +0x64). 공격 칸 = 빨간 체크 테두리.
    const kind: RangeKind = u.aiMode === 7 || u.faction === Faction.Player ? 'move' : 'aiMove'; // `0x43f71b`~`0x43f74b`
    const fill = range && g ? reachedCells(range, g.w) : [{ x: u.x, y: u.y }];
    this.paintBattleRange(fill, kind, g ? attackCells(this.attackPatternOf(s, u), u.x, u.y, g.w, g.h) : []);
  }

  private hideUnitInfoPanel(): void {
    if (this.battleInfoPanelSlot === null) return;
    this.battleInfoPanelSlot = null;
    this.popupSkip = null;
    this.battleInfoPanel.visible = false;
    if (!this.popupLock) this.hideUnitPopup();
  }

  // ---- 메뉴/확인 창/배너 ----

  /** 행동 메뉴·책략 목록 그림(돌 무늬 단추·대리석·CMDICON 아이콘). */
  private menuArt(): MenuArt {
    return {
      stone: this.hudAssets.pattern(10),
      marble: this.hudAssets.windowPattern(),
      cmdIcon: (i, disabled) => this.hudAssets.commandIcon(i, disabled),
      barTile: (kind) => this.battleArt.barTile(kind),
    };
  }

  /** battleMenu 의 지금 크기(행동 메뉴 = 대화상자 279, 목록 창 = 282/242). */
  private battleMenuSize: { w: number; h: number } = { w: ACTION_MENU_W, h: ACTION_MENU_H };

  /** 지금 떠 있는 목록 창(책략·도구)과 그 스크롤 막대 끌기. */
  private battleTable: TableWindow | null = null;
  private battleTableDrag: ((y: number) => void) | null = null;

  /** 행동 메뉴·목록 창의 키보드 초점. */
  private battleMenuFocus: DialogFocus | null = null;

  private battleTableControls(t: TableWindow): FocusControl[] {
    const cancel: FocusControl = { id: 'cancel', view: t.cancel, w: t.cancel.menuW ?? 0, h: t.cancel.menuH ?? 0, group: t.oneGroup ? 1 : undefined, press: () => t.cancel.onClick?.() };
    const first = t.rows[t.top()];
    if (!first) return [cancel];
    const list: FocusControl = {
      id: 'list',
      view: first,
      w: first.menuW ?? 0,
      h: first.menuH ?? 0,
      group: cancel.group,
      key: (key) => {
        const next = listKeyTarget(key, this.menuHover ? t.rows.indexOf(this.menuHover) : -1, t.rowCount, t.visibleRows);
        if (next === null) return key === 'ArrowLeft' || key === 'ArrowRight';
        if (next < t.top()) t.setTop(next);
        else if (next >= t.top() + t.visibleRows) t.setTop(next - t.visibleRows + 1);
        this.rebuildBattleHits();
        this.setMenuHover(t.rows[next] ?? null);
        return true;
      },
      mark: () => null,
      blur: () => this.setMenuHover(null),
    };
    return [cancel, list];
  }

  private fillBattleMenu(children: MenuChild[], w: number, h: number, table: TableWindow | null = null): void {
    this.battleTable = table;
    this.battleTableDrag = null;
    for (const c of this.battleMenu.removeChildren()) c.destroy({ children: true });
    for (const c of children) this.battleMenu.addChild(c);
    this.battleMenuSize = { w, h };
    this.battleMenuFocus = new DialogFocus(table ? () => this.battleTableControls(table) : () => actionMenuControls(children));
    this.battleMenu.visible = true;
    this.battleTopRaised = true;
    this.generalInfo.setActive(false);
  }

  /** 행동 메뉴(`0x46069a`, 대화상자 279): 0 공격 / 1 책략 / 2 도구 / 3 대기 + 취소(D25). */
  private openBattleMenu(): void {
    this.popupSkip = null;
    this.closeBattleMenu();
    this.hideUnitPopup();
    const ui = this.bp;
    const s = this.battleSession;
    if (ui && s && ui.slot !== null) {
      // 책략 단추는 지금 레벨까지 배운 책략이 하나라도 있으면 켠다(`0x44014b`~`0x4401fb`) — MP·날씨·금책은 보지 않는다.
      const canTactic = hasLearnedTactic(s, ui.slot);
      const items = s.getItems();
      // 도구: 소모품(itemCategory Consumable)만 — 태평청령서 같은 보조구는 UNIT_EQUIP 몫이라 여기 올리지 않는다.
      const canItem = [...s.itemBag].some(([id, n]) => n > 0 && items[id] && isBattleUsableItem(items[id]!));
      // 공격 단추는 공격 범위 안에 적 후보가 있을 때만 켠다(`0x43ff9e` → `0x440383` → `0x438726` 적 모드, 없으면 `0x4405b0(0)` 그대로).
      const canAttack = this.attackCandidateMessage(s, s.units[ui.slot]!) === null;
      const children = buildActionMenu(this.menuArt(), {
        attack: canAttack ? () => this.onBattleMenuAttack() : null,
        tactic: canTactic ? () => this.onBattleMenuMagic() : null,
        item: canItem ? () => this.onBattleMenuItem() : null,
        wait: () => this.onBattleMenuWait(),
        cancel: () => this.battleCancel(),
      });
      this.fillBattleMenu(children, ACTION_MENU_W, ACTION_MENU_H);
    }
    this.battleMenu.visible = true;
    this.positionBattleMenu();
  }

  /** 행동 메뉴·목록 창 자리(menus.ts battleMenuPosition) — 영상 S_00 752s(왼쪽)·S_01 168s(오른쪽)와 맞는다. */
  private positionBattleMenu(): void {
    const ui = this.bp;
    const s = this.battleViewSession;
    if (!ui || ui.slot === null || !s) return;
    const u = s.units[ui.slot]!;
    const { w, h } = this.battleMenuSize;
    const p = cellToStage(u.x, u.y, this.battleScroll);
    const at = battleMenuPosition(p, w, h, { w: BATTLE_VIEW_W, h: BATTLE_VIEW_H }, CELL_PX);
    this.battleMenu.position.set(at.x, at.y);
    this.rebuildBattleHits();
  }

  private closeBattleMenu(): void {
    this.releaseMenuPress();
    this.menuRightPress = false;
    for (const c of this.battleMenu.removeChildren()) c.destroy({ children: true });
    this.battleMenu.visible = false;
    this.battleTable = null;
    this.battleTableDrag = null;
    this.rebuildBattleHits();
  }

  /**
   * 「전부대의 명령을 종료하겠습니까?」(턴 종료 확인, `0x450130` → `0x431c4c(1, …)`) — D27. 메시지 상자(대화상자 340, 아이콘 137)를 본 창 바깥 테두리의
   * 한가운데에 놓는다(`0x464386`). 테두리·제목·메뉴를 뺀 게임 화면 좌표로는 (312, 201)이 가운데다. battleConfirm 은 상자가 떠 있다는 표시.
   */
  private battleConfirmBox: MessageBox | null = null;

  private openBattleConfirm(): void {
    this.closeBattleConfirm();
    this.hideUnitPopup();
    this.battleConfirm.visible = true;
    void this.messageIcon().then((icon) => {
      if (!this.battleConfirm.visible || this.battleConfirmBox) return;
      const box = messageBox(this.app.stage, { title: APP_TITLE, text: '전부대의 명령을 종료하겠습니까?', buttons: ['예', '아니오'], icon });
      this.battleConfirmBox = box;
      void box.answer.then((i) => {
        if (this.battleConfirmBox === box) this.onBattleConfirm(i === 0);
      });
    });
  }

  private closeBattleConfirm(): void {
    const box = this.battleConfirmBox;
    this.battleConfirmBox = null;
    if (box && !box.root.destroyed) box.root.destroy({ children: true });
    this.battleConfirm.visible = false;
    this.rebuildBattleHits();
  }

  /** 메뉴·목록 창의 누를 수 있는 자리(앞에 있는 것부터). 마지막은 창 바탕이다. 무엇을 하는지는 pressBattleMenu·handleBattlePointerUp. */
  private rebuildBattleHits(): void {
    const hits: BattleHitArea[] = [];
    if (this.battleMenu.visible) {
      for (const child of this.battleMenu.children as MenuChild[]) {
        if (!child.visible || (!child.onClick && !child.onPress)) continue; // 굴려서 안 보이는 줄은 누를 수 없다
        hits.push({ x: this.battleMenu.x + child.x, y: this.battleMenu.y + child.y, w: child.menuW ?? 72, h: child.menuH ?? 26, child });
      }
      hits.push({ x: this.battleMenu.x, y: this.battleMenu.y, ...this.battleMenuSize, child: null });
    }
    this.battleHits = hits;
  }

  // ---- 입력 ----

  private handleBattlePointerMove(e: PointerEvent): void {
    if (!this.battleViewVisible) return;
    const p = this.canvasToStage(e);
    this.battlePointer = p;
    if (this.battleTableDrag) {
      this.battleTableDrag(p.y);
      this.refreshBattleTable();
      return;
    }
    if (this.menuPress?.kind === 'drag') {
      this.battleMenu.position.set(Math.round(p.x - this.menuPress.dx), Math.round(p.y - this.menuPress.dy));
      this.rebuildBattleHits();
      return;
    }
    if (this.menuPress?.kind === 'button') this.menuPress.child.onPressed?.(this.overMenuChild(this.menuPress.child, p));
    this.updateMenuHover(p);
    this.syncHover();
  }

  /** 네모 커서를 지금 마우스 자리로(`0x455fe3`). 입력 루프 밖에서는 옮기지 않는다. */
  private syncHover(): void {
    if (this.tutorialCursorLock || !this.mapLoopActive() || !this.mainActive()) return;
    const p = this.battlePointer;
    const g = this.battleGrid();
    const cell = g && p && !this.minimap.contains(p.x, p.y) && !this.overGeneralInfo(p) ? stageToCell(p.x, p.y, this.battleScroll, g.w, g.h) : null;
    if (!cell && this.cursorPinned) return;
    this.cursorPinned = false;
    const same = cell && this.battleHover && cell.x === this.battleHover.x && cell.y === this.battleHover.y;
    if (same || (!cell && !this.battleHover)) return;
    this.battleHover = cell;
    this.drawBattleCursor();
    this.refreshBattleInfo();
    this.followHover();
  }

  /** 떠 있는 「장수 정보」 창은 커서를 올린 부대로 바뀐다. 가장자리에서 스크롤되는 동안에는 바뀌지 않는다(`0x45034b`). */
  private followHover(): void {
    const h = this.battleHover;
    const u = h && this.battleViewSession?.unitAt(h.x, h.y);
    const d = this.edgeDir();
    if (u && d.dx === 0 && d.dy === 0) this.followGeneralInfo(u.slot);
  }

  /** 네모 커서를 지운다(`0x4565fc`). */
  private clearBattleCursor(): void {
    this.cursorPinned = false;
    if (this.tutorialCursorLock || !this.battleHover) return;
    this.battleHover = null;
    this.drawBattleCursor();
  }

  /** 목록 창을 n줄 굴린다. */
  private scrollBattleTable(n: number): void {
    const t = this.battleTable;
    if (t && t.setTop(t.top() + n)) this.refreshBattleTable();
  }

  private refreshBattleTable(): void {
    this.rebuildBattleHits();
    if (this.battlePointer) this.updateMenuHover(this.battlePointer);
  }

  /** 커서 밑의 메뉴 줄(보이는 것만). */
  private menuChildAt(p: { x: number; y: number }): MenuChild | null {
    if (!this.battleMenu.visible) return null;
    return (
      (this.battleMenu.children as MenuChild[]).find((c) => {
        const x = p.x - this.battleMenu.x - c.x;
        const y = p.y - this.battleMenu.y - c.y;
        return c.visible && (c.onHover || c.onInfo) && x >= 0 && x < (c.menuW ?? 0) && y >= 0 && y < (c.menuH ?? 0);
      }) ?? null
    );
  }

  /** 목록 창 줄에 마우스가 들고 날 때(원작 줄 강조 → `0x46835c`, 줄 밖은 −1 로 되돌림). */
  private updateMenuHover(p: { x: number; y: number }): void {
    const at = !this.battleMenu.visible
      ? null
      : ((this.battleMenu.children as MenuChild[]).find((c) => {
          const x = p.x - this.battleMenu.x - c.x;
          const y = p.y - this.battleMenu.y - c.y;
          return c.visible && c.onHover && x >= 0 && x < (c.menuW ?? 0) && y >= 0 && y < (c.menuH ?? 0);
        }) ?? null);
    this.setMenuHover(at);
  }

  private setMenuHover(at: MenuChild | null): void {
    if (at === this.menuHover) return;
    if (this.menuHover && !this.menuHover.destroyed) this.menuHover.onHover?.(false);
    this.menuHover = at;
    at?.onHover?.(true);
  }

  private handleBattlePointerDown(e: PointerEvent): void {
    if (!this.battleViewVisible || this.modalDepth > 0) return;
    const p = this.canvasToStage(e);
    this.battlePointer = p;
    if (e.button === 0) this.battleLeftHeld = true;
    if (this.closeTerrain) {
      this.terrainArmed = true;
      return;
    }
    // 턴 종료 확인(대화상자 340)은 상자 안팎 모두 오른쪽 단추에 반응하지 않는다(vtable `0x490528` +4 = 빈 함수 `0x41e970`, 주인 창은 꺼져 있다).
    if (this.battleConfirm.visible) return;
    // 행동 메뉴·목록 창은 단추를 뗄 때 움직인다(handleBattlePointerUp).
    if (this.battleMenu.visible) {
      if (e.button === 2) this.menuRightPress = true;
      else if (e.button === 0) this.pressBattleMenu(p);
      return;
    }
    if (e.button === 2) {
      // 유닛 위 오른쪽 클릭 = 「장수 정보」 대화상자(D22, 영상 711s). 그 밖은 한 단계 취소.
      const g0 = this.battleGrid();
      const cell0 = g0 ? stageToCell(p.x, p.y, this.battleScroll, g0.w, g0.h) : null;
      const u0 = cell0 && this.battleViewSession ? this.battleViewSession.unitAt(cell0.x, cell0.y) : null;
      // 부대를 고르기 전(`0x450561`)에만 연다 — 이동할 칸을 고르는 동안의 오른쪽 단추는 유닛 위에서도 취소다(`0x456478`~`0x45649b`).
      if (u0 && this.bp?.mode === 'idle') {
        this.openGeneralInfoFor(u0.slot);
        return;
      }
      // 빈 칸 오른쪽 단추 = 「전부대의 명령을 종료하겠습니까?」(`0x450561` 유닛 없음 → 이벤트 6 → `0x4505b6`).
      if (cell0 && !u0 && this.bp?.mode === 'idle') {
        this.onBattleTurnEnd();
        return;
      }
      // 공격·책략·도구의 대상 고르기(창이 숨은 상태)를 그만둘 때(`0x45731d` → `0x4576be`~`0x4576c7`)와 이동할 칸 고르기를 그만둘 때(`0x43f7be` →
      // `0x43f9dd`~`0x43f9e6`)도 SE01.
      const picking = this.bp?.mode === 'selected' || TARGET_MODES.has(this.bp?.mode ?? '');
      if (picking) this.playSe(1, 1);
      this.battleCancel();
      return;
    }
    const ui = this.bp;
    const s = this.battleSession;
    const g = this.battleGrid();
    if (!ui || !s || !g) return;
    const cell = stageToCell(p.x, p.y, this.battleScroll, g.w, g.h);
    if (!cell) return;
    // 가장자리에서 스크롤되는 동안에는 왼쪽 단추가 칸을 고르지 않는다(누르고 있으면 8칸씩 옮긴다).
    const edge = this.edgeDir();
    if (edge.dx !== 0 || edge.dy !== 0) return;
    // 커서는 입력 루프 안에서만 놓는다(`0x455fe3`) — 연출·대사·결과 화면을 넘기는 클릭은 칸을 찍지 않는다.
    if (this.mapLoopActive()) {
      this.cursorPinned = false;
      this.battleHover = cell;
      this.drawBattleCursor();
      this.refreshBattleInfo();
      this.followHover();
    }
    if (ui.mode === 'idle') {
      this.playSe(0, 1); // `0x450435`: 평상시 왼쪽 단추는 부대든 빈 칸이든 먼저 SE00
      if (s.unitAt(cell.x, cell.y)) this.trySelectBattleUnit(cell.x, cell.y);
      else void this.inspectTerrain(cell.x, cell.y);
    } else if (ui.mode === 'inspect') {
      void this.finishInspect(true);
    } else if (ui.mode === 'selected') {
      const u = s.units[ui.slot!]!;
      const outcome = moveClickOutcome(ui.range, g.w, u, cell, !!s.unitAt(cell.x, cell.y));
      if (outcome.kind === 'reject') {
        // 범위 밖: 원작은 범위·선택을 그대로 두고 양피지 띠로 알린다(D-B9, `0x43f8fd`, 영상 S_01 386s). 취소는 오른쪽 클릭.
        this.playSe(2, 1);
        void this.showStripBanner(outcome.message);
        return;
      }
      if (cell.x === u.x && cell.y === u.y) {
        // 제자리 = 이동하지 않고 행동 메뉴. SE00(`0x43fadb`~`0x43fae4`).
        this.playSe(0, 1);
        ui.origin = { x: u.x, y: u.y, dir: u.dir, moveDone: u.moveDone };
        this.battleRangeGfx.clear();
        ui.mode = 'menu';
        this.openBattleMenu();
        this.updateBattleHud();
      } else if (ui.range?.canStop(cell.x, cell.y)) {
        void this.walkSelectedUnit(cell.x, cell.y);
      } else {
        // 범위 밖: 다른 자기 유닛이면 그쪽을 고르고, 아니면 선택 취소.
        this.deselectBattleUnit();
        const other = s.unitAt(cell.x, cell.y);
        if (other && other.aiMode === 7 && !other.actionDone) this.trySelectBattleUnit(cell.x, cell.y);
      }
    } else if (ui.mode === 'attack') {
      // 공격도 같은 고르기 루프(`0x45731d` 모드 1 = 적): 범위 안 빈 칸 무시, 범위 밖·같은 편은 SE02 + 띠 문구 뒤 계속 고른다.
      const target = s.unitAt(cell.x, cell.y);
      const inRange = ui.actionCells?.some((c) => c.x === cell.x && c.y === cell.y) ?? false;
      const pick = pickTargetCell(pickModeTargetsAllies(PickMode.Attack), s.units[ui.slot!]!, target, inRange);
      if (pick.kind === 'ignore') return;
      if (pick.kind === 'reject') {
        this.playSe(2, 1);
        void this.showTargetPickMessage(pick.message, 'attack');
        return;
      }
      void this.performPlayerAttack(ui.slot!, target!.slot);
    } else if (ui.mode === 'tactic-target') {
      const inRange = ui.actionCells?.some((c) => c.x === cell.x && c.y === cell.y) ?? false;
      const tactic = s.getTactics()[ui.tacticId!];
      if (tactic) {
        // 대상 고르기 루프(`0x45731d`): 범위 밖·편이 다른 유닛은 SE02 + 띠 문구 뒤 계속 고르고, 범위 안 빈 칸은 무시한다.
        const pick = tacticPickCell(tactic, s.units[ui.slot!]!, s.unitAt(cell.x, cell.y), inRange);
        if (pick.kind === 'ignore') return;
        if (pick.kind === 'reject') {
          this.playSe(2, 1);
          void this.showTargetPickMessage(pick.message, 'tactic-target');
          return;
        }
      }
      // 고른 대상 칸 지형이 안 맞으면(`0x422aba`) 원작은 띠 문구만 보이고 MP·행동을 쓰지 않은 채 책략 창으로 돌아간다(`0x43fd67`).
      const picked = s.unitAt(cell.x, cell.y);
      const reject = !tactic || !picked ? null
        : ui.tacticId === RECALL_TACTIC_ID && picked.slot === ui.slot ? MSG_RECALL_SELF // 회귀는 자기 자신에게 못 쓴다(`0x422ecc`)
          : tacticTargetTerrainReject(tactic.effectType, s.terrainAt(cell.x, cell.y));
      if (reject) {
        this.battleRangeGfx.clear();
        ui.tacticId = null;
        ui.actionCells = null;
        void this.showTargetPickMessage(reject, 'tactic-list');
        return;
      }
      void this.performPlayerTactic(ui.slot!, ui.tacticId!, cell.x, cell.y);
    } else if (ui.mode === 'item-target') {
      // 도구도 같은 고르기 루프(`0x45731d` 모드 4 = 아군): 적을 고르면 「적군 부대입니다.」 뒤 계속 고른다.
      const target = s.unitAt(cell.x, cell.y);
      const inRange = ui.actionCells?.some((c) => c.x === cell.x && c.y === cell.y) ?? false;
      const pick = pickTargetCell(pickModeTargetsAllies(PickMode.Item), s.units[ui.slot!]!, target, inRange);
      if (pick.kind === 'ignore') return;
      if (pick.kind === 'reject') {
        this.playSe(2, 1);
        void this.showTargetPickMessage(pick.message, 'item-target');
        return;
      }
      // Item_CanUse(`0x41ea39`): 걸리면 띠 문구만 보이고 도구 창으로 돌아간다(`0x43feb8` → `0x43fdf9`).
      const useReject = itemUseReject(s.getItems()[ui.itemId!]!, target!);
      if (useReject) {
        this.battleRangeGfx.clear();
        ui.itemId = null;
        ui.actionCells = null;
        void this.showTargetPickMessage(useReject, 'item-list');
        return;
      }
      void this.performPlayerItem(ui.slot!, ui.itemId!, target!.slot);
    }
  }

  /** 제목 없는 창(행동 메뉴 279·목록 282/242)에서 누르고 있는 것: 단추, 목록, 바탕(끌기). */
  private menuPress: { kind: 'button'; child: MenuChild } | { kind: 'list' } | { kind: 'drag'; dx: number; dy: number } | null = null;
  private menuRightPress = false;

  private pressBattleMenu(p: { x: number; y: number }): void {
    const hit = this.battleHits.find((h) => p.x >= h.x && p.x < h.x + h.w && p.y >= h.y && p.y < h.y + h.h);
    if (!hit) return; // 창 밖: 본 창이 막혀 있다
    const c = hit.child;
    const list = this.battleTable?.list;
    const x = p.x - this.battleMenu.x;
    const y = p.y - this.battleMenu.y;
    if (c?.onPress) {
      // 스크롤 막대는 누르는 순간 움직인다.
      const drag = c.onPress(y - c.y);
      this.battleTableDrag = drag ? (yy) => drag(yy - this.battleMenu.y - c.y) : null;
      this.refreshBattleTable();
    } else if (c?.onClick && !c.onHover) {
      this.menuPress = { kind: 'button', child: c };
      this.playSe(0, 'idle'); // 눌린 단추를 그릴 때(`0x473a93` BM_GETSTATE → `0x473da7`)
      c.onPressed?.(true);
    } else if (list && x >= list.x && x < list.x + list.w && y >= list.y && y < list.y + list.h) this.menuPress = { kind: 'list' };
    else this.menuPress = { kind: 'drag', dx: x, dy: y }; // 바탕을 왼쪽 단추로 끌면 창이 움직인다(`0x4709b8`~`0x470a86`)
  }

  private overMenuChild(c: MenuChild, p: { x: number; y: number }): boolean {
    const x = p.x - this.battleMenu.x - c.x;
    const y = p.y - this.battleMenu.y - c.y;
    return !c.destroyed && c.parent === this.battleMenu && c.visible && x >= 0 && x < (c.menuW ?? 0) && y >= 0 && y < (c.menuH ?? 0);
  }

  private releaseMenuPress(): void {
    if (this.menuPress?.kind === 'button' && !this.menuPress.child.destroyed) this.menuPress.child.onPressed?.(false);
    this.menuPress = null;
  }

  /** 지형 창 닫기, 행동 메뉴·목록의 단추·줄·오른쪽 단추는 뗄 때 움직인다. */
  private handleBattlePointerUp(e: PointerEvent): void {
    const press = this.menuPress;
    const right = this.menuRightPress && e.button === 2;
    this.releaseMenuPress();
    this.menuRightPress = false;
    if (!this.battleViewVisible || this.modalDepth > 0) return;
    if (this.closeTerrain && this.terrainArmed) {
      this.terrainArmed = false;
      this.closeTerrain();
      return;
    }
    if (!this.battleMenu.visible || (!press && !right)) return;
    const p = this.canvasToStage(e);
    if (right) {
      // 목록 줄 위 오른쪽 단추 = 정보 창(`0x46728d` 0x205 → `+0x38`: 책략 285·도구 167). 못 고르는 줄에서도 열린다. 그 밖은 SE01 과 함께 한 단계 취소
      // (`0x470931` → `0x46f29c`, `0x46f3d0`).
      const row = this.menuChildAt(p);
      if (row?.onInfo) row.onInfo();
      else {
        this.playSe(1, 'idle');
        this.battleCancel();
      }
      return;
    }
    if (press?.kind === 'button') {
      if (this.overMenuChild(press.child, p)) press.child.onClick?.(); // 밖에서 떼면 취소
    } else if (press?.kind === 'list') {
      // 뗀 자리의 줄을 고른다(`0x46728d` 0x202). SE00 도 이때 난다(`0x468337`·`0x469ed1` → `0x467374`).
      const row = this.menuChildAt(p);
      if (!row?.onHover || !row.onClick) return;
      this.playSe(0, 'idle');
      row.onClick();
    }
  }

  private handleBattleKey(e: KeyboardEvent, down: boolean): void {
    if (!this.battleViewVisible) return;
    const target = e.target as HTMLElement | null;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (!down || this.modalDepth > 0) return;
    // 맵 위에서 부대·칸을 고르는 동안에는 원작에 키가 없다(입력은 마우스 단추만 본다, `0x42eb2b`). 메뉴·확인 상자만 대화상자 키를 받는다.
    // 확인 상자(340)의 키는 winKit 이, 「장수 정보」 창이 활성이면 아무도 받지 않는다.
    if (!this.battleMenu.visible || this.battleConfirm.visible || this.generalInfo.active) return;
    if (e.key === 'Escape') this.battleCancel();
    else {
      // 행동 메뉴(279)·목록 창(282/242)의 처음 초점 = 「취소」.
      if (this.battleMenuFocus?.key(e.key, e.shiftKey, e.repeat)) e.preventDefault();
    }
  }

  /** 클릭한 칸의 유닛을 고른다. 조작할 수 없으면 원작 안내 문구(표 `0x4987fc~`)를 보여 준다. */
  private trySelectBattleUnit(x: number, y: number): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s) return;
    const u = s.unitAt(x, y);
    if (!u) {
      // 빈 칸: 다른 편 유닛을 살펴보던 정보 창이 열려 있었으면 닫는다.
      if (this.battleInfoPanelSlot !== null) {
        this.hideUnitInfoPanel();
        this.battleRangeGfx.clear();
      }
      return;
    }
    const refuse = unitRefuseMessage(u);
    if (refuse !== null) {
      // `0x43f648`: 범위만 먼저 보이고 다음 클릭을 기다린다. 그 클릭은 어느 칸이든 문구를 띄우고 범위를 걷는 데 쓰인다(finishInspect).
      this.showUnitInfoAndRange(u);
      this.inspectMessage = refuse;
      this.inspectSlot = u.slot;
      ui.mode = 'inspect';
      this.updateBattleHud();
      return;
    }
    // 조작할 수 있는 내 유닛도 정보 창은 띄운다(이동 범위·선택 흐름 자체는 그대로 — 범위 그림은 battleRangeGfx
    // 하나를 공유하므로 여기서는 패널 텍스트만 갱신한다).
    this.renderUnitInfoPanel(u);
    const range = s.moveRangeOf(u.slot);
    ui.slot = u.slot;
    ui.range = range;
    ui.mode = 'selected';
    if (u.moveDone) {
      // 이미 움직인 유닛(이동 뒤 메뉴를 닫지 않은 경우는 없지만 안전하게): 바로 메뉴.
      ui.origin = { x: u.x, y: u.y, dir: u.dir, moveDone: u.moveDone };
      ui.mode = 'menu';
      this.openBattleMenu();
    } else {
      // 이동할 칸을 고르는 동안 지금 자리에서 닿는 공격 칸에 빨간 체크 테두리를 함께 그린다(`0x43f772` → `0x4559bc(칸, 사정)`,
      // 커서를 따라가지 않는다). 칸을 고르거나 취소하면 둘 다 지운다(`0x43fa99`~`0x43fac8`).
      const g = s.grid;
      this.paintBattleRange(range && g ? reachedCells(range, g.w) : [{ x: u.x, y: u.y }], 'move', g ? attackCells(this.attackPatternOf(s, u), u.x, u.y, g.w, g.h) : []);
    }
    this.updateBattleHud();
  }

  /** trySelectBattleUnit 이 범위를 보인 유닛의 문구(ui.mode = 'inspect' 동안). */
  private inspectMessage = '';
  /** 그 유닛의 슬롯. */
  private inspectSlot = 0;

  /**
   * 조작할 수 없는 유닛의 범위를 보인 뒤의 다음 클릭(`0x43f911` 표의 갈래 0·1·5·6): 왼쪽이면 SE02 + 띠 문구(범위는 그대로 보인다),
   * 오른쪽이면 SE01 → 범위를 걷고 부대 고르기로 돌아간다.
   */
  private async finishInspect(show: boolean): Promise<void> {
    const ui = this.bp;
    if (!ui) return;
    ui.mode = 'busy';
    this.playSe(show ? 2 : 1, 1);
    if (show) await this.showStripBanner(this.inspectMessage);
    if (this.bp !== ui) return;
    this.releaseBattleUnit(this.inspectSlot);
  }

  /** 행동 없이 유닛을 놓는다: 선택을 풀고, 페이즈 루프가 트리거를 한 번 볼 때까지 입력을 막는다(`0x4504b7` → `0x45d5f7`). */
  private releaseBattleUnit(slot: number): void {
    const ui = this.bp;
    if (!ui) return;
    this.deselectBattleUnit();
    ui.mode = 'busy';
    ui.pendingDeselect = slot;
    this.updateBattleHud();
  }

  private deselectBattleUnit(): void {
    const ui = this.bp;
    if (!ui) return;
    ui.mode = 'idle';
    ui.slot = null;
    ui.range = null;
    ui.origin = null;
    this.battleRangeGfx.clear();
    this.closeBattleMenu();
    this.hideUnitInfoPanel();
    this.updateBattleHud();
  }

  /** 고른 유닛을 경로(pathTo)대로 걷게 한 뒤 applyMove → 행동 메뉴. */
  private async walkSelectedUnit(tx: number, ty: number): Promise<void> {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || ui.slot === null || !ui.range) return;
    const path = ui.range.pathTo(tx, ty);
    if (!path) return;
    const token = this.battlePhaseToken;
    const u = s.units[ui.slot]!;
    ui.origin = { x: u.x, y: u.y, dir: u.dir, moveDone: u.moveDone };
    ui.mode = 'moving';
    this.battleRangeGfx.clear();
    this.updateBattleHud();
    await this.animateBattleWalk(u.slot, path);
    if (token !== this.battlePhaseToken || this.bp !== ui) return; // 걷는 동안 페이즈가 끝났다(즉시 승패 등)
    s.applyMove(u.slot, path);
    ui.mode = 'menu';
    this.openBattleMenu();
    this.updateBattleHud();
  }

  /**
   * 칸 경로를 따라 걷는 화면 연출(한 칸 이동 `0x444170`). 모델은 바꾸지 않는다. 한 칸의 틱 수는 병과와 「장수 이동 속도」 설정으로
   * 정해지고(walkTicks), 그림은 칸의 앞 절반·뒤 절반에 하나씩((px − 1) / 24, `0x444687`), 효과음은 칸을 다 걸은 뒤 옮겨 간 칸의
   * 지형까지 보고 한 번 울린다(`0x44473b`).
   */
  private async animateBattleWalk(slot: number, path: readonly { x: number; y: number }[]): Promise<void> {
    const v = this.battleUnitVisuals.get(slot);
    if (!v) return;
    if (path.length < 2) {
      v.anim = null;
      return;
    }
    const classId = this.battleViewSession?.units[slot]?.classId;
    const ticks = walkTicks(classId ?? 3, getSettings().moveSpeed);
    for (let i = 1; i < path.length; i++) {
      const from = path[i - 1]!;
      const to = path[i]!;
      const dir = stepDirection(from.x, from.y, to.x, to.y) ?? 2;
      const g = this.battleGrid();
      if (g) this.battleScroll = walkFollowScroll(dir, from, this.battleScroll, g.w, g.h);
      for (let k = 1; k <= ticks; k++) {
        const d = (CELL_PX * k) / ticks;
        v.anim = { px: from.x * CELL_PX + (to.x - from.x) * d, py: from.y * CELL_PX + (to.y - from.y) * d, dir, step: Math.floor((d - 1) / 24), cell: from };
        await sleep(BATTLE_WALK_TICK_MS);
      }
      const se = classId !== undefined ? walkSe(classId, this.battleViewSession?.terrainAt(to.x, to.y) ?? null) : null;
      if (se !== null) this.playSe(se, 'keep'); // `0x4415d0`
    }
    v.anim = null;
  }

  private onBattleMenuWait(): void {
    const ui = this.bp;
    if (!ui || ui.slot === null) return;
    // 대기(+0xd |= 0x06): 실제 처리(markActionDone + unitActionDone)는 페이즈 루프가 한다.
    this.closeBattleMenu();
    this.battleRangeGfx.clear();
    ui.mode = 'busy';
    ui.pendingWait = ui.slot;
    this.updateBattleHud();
  }

  /** 공격 범위(AttackRange 0x441a1f, 간접 공격 장비면 그 값)를 보여준다. 클릭은 handleBattlePointerDown 이 처리. */
  private onBattleMenuAttack(): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || ui.slot === null) return;
    // 0x46069a 결과 0(공격)은 0x43fbea 로 바로 넘어간다 — 책략(0x43fd31)·도구(0x43fdec)처럼 하위
    // 목록 창이 따로 없으므로, 행동 메뉴는 책략/도구/대기와 마찬가지로 여기서 닫혀야 한다.
    this.closeBattleMenu();
    const u = s.units[ui.slot]!;
    const g = s.grid;
    const pattern = this.attackPatternOf(s, u);
    const cells = g ? attackCells(pattern, u.x, u.y, g.w, g.h) : [];
    // 후보가 없으면 범위를 보이며 문구 → SE01 뒤 행동 메뉴로(`0x457478` → `0x43fc35` → 메뉴 루프 `0x440226`).
    // 메뉴가 이 경우 공격 단추를 끄므로(openBattleMenu) 평소에는 닿지 않는다.
    const none = this.attackCandidateMessage(s, u);
    if (none) {
      void this.showTargetPickMessage(none, 'menu', { cells, kind: 'attack' });
      return;
    }
    this.drawBattleRange(cells, 'attack');
    ui.mode = 'attack';
    ui.actionCells = cells;
    this.updateBattleHud();
  }

  /**
   * 책략 목록(책략 창 `0x46849f`, 대화상자 282 — D26): 표 「책략명/효과/MP」 + 「취소」. 배운 책략은 모두 오르고(`0x467a14`), MP 가 모자란
   * 줄만 회색에 MP 숫자가 짙은 빨강(`0x4677af` 0x80)으로 남으며 눌러도 반응이 없다. 날씨·HP·보옥은 고른 뒤에 알린다(onPickTactic).
   */
  private onBattleMenuMagic(sort: { ids: number[]; sorted: SortedColumn } | null = null, firstRow = 0): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || ui.slot === null) return;
    this.closeBattleMenu();
    if (s.units[ui.slot]!.ailments & Ailment.Silence) {
      // 금책(비트 4)은 책략 단추만 막는다: SE02 → 띠 「금책 상태입니다.」(`0x498850`) → 행동 메뉴로(`0x43fd31` → `0x4402ad`).
      this.playSe(2, 1);
      void this.showTargetPickMessage('금책 상태입니다.', 'menu');
      return;
    }
    const ids = sort?.ids ?? learnedTacticIds(s, ui.slot);
    const tactics = s.getTactics();
    const items = s.getItems();
    const caster = s.units[ui.slot]!;
    const casterEquip = computeCombatStats(caster, s.getClasses(), items).equipment;
    const rows = ids.map((id) => {
      const t = tactics[id]!;
      const cost = mpCost(t, casterEquip);
      // 이름 앞 16×16 아이콘 = MgcIcon.dll 100 + 2·(레코드 +0x10)(D-B7, 영상 S_01 168s 선풍 노란 회오리, battleArt.ts).
      return { cells: [t.name, tacticEffectName(t.effectType), String(cost)], icon: this.battleArt.tacticIcon(t.animation), onClick: caster.mp >= cost ? () => this.onPickTactic(id) : null, previewCost: cost, disabledColors: { 2: 0x800000 }, onInfo: () => this.openTacticInfoFor(id) };
    });
    const win = buildTableWindow(
      this.menuArt(),
      dlu(131),
      [
        { title: '책략명', width: 70 },
        { title: '효과', width: 86 },
        { title: 'MP', width: 32, align: 'right' },
      ],
      rows,
      () => this.backToBattleMenu(),
      { name: this.state.personName(caster.personId), mp: caster.mp, maxMp: caster.maxMp },
      (column) => {
        const r = sortByColumn(ids, sort ? sort.sorted : INITIAL_SORT, column, (a, b) => compareTactics(column, { ...tactics[a]!, id: a }, { ...tactics[b]!, id: b }));
        this.onBattleMenuMagic({ ids: r.rows, sorted: r.sorted }, win.top());
      },
      firstRow,
    );
    this.fillBattleMenu(win.children, win.w, win.h, win);
    ui.mode = 'tactic-pick';
    this.positionBattleMenu();
    this.updateBattleHud();
  }

  /**
   * 원작 띠 문구(`0x431c4c(2, …)` → `0x431a4d`): 레벨업 띠와 같은 함수라 뷰 가운데(뷰 너비/2, 뷰 높이/2 − 48)에 뜨고
   * (속도+1)×10틱 보이다가 클릭하면 바로 닫힌다(`0x42ec06`). 칸 옆이 아니다. 그동안 ui.mode 를 'busy' 로 두고, 끝나면
   * 대상 고르기를 이어 가거나(next = 'attack' / 'tactic-target' / 'item-target', `0x45731d` 루프) 호출부 루프로 돌아간다:
   * 책략 창(next = 'tactic-list', `0x43fd67`), 도구 창(next = 'item-list', `0x43fdf9`), 행동 메뉴(next = 'menu', `0x440226`).
   */
  private async showTargetPickMessage(
    message: string,
    next: 'attack' | 'tactic-target' | 'item-target' | 'tactic-list' | 'item-list' | 'menu',
    noCandidate?: { cells: readonly { x: number; y: number }[]; kind: 'attack' | 'tactic' },
  ): Promise<void> {
    const ui = this.bp;
    if (!ui) return;
    const stay = next === 'attack' || next === 'tactic-target' || next === 'item-target';
    this.pickAreaHeld = stay ? this.pickingAreaPattern() : 0;
    ui.mode = 'busy';
    // 후보가 없을 때(`0x45731d`): 고르기 범위를 먼저 그리고(`0x45743a` `0x4559bc` → `0x457442` 다시 그림) 띠 문구(`0x457461`~`0x457484`)
    // → 범위를 지우고(`0x457698`) → 고르기를 그만둔 소리 SE01(`0x4576c7` `0x4768a0(1, 1)`, 오른쪽 클릭 취소와 같은 끝) 뒤 0xff 로 돌아간다.
    if (noCandidate) this.drawBattleRange(noCandidate.cells, noCandidate.kind);
    try {
      await this.showStripBanner(message);
    } finally {
      this.pickAreaHeld = 0;
      if (noCandidate) this.battleRangeGfx.clear();
    }
    if (noCandidate) this.playSe(1, 1);
    if (this.bp !== ui || ui.mode !== 'busy') return;
    if (next === 'attack' || next === 'tactic-target' || next === 'item-target') {
      ui.mode = next;
      return;
    }
    if (next === 'tactic-list') {
      ui.mode = 'menu';
      this.onBattleMenuMagic();
    } else if (next === 'item-list') {
      this.backToItemList();
    } else {
      this.backToBattleMenu();
    }
  }

  /** 공격 범위 안에 적 후보(HP > 0, 다른 편)가 없으면 「범위내에 적군 부대가 없습니다.」, 있으면 null(`0x440383`·`0x457450`). */
  private attackCandidateMessage(s: BattleSession, u: BattleUnit): string | null {
    const g = s.grid;
    const cells = g ? attackCells(this.attackPatternOf(s, u), u.x, u.y, g.w, g.h) : [];
    const inRange = cells.map((c) => s.unitAt(c.x, c.y)).filter((t): t is BattleUnit => t !== null);
    return noPickCandidateMessage(pickModeTargetsAllies(PickMode.Attack), u, inRange);
  }

  /** 도구 대상 고르기를 그만두거나 사용이 안 되면(`0x4201f7` 결과 0) 도구 창이 다시 열린다(`0x43fe35` → `0x43fdf9` → `0x43fe3b`). */
  private backToItemList(): void {
    const ui = this.bp;
    if (!ui) return;
    this.battleRangeGfx.clear();
    ui.itemId = null;
    ui.actionCells = null;
    ui.mode = 'menu';
    void this.openBattleItemList();
  }

  /** 대상 고르기를 그만두면(오른쪽 클릭 → `0x45731d` 가 0xff) 처리기는 시전 없이 끝나고 책략 창이 다시 열린다(`0x43fda3` → `0x43fd67`). */
  private backToTacticList(): void {
    const ui = this.bp;
    if (!ui) return;
    this.battleRangeGfx.clear();
    ui.tacticId = null;
    ui.actionCells = null;
    ui.mode = 'menu';
    this.onBattleMenuMagic();
  }

  /** 책략을 고르면 사정 범위(HITAREA, tactic.rangePattern)를 보여준다. */
  private onPickTactic(tacticId: number): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || ui.slot === null) return;
    const u = s.units[ui.slot]!;
    const tactic = s.getTactics()[tacticId];
    this.closeBattleMenu();
    // 시전 처리(`0x427cbf`) 맨 앞의 검사 `0x422439(…, 1)`: 걸리면 띠 문구 뒤 책략 창으로 돌아간다.
    const ctx = { classes: s.getClasses(), items: s.getItems(), moveTable: s.getMoveTable(), tactics: s.getTactics() };
    const reject = tacticCastReject(tacticId, u, ctx, currentWeatherKind(s.setup));
    if (reject !== null) {
      void this.showTargetPickMessage(reject, 'tactic-list');
      return;
    }
    if (tactic && !tacticFiltersByFaction(tacticId)) {
      // 기합·패기·명상·날씨·모래폭풍·현무·백호: 처리기가 대상 고르기 `0x45731d` 를 부르지 않는다 — 고르면 바로 시전한다
      // (대상은 tactics.ts immediateTacticTargets).
      void this.performPlayerTactic(ui.slot, tacticId, u.x, u.y);
      return;
    }
    const g = s.grid;
    const patternCells = g && tactic ? attackCells(tactic.rangePattern, u.x, u.y, g.w, g.h) : [];
    // 아군 대상 책략(모드 3: 회복·상승·회귀)은 자기 칸도 고를 수 있다(`0x4573eb` → `0x438726` 플래그 비트 0 → `0x439ba4`).
    const cells = tactic ? pickCellsWithSelf(tacticPicksAllies(tactic), u, patternCells) : patternCells;
    if (tactic) {
      // 범위 안에 고를 수 있는 편의 부대가 없으면 범위를 보이며 문구 → SE01 뒤 책략 창으로(`0x45743a`·`0x457450`~`0x4576c7`).
      // 목록에서 미리 회색으로 막지 않는다 — 판정은 고른 뒤 고르기 루틴 안에서 한다.
      const inRange = cells.map((c) => s.unitAt(c.x, c.y)).filter((t): t is BattleUnit => t !== null);
      const none = tacticNoCandidateMessage(tactic, u, inRange);
      if (none) {
        void this.showTargetPickMessage(none, 'tactic-list', { cells, kind: 'tactic' });
        return;
      }
    }
    this.drawBattleRange(cells, 'tactic');
    ui.mode = 'tactic-target';
    ui.tacticId = tacticId;
    ui.actionCells = cells;
    this.updateBattleHud();
  }

  /**
   * 도구(소모품) 목록. 주머니(session.itemBag)에서 남은 수량이 있는 것 중 소모품(itemCategory Consumable)만
   * 올린다 — 태평청령서 같은 보조구(UNIT_EQUIP 전용)는 `0x41ea39` 범위(0x3f~0x4c) 밖이라 여기 나오지 않는다.
   */
  private onBattleMenuItem(): void {
    void this.openBattleItemList();
  }

  private async openBattleItemList(): Promise<void> {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || ui.slot === null) return;
    const items = s.getItems();
    const list: { itemId: number; count: number }[] = [];
    for (const [itemId, count] of s.itemBag) {
      if (count <= 0) continue;
      const item = items[itemId];
      if (!item || !isBattleUsableItem(item)) continue;
      list.push({ itemId, count });
    }
    list.sort((a, b) => a.itemId - b.itemId); // 아이템 번호 순으로 채운다(`0x468a3f`)
    await this.showBattleItemList(list, INITIAL_SORT);
  }

  private async showBattleItemList(list: { itemId: number; count: number }[], sorted: SortedColumn, firstRow = 0): Promise<void> {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s) return;
    const items = s.getItems();
    const mode = ui.mode;
    const icons = await Promise.all(list.map((e) => this.townItemIcon(e.itemId, 16)));
    if (this.bp !== ui || ui.mode !== mode || (mode !== 'menu' && mode !== 'item-pick')) return; // 아이콘을 읽는 동안 취소·페이즈 종료
    this.closeBattleMenu();
    // 줄의 오른쪽 단추 = 아이템 정보(`0x4696ed`, 소모품이라 레벨·경험치 칸은 없다).
    const rows = battleItemRows(list, items, icons, (itemId) => () => this.onPickItem(itemId)).map((r, i) => ({ ...r, onInfo: () => this.openBattleItemInfo(list[i]!.itemId) }));
    // 도구 목록(D-B8, 영상 S_01 377s): 머리 줄 없이 「이름(ItemIcon.dll 16×16 + 이름)/효능/재고」 3칸, 창 폭 약 270 px.
    const win = buildTableWindow(this.menuArt(), BATTLE_ITEM_WIN_W, BATTLE_ITEM_COLUMNS, rows, () => this.backToBattleMenu(), null, (column) => {
      const row = (e: { itemId: number; count: number }) => ({ itemId: e.itemId, stock: e.count });
      const r = sortByColumn(list, sorted, column, (a, b) => compareItems((['name', 'efficacy', 'stock'] as const)[column]!, items, row(a), row(b)));
      void this.showBattleItemList(r.rows, r.sorted, win.top());
    }, firstRow);
    this.fillBattleMenu(win.children, win.w, win.h, win);
    ui.mode = 'item-pick';
    this.positionBattleMenu();
    this.updateBattleHud();
  }

  /** 아이템을 고르면 대상 범위(간이: 자기 + 인접 아군 8칸 — 아이템별 사정 범위 데이터가 없다[추정])를 보여준다. */
  private onPickItem(itemId: number): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || ui.slot === null) return;
    const u = s.units[ui.slot]!;
    this.closeBattleMenu();
    const g = s.grid;
    const cells = pickCellsWithSelf(pickModeTargetsAllies(PickMode.Item), u, g ? attackCells(1, u.x, u.y, g.w, g.h) : []);
    // 아군 고르기라 자기 칸이 늘 후보여서 실제로는 닿지 않지만, 원작 루틴 그대로 후보가 없으면 문구 뒤 도구 창으로(`0x457461`).
    const inRange = cells.map((c) => s.unitAt(c.x, c.y)).filter((t): t is BattleUnit => t !== null);
    const none = noPickCandidateMessage(pickModeTargetsAllies(PickMode.Item), u, inRange);
    if (none) {
      void this.showTargetPickMessage(none, 'item-list', { cells, kind: 'tactic' });
      return;
    }
    this.drawBattleRange(cells, 'tactic');
    ui.mode = 'item-target';
    ui.itemId = itemId;
    ui.actionCells = cells;
    this.updateBattleHud();
  }

  /** AttackRange(u)(0x441a1f): 0x2A(간접 공격) 장비가 있으면 그 값, 없으면 병과 attackRange. */
  private attackPatternOf(s: BattleSession, u: BattleUnit): number {
    const stats = computeCombatStats(u, s.getClasses(), s.getItems());
    const v = equipEffectValue(0x2a, stats.equipment);
    return v !== null ? v : (s.getClasses()[u.classId]?.attackRange ?? this.state.classes[u.classId]?.attackRange ?? 11);
  }

  /** 공격 실행 → 연출(UNIT_ATK 휘두름·맞음·반격·필살·경험치/레벨업) → 행동 끝. */
  private async performPlayerAttack(attackerSlot: number, targetSlot: number): Promise<void> {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s) return;
    this.closeBattleMenu();
    this.battleRangeGfx.clear();
    ui.mode = 'busy';
    this.updateBattleHud();
    await attackCommand(s, attackerSlot, targetSlot, s.rng, (r) => this.playAttackResult(r)); // 인도 공격(0x2E)이면 두 번
    ui.pendingWait = attackerSlot; // 페이즈 루프가 markActionDone + unitActionDone 을 처리하게 한다.
    this.updateBattleHud();
  }

  /** 책략 실행 → 연출(MEFF·수치) → 행동 끝. */
  private async performPlayerTactic(casterSlot: number, tacticId: number, cx: number, cy: number): Promise<void> {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s) return;
    this.closeBattleMenu();
    this.battleRangeGfx.clear();
    ui.mode = 'busy';
    this.updateBattleHud();
    const tactic = s.getTactics()[tacticId];
    const result = resolveTacticCast(s, casterSlot, tacticId, tacticTargetCells(s, casterSlot, tacticId, { x: cx, y: cy }), s.rng);
    await this.playTacticCast(casterSlot, { x: cx, y: cy }, tactic, result);
    ui.pendingWait = casterSlot;
    this.updateBattleHud();
  }

  /**
   * 책략 캐스트 연출 공통부(플레이어·AI 둘 다 거친다 — 원작도 `0x43fda9` → `Tactic_Execute 0x427cbf` 한 경로). 순서는
   * src/vm/tacticFx.ts presentTactic(시전자 자세 → 이름 자막 → MCALL → MEFF·반응 자세·숫자 → 결과 적용)이 정하고, 이 객체는
   * SceneRenderer 메서드와 battleTacticStep 으로 그린다. 끝나면 시전자·대상의 덮어쓴 자세를 지워 평소 모습으로 돌린다.
   * center 는 대상이 하나도 없을 때(빈 칸 시전) 화면을 옮길 자리로만 쓴다.
   */
  private async playTacticCast(
    casterSlot: number,
    center: { x: number; y: number },
    tactic: { name: string } | undefined,
    result: TacticCastResult,
  ): Promise<void> {
    const s = this.battleSession;
    if (!s) return;
    if (result.targets.length === 0) await this.battleScrollTo(center.x, center.y);
    const nameOf = (id: number): string => this.state.personName(id);
    // 모델은 이미 끝까지 바뀌었다 — 화면 값(HP·MP·경험치)을 적용 전으로 되돌렸다가 원작 쓰기 순서대로 맞춘다.
    await withDisplayState(s, tacticDisplayStart(result), async () => {
      try {
        await presentTactic(s, result, tactic?.name ?? '', this, nameOf);
      } finally {
        this.battleFx.clearOverride(casterSlot);
        for (const t of result.targets) this.battleFx.clearOverride(t.slot);
        this.clearTacticNumbers();
      }
      await presentTacticCaster(s, result, this, nameOf);
    });
    // 결함 3: 책략 자세·대상 쪽 UNIT_ANIM 덮어쓰기가 남지 않게 끝에서 한 번 지운다(s00-re 가 순서를 바꿔도 최소 변경으로 머지되게).
    this.battleFx.clearOverride(casterSlot);
    for (const t of result.targets) this.battleFx.clearOverride(t.slot);
  }

  /** 도구 사용 → 결과 표시 → 행동 끝. */
  private async performPlayerItem(userSlot: number, itemId: number, targetSlot: number): Promise<void> {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s) return;
    this.closeBattleMenu();
    this.battleRangeGfx.clear();
    ui.mode = 'busy';
    this.updateBattleHud();
    const target = s.units[targetSlot]!;
    const fromClass = target.classId;
    const fromLevel = target.level;
    const res = resolveItemUse(s, itemId, targetSlot);
    if (!res) {
      // 쓸 수 없는 아이템(0x41ea39 범위 밖 — 보조구/무기·방어구, 또는 인수처럼 조건 미충족)은 턴을 쓰지
      // 않고 메뉴로 되돌아간다(아이템도 그대로 보존 — resolveItemUse 가 useBagItem 을 안 불렀다).
      // 원작은 처리기 결과 0 이면 행동 완료 없이 도구 창을 다시 연다(`0x43feb8` → `0x43fe35` → `0x43fdf9`).
      this.backToItemList();
      return;
    }
    // 모든 도구 처리기는 효과를 적용하기 전에 공용 연출 `0x41ecb2` 를 부른다(사용자 만세 + 아이콘이 대상에게 스며듦, vm/itemUseFx.ts).
    // 원작은 이 연출 뒤에 모델을 바꾸지만 여기서는 resolveItemUse 가 이미 바꿨다 — 인수만 돌기 동안 옛 병과로 그린다(presentClassUp).
    // 인수 연출의 돌기(UNIT_ANIM 11)는 새 병과로 바뀌기 전 모습이어야 하므로 이 공용 연출도 옛 병과 그림으로 그린다.
    if (res.classUpTo !== null) target.classId = fromClass;
    try {
      await presentItemUse(this, s, userSlot, targetSlot, itemId, itemUseMeff({ clearAilments: res.clearedAilments, statAptitudeIndex: resolveConsumable(s.getItems()[itemId]!).statAptitudeIndex }));
    } finally {
      if (res.classUpTo !== null) target.classId = res.classUpTo;
    }
    // 회복(`0x41f30c`)·MP(`0x41f425`): 결과 창 `0x452964(대상, 사용자, −HP, −MP, 0, 0, 0, 1)` — 떠오르는 「+N」 글자는 원작에 없다.
    // 상태 회복(`0x41f546`)은 MEFF 0x2C 뿐, 경험치(`0x41f9c0`)는 결과 창 없이 경험치 쓰기(레벨업 표시 1).
    if (res.healedHp > 0 || res.healedMp > 0) await this.battleScrollTo(target.x, target.y, s.units[userSlot]);
    if (res.healedHp > 0 || res.healedMp > 0) await this.battleResultPopup(targetSlot, res.healedHp, res.healedMp, { exp: 0, weaponExp: 0, armorExp: 0 }, true, userSlot);
    if (this.battleViewVisible) await this.unitPresence.play({ kind: 'itemUseEnd', userSlot, targetSlot });
    if (res.levelUps > 0) await this.showLevelUps(target.slot, fromLevel);
    if (res.classUpTo !== null) {
      // `0x41fa2b`: 돌기 → SE 0x21 옛 병과 만세 그림 하얗게 → SE 0x0c 새 병과 그림 원래 색으로 → 「클래스가 올라갔다!」 →
      // 새로 쓸 수 있게 된 책략마다 「책략「%s」%s 배웠다!」(vm/levelUpFx.ts). 떠오르는 글자는 원작에 없다.
      const tactics = s.getTactics();
      const learned = res.learnedTactics.map((id) => tactics[id]?.name ?? '');
      await presentClassUp(this, s, targetSlot, this.state.personName(target.personId), fromClass, res.classUpTo, CLASS_NAMES[res.classUpTo] ?? '', learned);
    }
    ui.pendingWait = userSlot;
    this.updateBattleHud();
  }

  /**
   * 공격 결과 하나(반격 포함, 재귀)를 보여준다. 타격마다 PlayAnim `0x405aa4` 순서(vm/attackFx.ts): 바라보기 → 화면 맞춤 → (필살 대사) →
   * 27단계 공격 그림(strikePlan.ts) → 결과 창, 연속 공격이 끝나면 경험치. HP 0 이 된 유닛은 여기서 지우지 않는다 — 행동이 끝나면 controls.unitActionDone 이
   * 공용 퇴장 연출(`0x44ec5a` → `0x4438a5(0, 0)`: SE16 + 깜빡 2번)과 함께 지운다.
   */
  private async playAttackResult(result: AttackResult): Promise<void> {
    const s = this.battleSession;
    if (!s) return;
    // 원작 순서(타격마다 휘두름 → 결과 창 → HP 쓰기, 연속 공격이 끝나면 경험치·레벨업, 반격은 그 뒤)대로 보이게 화면 값(HP/MP·레벨·
    // 경험치)을 시작 값으로 되돌렸다가 단계마다 맞춘다. 끝나면 resolveAttack 이 정한 최종값으로 돌려놓는다(vm/resultFx.ts).
    await withDisplayState(s, attackDisplayStart(result), () => this.playAttackStrikes(result));
  }

  private async playAttackStrikes(result: AttackResult): Promise<void> {
    const s = this.battleSession;
    if (!s) return;
    const attacker = s.units[result.attackerSlot];
    const target = s.units[result.targetSlot];
    if (!attacker || !target) return;
    const nameOf = (id: number): string => this.state.personName(id);
    for (const strike of result.strikes) {
      const dir = facingToward(attacker.x, attacker.y, target.x, target.y);
      if (dir !== null) s.setDir(result.attackerSlot, dir);
      await presentStrikeLead(this.state, this, s, result.attackerSlot, strike);
      await this.playStrike(s, attacker, strike);
      // 타격 뒤 결과 창(`0x405e18` `0x452964(대상, 공격자, −HP, −MP, 0, 0, 방어구 경험치, 1)`) → HP/MP 쓰기(`0x405e5d`·`0x405e9f`) →
      // 방어구 경험치 → 자동 콩. 모두 0 이면 창은 뜨지 않는다(적이 빗나간 경우 등).
      // 범위 공격이면 대상마다 목록 순서대로 되풀이하고 창은 4틱만 둔다(`0x405bef`).
      for (const st of [strike, ...strike.others]) {
        if (this.battleViewVisible && !this.battleAiFastForward) await presentStrikeResult(this, s, nameOf, st, !result.area, result.attackerSlot);
        else {
          const u = s.units[st.targetSlot]!;
          u.hp = st.targetHpAfter + st.beanHeal;
          u.mp = st.targetMpAfter;
        }
      }
    }
    // 경험치 결과 창 → 레벨업 → 무기 레벨업(`0x405fcc`)은 반격(`0x4066fa`) 앞이다.
    await presentAttackExp(this, s, nameOf, result);
    if (result.counter) await this.playAttackStrikes(result.counter);
    // 맞은 자세(SPC 3)·휘두른 자세(ATK)가 다음 공격/행동까지 그대로 남지 않게(결함 3): 공격자·대상 모두 여기서 지운다.
    this.battleFx.clearOverride(result.attackerSlot);
    this.battleFx.clearOverride(result.targetSlot);
  }

  /** 27단계 공격 그림(`0x404849`)을 strikePlan.ts 의 틱 표대로 그린다. */
  private async playStrike(s: BattleSession, attacker: BattleUnit, strike: StrikeResult): Promise<void> {
    if (!this.battleViewVisible) return;
    const setOf = (u: BattleUnit): number => spriteSet(unitGfx(u.personId, u.classId), u.faction);
    const hits = [strike, ...strike.others];
    const numbers = new Map<number, Container>();
    const main = s.units[strike.targetSlot]!;
    const back = facingToward(main.x, main.y, attacker.x, attacker.y) ?? main.dir;
    const react = (index: number, show: 'still' | StrikeReaction): void => {
      const hit = hits[index]!;
      const u = s.units[hit.targetSlot]!;
      if (show === 'still') {
        this.battleFx.clearOverride(u.slot);
        // 25단계부터 남은 HP 로 지친 모습을 정한다(`0x4058d8`~ 비트 0x20 → `0x44486d`).
        u.hp = hit.targetHpAfter;
        numbers.get(index)?.destroy({ children: true });
        numbers.delete(index);
        return;
      }
      // 반응 그림은 공격자를 돌아본 방향으로 만든다(`0x405ae9`~`0x405b2e`): 위를 보면 아래로, 오른쪽을 보면 왼쪽으로 밀린다.
      const dir = index === 0 ? back : u.dir;
      const f = show.pose === 'hit' ? { frame: 3, flip: false } : spcFacingFrame(dir);
      const [px, py] = [[0, 1], [-1, 0], [0, -1], [1, 0]][dir]!;
      this.battleFx.setStrikePose(u.slot, setOf(u), 'spc', f.frame, f.flip, battleUnitKey(u), px! * show.push, py! * show.push, show.tone);
    };
    for (const step of strikePlan(strike, isArcherClass(attacker.classId), swingSe(attacker.classId))) {
      if (step.clock) this.battleClock.advance();
      if (step.attacker) {
        const { frame, tone } = step.attacker;
        if (frame === 'still') this.battleFx.clearOverride(attacker.slot);
        else {
          const f = atkFrame(attacker.dir, frame);
          this.battleFx.setStrikePose(attacker.slot, setOf(attacker), 'atk', f.frame, f.flip, battleUnitKey(attacker), 0, 0, tone);
        }
      }
      if (step.turnTarget) s.setDir(main.slot, back);
      if (step.target) react(step.target.index, step.target.show);
      if (step.number) {
        const u = s.units[hits[step.number.index]!.targetSlot]!;
        const t = this.drawCellNumber(u.x, u.y, step.number.value, step.number.mp);
        if (t) numbers.set(step.number.index, t);
      }
      if (step.se !== undefined) this.playSe(step.se, 1);
      if (step.ticks > 0) await sleep(step.ticks * 50);
    }
  }

  /** 레벨업 표시(Person_LevelUp `0x407758`, 표시 1): fromLevel 다음 레벨부터 지금 레벨까지 레벨마다 돌기·SE 0x0b·띠·책략 습득 띠(vm/levelUpFx.ts). */
  private async showLevelUps(slot: number, fromLevel: number): Promise<void> {
    const s = this.battleSession ?? this.battleViewSession;
    const u = s?.units[slot];
    if (!s || !u) return;
    await presentLevelUps(this, s, u.personId, this.state.personName(u.personId), u.classId, fromLevel, u.level);
  }

  private backToBattleMenu(): void {
    const ui = this.bp;
    if (!ui) return;
    this.battleRangeGfx.clear();
    ui.mode = 'menu';
    ui.tacticId = null;
    ui.itemId = null;
    ui.actionCells = null;
    this.openBattleMenu();
    this.updateBattleHud();
  }

  /**
   * 전장 지도 위 오른쪽 단추: 맨 위의 제목 없는 창 하나만 취소한다. 원작에서 이 창들(정보 167·285, 행동 메뉴 279, 목록 282·242)만
   * 열릴 때 지도 창에도 필터를 걸어(`0x470a94` → `0x470635`) 오른쪽 단추를 취소로 받는다(`0x470573` → `0x47059a`). 다른 대화상자나
   * 창이 없을 때(평상시·이동할 칸·대상 고르기)는 지도 프로시저(`0x462381`)가 오른쪽 단추를 보지 않아 아무 일도 없다.
   */
  private handleMinimapRightClick(): void {
    if (cancelTopInfoWindow()) return;
    if (!this.battleViewVisible || this.modalDepth > 0 || !this.battleMenu.visible || this.battleConfirm.visible) return;
    this.playSe(1, 'idle'); // `0x46f3d0`
    this.battleCancel();
  }

  /** 우클릭/Esc: 한 단계 뒤로(공격 범위 → 메뉴 → 이동 전 자리 → 선택 해제). 확인 창은 Esc 로만 닫힌다. */
  private battleCancel(): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (this.battleConfirm.visible) {
      this.closeBattleConfirm();
      this.updateBattleHud();
      return;
    }
    if (!ui || !s) return;
    if (ui.mode === 'tactic-target') {
      this.backToTacticList();
    } else if (ui.mode === 'item-target') {
      // 도구 대상 고르기 취소(`0x45731d` 0xff) → 처리기 0 → 도구 창(`0x43fdf9` 루프).
      this.backToItemList();
    } else if (ui.mode === 'attack' || ui.mode === 'tactic-pick' || ui.mode === 'item-pick') {
      this.backToBattleMenu();
    } else if (ui.mode === 'menu' && ui.slot !== null && ui.origin) {
      // 행동 메뉴 취소(`0x4402d9`~`0x440364`): 제자리에서 연 메뉴든 이동한 뒤든 같은 길로 원래 자리·방향으로 되돌리고 0 을 돌려준다.
      // 선택도 풀려(`0x4504bc`) 부대 고르기로 돌아간다 — 이동할 칸 고르기로 되돌아가지 않는다.
      const u = s.units[ui.slot]!;
      u.x = ui.origin.x;
      u.y = ui.origin.y;
      u.dir = ui.origin.dir;
      u.moveDone = ui.origin.moveDone;
      this.releaseBattleUnit(u.slot);
    } else if (ui.mode === 'selected' && ui.slot !== null) {
      this.releaseBattleUnit(ui.slot);
    } else if (ui.mode === 'inspect') {
      void this.finishInspect(false);
    }
  }

  private onBattleTurnEnd(): void {
    const ui = this.bp;
    const s = this.battleSession;
    if (!ui || !s || (ui.mode !== 'idle' && ui.mode !== 'selected')) return;
    this.deselectBattleUnit();
    // 툴바·메뉴 「턴 종료」(명령 6)는 남은 유닛이 없어도 늘 확인 상자를 띄운다(`0x4505b6~0x450608`).
    this.openBattleConfirm();
  }

  private onBattleConfirm(yes: boolean): void {
    this.closeBattleConfirm();
    if (yes && this.bp) this.bp.endRequested = true;
    this.updateBattleHud();
  }

  // ---- 페이즈 ----

  /**
   * 아군(플레이어) 페이즈: 배너 → 입력 대기 루프. 루프는 50ms 마다 controls.ended(동기 getter, 디버그 즉시 승패가
   * 비동기로 켤 수 있다)·"대기" 요청·"턴 종료" 요청을 확인한다. 대기 요청이면 markActionDone 후 unitActionDone 을
   * 기다린다(던지는 신호는 잡지 않는다). 행동 없이 놓은 유닛이면 unitDeselected 만 기다린다. 조작할 유닛이 다 끝나면 페이즈를 저절로 끝낸다.
   */
  async runBattlePlayerPhase(session: BattleSession, controls: BattlePhaseControls): Promise<void> {
    this.battleControls = controls;
    this.battleSession = session;
    if (this.battleViewSession !== session) {
      this.battleViewSession = session;
      this.resetBattleVisuals();
    }
    if (!this.battleViewVisible) this.showBattleView(); // SCENE_SETUP 모드 3 없이 시작한 전투(대체 경로)
    const token = (this.battlePhaseToken += 1);
    const ui: PlayerPhaseUi = { mode: 'busy', slot: null, range: null, origin: null, pendingWait: null, pendingDeselect: null, endRequested: false, loadSlot: null, tacticId: null, itemId: null, actionCells: null };
    this.bp = ui;
    try {
      // 턴 배너는 executor.runBattleSection 이 트리거 검사 전에 battleTurnBanner 로 띄운다(D13).
      this.updateBattleHud();
      ui.mode = 'idle';
      this.updateBattleHud();
      // 아군 차례 시작(`0x450130`): 배너 뒤 맵 위 첫 유닛(슬롯 0~14 → 15~34 → 35~114, `0x44e3e2(…, 1)`)을 늘 화면 가운데로
      // 옮긴다(`0x4501ee~0x450200` → `0x45701f`). 화면 안에 있어도 옮긴다.
      const focus = phaseStartFocusCell(session.units);
      await this.battleScrollTo(focus.x, focus.y);
      this.battleClock.reset(); // `0x450208`
      const first = session.controllableUnits()[0];
      // 추정: 조작할 유닛이 처음부터 없으면(전원 숨김 등) 바로 넘긴다.
      if (!first) return;
      while (!controls.ended) {
        if (ui.pendingWait !== null) {
          const slot = ui.pendingWait;
          ui.pendingWait = null;
          session.markActionDone(slot);
          this.battleFx.clearOverride(slot); // 결함 3 안전망: 행동이 끝난 유닛은 UNIT_ANIM 덮어쓰기를 남기지 않는다.
          await controls.unitActionDone(slot);
          if (controls.ended) break;
          ui.mode = 'idle';
          ui.slot = null;
          ui.range = null;
          ui.origin = null;
          this.hideUnitInfoPanel(); // 유닛을 고를 때 이미 닫혀(`0x43ff32`) 행동 뒤에는 남지 않는다(`0x4504bc`)
          this.updateBattleHud();
          // 행동 뒤마다 원작(`0x450677~0x450727`)은 슬롯 0~34 중 「행동 안 함(+0xd & 2 = 0)·혼란 아님(+0x1e & 8 = 0)·맵 위·
          // 사람 조작(AI 7)」 유닛을 세어 0 이면 턴 종료와 같은 확인 상자 「전부대의 명령을 종료하겠습니까?」(문자열 `0x498950`,
          // `0x431c4c(1, …)`)를 띄우고 그 답을 루프 종료 여부로 쓴다. 바로 끝내지 않는다 — 아니오면 아군 차례가 이어진다.
          // 환경설정(KANKYOU)에 이를 바꾸는 항목은 없다. 예전에는 확인 없이 바로 끝냈다.
          if (session.remainingCommandableAllies().length === 0) this.openBattleConfirm();
          continue;
        }
        if (ui.pendingDeselect !== null) {
          const slot = ui.pendingDeselect;
          ui.pendingDeselect = null;
          await controls.unitDeselected(slot);
          if (controls.ended) break;
          ui.mode = 'idle';
          this.updateBattleHud();
          continue;
        }
        if (ui.loadSlot !== null) {
          this.endBattle('lose');
          this.clearForLoad();
          throw new LoadGameSignal(ui.loadSlot);
        }
        if (ui.endRequested) break;
        await sleep(50);
      }
    } finally {
      if (this.battlePhaseToken === token) this.battlePhaseToken += 1;
      this.bp = null;
      this.battleControls = null;
      this.battleRangeGfx.clear();
      this.closeBattleMenu();
      this.closeBattleConfirm();
      this.battleBanner.visible = false;
      this.updateBattleHud();
    }
  }

  /**
   * 우군(배너 없음)/적군("적군 차례" 배너) 페이즈. phase 1 은 AI 가 없어 session.finishAiUnits 로 행동 끝 표시만 하고
   * 잠깐 보여 준 뒤 넘긴다.
   */
  /**
   * AI 페이즈(phase 2b): battleActions.runAiPhase 가 그 편 소속 AI 유닛을 행동 순번대로 계획·실행한다.
   * 각 유닛 행동마다 이동 연출 → 공격 연출(공격이면) → controls.unitActionDone()(트리거 검사) 순서로 돈다.
   * battleAiFastForward(개발용 빨리 감기)가 켜져 있으면 유닛 사이 대기를 생략한다.
   */
  async runBattleAiPhase(kind: 'ally' | 'enemy', session: BattleSession, controls: BattlePhaseControls): Promise<void> {
    this.battleControls = controls;
    this.battleSession = session;
    if (this.battleViewSession !== session) {
      this.battleViewSession = session;
      this.resetBattleVisuals();
    }
    try {
      // 「적군 차례」 배너는 executor 가 트리거 검사 전에 battleTurnBanner 로 띄운다(D14).
      this.updateBattleHud();
      const hooks: AiHooks = {
        onBeforeAttack: async (attackerSlot, targetSlot) => {
          if (this.battleViewVisible) await this.previewAttack(attackerSlot, targetSlot);
        },
        // 움직이는 유닛만 이동 전에 범위를 보인다(제자리면 `0x43cac3` 에서 건너뛴다).
        onMove: async (slot, path) => {
          if (!this.battleViewVisible) return;
          await this.previewAiMove(slot);
          await this.animateBattleWalk(slot, path);
        },
        onBeforeTactic: async (casterSlot, targetSlot, tacticId) => {
          if (this.battleViewVisible) await this.previewAiTactic(casterSlot, targetSlot, tacticId);
        },
        onAttack: (result) => this.playAttackResult(result),
        onTactic: async (result, center) => {
          if (!this.battleViewVisible) return;
          const tactic = session.getTactics()[result.tacticId];
          await this.playTacticCast(result.casterSlot, center, tactic, result);
        },
        onUnitActed: async (slot) => {
          this.battleFx.clearOverride(slot); // 결함 3 안전망: AI 도 행동이 끝나면 UNIT_ANIM 덮어쓰기를 지운다.
          if (!this.battleAiFastForward && this.battleViewVisible) await sleep(150 / devTimeScale);
          await controls.unitActionDone(slot);
        },
        // 트리거가 전투를 끝냈으면(승리 내레이션 등) 남은 AI 유닛은 미리보기도 행동도 하지 않는다(`0x450a18`).
        ended: () => controls.ended,
      };
      await runAiPhase(session, kind, hooks);
    } finally {
      this.battleControls = null;
    }
  }

  // ---- 「장수 정보」(대화상자 166): 게임에 하나뿐인 모달이 아닌 창(battleUi/generalInfo.ts) ----

  private readonly generalInfo: GeneralInfoWindow;
  private generalInfoPressed = false;
  /** 행동 메뉴·목록이 정보 창보다 앞에 있다(나중에 열린 창이 앞, 누른 창이 앞). */
  private battleTopRaised = false;
  /** 전투 밖의 앞/다음 장수 차례(배열 `0x4c1468`). */
  private partyOrder: number[] = [];
  private partyInfoSeq = 0;

  /** 정보 창의 어디든 눌렀다: 맨 앞으로 오고 활성이 된다. */
  private onGeneralInfoPress(): void {
    this.generalInfoPressed = true;
    this.battleTopRaised = false;
    this.generalInfo.setActive(true);
    this.raiseGeneralInfo();
  }

  private raiseGeneralInfo(): void {
    const view = this.generalInfo.view;
    if (view) this.app.stage.setChildIndex(view, this.app.stage.children.length - 1);
  }

  /** 본 창이 활성인가. 아니면 네모 커서·가장자리 스크롤·부대 창·이름표가 멈춘다(`0x4567a2` GetActiveWindow). */
  private mainActive(): boolean {
    return !this.generalInfo.active && (typeof document === 'undefined' || document.hasFocus());
  }

  /** 정보 창 밑의 맵을 가리키는가(그 자리의 마우스는 정보 창이 받는다). */
  private overGeneralInfo(p: { x: number; y: number }): boolean {
    return this.generalInfo.contains(p.x, p.y) && !(this.battleTopRaised && this.overBattleMenu(p));
  }

  private overBattleMenu(p: { x: number; y: number }): boolean {
    const m = this.battleMenu;
    return this.battleViewVisible && m.visible && p.x >= m.x && p.x < m.x + this.battleMenuSize.w && p.y >= m.y && p.y < m.y + this.battleMenuSize.h;
  }

  /** 부대 위 오른쪽 단추(`0x450561`): 창을 띄우거나 그 부대로 바꾸고 창이 활성이 된다. */
  openGeneralInfoFor(slot: number): void {
    if (!this.battleViewSession?.units[slot] || this.modalDepth > 0) return;
    this.hideUnitPopup();
    this.showGeneralInfo(slot);
    this.generalInfo.setActive(true);
  }

  /** 전투 중의 장수 정보(`0x47b99b`). 앞/다음 장수로 = 같은 편(아군·우군 함께) 맵 위 부대를 장수 번호 순으로(`0x47ba13`). */
  private showGeneralInfo(slot: number): void {
    const s = this.battleViewSession;
    if (!s) return;
    if (!this.generalInfo.visible) this.playSe(0, 1); // 창이 안 떠 있을 때만 SE00(`0x47b942`~`0x47b955`)
    const side = isAllySide(slot);
    const order = s.units
      .filter((v) => v.status === UnitStatus.OnMap && v.personId !== NO_PERSON && isAllySide(v.slot) === side)
      .sort((a, b) => a.personId - b.personId)
      .map((v) => v.slot);
    const unitTexture = (sl: number): Texture | null => {
      const v = s.units[sl];
      return v ? this.battleUnitTexture(spriteSet(unitGfx(v.personId, v.classId), v.faction), 6) : null;
    };
    const dataOf = (sl: number): ReturnType<typeof generalInfoData> | null => {
      const v = s.units[sl];
      return v ? generalInfoData(v, s, this.state) : null;
    };
    this.generalInfo.show({ host: { ...this.generalInfoHost(), unitTexture }, dataOf, order }, slot);
    this.battleTopRaised = false;
    this.raiseGeneralInfo();
  }

  /** 떠 있는 정보 창은 커서를 올리거나 고른 부대로 내용이 바뀐다(`0x450371`~`0x450393`, `0x456189`, `0x43f648`). */
  private followGeneralInfo(slot: number): void {
    if (this.battleViewSession && this.generalInfo.visible) this.showGeneralInfo(slot);
  }

  private generalInfoTick = 0;
  /** 값이 바뀐 부대·전장을 떠난 부대를 떠 있는 창에 반영한다(`0x47bc07`). 여러 번 불리는 원작 대신 여섯 프레임마다 견준다. */
  private syncGeneralInfo(): void {
    const stage = this.app.stage;
    const view = this.generalInfo.view;
    if (this.battleInit) {
      const at = stage.getChildIndex(this.battleTopLayer);
      if (view && this.battleMenu.visible && this.battleTopRaised) {
        if (at < stage.getChildIndex(view)) stage.setChildIndex(this.battleTopLayer, stage.getChildIndex(view));
      } else if (at > stage.getChildIndex(this.frame.container) + 1) stage.setChildIndex(this.battleTopLayer, stage.getChildIndex(this.frame.container) + 1);
    }
    if (!view) return;
    this.generalInfoTick = (this.generalInfoTick + 1) % 6;
    if (this.generalInfoTick !== 0) return;
    const s = this.battleViewVisible ? this.battleViewSession : null;
    this.generalInfo.sync(s ? this.generalInfo.order.filter((sl) => s.units[sl]?.status === UnitStatus.OnMap) : undefined);
  }

  private areaImages = new Map<string, Uint8Array[]>();
  /** HITAREA.E5(사정)·EFFAREA.E5(효과 범위)의 n번 그림. */
  private async areaImage(file: 'HITAREA.E5' | 'EFFAREA.E5', n: number): Promise<Uint8Array | null> {
    try {
      const all = this.areaImages.get(file) ?? load(await this.files.read(file));
      this.areaImages.set(file, all);
      return all[n] ?? null;
    } catch {
      return null;
    }
  }

  private tacticInfoHost(): TacticInfoHost {
    return { stage: this.app.stage, tacticIcon: (n) => this.battleArt.tacticIcon(n, 32), areaImage: (file, n) => this.areaImage(file, n) };
  }

  /** 전투 책략 목록의 오른쪽 단추 → 책략 정보(285, `0x46780d` → `0x47216c`). 목록 창은 그대로 떠 있다. */
  private openTacticInfoFor(tacticId: number): void {
    const s = this.battleSession;
    if (s) void this.withBattleModal(() => openTacticInfo(this.tacticInfoHost(), tacticInfoData(s.getTactics(), this.state.imsg, tacticId)));
  }

  private openBattleItemInfo(itemId: number): void {
    void this.generalInfoHost().itemInfo!(itemId, 0, 0);
  }

  private async withBattleModal(open: () => Promise<void>): Promise<void> {
    this.openModal();
    try {
      await open();
    } finally {
      this.closeModal();
    }
  }

  private generalInfoHost(): Omit<GeneralInfoHost, 'unitTexture'> {
    return {
      stage: this.app.stage,
      faceTexture: (pid) => this.faceTexture(pid),
      itemIcon: (id, size) => this.townItemIcon(id, size),
      hitAreaImage: async (n) => this.areaImage('HITAREA.E5', n),
      tacticInfo: (id) => this.withBattleModal(() => openTacticInfo(this.tacticInfoHost(), tacticInfoData(this.battleViewSession?.getTactics() ?? this.state.tactics, this.state.imsg, id))),
      itemInfo: (id, level, exp) => this.withBattleModal(() => openItemInfo({ stage: this.app.stage, itemIcon: (i, size) => this.townItemIcon(i, size) }, itemInfoData(this.state.items, this.state.classes, this.state.imsg, id, level, exp))),
    };
  }

  /** 장수 일람의 줄 → 장수 정보(`0x47cfea`). 전투 중이면 맵도 그 부대로 옮겨 간다(`0x47d040` → `0x457278`). 전투 밖에서는 조조와 동료를 장수 번호 순으로 넘긴다. */
  private async openGeneralInfoOf(row: GeneralRow): Promise<void> {
    if (row.slot === undefined) return this.openPartyInfo(row.id, rosterIds(this.state).sort((a, b) => a - b));
    this.showGeneralInfo(row.slot);
    this.generalInfo.setActive(true);
    await this.focusBattleUnit(row.slot);
  }

  /** 마을 사람 위 오른쪽 단추(`0x42c2e4` → `0x47bbb6`, 조조 포함, 장수 번호 0x80 미만). 차례에 없는 사람이면 그 사람 하나만 남는다. */
  private openTownPersonInfo(personId: number): void {
    if (personId >= 0x80) return;
    void this.openPartyInfo(personId, this.partyOrder.includes(personId) ? this.partyOrder : [personId]);
  }

  /** 전투 밖의 장수 정보(장수 일람의 줄, 출진 창·마을 사람의 오른쪽 단추). order = 앞/다음 장수 차례. */
  private async openPartyInfo(personId: number, order: number[]): Promise<void> {
    this.partyOrder = order;
    if (!this.generalInfo.visible) this.playSe(0, 1); // `0x47b955`
    const seq = (this.partyInfoSeq += 1);
    const tex = new Map(await Promise.all(order.map(async (id) => [id, await this.townUnitTexture(id)] as const)));
    await this.battleArt.load(this.windowPalette()); // 책략 그림(책략 정보 창)·막대 무늬(전투 밖에서도)
    if (seq !== this.partyInfoSeq) return; // 그림을 읽는 사이 다른 사람을 눌렀거나 장면이 끝났다
    this.generalInfo.show({ host: { ...this.generalInfoHost(), unitTexture: (id) => tex.get(id) ?? null }, dataOf: (id) => partyInfoData(this.state, id), order }, personId);
    this.raiseGeneralInfo();
    this.generalInfo.setActive(true);
  }

  /** 차례를 조조와 동료 모두로 되돌린다(버튼판을 띄울 때 `0x41c2b2`, 출진 취소 `0x46087d` → `0x478ab0`). */
  private resetPartyOrder(): void {
    this.partyOrder = rosterIds(this.state).sort((a, b) => a - b);
    this.generalInfo.sync(this.partyOrder);
  }

  /** 정보 창을 감춘다: 출진 확정·마을 장면 끝·전투 준비와 끝·불러오기·시작 메뉴. 차례가 넘어갈 때는 그대로 둔다. */
  private closeGeneralInfo(): void {
    this.partyInfoSeq += 1;
    this.generalInfo.close();
    this.generalInfo.setActive(false);
  }

  /**
   * 적·우군 행동의 두 장면 표시(`0x4435e9`): 유닛을 화면 가운데로 옮기고 그 칸에 흰 커서를 놓은 뒤, 장면마다 전투 틱을 하나 올리고 400 ms
   * (`0x42ec06(4)`) 둔다. 아직 움직이지 않은 유닛이면 자기 정보 창도 띄운다. 단추를 누르면 남은 장면을 건너뛴다(`0x42eb2b`).
   */
  private async aiScenes(u: BattleUnit, scenes: readonly (() => void | Promise<void>)[]): Promise<void> {
    await this.battleScrollTo(u.x, u.y);
    if (this.battleAiFastForward) return;
    this.popupLock = true;
    this.battleHover = { x: u.x, y: u.y };
    this.drawBattleCursor();
    const seq = this.clickSeq;
    try {
      if (!u.moveDone) this.showUnitPopup(u);
      for (const scene of scenes) {
        await scene();
        this.battleClock.advance();
        const until = performance.now() + 400 / devTimeScale;
        while (this.clickSeq === seq && performance.now() < until) await sleep(16);
        if (this.clickSeq !== seq) break;
      }
    } finally {
      this.clearBattleCursor();
      this.battleRangeGfx.clear();
      this.hideUnitPopup();
      this.popupLock = false;
    }
  }

  /** 이동 전(`0x43cb04`): 정보 창 → 이동 범위(초록) + 지금 자리의 공격 칸 테두리. 영상 사수관 509 s·519 s. */
  private async previewAiMove(slot: number): Promise<void> {
    const s = this.battleViewSession;
    const u = s?.units[slot];
    const g = s?.grid;
    if (!s || !u || !g) return;
    await this.aiScenes(u, [
      () => undefined,
      () => {
        const range = s.moveRangeOf(slot);
        this.paintBattleRange(range ? reachedCells(range, g.w) : [{ x: u.x, y: u.y }], 'aiMove', attackCells(this.attackPatternOf(s, u), u.x, u.y, g.w, g.h));
      },
    ]);
  }

  /** 공격 전(`0x43cd1a`): 공격 칸(빨강) → 대상 칸만 빨강 + 「손해·명중」 창. 영상 사수관 345.6 s·346.0 s. */
  private async previewAttack(attackerSlot: number, targetSlot: number): Promise<void> {
    const s = this.battleViewSession;
    const a = s?.units[attackerSlot];
    const t = s?.units[targetSlot];
    const g = s?.grid;
    if (!s || !a || !t || !g) return;
    const area = attackCells(this.attackPatternOf(s, a), a.x, a.y, g.w, g.h);
    await this.aiScenes(a, [
      () => this.paintBattleRange(area, 'attack'),
      () => this.showAiTarget(t, a, attackPreview(s, attackerSlot, targetSlot), area),
    ]);
  }

  /** 책략 전(`0x43d4a5`): 사정 칸 → 대상 칸 + 책략 미리보기 창. */
  private async previewAiTactic(casterSlot: number, targetSlot: number, tacticId: number): Promise<void> {
    const s = this.battleViewSession;
    const a = s?.units[casterSlot];
    const t = s?.units[targetSlot];
    const g = s?.grid;
    if (!s || !a || !t) return;
    const pattern = s.getTactics()[tacticId]?.rangePattern ?? 0xff;
    const area = g && pattern !== 0xff ? attackCells(pattern, a.x, a.y, g.w, g.h) : [];
    await this.aiScenes(a, [
      () => this.paintBattleRange(area, 'tactic'),
      () => this.showAiTarget(t, a, tacticPreview(s, casterSlot, targetSlot, tacticId), area),
    ]);
  }

  /** area = 바로 앞 장면에 칠한 사정 칸. */
  private async showAiTarget(t: BattleUnit, attacker: BattleUnit, preview: ReturnType<typeof attackPreview>, area: readonly { x: number; y: number }[]): Promise<void> {
    this.hideUnitPopup();
    // `0x456ef0(대상, 0)`: 안 보이면 보일 만큼만 옮긴다. 옮기면 커서가 지워진다(`0x4565fc`).
    const to = scrollToInclude(t, this.battleScroll);
    if (to.x !== this.battleScroll.x || to.y !== this.battleScroll.y) await this.glideBattleScroll(to);
    // `0x455a20(대상)` 은 범위 버퍼만 대상 칸으로 바꾸고 화면은 그대로 둔 채 창을 띄운다(`0x44373e`). 창은 범위가 남은 화면을 떠서 어둡게 하고,
    // 바깥은 그 뒤 `0x455af3` 이 다시 그린다 — 그래서 창 안에만 앞 장면의 빨간 칸이 비친다(영상 S_00 949s).
    const at = this.popupCellOf(t, popupCellsH('attack'), attacker);
    const left = at.x + Math.floor(this.battleScroll.x / CELL_PX);
    const top = at.y + Math.floor(this.battleScroll.y / CELL_PX);
    const under = area.filter((c) => c.x >= left && c.x < left + POPUP_CELLS_W && c.y >= top && c.y < top + popupCellsH('attack'));
    this.paintBattleRange([{ x: t.x, y: t.y }, ...under], 'attack');
    this.showUnitPopup(t, { preview, attacker });
  }

  /**
   * 결과 창 `0x452964(대상, 상대, −HP, −MP, 경험치, 무기, 방어구, hold)`: 값이 모두 0 이면 아무것도 하지 않는다. 대상이 플레이어 부대(`0x4420b5`)면
   * 경험치 줄이 있는 4×3칸 창(`0x452016`), 아니면 4×2칸 창이다. 떠 있는 동안 대상 칸에 흰 커서를 놓고(`0x4564b3`) 닫을 때 지운다(`0x4565fc`).
   * 시간표는 resultFrames, 클릭으로 넘기지 않는다. other = 맞은편 유닛(창이 그 칸을 비킨다), 없으면 null(0xff).
   * HP/MP 는 이미 바뀐 값, 레벨·경험치는 아직 옛 값이어야 한다(vm/resultFx.ts).
   */
  async battleResultPopup(slot: number, dHp: number, dMp: number, gains: ResultGains, hold = true, other: number | null = null): Promise<void> {
    if (dHp === 0 && dMp === 0 && gains.exp === 0 && gains.weaponExp === 0 && gains.armorExp === 0) return;
    const u = this.battleViewSession?.units[slot];
    const player = u?.faction === Faction.Player;
    // 최대 레벨이거나 장비가 없으면 얻은 양은 0 으로 친다(`0x45211e`·`0x452178`·`0x4521dc`).
    const old = u && resultExpValues(u, gains, null, null);
    const full = u && resultExpValues(u, gains, 0, 0);
    const changed = {
      bars: dHp !== 0 || dMp !== 0 || (player && old!.exp !== full!.exp),
      equip: old?.weapon !== full?.weapon || old?.armor !== full?.armor,
    };
    const frames = resultFrames(player, changed, hold);
    if (!u || u.status !== UnitStatus.OnMap || !this.battleViewVisible) {
      await this.wait(frames.reduce((n, f) => n + f.ticks, 0) * 50);
      return;
    }
    const attacker = other === null ? null : (this.battleViewSession!.units[other] ?? null);
    this.popupLock = true;
    this.battleHover = { x: u.x, y: u.y };
    this.drawBattleCursor();
    try {
      for (const f of frames) {
        const rest = (now: number, d: number): number => Math.max(0, f.hpStep === null ? now - d : now - Math.trunc(d / 4) * f.hpStep);
        const view: BattleUnit = { ...u, hp: rest(u.hp, dHp), mp: rest(u.mp, dMp) };
        this.showUnitPopup(view, { attacker, ...(player ? { kind: 'exp', exp: resultExpValues(u, gains, f.hpStep, f.equipStep) } : { kind: 'result' }) });
        if (f.ticks > 0) await this.wait(f.ticks * 50);
      }
    } finally {
      this.clearBattleCursor();
      this.hideUnitPopup();
      this.popupLock = false;
    }
  }

  /** 장비 레벨 상승 창(`0x4087df` 뒷부분, equipLevelWindow.ts): 양피지 창 + 비트맵 글꼴. 10틱 둔 뒤 최대 4초, 누르면 바로 닫는다. */
  async battleEquipWindow(info: { itemId: number; level: number; personName: string }): Promise<void> {
    const item = this.battleViewSession?.getItems()[info.itemId];
    if (!item || !this.battleViewVisible) return;
    await this.dialogSkin.load();
    const L = EQUIP_LEVEL_WINDOW;
    const pal = this.windowPalette();
    const box = new Container();
    box.addChild(this.dialogSkin.frame(pal, 0, L.w, L.h));
    const icon = await this.townItemIcon(info.itemId, 32);
    if (icon) box.addChild(Object.assign(new Sprite(icon), L.icon));
    const stat = ['공격력', '방어력', '정신력'][statOf(item.type)] ?? '';
    const values = { stat, before: itemPowerAtLevel(item, info.level - 1), after: itemPowerAtLevel(item, info.level) };
    for (const t of equipLevelTexts({ item: item.name, level: info.level, person: displayName(info.personName), ...values })) {
      const fill = rgbOf(pal, t.color, 0x000000);
      const label = new HybridText(this.fontData, new TextStyle({ fill, fontFamily, fontSize: 16 }), { fill, lineHeight: 20 });
      label.text = t.text;
      label.position.set(t.x, t.y);
      box.addChild(label);
    }
    box.position.set(L.x, L.y);
    this.battleLayer.addChild(box);
    try {
      await this.wait(L.holdTicks * 50);
      await this.waitClickFor(L.clickMs);
    } finally {
      box.destroy({ children: true });
    }
  }

  // ---- 전투 연출(battleFx.ts / battleFxView.ts) ----

  /** 칸을 화면 가운데로(칸 단위, `0x45701f`). also 칸이 있으면 그 칸도 보이게 덜 옮긴다(`0x457103`). */
  async battleScrollTo(x: number, y: number, also?: { x: number; y: number }): Promise<void> {
    const g = this.battleGrid();
    if (!g) return;
    const center = scrollToCellCentered(x, y, g.w, g.h);
    await this.glideBattleScroll(also ? scrollToInclude(also, center) : center);
  }

  /**
   * 화면 옮기기(`0x456ccf`): 걸음마다 축별 min(4, 남은 칸/4 + 1)칸. 원작은 걸음 사이에 타이머 없이 맵을 다시 그리기만 한다 — 영상(60 fps,
   * 사수관 345.5 s·546.1 s)에서 1~7 프레임에 끝나므로 화면 한 프레임에 한 걸음으로 둔다.
   */
  private async glideBattleScroll(target: { x: number; y: number }): Promise<void> {
    // 스크롤 전에 늘 `0x4565fc` 로 선택 커서(뷰 +0x54/+0x55 = 0xFF)를 지운다 — 대사·연출 중 화면을 옮기면 네모 칸이 사라지고 마우스를
    // 다시 움직일 때 그 칸에 나타난다(map 노트 11.6). 튜토리얼 흰 테두리는 따로 둔다.
    this.clearBattleCursor();
    const token = (this.battleScrollToken += 1);
    if (!this.battleViewVisible) {
      this.battleScroll = target;
      return;
    }
    while (this.battleScroll.x !== target.x || this.battleScroll.y !== target.y) {
      this.battleScroll = scrollStepToward(this.battleScroll, target);
      await sleep(16);
      if (token !== this.battleScrollToken) return;
    }
  }

  async battleUnitAnim(slot: number, anim: number): Promise<void> {
    const u = this.battleViewSession?.units[slot];
    if (!u) return;
    const setIdx = spriteSet(unitGfx(u.personId, u.classId), u.faction);
    await this.battleFx.playUnitAnim(slot, setIdx, u.dir, anim, battleUnitKey(u), (set, frame) => this.battleUnitTexture(set, frame));
  }

  async battleEffect(id: number, x: number, y: number): Promise<void> {
    if (!this.battleViewVisible) return;
    await this.battleFx.playMeff(id, x, y);
  }

  async battleSummonLoad(n: number): Promise<void> {
    await this.battleFx.loadSummon(n);
  }

  async battleSummonPlay(x: number, y: number): Promise<void> {
    if (!this.battleViewVisible) return;
    await this.battleFx.playSummon(x, y);
  }

  /**
   * UNIT_BLINK(0x5c) 강조(D29). 영상 497~501s: 화면을 그 유닛으로 옮기고 **유닛 옆에 정보 팝업**(장보 도사 Lv5 HP 92/92 MP 48/48
   * 적군 요새 120%)을 띄운 채, 유닛 칸만 붉게 깜빡인다(map 노트 0x5c 「노란 테두리」 추정을 정정). VM(battleFx.ts)은 켬/끔을 3번
   * 부르므로 팝업은 끔 뒤 0.7초 안에 다시 켜지지 않으면 걷는다.
   */
  battleHighlight(slot: number | null): void {
    this.blinkGfx.clear();
    const s = this.battleViewSession;
    if (slot === null) {
      if (this.popupHideTimer) clearTimeout(this.popupHideTimer);
      this.popupHideTimer = setTimeout(() => {
        this.popupHideTimer = null;
        this.popupLock = false;
        this.hideUnitPopup();
      }, 700 / devTimeScale);
      return;
    }
    const u = s?.units[slot];
    if (!s || !u) return;
    this.blinkGfx.rect(u.x * CELL_PX, u.y * CELL_PX, CELL_PX, CELL_PX).fill({ color: 0xff3010, alpha: 0.45 });
    this.popupLock = true;
    this.showUnitPopup(u);
  }

  async battleUnitFx(step: UnitFxStep): Promise<void> {
    if (!this.battleViewVisible) return;
    await this.unitPresence.play(step);
  }

  // ---- 책략 연출 단계(src/vm/tacticFx.ts presentTactic, map 노트 10절) ----

  private tacticNumbers: Container[] = [];

  private clearTacticNumbers(): void {
    for (const t of this.tacticNumbers) t.destroy({ children: true });
    this.tacticNumbers = [];
  }

  /** 유닛 하나를 UNIT_ANIM 연출 anim 의 첫 장면으로(효과음 없음). */
  private async showTacticPose(slot: number, anim: number, dim = false): Promise<void> {
    const u = this.battleViewSession?.units[slot];
    if (!u || u.status !== UnitStatus.OnMap) return;
    const setIdx = spriteSet(unitGfx(u.personId, u.classId), u.faction);
    await this.battleFx.showPose(slot, setIdx, u.dir, anim, battleUnitKey(u), (set, frame) => this.battleUnitTexture(set, frame), dim);
  }

  async battleTacticStep(step: TacticFxStep): Promise<void> {
    if (!this.battleViewVisible) return;
    switch (step.kind) {
      case 'casterPose':
        await this.showTacticPose(step.slot, 5);
        return;
      case 'caption': {
        // 책략 이름(`0x4242c3` → `0x431c4c(2, 이름)` → `0x431a4d`): 아이템 획득·레벨업과 같은 양피지 띠(1초 또는 클릭). 띠가 클릭으로
        // 먼저 닫혀도 SE 39 부터 최소 20틱(minMs)은 채운다.
        const from = performance.now();
        await this.showStripBanner(step.text);
        const left = step.minMs - (performance.now() - from) * devTimeScale;
        if (left > 0) await sleep(left);
        return;
      }
      case 'restore':
        for (const slot of step.slots) this.battleFx.clearOverride(slot);
        return;
      case 'summonViewCenter': {
        // 현무·백호(66·67): 맵 화면 가운데. 칸 단위 재생 함수라 가운데에 가장 가까운 칸으로 근사한다.
        const g = this.battleGrid();
        if (!g) return;
        const cx = Math.floor((this.battleScroll.x + BATTLE_VIEW_W / 2) / CELL_PX);
        const cy = Math.floor((this.battleScroll.y + BATTLE_VIEW_H / 2) / CELL_PX);
        await this.battleFx.playSummon(cx, cy);
        return;
      }
      case 'meff': {
        // 화면에 보이는 대상마다 동시에 재생(`0x401fe8`), 표시 1 단계에서 반응 자세 + 칸 왼쪽 위 고정 숫자(`0x42459c` → `0x451ad1`).
        const visible = step.hits.filter((h) => cellVisible(h.x, h.y, this.battleScroll, 0));
        const delay = await this.battleFx.meffHitDelayMs(step.id);
        const onHit = async (): Promise<void> => {
          for (const h of step.hits) {
            const anim = h.pose === 'hit' ? 3 : h.pose === 'cheer' ? 1 : h.pose === 'guard' ? 2 : null;
            if (anim !== null) await this.showTacticPose(h.slot, anim, true);
            const t = this.drawCellNumber(h.x, h.y, h.value, h.mp);
            if (t) this.tacticNumbers.push(t);
          }
        };
        const plays = visible.map((h) => this.battleFx.playMeff(step.id, h.x, h.y));
        const hit = (async () => {
          if (delay !== null) await sleep(delay);
          await onHit();
        })();
        await Promise.all([...plays, hit]);
        return;
      }
      case 'clearNumbers':
        this.clearTacticNumbers();
        return;
      case 'reveal':
        if (!cellVisible(step.x, step.y, this.battleScroll)) await this.battleScrollTo(step.x, step.y);
        return;
      case 'applyStart':
        this.battleClock.advanceForResult();
        return;
    }
  }

  // ---- 허자장 튜토리얼(0x10) 시연 — src/vm/battleTalk.ts runTutorial, map 노트 10절 ----

  /** 튜토리얼 흰 테두리(`0x4bd390`)가 그려져 있는 동안 마우스 이동이 커서를 덮어쓰지 않게 막는다. */
  private tutorialCursorLock = false;
  private tutorialPanel: Container | null = null;

  private clearTutorialPanel(): void {
    if (!this.tutorialPanel) return;
    this.tutorialPanel.destroy({ children: true });
    this.tutorialPanel = null;
  }

  /** 흰 테두리(`0x4358c6`: 칸에 커서 표시 3 → 다시 그리기). 위 띠 칸 정보도 그 칸으로 바뀐다. */
  private drawTutorialCursor(x: number, y: number): void {
    this.battleHover = { x, y };
    this.battleCursorGfx.clear().rect(x * CELL_PX + 1, y * CELL_PX + 1, CELL_PX - 2, CELL_PX - 2).stroke({ color: SCREEN_WHITE, width: 2 });
    this.refreshBattleInfo();
  }

  async battleTutorial(step: TutorialDemo): Promise<void> {
    const s = this.battleViewSession;
    if (!s || !this.battleViewVisible) return;
    const g = s.grid;
    switch (step.kind) {
      case 'cursor':
        this.tutorialCursorLock = true;
        this.drawTutorialCursor(step.x, step.y);
        return;
      case 'cursorOff':
        this.tutorialCursorLock = false;
        this.battleHover = null;
        this.drawBattleCursor();
        this.refreshBattleInfo();
        return;
      case 'unitInfo': {
        // 정보 창(`0x4425ff`) = 유닛 옆 짙은 녹색 팝업(영상 547s 튜토리얼 중 조조 팝업, D21) — 그 유닛 칸을 가리키고 팝업을 띄운다.
        const u = s.units[step.slot];
        if (u) {
          this.drawTutorialCursor(u.x, u.y);
          this.popupLock = true;
          this.showUnitPopup(u);
        }
        return;
      }
      case 'infoClose':
        this.clearTutorialPanel();
        this.popupLock = false;
        this.hideUnitPopup();
        return;
      case 'moveRange': {
        // 이동 범위: 조작할 수 있는 부대 = 청색, 아니면 녹색(튜토리얼 대사 「녹색이 되어 있는 부분」「청색으로」). 공격 범위 = 빨간 테두리.
        const u = s.units[step.slot];
        const range = s.moveRangeOf(step.slot);
        if (!u || !range || !g) return;
        this.paintBattleRange(reachedCells(range, g.w), step.own ? 'move' : 'aiMove', attackCells(this.attackPatternOf(s, u), u.x, u.y, g.w, g.h));
        return;
      }
      case 'rangeClear':
        this.battleRangeGfx.clear();
        return;
      case 'actionMenu':
        await this.showTutorialActionMenu(step.x, step.y);
        return;
      case 'terrainInfo':
        // `0x436560`: 빈 칸을 눌렀을 때와 같은 지형 창(`0x45774d(칸, 0)`). 닫기는 infoClose 가 맡는다.
        this.popupLock = true;
        if (g) this.showTerrainPopup(step.x, step.y, g.terrain[step.y * g.w + step.x]!);
        return;
    }
  }

  /** 행동 메뉴(`0x45dba0` → `0x46069a`)를 칸 옆에 띄우고, 플레이어가 아무 단추나 누르면 닫는다(튜토리얼은 결과를 버린다). */
  private async showTutorialActionMenu(x: number, y: number): Promise<void> {
    this.clearTutorialPanel();
    const panel = new Container();
    // 행동 메뉴와 같은 대화상자 279 모양(D25). 튜토리얼은 결과를 버리므로 단추마다 같은 동작.
    const noop = (): void => undefined;
    for (const c of buildActionMenu(this.menuArt(), { attack: noop, tactic: noop, item: noop, wait: noop, cancel: noop })) panel.addChild(c);
    const p = cellToStage(x, y, this.battleScroll);
    let mx = p.x - ACTION_MENU_W - 4;
    if (mx < 4) mx = p.x + CELL_PX + 4;
    const my = Math.min(Math.max(p.y + CELL_PX / 2 - ACTION_MENU_H / 2, BATTLE_VIEW_Y + 4), BATTLE_VIEW_Y + BATTLE_VIEW_H - ACTION_MENU_H - 4);
    panel.position.set(Math.max(4, mx), my);
    panel.eventMode = 'static';
    panel.cursor = 'pointer';
    panel.hitArea = new Rectangle(0, 0, ACTION_MENU_W, ACTION_MENU_H);
    this.tutorialPanel = panel;
    this.uiLayer.addChild(panel);
    this.openModal();
    try {
      await new Promise<void>((resolve) => panel.once('pointertap', () => resolve()));
      this.playSe(0, 'idle'); // 메뉴 단추(`0x473da7`)
    } finally {
      this.closeModal();
      this.clearTutorialPanel();
    }
  }

  /** 전투 시작 배너(0x5a, `0x44db19`): 맵을 검정 체크로 어둡게 훑고 큰 글자 「작전개시」 20틱(D10, 영상 693 s). */
  async battleStartBanner(_text?: string): Promise<void> {
    if (!this.battleViewVisible) return;
    await this.mapOverlay.play(startBannerPlan(BATTLE_VIEW_W));
  }

  /** 턴 배너(`0x44cc86`, turnBanner.ts): HUD 를 먼저 새 턴·페이즈로 고친 뒤 맵 색조 + 큰 글자(D11~D13). */
  async battleTurnBanner(kind: 'player' | 'enemy', turn: number, limit: number): Promise<void> {
    if (!this.battleViewVisible) return;
    // 전투 띠(전투 이름·턴 수·날씨)는 첫 「아군 차례」 배너와 함께 채워진다(D17, 영상 249s).
    // 「전장 지도」 자동 표시는 이 배너보다 앞, 戦前処理가 끝난 때다(battleEntered, `0x451145`~`0x451168`).
    if (kind === 'player') this.battleStripReady = true;
    this.updateBattleHud();
    const plan = turnBannerPlan(kind, turn, limit, BATTLE_VIEW_W);
    if (plan) await this.mapOverlay.play(plan);
  }

  /**
   * 戦前処理 직후, 턴 루프 앞(`0x451099`): 환경설정 비트 0x8000(「전투시에 축소 전장도를 자동적으로 표시」)이면 전장 지도를
   * 연다(ShowWindow SW_SHOWNA `0x451168`). 이 밖에 원작이 지도를 여는 곳은 메뉴·툴바 108(`0x44bf07`)과 전투 중 선택지(고른 뒤
   * 원래대로 닫음, `0x4142e2`~`0x41436c`)뿐이다 — 턴이 바뀔 때 다시 열지 않는다.
   */
  battleEntered(): void {
    if (this.battleViewVisible && getSettings().autoMinimap) this.minimap.show();
  }

  /** 전투 결과 화면(`0x44d5ff`, victoryScreen.ts): 「작전 종료」 + 금색 「보상금」, 상자 없음(D15, 영상 1051 s). */
  async battleVictory(gold: number, loot: string[], final: boolean): Promise<void> {
    this.victoryScreens.push({ gold, loot, final, mapView: this.battleViewVisible });
    if (!this.battleViewVisible) {
      await this.showStripBanner(`보상금 ${gold}`);
      return;
    }
    await this.mapOverlay.play(victoryPlan(gold, loot, final, BATTLE_VIEW_W, BATTLE_CLIENT_H));
  }

  private lootMark: Uint8Array | null | undefined;

  /** 전리품 띠 한 줄(C11, hud/lootStrip.ts). 아이템 그림은 이름으로 아이템 표를 찾아 ItemIcon 큰 그림을 쓴다. */
  private async lootStripView(name: string): Promise<Container | null> {
    if (this.lootMark === undefined) {
      try {
        this.lootMark = await this.files.read('MARK.E5');
      } catch {
        this.lootMark = null;
      }
    }
    const pal = this.battlePal.length ? this.battlePal : this.windowPalette();
    const tile = this.lootMark ? lootTileTexture(this.lootMark, pal) : null;
    const id = this.state.items.findIndex((it) => it?.name === name);
    const icon = id >= 0 ? await this.townItemIcon(id, 32) : null;
    return buildLootStrip(name, tile, icon, pal, this.fontData);
  }

  /** 「데이터 보존」 창이 쓰는 저장소(main.ts 가 이어 준다). */
  saveStore: SaveDialogStore | null = null;
  private messageIconTex: Promise<Texture | null> | null = null;

  /** 메시지 상자의 금색 새 = EKD5.EXE 그룹 아이콘 137(대화상자 339·340 의 「#137」) [확인: 리소스]. */
  private messageIcon(): Promise<Texture | null> {
    this.messageIconTex ??= this.readExe().then((exe) => {
      const bmp = exe ? extractIconResource(exe, MESSAGE_ICON_ID, 32) : null;
      return bmp ? rgbaTexture(bmp.rgba, bmp.width, bmp.height) : null;
    });
    return this.messageIconTex;
  }

  /**
   * 게임 중 「불러오기」(`0x41c979`): 창 337 에서 고르고 「예」면 화면을 어둡게 하고(`0x41c9c2`) 하던 장면을 버린다. 마을은 버튼판을 걷고(`0x41c9bd`
   * `0x41c64e`), 전투는 모드를 5 로 바꿔 전투 루프를 끝낸다(`0x41c9da`).
   */
  private async openLoadWindow(): Promise<void> {
    const dlg = openLoadDialog(this.app.stage, () => this.saveStore?.rows() ?? [], await this.messageIcon());
    this.loadDialogPick = dlg.pick;
    const slot = await dlg.answer;
    this.loadDialogPick = null;
    if (slot === null || (!this.bp && !this.freeRoamSession)) return;
    const battle = this.bp;
    if (!battle) await this.setTownPanel(false, 0, [], []);
    await this.fadeOut();
    this.playBgm(255);
    if (battle) battle.loadSlot = slot; // 입력 대기 루프가 화면을 걷고 끝난다
    else {
      this.freeRoamSession = null;
      this.clearForLoad();
      this.freeRoamReject?.(new LoadGameSignal(slot));
    }
  }

  private clearForLoad(): void {
    this.clearActors();
    this.clearSceneForLogo();
    this.restoreSceneAfterLogo();
  }

  private async openSaveWindow(): Promise<void> {
    if (!this.saveStore) return;
    await openSaveDialog(this.app.stage, this.saveStore, await this.messageIcon());
  }

  // ---- 전투 중 저장/복원의 화면 쪽 ----

  sceneLabels(): { left: string; right: string } {
    return { left: this.townLabelLeft, right: this.townLabelRight };
  }

  captureBattleView(): BattleViewState {
    return { scroll: { ...this.battleScroll }, personGfx: [...this.personGfxOverride], bgm: this.bgmTrackNo, labels: this.sceneLabels(), conditions: this.conditionsText };
  }

  restoreBattleView(view: BattleViewState): void {
    // 예전 판은 칸에 맞지 않는 값을 저장하기도 했다 — 원작 스크롤은 늘 칸 단위다.
    this.battleScroll = { x: Math.floor(view.scroll.x / CELL_PX) * CELL_PX, y: Math.floor(view.scroll.y / CELL_PX) * CELL_PX };
    for (const [personId, gfx] of view.personGfx) this.setPersonGfx(personId, gfx);
    this.townLabelLeft = view.labels.left;
    this.townLabelRight = view.labels.right;
    this.conditionsText = view.conditions ?? '';
    // 전투 한복판이므로 띠·날씨는 처음부터 보인다. 전장 지도는 저장과 무관하게 환경설정대로(기본 자리).
    this.battleStripReady = true;
    this.updateBattleHud();
    this.minimap.restore(getSettings().autoMinimap);
  }

  captureTownView(): TownViewState {
    return {
      scene: this.lastScene,
      actors: [...this.actors.values()].map(({ id, x, y, dir, pose }) => ({ id, x, y, dir, pose })),
      personGfx: [...this.personGfxOverride],
      bgm: this.bgmTrackNo,
      labels: this.sceneLabels(),
    };
  }

  async restoreTownView(view: TownViewState): Promise<void> {
    await this.sceneSetup(view.scene.mode, view.scene.vals);
    this.clearActors();
    for (const [personId, gfx] of view.personGfx) this.setPersonGfx(personId, gfx);
    for (const a of view.actors) this.placePerson(a.id, a.x, a.y, a.dir, a.pose);
    this.townLabelLeft = view.labels.left;
    if (view.bgm >= 0) this.playBgm(view.bgm);
    await this.fadeIn(); // `0x42c724`: 화면이 나타난 뒤 장소 칸을 채우고 같은 글을 띠 자막으로 한 번 더 띄운다(`0x42c96b`)
    if (view.labels.right) await this.placeCaption(view.labels.right);
  }

  /**
   * 「여기서 저장하겠습니까?」(대화상자 340, `0x450da1`, 영상 1243 s). 그때 원작 화면은 이미 전투를 벗어나 있다 — 검은 바탕,
   * 마을 툴바 8개, 빈 띠 칸, 날씨 없음. 「예」면 「데이터 보존」 창에서 저장하거나 취소할 때까지 게임을 멈춘다.
   */
  async battleSavePrompt(): Promise<void> {
    this.openModal();
    this.hideBattleView();
    this.minimap.reset();
    this.worldLayer.visible = false;
    this.frame.setTownBlank(true);
    try {
      const box = messageBox(this.app.stage, {
        title: '三國志曹操傳',
        text: SAVE_PROMPT_TEXT,
        buttons: ['예', '아니오'],
        icon: await this.messageIcon(),
      });
      this.savePromptChoose = box.choose;
      const yes = (await box.answer) === 0;
      this.savePromptChoose = null;
      if (yes) await this.openSaveWindow();
    } finally {
      this.savePromptChoose = null;
      // 다음 장면이 새로 그릴 때까지 지난 마을 배경·장소 라벨이 비치지 않게 한다.
      this.bgSprite.texture = Texture.EMPTY;
      this.townLabelLeft = '';
      this.townLabelRight = '';
      this.worldLayer.visible = true;
      this.frame.setTownBlank(false);
      this.closeModal();
    }
  }

  private savePromptChoose: ((index: number) => void) | null = null;

  /** 개발 전용: 저장 묻기 상자의 버튼을 누른다(헤드리스 확인용). */
  debugAnswerSavePrompt(yes: boolean): boolean {
    if (!this.savePromptChoose) return false;
    this.savePromptChoose(yes ? 0 : 1);
    return true;
  }

  // ---- 전투 진입 타이틀(D09) ----

  private titleCardBox: Container | null = null;
  private logoEntries: Uint8Array[] | null | undefined;
  private logoPalette: RGB[] | null = null;
  /** LOGO_P.E5 팔레트 전부(0 = 타이틀·전투 타이틀·스태프롤, 1 = 엔딩 마지막 그림, 2 = 게임 오버). */
  private logoPalettes: RGB[][] = [];

  /** LOGO.E5·LOGO_P.E5 를 한 번 읽는다. 못 읽으면 logoEntries = null(그림 없이 진행). */
  private async ensureLogo(): Promise<void> {
    if (this.logoEntries !== undefined) return;
    try {
      this.logoEntries = load(await this.files.read('LOGO.E5'));
      this.logoPalettes = load(await this.files.read('LOGO_P.E5')).map(screenPalette);
      this.logoPalette = this.logoPalettes[0] ?? null;
    } catch {
      this.logoEntries = null;
    }
  }

  /**
   * 전투 준비 화면(`0x44f47e`, battleTitleCard.ts): BGM 을 끄고 SE04 를 되풀이하며 LOGO.E5[4] 돌 문양 위 64px 「OO 전투」(회색 그림자)를
   * 밝혔다가 어둡게 한다. 끝나면 화면은 검은 채다 — 새 전투는 대본의 FADE_IN(모든 S 파일의 SCENE_SETUP 3 뒤), 불러온 전투는
   * resumeBattle 이 밝힌다. resumed = 전투 저장을 불러온 경우(`0x44f0e9`: 글을 읽히는 30틱이 없다).
   */
  async battleTitleCard(title: string, resumed = false): Promise<void> {
    this.battleResuming = resumed;
    this.loadingDepth += 1; // 준비하는 동안 모래시계(`0x44f135`·`0x44f4c0`). 불러온 전투는 battleResuming 이 맵이 밝아질 때까지 잇는다
    this.setFade(0);
    this.playBgm(255);
    this.playSe(BATTLE_PREPARE_SE, 0); // `0x44f4e3`, `0x44f158`
    const box = new Container();
    try {
      await this.ensureLogo();
      // 위 띠(툴바·빈 라벨 칸)는 덮지 않는다 — 맵 자리(y 56~)만 검게 칠하고 돌 문양을 얹는다(B12).
      box.addChild(new Graphics().rect(0, BATTLE_VIEW_Y, CANVAS_W, CANVAS_H - BATTLE_VIEW_Y).fill({ color: 0x000000 }));
      const stone = this.logoEntries?.[BATTLE_TITLE_LOGO];
      const pal = this.logoPalette ?? this.windowPalette();
      if (stone && stone.length >= 640 * 400) box.addChild(Object.assign(new Sprite(indexedToTexture(stone.subarray(0, 640 * 400), pal, 640, 400)), { x: 0, y: BATTLE_TITLE_Y }));
      const t = battleTitleText(title);
      if (t.kind === 'text') box.addChild(shadowText(t.item, this.curPalette.length ? this.curPalette : pal));
      this.titleCardBox = box;
      this.app.stage.addChildAt(box, this.app.stage.getChildIndex(this.fadeOverlay));
      await this.fadeIn(); // `0x4209b5`
      if (!resumed) await sleep(BATTLE_TITLE_HOLD_MS);
      await this.fadeOut(); // `0x420b72`
    } finally {
      this.loadingDepth -= 1;
      if (!resumed) this.seChannel.stop(); // `0x44fa57`. 불러온 전투는 맵이 밝아진 뒤 battleResumed 가 멈춘다
      box.destroy({ children: true });
      this.titleCardBox = null;
    }
  }

  /** 전투 저장을 불러오는 중 — 준비 소리(SE04)가 맵이 밝아질 때까지 이어진다. */
  private battleResuming = false;

  battleResumed(): void {
    this.battleResuming = false;
    this.seChannel.stop();
  }

  /** 개발 전용: 이번 전투에서 띄운 결과 화면 기록(VictoryScreenLog — 전투 화면을 걷거나 다음 전투가 시작되면 비운다). */
  private readonly victoryScreens = new VictoryScreenLog();

  /** 개발 전용: 전투 타이틀·맵 위 큰 글자 연출이 떠 있는지 + 지금까지 띄운 결과 화면(작전 종료·보상금) 기록. */
  /** 개발 전용: 마을 버튼판 입력 상태(R_06 버튼판 먹통 조사용). */
  debugTownInput(): { panelVisible: boolean; eventMode: string; modalDepth: number; talkBusy: boolean; freeRoam: boolean } {
    return {
      panelVisible: this.townPanelVisible,
      eventMode: String(this.townPanelContainer.eventMode),
      modalDepth: this.modalDepth,
      talkBusy: this.talkBusy,
      freeRoam: this.freeRoamSession !== null,
    };
  }

  debugOverlay(): { titleCard: boolean; mapOverlay: boolean; chapter: string | null; savePrompt: boolean; victories: { gold: number; loot: string[]; final: boolean; mapView: boolean }[] } {
    const first = this.chapterScreenText.children[0] as Container | undefined;
    const t = first?.children[first.children.length - 1];
    return {
      titleCard: this.titleCardBox !== null,
      mapOverlay: this.mapOverlay.visible,
      chapter: this.chapterScreenBox.visible ? (t instanceof Text ? t.text : '') : null,
      savePrompt: this.savePromptChoose !== null,
      victories: this.victoryScreens.snapshot(),
    };
  }

  /** 날씨 그림 바꾸기(`0x44c102`): 날씨 창 가운데 (108, 25) 에 MEFF.E5[종류 + 0x34] 를 재생한 뒤 새 그림으로(weatherView.ts change). */
  async battleWeatherChanged(change: WeatherChange): Promise<void> {
    await this.weatherView.change(change.toKind, async (layer) => {
      if (this.battleViewVisible) await this.battleFx.playMeffIn(layer, change.toKind + 0x34, 108, 25);
    });
  }

  /**
   * 목표 지역 보이기(0x5b·「승리조건」 뒤, `0x45c0c7`): 지역이 보이게 화면을 옮기고(`0x45701f`) 빨간 체크무늬(색 0x28, `0x453c0a`)를
   * 10틱 켜고 10틱 끄기를 세 번. 효과음·건너뛰기 없고, 끝나면 아무것도 남지 않는다(영상 양평관 471.1~474.1 s).
   */
  async battleTargetArea(area: TargetArea): Promise<void> {
    const at = targetAreaCenter(area);
    if (!at || !this.battleViewVisible) return;
    await this.battleScrollTo(at.x, at.y);
    const tex = this.battleArt.checker(rangeColorIndex('attack'));
    const g = this.targetAreaGfx;
    try {
      for (let n = 0; n < 3; n++) {
        for (let y = area.y1; y <= area.y2; y++)
          for (let x = area.x1; x <= area.x2; x++) {
            g.rect(x * CELL_PX, y * CELL_PX, CELL_PX, CELL_PX);
            if (tex) g.fill({ texture: tex });
            else g.fill({ color: 0xf00000, alpha: 0.5 });
          }
        await sleep(10 * TYPE_MS);
        g.clear();
        await sleep(10 * TYPE_MS);
      }
    } finally {
      g.clear();
    }
  }

  async duel(cmd: DuelCommand): Promise<void> {
    // 일기토 틀은 맵 뷰 위(전투 HUD 띠보다 아래)에 그린다.
    if (!this.duelView.layer.parent) this.battleLayer.addChildAt(this.duelView.layer, this.battleLayer.getChildIndex(this.battleView) + 1);
    await this.duelView.run(cmd, this.battlePal);
    if (cmd.kind === 'end' && cmd.exp) {
      // `0x44ba60`: `0x452964` 경험치 결과 창(옛 값에서 얻은 만큼 차오른다) → `0x408d42` 경험치 쓰기·레벨업 표시.
      const s = this.battleViewSession;
      const { slot, exp, growth } = cmd.exp;
      const u = s?.units[slot];
      if (!s || !u) return;
      await withDisplayState(s, new Map([[slot, growth.before]]), async () => {
        await this.battleResultPopup(slot, 0, 0, { exp, weaponExp: 0, armorExp: 0 }, true, cmd.foeSlot ?? null);
        await presentGrowth(this, s, (id) => this.state.personName(id), u, growth);
      });
    }
  }

  /** 개발 전용(Playwright 확인용): 일기토 화면이 떠 있는지. */
  debugDuelVisible(): boolean {
    return this.duelView.visible;
  }

  /** 개발 전용(Playwright/browse 확인용, 과제 g5-24): 전투 시작 배너("OO 전투")가 떠 있는지 + 지금 글자. */
  debugBattleBanner(): { visible: boolean; title: string } {
    return { visible: this.battleBanner.visible, title: this.battleBannerTitle.text };
  }

  /** 디버그 훅: 진행 중인 전투 페이즈에 즉시 승리/패배를 건다(페이즈 밖이면 false). */
  debugForceBattleOutcome(result: 'win' | 'lose'): boolean {
    if (!this.battleControls) return false;
    this.battleControls.forceOutcome(result);
    return true;
  }

  /** 개발 전용: AI 페이즈 빨리 감기 켜기/끄기(phase 2b 6번 요구사항, 테스트·디버그용). */
  setBattleAiFastForward(on: boolean): void {
    this.battleAiFastForward = on;
  }

  /** 개발 전용 디버그 헬퍼(main.ts window.__ekd5, Playwright 확인용): 전투 화면 상태. */
  debugBattleView(): { visible: boolean; scroll: { x: number; y: number }; mode: string | null; selected: number | null } {
    return { visible: this.battleViewVisible, scroll: { ...this.battleScroll }, mode: this.bp?.mode ?? null, selected: this.bp?.slot ?? null };
  }

  /** 개발 전용(Playwright 확인용): 지금 클릭 가능한 전투 메뉴/확인창 히트 영역(스테이지 좌표, onClick 제외). */
  debugBattleHits(): { x: number; y: number; w: number; h: number }[] {
    return this.battleHits.map((h) => ({ x: h.x, y: h.y, w: h.w, h: h.h }));
  }

  /** 개발 전용(Playwright 확인용): 지금 열려 있는 행동 메뉴 버튼의 라벨 + 클릭 좌표(battleMenu 가 안 보이면 []). */
  debugBattleMenuButtons(): { label: string; x: number; y: number; w: number; h: number }[] {
    if (!this.battleMenu.visible) return [];
    const out: { label: string; x: number; y: number; w: number; h: number }[] = [];
    for (const child of this.battleMenu.children) {
      const onClick = (child as Container & { onClick?: () => void }).onClick;
      if (!onClick) continue;
      const w = (child as MenuChild).menuW ?? 72;
      const label = (child as MenuChild).labelText ?? (child.children[1] as Text | undefined)?.text ?? '';
      out.push({ label, x: this.battleMenu.x + child.x, y: this.battleMenu.y + child.y, w, h: (child as MenuChild).menuH ?? 26 });
    }
    return out;
  }

  /** 개발 전용(Playwright 확인용): 공격/책략/도구 대상 선택 중일 때 지금 고를 수 있는 칸 목록(없으면 null). */
  debugBattleActionCells(): { x: number; y: number }[] | null {
    return this.bp?.actionCells ?? null;
  }

  /** 개발 전용(사용자 보고 4·5 확인용): 승리 목표 창(SHOW_CONDITIONS_WND 0x1a)이 지금 보이는지 + 본문. */
  debugConditionsWindow(): { visible: boolean; text: string } {
    return { visible: this.mapOverlay.visible && this.battleConditionsWinText.text !== '', text: this.battleConditionsWinText.text };
  }

  /** 개발 전용(사용자 보고 9 확인용): 유닛 정보 창이 지금 보이는지 + 슬롯 + 본문. */
  debugUnitInfoPanel(): { visible: boolean; slot: number | null; text: string } {
    // 정보 창은 이제 유닛 팝업(D21)이다 — 보이는지·슬롯·내용(이름·Lv·HP/MP)을 돌려준다.
    const c = this.unitPopup.current;
    const text = c ? `${c.name} ${c.headline} HP ${c.hp}/${c.maxHp} MP ${c.mp}/${c.maxMp} ${c.footLeft} ${c.footRight}` : '';
    return { visible: this.unitPopup.visible, slot: this.battleInfoPanelSlot, text };
  }

  /** 개발 전용(Playwright 확인용): state.battle 과 렌더러가 실제로 쓰는 세션이 같은 객체인지(진단용). */
  debugBattleSessionsMatch(): boolean {
    return this.battleSession === this.state.battle && this.battleViewSession === this.state.battle;
  }

  /** 개발 전용: 칸 (x, y)의 화면(스테이지) 좌표 가운데. */
  debugBattleCellToStage(x: number, y: number): { x: number; y: number } {
    const p = cellToStage(x, y, this.battleScroll);
    return { x: p.x + CELL_PX / 2, y: p.y + CELL_PX / 2 };
  }

  /** 개발 전용: 칸 (x, y)가 가운데 오도록 스크롤. */
  debugBattleScrollTo(x: number, y: number): void {
    const g = this.battleGrid();
    if (g) this.battleScroll = scrollToCenter(x, y, g.w, g.h);
  }

  // ---- 게임 오버 화면·시작 메뉴(scene/gameOverScreen.ts, `0x42e65c`·`0x42e352`·`0x41e503`) ----

  /** 게임 오버·타이틀 그림 층(페이드 덮개 바로 아래 — 원작은 팔레트 페이드라 그림만 어두워지고 툴바는 그대로다). */
  private logoScreen: Container | null = null;
  private logoScreenEntry: number | null = null;
  private gameOverChoose: ((index: number) => void) | null = null;
  private startMenuChoose: ((i: StartMenuItem) => void) | null = null;
  private loadDialogPick: ((i: number) => void) | null = null;

  /** 화면을 검게 지우고 LOGO.E5[entry](640×400)를 LOGO_P.E5[palette] 로 (0, 40)에 그린다. 그림이 없으면 검은 화면만. */
  private showLogoPicture(pic: { entry: number; palette: number }): void {
    this.clearLogoPicture();
    const box = new Container();
    box.eventMode = 'static'; // 뒤(전투·마을 화면)로 누름이 새지 않게
    box.addChild(new Graphics().rect(0, 0, CANVAS_W, CANVAS_H).fill({ color: 0x000000 }));
    const img = this.logoEntries?.[pic.entry];
    const pal = this.logoPalettes[pic.palette] ?? this.logoPalette ?? this.windowPalette();
    if (img && img.length >= 640 * 400) box.addChild(Object.assign(new Sprite(indexedToTexture(img.subarray(0, 640 * 400), pal, 640, 400)), { x: 0, y: LOGO_PICTURE_Y }));
    this.app.stage.addChildAt(box, this.app.stage.getChildIndex(this.fadeOverlay));
    this.logoScreen = box;
    this.logoScreenEntry = pic.entry;
  }

  /** 타이틀 그림 위에 본 엔딩마다 LOGO.E5[1 + i](64×64)를 (188 + 100i, 340)에 그린다(`0x42e478`~`0x42e4dc`). 색 0 은 비친다(그리기 모드 4 `0x42e438` → `0x481bcf`). */
  private drawEndingMarks(): void {
    const pal = this.logoPalettes[TITLE_PICTURE.palette] ?? this.logoPalette ?? this.windowPalette();
    for (let i = 0; i < ENDING_COUNT; i++) {
      const img = this.logoEntries?.[1 + i];
      if (!this.state.record.hasEnding(i) || !img || img.length < 64 * 64) continue;
      this.logoScreen?.addChild(Object.assign(new Sprite(indexedToTexture(img.subarray(0, 64 * 64), pal, 64, 64, 0)), { x: 188 + 100 * i, y: 340 }));
    }
  }

  private clearLogoPicture(): void {
    this.logoScreen?.destroy({ children: true });
    this.logoScreen = null;
    this.logoScreenEntry = null;
  }

  /** 게임 오버·시작 메뉴로 들어가며 지난 장면(전투 화면·마을 배경·띠 라벨)을 걷는다 — 원작은 화면을 지우고(`0x420c3f`) 툴바를 다시 세운다(`0x4786a8`). */
  private clearSceneForLogo(): void {
    this.closeGeneralInfo();
    this.hideBattleView();
    this.minimap.reset();
    this.clearNarration();
    this.worldLayer.visible = false;
    this.frame.setTownBlank(true);
  }

  /** 게임을 다시 시작할 때(새 게임·불러오기): 그림을 걷고 빈 화면에서 다음 장면이 그리게 둔다(battleSavePrompt 끝과 같은 정리). */
  private restoreSceneAfterLogo(): void {
    this.clearLogoPicture();
    this.bgSprite.texture = Texture.EMPTY;
    this.townLabelLeft = '';
    this.townLabelRight = '';
    this.worldLayer.visible = true;
    this.frame.setTownBlank(false);
    // 원작은 팔레트를 어둡게 둔 채 다음 장면이 팔레트를 새로 올린다(Palette_LoadForMap). 여기서는 화면이 이미 비었으니 덮개를 걷는다.
    this.setFade(FADE_FULL);
  }

  /** 게임 오버 화면(`0x42e65c`). true = 「한번 더 플레이」 예. */
  async showGameOver(): Promise<boolean> {
    this.openModal();
    try {
      this.playBgm(255); // `0x47683f` BGM 정지
      this.seChannel.stop(); // `0x42e6bd`
      this.playSe(GAME_OVER_SE, 1); // `0x4768a0(0x28, 1)` SE40
      await this.fadeOut(); // `0x420b72`
      this.clearSceneForLogo();
      await this.ensureLogo();
      this.showLogoPicture(GAME_OVER_PICTURE); // `0x420600(2, 2)` + LOGO.E5[7] → (0, 40)
      await this.fadeIn(); // `0x4209b5`
      await sleep(GAME_OVER_WAIT_MS); // 50틱
      const box = messageBox(this.app.stage, { title: APP_TITLE, text: GAME_OVER_TEXT, buttons: ['예', '아니오'], icon: await this.messageIcon() });
      this.gameOverChoose = box.choose;
      const yes = (await box.answer) === 0;
      this.gameOverChoose = null;
      await this.fadeOut(); // `0x420b72` + `0x420c3f`
      this.clearLogoPicture();
      return yes;
    } finally {
      this.gameOverChoose = null;
      this.closeModal();
    }
  }

  /** 타이틀 그림(`0x42e352`) + 시작 메뉴(`0x41e503`). */
  async showStartMenu(): Promise<StartMenuChoice> {
    this.openModal();
    let choice: StartMenuChoice = { kind: 'quit' };
    resetSettings(); // `0x40cfef`: 시작 메뉴를 열 때마다 기본값
    try {
      this.clearSceneForLogo();
      await this.ensureLogo();
      this.showLogoPicture(TITLE_PICTURE);
      this.drawEndingMarks();
      await this.fadeIn();
      this.playBgm(START_MENU_BGM); // `0x476824(0x12)`
      for (;;) {
        const menu = openStartMenuWindow(this.app.stage);
        this.startMenuChoose = menu.choose;
        const item = await menu.answer;
        this.startMenuChoose = null;
        if (item === StartMenuItem.NewGame) {
          choice = { kind: 'new' };
          break;
        }
        if (item === StartMenuItem.Load) {
          const dlg = openLoadDialog(this.app.stage, () => this.saveStore?.rows() ?? [], await this.messageIcon());
          this.loadDialogPick = dlg.pick;
          const slot = await dlg.answer;
          this.loadDialogPick = null;
          if (slot === null) continue;
          choice = { kind: 'load', slot };
          break;
        }
        if (item === StartMenuItem.Settings) {
          if (await openSettingsWindow(this.windowHost())) this.applyGameSettings();
          continue;
        }
        break; // 게임 종료(0xffff): 부른 쪽이 showClosing 을 부른다
      }
      if (choice.kind !== 'quit') {
        await this.fadeOut(); // `0x42e593` `0x420b72` + `0x420c3f`
        this.playBgm(255); // 새 게임은 `0x42e5c1` 에서 BGM 을 끈다. 불러오기도 끈다 [추정: 불러온 장면·전투가 자기 BGM 을 다시 건다].
        this.restoreSceneAfterLogo();
      }
      return choice;
    } finally {
      this.startMenuChoose = null;
      this.loadDialogPick = null;
      this.closeModal();
    }
  }

  /** 개발 전용: 게임 오버·시작 메뉴 상태(헤드리스 확인용). picture = 떠 있는 LOGO.E5 그림 번호. */
  debugGameOverScreen(): { picture: number | null; prompt: boolean; startMenu: boolean; loadDialog: boolean } {
    return { picture: this.logoScreenEntry, prompt: this.gameOverChoose !== null, startMenu: this.startMenuChoose !== null, loadDialog: this.loadDialogPick !== null };
  }

  /** 개발 전용: 「한번 더 플레이하시겠습니까?」에 답한다. */
  debugAnswerGameOver(yes: boolean): boolean {
    if (!this.gameOverChoose) return false;
    this.gameOverChoose(yes ? 0 : 1);
    return true;
  }

  /** 개발 전용: 시작 메뉴 단추(0 = 새 게임, 1 = 불러오기, 2 = 환경 설정, 3 = 게임 종료)를 누른다. */
  debugStartMenuPick(i: number): boolean {
    if (!this.startMenuChoose) return false;
    this.startMenuChoose(i as StartMenuItem);
    return true;
  }

  /** 개발 전용: 맨 앞 창부터 글이 text 인 단추를 찾아 그 가운데(캔버스 640×480 좌표)를 돌려준다(Playwright 가 실제 마우스로 누르게). */
  debugButtonCenter(text: string): { x: number; y: number } | null {
    const find = (c: Container): Container | null => {
      if (!c.visible || c.destroyed) return null;
      if (c.cursor === 'pointer' && c.children.some((t) => t instanceof Text && t.text === text)) return c;
      for (let i = c.children.length - 1; i >= 0; i--) {
        const f = find(c.children[i] as Container);
        if (f) return f;
      }
      return null;
    };
    const kids = this.app.stage.children;
    for (let k = kids.length - 1; k >= 0; k--) {
      const f = find(kids[k] as Container);
      if (f) {
        const b = f.getBounds();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      }
    }
    return null;
  }

  /** 개발 전용: 「데이터 불러오기」 창의 줄을 누른다(그 뒤 확인 상자는 화면에서 누르거나 debugAnswerMessage 로). */
  debugLoadDialogPick(i: number): boolean {
    if (!this.loadDialogPick) return false;
    this.loadDialogPick(i);
    return true;
  }
}

const DEFAULT_PAL: RGB[] = new Array(256).fill([0, 0, 0]) as RGB[];

/** 행동 메뉴(279)의 초점 차례: 리소스에서 「취소」가 맨 앞이다. */
function actionMenuControls(children: MenuChild[]): FocusControl[] {
  const at = children.length - 1;
  return [children[at]!, ...children.slice(0, at)].map((c, i) => ({ id: String(i), view: c, w: c.menuW ?? 0, h: c.menuH ?? 0, group: 1, enabled: () => !!c.onClick, press: () => c.onClick?.() }));
}

/** 대화상자 단위(DLU) → px(굴림체 9pt: 1 DLU = 1.5 px, winKit.ts). */
function dlu(v: number): number {
  return Math.round(v * 1.5);
}

/**
 * UNIT_ANIM 덮어쓰기를 지울지 판단하는 유닛 모습 열쇠(방향·상태이상·HP·칸·행동 끝 여부).
 * actionDone 을 넣은 것은 안전망 — playAttackResult/playTacticCast 끝의 clearOverride 호출이
 * 빠진 경로가 있어도 markActionDone 뒤에는 키가 바뀌어 다음 프레임에 override() 가 저절로 지운다.
 */
export function battleUnitKey(u: { dir: number; ailments: number; hp: number; x: number; y: number; actionDone: boolean }): string {
  return `${u.dir}:${u.ailments}:${u.hp}:${u.x},${u.y}:${u.actionDone ? 1 : 0}`;
}
