// 「장수 정보」 대화상자(RT_DIALOG 166, 184×207 DLU) + 탭 쪽 5개(205 장수열전·284 부대특성·178 능력·179 장비·200 책략) — D22.
// 영상 711s(오른쪽 클릭으로 연 조조): 얼굴, 이름 「조조」, 【아군】, 소지금 0, 부대 속성 「군웅 Lv 3 Exp 0/100」, 상태 HP 117/117(초록)·
// MP 33/33(노랑)·「정상」, 탭 「장수열전 | 부대특성」(뒤 줄)·「능력 | 장비 | 책략」(앞 줄), 능력 탭 = 공격력~사기 파란 막대 + 이동력,
// 아래 「앞의 장수로」「다음 장수로」「닫음」 [확인: 리소스 덤프·영상].
// 데이터 조립(generalInfoData)은 순수 함수, 창(GeneralInfoWindow)은 winKit 부품으로 그린다.
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent, type Texture } from 'pixi.js';
import { attackCells } from '../../battle/attackRange.js';
import { computeCombatStats } from '../../battle/combatStats.js';
import { buildEquipment, equipEffectValue } from '../../battle/items.js';
import type { Item, Tactic } from '../../data/master.js';
import type { BattleSession } from '../../battle/session.js';
import { Ailment, type BattleUnit } from '../../battle/types.js';
import { CLASS_NAMES, personSheet, toEquipState } from '../../town/personSheet.js';
import { itemAttrName } from '../../town/shop.js';
import type { GameState } from '../../vm/state.js';
import { buildUnitInfo, personBiography } from '../unitInfoView.js';
import { equipEffectLines } from '../town/personPanel.js';
import { type SortedColumn, compareTactics, stretchColumns } from '../../town/listSort.js';
import { C, type GaugeOptions, TITLE_H, bar, button, clampDraggedFrame, closeBox, dragFrame, dx, dy, expGauge, gaugeText, groupBox, label, listClientWidth, listView, patternFill, playDialogSound, raised, sunken, textWidth, titleBar, wrapByWidth } from '../town/winKit.js';
import { aptitudeRows, classDescription, classGradeRows, HIT_COLORS, hitAreaFromImage, hitAreaPixels, hitAreaRuns, type HitColor, lastGeneralInfoTab, rememberGeneralInfoTab } from './generalInfoModel.js';
import { tacticEffectName } from './menus.js';

export const GENERAL_TABS = ['장수열전', '부대특성', '능력', '장비', '책략'] as const;
/** 원작 탭 두 줄: 뒤 줄 [장수열전, 부대특성], 앞 줄 [능력, 장비, 책략](고른 탭이 있는 줄이 앞으로 온다). */
export const GENERAL_TAB_ROWS: readonly (readonly number[])[] = [
  [0, 1],
  [2, 3, 4],
];

export interface GeneralInfoData {
  slot: number;
  personId: number;
  name: string;
  belong: string;
  /** 소지금 칸: 원작은 장수 번호 0(조조)일 때만 보인다(`0x47ab78` → ShowWindow 1323·1074) [확인]. 그 밖은 null(칸 숨김). */
  gold: number | null;
  className: string;
  level: number;
  /** 원작은 적·우군도 「Exp n/100」을 그린다(영상 1787s 여포 「0/100」). */
  exp: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  status: string;
  /** 독이면 HP 막대, 금책이면 MP 막대의 무늬가 바뀐다(`0x47b752`·`0x47b776`). */
  ailments: number;
  /** 능력별 전투 중 증감 단계(공격·방어·정신·순발·사기·이동, 3 = 그대로). */
  buffs: readonly number[];
  /** 증감·부동을 빼고 장비까지 더한 값(`Person_Get…Base`). */
  base: GeneralInfoData['stats'];
  /** 지금 값(`Unit_Get…`). */
  stats: { atk: number; spi: number; def: number; agi: number; mor: number; move: number };
  equip: { title: string; itemId: number | null; name: string; level: number; exp: number; effects: string[] }[];
  tactics: { id: number; name: string; effect: string; effectType: number; mp: number }[];
  biography: string | null;
  /** 장수열전 쪽 맨 아래 전적 줄(1486). 동료가 아니면 빈 글이다. */
  battleRecord: string;
  aptitudes: [number, number, number, number, number];
  attackPattern: number;
  /** 부대특성 쪽 「무기: 보검」「방어구: 갑옷」(속성 이름, 0x93cd4~ 표). */
  weaponAttr: string;
  armorAttr: string;
  /** 부대특성: 등급 표(공격력·정신력·방어력·순발·사기 S~C + 이동력)와 병과 설명(IMSG 350+병과). */
  grades: { label: string; value: string }[];
  classDescription: string | null;
}

/** 증감이 붙는 능력의 이름과 단계 자리. 적는 차례는 `0x47ad5c`~`0x47b100`(공격력·정신력·방어력·순발력·사기). */
const STATUS_STATS: readonly (readonly [string, number])[] = [
  ['공격력', 0],
  ['정신력', 2],
  ['방어력', 1],
  ['순발력', 3],
  ['사기', 4],
];
const STATUS_AILMENTS: readonly (readonly [number, string])[] = [
  [Ailment.Confusion, '혼란'],
  [Ailment.Immobile, '부동'],
  [Ailment.Poison, '독'],
  [Ailment.Silence, '금책'],
];
const NO_BUFFS: readonly number[] = [3, 3, 3, 3, 3, 3];

/**
 * 상태 칸(`0x47ac15`): 혼란·부동·독·금책 → 능력마다 단계 4 이상 「…증가」, 2 이하 「…감소」 → 하나도 없으면 「정상」 → 행동을 마쳤으면
 * 「행동 끝났음」. 사이는 빈칸 하나다.
 */
export function statusText(ailments: number, buffs: readonly number[] = NO_BUFFS, actionDone = false): string {
  const words = STATUS_AILMENTS.filter(([bit]) => (ailments & bit) !== 0).map(([, n]) => n);
  for (const [name, k] of STATUS_STATS) {
    const level = buffs[k] ?? 3;
    if (level >= 4) words.push(`${name}증가`);
    else if (level <= 2) words.push(`${name}감소`);
  }
  if (!words.length) words.push('정상');
  if (actionDone) words.push('행동 끝났음');
  return words.join(' ');
}

/** 정적 칸(SS_LEFT)의 줄바꿈: 빈칸에서 끊는다. */
function wrapWords(text: string, width: number): string[] {
  const out: string[] = [];
  for (const word of text.split(' ')) {
    const last = out.at(-1);
    if (last !== undefined && textWidth(`${last} ${word}`) <= width) out[out.length - 1] = `${last} ${word}`;
    else out.push(word);
  }
  return out;
}

/** 이동력 칸(`0x478b77`): 이동 상승(단계 4 이상)이면 「%u ( +%d )」 = 오른 값과 +2, 그 밖에는(부동·하강 포함) 기본값. */
export function movePowerText(base: number, level: number): string {
  return level >= 4 ? `${base + 2} ( +2 )` : String(base);
}

/**
 * 능력 막대(`0x478f45`~`0x47900b`): 단계 4 이상 = 양식 8(앞 기본, 뒤 지금), 2 이하 = 양식 7(앞 지금, 뒤 기본), 그 밖 = 양식 6(기본만). 최대는 다섯
 * 능력 모두 400. 글은 두 경우 모두 「지금/기본」이다(양식 8 은 두 값을 바꿔 적는다, `0x463544`~`0x463560`).
 */
export function abilityGauge(base: number, now: number, level: number): GaugeOptions {
  if (level >= 4) return { style: 8, value: base, second: now, max: 400, text: gaugeText(now, base) };
  if (level <= 2) return { style: 7, value: now, second: base, max: 400, text: gaugeText(now, base) };
  return { style: 6, value: base, max: 400, text: gaugeText(base) };
}
const gauge = (p: Container, x: number, y: number, w: number, flat: number, o: GaugeOptions): void => void bar(p, x, y, w, dy(9), o.max > 0 ? o.value / o.max : 0, flat, o);

/** 전적 줄(`0x47a710`~`0x47a769`): 동료(`0x41c710`)면 `0x4994ac` 「출진수 %2d  퇴각수 %2d」(+0x27, +0x29), 아니면 빈 글. */
export function battleRecordText(state: Pick<GameState, 'partyMembers' | 'battleRecord'>, personId: number): string {
  if (!state.partyMembers.has(personId)) return '';
  const r = state.battleRecord(personId);
  const d2 = (n: number): string => String(n).padStart(2, ' ');
  return `출진수 ${d2(r.sorties)}  퇴각수 ${d2(r.retreats)}`;
}

function tacticRows(tactics: readonly Tactic[], classId: number, level: number): GeneralInfoData['tactics'] {
  return tactics.filter((t) => (t.learnLevel[classId] ?? 0) > 0 && (t.learnLevel[classId] ?? 0) <= level).map((t) => ({ id: tactics.indexOf(t), name: t.name, effect: tacticEffectName(t.effectType), effectType: t.effectType, mp: t.mpCost }));
}

/**
 * 장비 탭의 효과 칸(1401·1400·1402, 87×8 DU 한 줄): `0x463fe5` 는 「공격력 +80」(`0x498f08` 「%s +%u」)처럼 능력치만 적고 특수 효과
 * 이름은 넣지 않는다(`0x479188`·`0x47933a`). 특수 효과는 그림을 눌러 여는 아이템 정보에서 본다. 보조구는 효능 이름 한 줄(`0x463ed3`).
 */
export function tabEffectLine(item: Item, level: number): string[] {
  return equipEffectLines(item, level).slice(0, 1);
}

/** 전투 밖의 동료(장수 일람 → 장수 정보 `0x47cfea` → `0x47b99b`). slot 자리에는 장수 번호를 넣는다. HP·MP 는 최대값. */
export function partyInfoData(state: GameState, personId: number): GeneralInfoData {
  const s = personSheet(state, personId);
  const eq = state.currentEquip(personId);
  const slot = (title: string, id: number, level: number, exp: number) => {
    const item = state.items[id];
    return { title, itemId: item ? id : null, name: item ? item.name : '없음', level, exp, effects: item ? tabEffectLine(item, level) : [] };
  };
  const attr = (id: number): string => (state.items[id] ? itemAttrName(state.items[id]!) : '--');
  const cls = state.classes[s.classId];
  const pattern = equipEffectValue(0x2a, buildEquipment(toEquipState(eq), state.items)) ?? cls?.attackRange ?? 11;
  return {
    slot: personId,
    personId,
    name: s.name,
    belong: '', // 편은 전장에 나와 있을 때만 보인다(`0x47a982`~`0x47a996`)
    gold: personId === 0 ? state.gold : null,
    className: s.className,
    level: s.level,
    exp: s.exp,
    hp: s.maxHp,
    maxHp: s.maxHp,
    mp: s.maxMp,
    maxMp: s.maxMp,
    status: statusText(0),
    ailments: 0,
    buffs: NO_BUFFS,
    base: { atk: s.atk, spi: s.spi, def: s.def, agi: s.agi, mor: s.mor, move: s.move },
    stats: { atk: s.atk, spi: s.spi, def: s.def, agi: s.agi, mor: s.mor, move: s.move },
    equip: [slot('무기', eq.weaponId, Math.max(1, eq.weaponLevel), eq.weaponExp ?? 0), slot('방어구', eq.armorId, Math.max(1, eq.armorLevel), eq.armorExp ?? 0), slot('보조', eq.accessoryId, 1, 0)],
    tactics: tacticRows(state.tactics, s.classId, s.level),
    biography: personBiography(state.imsg, personId),
    battleRecord: battleRecordText(state, personId),
    aptitudes: (state.persons[personId]?.aptitudes ?? [0, 0, 0, 0, 0]) as [number, number, number, number, number],
    attackPattern: pattern,
    weaponAttr: attr(eq.weaponId),
    armorAttr: attr(eq.armorId),
    grades: classGradeRows(cls),
    classDescription: classDescription(state.imsg, s.classId),
  };
}

export function generalInfoData(unit: BattleUnit, session: BattleSession, state: GameState): GeneralInfoData {
  const info = buildUnitInfo(unit, session, state);
  const items = session.getItems();
  const stats = computeCombatStats(unit, session.getClasses(), items);
  const base = computeCombatStats({ ...unit, ailments: 0, buffs: [3, 3, 3, 3, 3, 3] }, session.getClasses(), items);
  const eq = unit.equip;
  const slot = (title: string, id: number | null, level: number, exp: number) => {
    const item = id !== null ? items[id] : undefined;
    return { title, itemId: id, name: item ? item.name : '없음', level, exp, effects: item ? tabEffectLine(item, level) : [] };
  };
  const tactics = tacticRows(session.getTactics(), unit.classId, unit.level);
  const person = state.persons[unit.personId];
  const apt = (person?.aptitudes ?? unit.aptitudes ?? [0, 0, 0, 0, 0]) as [number, number, number, number, number];
  // AttackRange(u)(`0x441a1f`): 간접 공격(0x2A) 장비가 있으면 그 값, 없으면 병과 사정.
  const weaponPattern = equipEffectValue(0x2a, stats.equipment) ?? session.getClasses()[unit.classId]?.attackRange ?? 11;
  const attr = (id: number | null): string => {
    const item = id !== null ? items[id] : undefined;
    return item ? itemAttrName(item) : '--';
  };
  return {
    slot: unit.slot,
    personId: unit.personId,
    name: info.name,
    belong: `【${info.side}】`,
    gold: unit.personId === 0 ? state.gold : null,
    className: CLASS_NAMES[unit.classId] ?? '',
    level: unit.level,
    exp: unit.exp,
    hp: unit.hp,
    maxHp: unit.maxHp,
    mp: unit.mp,
    maxMp: unit.maxMp,
    status: statusText(unit.ailments, unit.buffs, unit.actionDone),
    ailments: unit.ailments,
    buffs: [...unit.buffs],
    base: { atk: base.atk, spi: base.spi, def: base.def, agi: base.agi, mor: base.mor, move: base.movePower },
    stats: { atk: info.stats.atk, spi: info.stats.spi, def: info.stats.def, agi: info.stats.agi, mor: info.stats.mor, move: info.stats.movePower },
    equip: [slot('무기', eq.weaponId, eq.weaponLevel, eq.weaponExp), slot('방어구', eq.armorId, eq.armorLevel, eq.armorExp), slot('보조', eq.accessoryId, 1, 0)],
    tactics,
    biography: personBiography(state.imsg, unit.personId),
    battleRecord: battleRecordText(state, unit.personId),
    aptitudes: apt,
    attackPattern: weaponPattern,
    weaponAttr: attr(eq.weaponId),
    armorAttr: attr(eq.armorId),
    grades: classGradeRows(session.getClasses()[unit.classId]),
    classDescription: classDescription(state.imsg, unit.classId),
  };
}

export interface GeneralInfoHost {
  stage: Container;
  faceTexture(personId: number): Texture | undefined;
  unitTexture(slot: number): Texture | null;
  itemIcon(itemId: number, size: 16 | 32): Promise<Texture | null>;
  /** HITAREA.E5 n번 그림(64×64 팔레트 번호). 없으면 칸 규칙(hitAreaPixels)으로 그린다. */
  hitAreaImage?(pattern: number): Promise<ArrayLike<number> | null>;
  /** 장비 탭의 그림을 누르면 여는 「아이템 정보」 창(`0x47972d` → `0x40c2e7`). */
  itemInfo?(itemId: number, level: number, exp: number): Promise<void>;
  /** 책략 탭의 줄을 누르면(왼쪽·오른쪽 단추 모두) 여는 「책략 정보」 창(`0x40e690` → `0x46780d`). */
  tacticInfo?(tacticId: number): Promise<void>;
}

/** 창을 여는 쪽이 넘기는 것: 그림 창구, 장수 하나의 자료(없으면 null), 앞/다음 장수 차례. */
export interface GeneralInfoSource {
  host: GeneralInfoHost;
  dataOf(id: number): GeneralInfoData | null;
  order: readonly number[];
}

/**
 * 처음 뜨는 자리. 리소스의 자리(360, 10 DLU)는 본 창 오른쪽 끝에 걸친다(영상 S_01 1779~1785 s: 클라이언트 x 540, y 37). 웹은 캔버스 밖에
 * 그릴 수 없어 넘치는 만큼만 왼쪽으로 당긴다.
 */
const FRAME_W = dx(184) + 6;
const FRAME_H = dy(207) + TITLE_H + 6;
const FIRST_AT = { x: 640 - FRAME_W, y: 37 } as const;

/**
 * 「장수 정보」 창. 게임에 하나뿐인 모달리스 창이다(`0x47bd5f` 가 시작할 때 만들어 감춰 두고 `0x47b92e` 가 채워서 보인다): 이미 떠 있으면 내용만
 * 바뀌고, 뒤의 지도·마을 입력을 막지 않으며, 제목을 끌어 옮긴 자리는 닫았다 열어도 남는다. 메시지 루프가 IsDialogMessage 를 부르지 않아
 * Esc·Enter·Tab 이 듣지 않는다 — 닫음·× 만.
 */
export class GeneralInfoWindow {
  private at: { x: number; y: number } = { ...FIRST_AT };
  private root: Container | null = null;
  private body = new Container();
  private paintTitle: () => void = () => undefined;
  private src: GeneralInfoSource | null = null;
  private idx = 0;
  private tab = lastGeneralInfoTab();
  private drawn = '';
  // 책략 목록의 정렬. 탭 쪽은 감췄다 보일 뿐이라(`0x47b2e0` ShowWindow) 탭을 오가도 남고, 다시 채우면 책략명 순으로 돌아간다(`0x4679c3`).
  private tacticSort: TacticSort | null = null;
  private isActive = false;
  private readonly events: { onPress?(): void; /** 이 자리(화면 좌표)를 위에 뜬 다른 창이 덮고 있는가. */ covered?(x: number, y: number): boolean };

  constructor(events: GeneralInfoWindow['events'] = {}) {
    this.events = events;
  }

  get visible(): boolean {
    return this.root !== null && !this.root.destroyed;
  }
  /** 지금 보이는 장수(dataOf 의 번호). 닫혀 있으면 null. */
  get current(): number | null {
    return this.visible ? (this.src?.order[this.idx] ?? null) : null;
  }
  get view(): Container | null {
    return this.visible ? this.root : null;
  }
  get rect(): { x: number; y: number; w: number; h: number } | null {
    return this.visible ? { ...this.at, w: FRAME_W, h: FRAME_H } : null;
  }
  contains(x: number, y: number): boolean {
    const r = this.rect;
    return r !== null && x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h;
  }

  get active(): boolean {
    return this.isActive;
  }
  get order(): readonly number[] {
    return this.src?.order ?? [];
  }

  /** 활성 창인가(제목 막대 색). */
  setActive(on: boolean): void {
    if (on === this.isActive) return;
    this.isActive = on;
    if (this.visible) this.paintTitle();
  }

  /** 띄우거나(닫혀 있을 때) 내용을 바꾼다. */
  show(src: GeneralInfoSource, id: number): void {
    this.src = src;
    this.idx = Math.max(0, src.order.indexOf(id));
    if (!src.dataOf(src.order[this.idx]!)) return;
    if (!this.visible) this.build(src.host.stage);
    this.refill();
  }

  /**
   * 값이 바뀌었으면 다시 채운다(`0x47bc07`: 경험치·HP·아이템·장비·상태가 바뀔 때마다 불린다). order 를 주면 차례도 새로 놓는다: 보던 부대가
   * 전장을 떠났으면 앞 차례의 부대(맨 앞이면 다음)로 넘어가고, 남은 부대가 없으면 닫힌다.
   */
  sync(order?: readonly number[]): void {
    if (!this.visible || !this.src) return;
    if (order) {
      const at = order.indexOf(this.current ?? -1);
      this.idx = at >= 0 ? at : Math.min(Math.max(0, this.idx - 1), order.length - 1);
      this.src = { ...this.src, order };
      if (!order.length) {
        this.close();
        return;
      }
    }
    if (this.signature() !== this.drawn) this.refill();
  }

  close(): void {
    this.root?.destroy({ children: true });
    this.root = null;
    this.isActive = false; // 감추면 Windows 가 본 창을 활성으로 돌린다
  }

  /** 이 창에서 연 아이템·책략 정보(167·285)의 주인은 이 창이라(`0x4797a5` GetParent, `0x46786d`), 닫히면 이 창이 다시 활성이 된다. */
  private async reactivateAfter(opened: Promise<void> | undefined): Promise<void> {
    if (!opened) return;
    await opened;
    if (this.visible) this.setActive(true);
  }

  /** 창 바탕 무늬나 글자 그림자를 바꾼 뒤(환경 설정) 다시 만든다. 자리·탭·정렬·앞뒤 차례와 활성은 그대로다. */
  repaint(): void {
    if (!this.visible) return;
    const old = this.root!;
    const { parent } = old;
    if (!parent) return;
    const z = parent.getChildIndex(old);
    old.destroy({ children: true });
    this.build(parent);
    parent.setChildIndex(this.root!, z);
    this.draw();
  }

  private signature(): string {
    const src = this.src!;
    return JSON.stringify([src.dataOf(src.order[this.idx]!), this.idx > 0, this.idx < src.order.length - 1]);
  }

  private refill(): void {
    this.tacticSort = null;
    this.drawn = this.signature();
    this.draw();
  }

  private build(stage: Container): void {
    const root = new Container();
    root.label = 'general-info';
    root.position.set(this.at.x, this.at.y);
    root.eventMode = 'static';
    root.hitArea = { contains: (x, y) => x >= 0 && x < FRAME_W && y >= 0 && y < FRAME_H && !this.events.covered?.(this.at.x + x, this.at.y + y) };
    root.on('pointerdowncapture', () => this.events.onPress?.());
    root.addChild(raised(new Graphics(), 0, 0, FRAME_W, FRAME_H));
    patternFill(root, 3, 3 + TITLE_H, FRAME_W - 6, FRAME_H - TITLE_H - 6);
    const title = new Graphics();
    const caption = label('장수 정보', 6, 4, { bold: true });
    root.addChild(title, caption);
    this.paintTitle = () => {
      title.clear();
      if (this.isActive) titleBar(title, 3, 3, FRAME_W - 6, TITLE_H - 1);
      else title.rect(3, 3, FRAME_W - 6, TITLE_H - 1).fill(0x808080);
      caption.style.fill = this.isActive ? C.titleText : 0xd4d0c8;
    };
    this.paintTitle();
    // 제목 막대를 끌면 창이 움직인다(다른 창과 같은 부품). 자리는 닫은 뒤에도 기억한다.
    const grip = new Container();
    grip.eventMode = 'static';
    grip.hitArea = new Rectangle(3, 3, FRAME_W - 6, TITLE_H - 1);
    dragFrame(grip, root, (p) => (this.at = clampDraggedFrame(p, FRAME_W)), false);
    const x = closeBox(FRAME_W, () => this.close());
    this.body = new Container();
    this.body.position.set(3, 3 + TITLE_H);
    root.addChild(grip, x, this.body);
    stage.addChild(root);
    this.root = root;
  }

  private draw(): void {
    const { host, dataOf, order } = this.src!;
    const d = dataOf(order[this.idx]!);
    const b = this.body;
    for (const c of b.removeChildren()) c.destroy({ children: true });
    if (!d) return;
    // 얼굴(1076: 3,3,38,57)
    const fg = new Graphics();
    sunken(fg, dx(3), dy(3), dx(38), dy(57), 0x000000);
    b.addChild(fg);
    const face = host.faceTexture(d.personId);
    if (face) {
      const sp = new Sprite(face);
      sp.position.set(dx(3) + Math.round((dx(38) - 64) / 2), dy(3) + Math.round((dy(57) - 80) / 2));
      sp.width = Math.min(64, dx(38) - 2);
      sp.height = Math.min(80, dy(57) - 2);
      b.addChild(sp);
    }
    b.addChild(label(d.name, dx(45), dy(9)), label(d.belong, dx(45), dy(21)));
    if (d.gold !== null) {
      groupBox(b, dx(45), dy(36), dx(35), dy(20), '소지금');
      b.addChild(label(String(d.gold), dx(46), dy(45), { align: 'right', w: dx(29) }));
    }
    groupBox(b, dx(2), dy(62), dx(77), dy(41), '부대 속성');
    b.addChild(label(d.className, dx(6), dy(76)));
    b.addChild(label('Lv', dx(8), dy(89)), label(String(d.level), dx(18), dy(89)));
    b.addChild(label('Exp', dx(30), dy(89)));
    gauge(b, dx(44), dy(88), dx(31), 0xf070d0, expGauge(d.exp));
    groupBox(b, dx(2), dy(107), dx(77), dy(78), '상태');
    b.addChild(label('HP', dx(6), dy(118)), label('MP', dx(6), dy(131)));
    gauge(b, dx(18), dy(117), dx(57), 0x20c030, { value: d.hp, max: d.maxHp, style: d.ailments & Ailment.Poison ? 2 : 1, text: gaugeText(d.hp, d.maxHp) });
    gauge(b, dx(18), dy(130), dx(57), 0xd8d020, { value: d.mp, max: d.maxMp, style: d.ailments & Ailment.Silence ? 4 : 3, text: gaugeText(d.mp, d.maxMp) });
    b.addChild(sunken(new Graphics(), dx(7), dy(146), dx(67), dy(33)));
    wrapWords(d.status, dx(67) - 2)
      .slice(0, Math.floor((dy(33) - 2) / 12))
      .forEach((l, i) => b.addChild(label(l, dx(7) + 1, dy(146) + 1 + i * 12)));
    // 탭(1029: 82,3,99,182) 두 줄.
    drawTabs(b, this.tab, (t) => {
      this.tab = t;
      rememberGeneralInfoTab(t);
      playDialogSound(0);
      this.draw();
    });
    const page = new Container();
    page.position.set(dx(84), dy(28));
    b.addChild(page);
    const pageHost = { ...host, itemInfo: (id: number, lv: number, exp: number) => this.reactivateAfter(host.itemInfo?.(id, lv, exp)), tacticInfo: (id: number) => this.reactivateAfter(host.tacticInfo?.(id)) }; drawPage(pageHost, page, d, this.tab, this.tacticSort, (s) => (this.tacticSort = s));
    const nav = (step: number): void => {
      if (this.idx + step < 0 || this.idx + step >= order.length) return;
      this.idx += step;
      this.refill();
    };
    const prev = button(b, dx(4), dy(189), dx(50), dy(13), '앞의 장수로', () => nav(-1));
    const next = button(b, dx(54), dy(189), dx(50), dy(13), '다음 장수로', () => nav(1));
    // 돌지 않는다 — 양 끝에서 그쪽 단추가 꺼진다(`0x47a8aa`·`0x47b51a`·`0x47b55d`).
    prev.setEnabled(this.idx > 0);
    next.setEnabled(this.idx < order.length - 1);
    button(b, dx(130), dy(189), dx(50), dy(13), '닫음', () => this.close());
  }
}

function drawTabs(b: Container, active: number, onPick: (t: number) => void): void {
  const x0 = dx(82);
  const y0 = dy(3);
  const w = dx(99);
  const TAB_H = 17;
  const frontRow = GENERAL_TAB_ROWS.findIndex((r) => r.includes(active));
  const backRow = 1 - frontRow;
  const g = new Graphics();
  // 쪽 몸통
  g.rect(x0, y0 + TAB_H * 2, w, dy(182) - TAB_H * 2).fill({ color: C.face, alpha: 0 });
  g.moveTo(x0, y0 + dy(182)).lineTo(x0, y0 + TAB_H * 2).stroke({ color: C.light, width: 1, alignment: 0 });
  g.moveTo(x0 + w - 1, y0 + TAB_H * 2).lineTo(x0 + w - 1, y0 + dy(182)).lineTo(x0, y0 + dy(182)).stroke({ color: C.dark, width: 1, alignment: 0 });
  b.addChild(g);
  const rowAt = [backRow, frontRow];
  rowAt.forEach((row, line) => {
    const tabsInRow = GENERAL_TAB_ROWS[row]!;
    const tw = Math.floor(w / tabsInRow.length);
    tabsInRow.forEach((t, k) => {
      const hc = new Container();
      const isAct = t === active;
      const x = x0 + k * tw + (line === 0 ? 4 : 0);
      const ww = line === 0 ? tw - 4 : tw;
      hc.position.set(x, y0 + line * TAB_H + (isAct ? 0 : 1));
      const hg = new Graphics();
      const hh = TAB_H + (isAct ? 2 : 0);
      hg.rect(0, 0, ww, hh).fill({ color: C.face, alpha: 0.35 });
      hg.moveTo(0, hh).lineTo(0, 0).lineTo(ww - 1, 0).stroke({ color: C.light, width: 1, alignment: 0 });
      hg.moveTo(ww - 1, 0).lineTo(ww - 1, hh).stroke({ color: C.dark, width: 1, alignment: 0 });
      if (line === 1 && !isAct) hg.moveTo(0, hh - 1).lineTo(ww, hh - 1).stroke({ color: C.light, width: 1, alignment: 0 });
      hc.addChild(hg, label(GENERAL_TABS[t]!, 0, 2, { align: 'center', w: ww }));
      hc.eventMode = 'static';
      hc.cursor = 'pointer';
      hc.hitArea = new Rectangle(0, 0, ww, hh);
      hc.on('pointerdown', (e: FederatedPointerEvent) => {
        // SysTabControl32 는 왼쪽 단추를 누르는 순간 바뀐다.
        if (e.button === 0 && t !== active) onPick(t);
      });
      b.addChild(hc);
    });
  });
}

/** 책략 목록의 지금 줄 순서와 정렬 상태. */
interface TacticSort {
  ids: number[];
  sorted: SortedColumn;
}

function drawPage(host: GeneralInfoHost, p: Container, d: GeneralInfoData, tab: number, tacticSort: TacticSort | null, onTacticSort: (s: TacticSort) => void): void {
  if (tab === 0) {
    // 205 장수열전: 기본 능력(무력·지력·통솔 / 민첩·운, 저장값 × 2) + 열전 글(1446: 1,52,94,83) + 전적 줄(1486: 1,141,94,10 가운데 맞춤).
    groupBox(p, dx(1), dy(4), dx(94), dy(45), '기본 능력');
    for (const r of aptitudeRows(d.aptitudes)) p.addChild(label(r.label, dx(r.x), dy(r.y)), label(String(r.value), dx(r.x + 24), dy(r.y), { align: 'right', w: dx(11) }));
    const sb = new Graphics();
    sunken(sb, dx(1), dy(52), dx(94), dy(83));
    p.addChild(sb);
    // 원작 STATIC 은 테두리 안쪽 139px 에 반각 23자씩, 한 줄 12px 로 놓는다(s01 영상 1789s 여포).
    const lines = wrapByWidth(d.biography ?? '', dx(94) - 2).slice(0, Math.floor((dy(83) - 2) / 12));
    lines.forEach((l, i) => p.addChild(label(l, dx(1) + 1, dy(52) + 1 + i * 12, { size: 12 })));
    if (d.battleRecord) p.addChild(label(d.battleRecord, dx(1), dy(141), { align: 'center', w: dx(94) }));
    return;
  }
  if (tab === 1) {
    // 284 부대특성: 유닛 그림·병과·무기/방어구 속성·등급 표·공격 범위 그림·병과 설명.
    const ug = new Graphics();
    sunken(ug, dx(2), dy(1), dx(32), dy(36), 0x406040);
    p.addChild(ug);
    const ut = host.unitTexture(d.slot);
    if (ut) {
      const s = new Sprite(ut);
      s.position.set(dx(2) + 0, dy(1) + 3);
      p.addChild(s);
    }
    p.addChild(label(d.className, dx(36), dy(3)));
    p.addChild(label(`무기: ${d.weaponAttr}`, dx(36), dy(15)));
    p.addChild(label(`방어구: ${d.armorAttr}`, dx(36), dy(25)));
    // 등급 칸(리소스 284: 라벨 3,40~ / 값 29,40~ 10 DLU 간격, 값은 가운데 맞춤 SS_CENTER).
    d.grades.forEach((r, k) => p.addChild(label(r.label, dx(3), dy(40 + 10 * k)), label(r.value, dx(29), dy(40 + 10 * k), { align: 'center', w: dx(8) })));
    p.addChild(label('공격 범위', dx(39), dy(41), { align: 'center', w: dx(56) }));
    // 공격 범위 그림(1449: 50,51,44,45 SS_SUNKEN 안에 64×64 HITAREA 그림을 가운데).
    const gx = dx(50);
    const gy = dy(51);
    const gg = new Graphics();
    sunken(gg, gx, gy, dx(44), dy(45), C.face);
    p.addChild(gg);
    const ox = gx + Math.round((dx(44) - 64) / 2);
    const oy = gy + Math.round((dy(45) - 64) / 2);
    const pic = new Graphics();
    const paint = (px: readonly HitColor[]): void => {
      pic.clear();
      for (const r of hitAreaRuns(px, 64)) pic.rect(ox + r.x, oy + r.y, r.w, 1).fill(HIT_COLORS[r.color]);
    };
    paint(hitAreaPixels(attackCells(d.attackPattern, 3, 3, 7, 7)));
    p.addChild(pic);
    void host
      .hitAreaImage?.(d.attackPattern)
      .then((img) => {
        if (img && !pic.destroyed) paint(hitAreaFromImage(img));
      })
      .catch(() => undefined);
    // 병과 설명(1446: 1,102,94,50 SS_SUNKEN, `0x40c3b6`).
    const db = new Graphics();
    sunken(db, dx(1), dy(102), dx(94), dy(50));
    p.addChild(db);
    // 원작 칸(50 DLU)엔 다섯 줄이 들어간다(영상 1791s) — 한 줄 13px 로 맞춘다.
    const lines = wrapByWidth(d.classDescription ?? '', dx(94) - 8).slice(0, Math.floor((dy(50) - 4) / 13));
    lines.forEach((l, i) => p.addChild(label(l, dx(1) + 4, dy(102) + 2 + i * 13, { size: 12 })));
    return;
  }
  if (tab === 2) {
    // 178 능력: 막대 다섯(5, 15 + 25k, 84×9 DLU, 글자는 막대 안) + 이동력(31, 140, 53×8 오른쪽 맞춤).
    const rows: [string, 'atk' | 'spi' | 'def' | 'agi' | 'mor', number][] = [
      ['공격력', 'atk', 0],
      ['정신력', 'spi', 2],
      ['방어력', 'def', 1],
      ['순발력', 'agi', 3],
      ['사기', 'mor', 4],
    ];
    rows.forEach(([n, key, buff], k) => {
      groupBox(p, dx(2), dy(5 + 25 * k), dx(91), dy(23), n);
      gauge(p, dx(5), dy(15 + 25 * k), dx(84), 0x1048d8, abilityGauge(d.base[key], d.stats[key], d.buffs[buff] ?? 3));
    });
    groupBox(p, dx(2), dy(130), dx(91), dy(22), '이동력');
    p.addChild(label(movePowerText(d.base.move, d.buffs[5] ?? 3), dx(31), dy(140), { align: 'right', w: dx(53) }));
    return;
  }
  if (tab === 3) {
    // 179 장비: 무기(4,4)·방어구(4,54)·보조(4,105). 제목부터 효과 줄(1401·1400·1402)까지가 한 칸이다(`0x47952c`): 올리면 제목이 강조색
    // (COLOR_HIGHLIGHT, `0x4797b6`)이 되고, 어느 단추든 떼면 아이템 정보가 열린다(`0x47972d`). 빈 칸은 강조만 된다(아이템 0x68 이상, `0x4721ae`).
    const ys = [4, 54, 105];
    d.equip.forEach((e, k) => {
      const y = ys[k]!;
      const effectY = y + (k < 2 ? 35 : 36);
      const zone = new Container();
      zone.eventMode = 'static';
      zone.hitArea = new Rectangle(dx(4), dy(y), dx(87), dy(effectY + 8 - y));
      const mark = new Graphics().rect(dx(4), dy(y), dx(88), dy(8)).fill(C.select);
      mark.visible = false;
      const title = label(`${e.title}: ${e.name}`, dx(4), dy(y));
      zone.addChild(mark, title);
      const light = (on: boolean): void => {
        mark.visible = on;
        title.style.fill = on ? C.selectText : C.text;
      };
      zone.on('pointerover', () => light(true));
      zone.on('pointerout', () => light(false));
      p.addChild(zone);
      zone.addChild(sunken(new Graphics(), dx(5), dy(y + 11), 34, 34, C.face));
      if (e.itemId !== null) {
        const id = e.itemId;
        const sp = new Sprite();
        sp.position.set(dx(5) + 1, dy(y + 11) + 1);
        zone.addChild(sp);
        void host.itemIcon(id, 32).then((t) => {
          if (t && !sp.destroyed) sp.texture = t;
        });
        zone.cursor = 'pointer';
        zone.on('pointertap', (ev: FederatedPointerEvent) => {
          ev.stopPropagation();
          void host.itemInfo?.(id, e.level, e.exp);
        });
        if (k < 2) {
          zone.addChild(label('Lv', dx(31), dy(y + 12)), label(String(e.level), dx(46), dy(y + 12)));
          zone.addChild(label('Exp', dx(31), dy(y + 22)));
          gauge(zone, dx(46), dy(y + 21), dx(45), 0xf070d0, expGauge(e.exp));
        }
        e.effects.forEach((t, i) => zone.addChild(label(t, dx(4), dy(effectY) + i * 13)));
      }
      if (k < 2) p.addChild(new Graphics().rect(0, dy(ys[k + 1]! - 5), dx(95), 1).fill(C.shadow));
    });
    return;
  }
  // 200 책략: 리스트 뷰(이름·효과·MP). 목록 클래스 `0x4901a8`(짝·홀 줄무늬). 줄을 누르면 책략 정보(285). 열은 스크롤 막대를 뺀 폭에 맞춘다(`0x4679b7` → `0x4660a3`).
  // 머리를 누르면 정렬(목록 클래스 `0x490790` 의 정렬·비교는 전투 책략 창과 같은 `0x466df3`·`0x46737d`). 정렬한 열을 알리는 표시는 없다.
  type TacticRow = GeneralInfoData['tactics'][number];
  const rows = tacticSort ? tacticSort.ids.map((id) => d.tactics.find((t) => t.id === id)!) : d.tactics;
  const list = listView<TacticRow>(p, 0, dy(1), dx(95), dy(152), stretchColumns([{ title: '책략명', width: 48 }, { title: '효과', width: 62 }, { title: 'MP', width: 24, align: 'right' }], listClientWidth(dx(95), dy(152), d.tactics.length)), {
    striped: true,
    onInfo: (t) => void host.tacticInfo?.(t.id),
    compare: (column, a, b) => compareTactics(column, { ...a, mpCost: a.mp }, { ...b, mpCost: b.mp }),
    ...(tacticSort ? { initialSort: tacticSort.sorted } : {}),
    onSort: (next, sorted) => onTacticSort({ ids: next.map((t) => t.id), sorted }),
  });
  list.setRows(rows.map((t) => ({ cells: [t.name, t.effect, String(t.mp)], data: t })));
}
