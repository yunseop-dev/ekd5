// 「장수 정보」 대화상자(RT_DIALOG 166, 184×207 DLU) + 탭 쪽 5개(205 장수열전·284 부대특성·178 능력·179 장비·200 책략) — D22.
// 영상 711s(오른쪽 클릭으로 연 조조): 얼굴, 이름 「조조」, 【아군】, 소지금 0, 부대 속성 「군웅 Lv 3 Exp 0/100」, 상태 HP 117/117(초록)·
// MP 33/33(노랑)·「정상」, 탭 「장수열전 | 부대특성」(뒤 줄)·「능력 | 장비 | 책략」(앞 줄), 능력 탭 = 공격력~사기 파란 막대 + 이동력,
// 아래 「앞의 장수로」「다음 장수로」「닫음」 [확인: 리소스 덤프·영상].
// 데이터 조립(generalInfoData)은 순수 함수, 그리기(openGeneralInfo)는 winKit.
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent, type Texture } from 'pixi.js';
import { attackCells } from '../../battle/attackRange.js';
import { computeCombatStats } from '../../battle/combatStats.js';
import { buildEquipment, equipEffectValue } from '../../battle/items.js';
import type { Item, Tactic } from '../../data/master.js';
import type { BattleSession } from '../../battle/session.js';
import { AILMENT_NAMES, type BattleUnit } from '../../battle/types.js';
import { CLASS_NAMES, personSheet, toEquipState } from '../../town/personSheet.js';
import { itemAttrName } from '../../town/shop.js';
import type { GameState } from '../../vm/state.js';
import { buildUnitInfo, personBiography } from '../unitInfoView.js';
import { equipEffectLines } from '../town/personPanel.js';
import { type SortedColumn, compareTactics, stretchColumns } from '../../town/listSort.js';
import { C, bar, button, dx, dy, groupBox, label, listClientWidth, listView, makeWindow, playDialogSound, sunken, wrapByWidth } from '../town/winKit.js';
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

/** 원작 상태 칸: 상태이상이 없으면 「정상」. */
export function statusText(ailments: number): string {
  const names = AILMENT_NAMES.filter(([bit]) => (ailments & bit) !== 0).map(([, n]) => n);
  return names.length ? names.join(' ') : '정상';
}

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
    belong: '【아군】',
    gold: personId === 0 ? state.gold : null,
    className: s.className,
    level: s.level,
    exp: s.exp,
    hp: s.maxHp,
    maxHp: s.maxHp,
    mp: s.maxMp,
    maxMp: s.maxMp,
    status: statusText(0),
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
    status: statusText(unit.ailments),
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

/**
 * 장수 정보 창을 연다. order = 앞/다음 장수로 넘길 슬롯 순서. 닫히면 resolve.
 * 창은 맵 오른쪽(영상 711s: 클라이언트 x 333~612, y 71~403)에 뜬다. 원작 리소스 위치는 (360, 10) DLU 라 처음엔 오른쪽 끝에
 * 걸쳐 뜨고(영상 1784s), 1787s 의 가운데 왼쪽 위치는 방송자가 끌어 옮긴 것이다(1784s→1785s) — 여기는 끌기가 없어 화면 안에 둔다.
 * initialTab 기본값 = 마지막으로 고른 탭(generalInfoModel.ts lastGeneralInfoTab, 처음엔 「능력」).
 */
export function openGeneralInfo(host: GeneralInfoHost, dataOf: (slot: number) => GeneralInfoData | null, order: number[], startSlot: number, initialTab = lastGeneralInfoTab()): Promise<void> {
  return new Promise((resolve) => {
    let idx = Math.max(0, order.indexOf(startSlot));
    let tab = initialTab;
    let win: ReturnType<typeof makeWindow> | null = null;
    // 책략 목록의 정렬. 탭 쪽은 감췄다 보일 뿐이라(`0x47b2e0` ShowWindow) 탭을 오가도 남고, 장수가 바뀌면 다시 채워 책략명 순으로 돌아간다(`0x4679c3`).
    let tacticSort: TacticSort | null = null;
    const close = (): void => {
      win?.destroy();
      win = null;
      resolve();
    };
    const draw = (): void => {
      win?.destroy();
      const d = dataOf(order[idx] ?? startSlot);
      if (!d) {
        close();
        return;
      }
      // 이 창만 모달리스(`0x47bd96` CreateDialogParam)라 원작에서도 Esc·Enter 로 닫히지 않는다 — 닫음·× 만(winKit 대화상자 키보드).
      win = makeWindow(host.stage, '장수 정보', 184, 207, 640, 480, { veilAlpha: 0, x: 333, y: 71, onClose: close });
      const b = win.body;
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
      const eb = new Graphics();
      sunken(eb, dx(44), dy(88), dx(31), dy(9), C.window);
      b.addChild(eb, label(`${d.exp}/100`, dx(44), dy(88) + 1, { align: 'right', w: dx(31) - 3, size: 11 }));
      groupBox(b, dx(2), dy(107), dx(77), dy(78), '상태');
      b.addChild(label('HP', dx(6), dy(118)), label('MP', dx(6), dy(131)));
      bar(b, dx(18), dy(117), dx(57), dy(9), d.maxHp > 0 ? d.hp / d.maxHp : 0, 0x20c030);
      bar(b, dx(18), dy(130), dx(57), dy(9), d.maxMp > 0 ? d.mp / d.maxMp : 0, 0xd8d020);
      b.addChild(label(`${d.hp}/${d.maxHp}`, dx(18), dy(117) + 1, { align: 'right', w: dx(57) - 3, size: 11 }));
      b.addChild(label(`${d.mp}/${String(d.maxMp).padStart(3, ' ')}`, dx(18), dy(130) + 1, { align: 'right', w: dx(57) - 3, size: 11 }));
      const sb = new Graphics();
      sunken(sb, dx(7), dy(146), dx(67), dy(33));
      b.addChild(sb, label(d.status, dx(7) + 4, dy(146) + 4));
      // 탭(1029: 82,3,99,182) 두 줄.
      drawTabs(b, tab, (t) => {
        tab = t;
        rememberGeneralInfoTab(t);
        playDialogSound(0);
        draw();
      });
      const page = new Container();
      page.position.set(dx(84), dy(28));
      b.addChild(page);
      drawPage(host, page, d, tab, tacticSort, (s) => (tacticSort = s));
      const nav = (step: number): void => {
        if (idx + step < 0 || idx + step >= order.length) return;
        idx += step;
        tacticSort = null;
        draw();
      };
      const prev = button(b, dx(4), dy(189), dx(50), dy(13), '앞의 장수로', () => nav(-1));
      const next = button(b, dx(54), dy(189), dx(50), dy(13), '다음 장수로', () => nav(1));
      // 돌지 않는다 — 양 끝에서 그쪽 단추가 꺼진다(`0x47a8aa`·`0x47b51a`·`0x47b55d`).
      prev.setEnabled(idx > 0);
      next.setEnabled(idx < order.length - 1);
      button(b, dx(130), dy(189), dx(50), dy(13), '닫음', close);
    };
    draw();
  });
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
      hc.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (t !== active) onPick(t);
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
    // 178 능력: 막대 5 + 이동력. 막대 최대 400(사기 300) — 마을 출진 창과 같은 비율 [추정].
    const rows: [string, number, number][] = [
      ['공격력', d.stats.atk, 400],
      ['정신력', d.stats.spi, 400],
      ['방어력', d.stats.def, 400],
      ['순발력', d.stats.agi, 400],
      ['사기', d.stats.mor, 300],
    ];
    rows.forEach(([n, v, max], k) => {
      groupBox(p, dx(2), dy(5 + 25 * k), dx(91), dy(23), n);
      bar(p, dx(5), dy(15 + 25 * k), dx(60), dy(9), v / max, 0x1048d8);
      p.addChild(label(String(v), dx(65), dy(15 + 25 * k), { align: 'right', w: dx(24) }));
    });
    groupBox(p, dx(2), dy(130), dx(91), dy(22), '이동력');
    p.addChild(label(String(d.stats.move), dx(31), dy(140), { align: 'right', w: dx(53) }));
    return;
  }
  if (tab === 3) {
    // 179 장비: 무기(4,4)·방어구(4,54)·보조(4,105).
    const ys = [4, 54, 105];
    d.equip.forEach((e, k) => {
      const y = ys[k]!;
      p.addChild(label(`${e.title}: ${e.name}`, dx(4), dy(y)));
      const ig = new Graphics();
      sunken(ig, dx(5), dy(y + 11), 34, 34, C.face);
      p.addChild(ig);
      if (e.itemId !== null) {
        const sp = new Sprite();
        sp.position.set(dx(5) + 1, dy(y + 11) + 1);
        p.addChild(sp);
        void host.itemIcon(e.itemId, 32).then((t) => {
          if (t && !sp.destroyed) sp.texture = t;
        });
        const id = e.itemId;
        ig.eventMode = 'static';
        ig.cursor = 'pointer';
        ig.hitArea = new Rectangle(dx(5), dy(y + 11), 34, 34);
        const info = (ev: FederatedPointerEvent): void => {
          ev.stopPropagation();
          void host.itemInfo?.(id, e.level, e.exp);
        };
        ig.on('pointertap', info);
        if (k < 2) {
          p.addChild(label('Lv', dx(31), dy(y + 12)), label(String(e.level), dx(46), dy(y + 12)));
          p.addChild(label('Exp', dx(31), dy(y + 22)));
          bar(p, dx(46), dy(y + 21), dx(45), dy(9), e.exp >= 0xff ? 1 : e.exp / 100, 0xf070d0);
          p.addChild(label(e.exp >= 0xff ? 'MAX' : `${e.exp}/100`, dx(46), dy(y + 21) + 1, { align: 'right', w: dx(45) - 3, size: 11 }));
        }
        e.effects.forEach((t, i) => p.addChild(label(t, dx(4), dy(y + (k < 2 ? 35 : 36)) + i * 13)));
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
