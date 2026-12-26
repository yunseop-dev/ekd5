// 메뉴로 여는 창(D20): 환경설정(KANKYOU 189×219)·소유 아이템 일람(325 288×209)·보물 도감(333 + 칸 334 109×40)·
// 장수 일람(186 397×177)·버전 정보(348). 배치는 RT_DIALOG 좌표(DLU × 1.5) 그대로, 바탕은 대리석 무늬(winKit).
// 영상 [확인]: 2385s 환경설정(체크 5개·라디오 2묶음·「대화 상자의 상태 타이프 1」·OK/취소), 705s 소유 아이템 일람(탭 「무기 일람」
// 「도구 일람」, 열 「이름/소유자/속성/효과/Lv/Exp/특수효과」, 「의천검 조조 검 +16 1 0 있음」), 725s 보물 도감(3열 칸 「No. 3: 의천검 /
// 공격 방어 보조」, 못 찾은 칸 「No. 1: 미발견」 연한 글씨, 아래 「지금까지 발견한 보물: 1 / 50」·닫음).
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import type { Item } from '../../data/master.js';
import { isUniqueType, itemPowerAtLevel } from '../../battle/items.js';
import { bagCopies, effectiveEquip, personClassId } from '../../town/inventory.js';
import { itemKind } from '../../town/items.js';
import { CLASS_NAMES, rosterIds } from '../../town/personSheet.js';
import { itemAttrName, itemEfficacyName, itemSubEffectText } from '../../town/shop.js';
import type { GameState } from '../../vm/state.js';
import { C, button, combo, dx, dy, groupBox, label, listView, makeWindow, sunken, tabs, type ListRow } from '../town/winKit.js';
import { DEFAULT_SETTINGS, type GameSettings, getSettings, saveSettings } from './gameSettings.js';

export interface WindowHost {
  stage: Container;
  state: GameState;
  itemIcon(itemId: number, size: 16 | 32): Promise<Texture | null>;
}

// ---- 작은 위젯 ----

function checkBox(parent: Container, x: number, y: number, text: string, value: boolean, onChange: (v: boolean) => void): void {
  const c = new Container();
  c.position.set(x, y);
  const g = new Graphics();
  let v = value;
  const draw = (): void => {
    g.clear();
    sunken(g, 0, 2, 13, 13, C.window);
    if (v) g.moveTo(3, 8).lineTo(5, 11).lineTo(10, 4).stroke({ color: C.dark, width: 2 });
  };
  draw();
  c.addChild(g, label(text, 18, 1));
  c.eventMode = 'static';
  c.cursor = 'pointer';
  c.hitArea = new Rectangle(0, 0, 18 + text.length * 12, 16);
  c.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    v = !v;
    draw();
    onChange(v);
  });
  parent.addChild(c);
}

function radioGroup(parent: Container, items: { x: number; y: number; text: string }[], value: number, onChange: (i: number) => void): void {
  let cur = value;
  const gs: Graphics[] = [];
  const draw = (): void =>
    gs.forEach((g, i) => {
      g.clear().circle(6, 8, 6).fill(C.window).stroke({ color: C.shadow, width: 1 });
      if (i === cur) g.circle(6, 8, 2.5).fill(C.dark);
    });
  items.forEach((it, i) => {
    const c = new Container();
    c.position.set(it.x, it.y);
    const g = new Graphics();
    gs.push(g);
    c.addChild(g, label(it.text, 16, 1));
    c.eventMode = 'static';
    c.cursor = 'pointer';
    c.hitArea = new Rectangle(0, 0, 60, 16);
    c.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      cur = i;
      draw();
      onChange(i);
    });
    parent.addChild(c);
  });
  draw();
}

// ---- 환경설정 ----

/**
 * 환경설정 창 왼쪽 위(클라이언트 px, B05). KANKYOU 대화상자 템플릿은 x,y = 0,0 + DS_CENTER(style 0x80c808c0) — 게임 창이 아니라
 * 모니터 작업 영역 가운데에 뜬다. 원작 영상(1280×720, 게임 창은 왼쪽 940 px)에서 창 틀이 (435,159)~(865,686)이고
 * 클라이언트 x = (영상 x − 10) / 1.487, y = (영상 y − 60) / 1.487 → (286, 67) [근사: 영상 1615 s 실측].
 * 모달 대화상자라 바탕(툴바 포함)을 어둡게 하지 않는다 — 원작은 창이 떠 있어도 툴바 색이 그대로다.
 */
export const SETTINGS_WINDOW_POS = { x: 286, y: 67 } as const;

/** 환경설정(KANKYOU). OK 면 저장한 값, 취소면 null. */
export function openSettingsWindow(host: WindowHost): Promise<GameSettings | null> {
  return new Promise((resolve) => {
    const s: GameSettings = { ...DEFAULT_SETTINGS, ...getSettings() };
    const win = makeWindow(host.stage, '환경설정', 189, 219, 640, 480, { ...SETTINGS_WINDOW_POS, veilAlpha: 0 });
    const b = win.body;
    b.addChild(label('항목을 누르고 설정해 주십시오.', dx(9), dy(3)));
    b.addChild(label('설정을 종료한 후「OK」를 선택해 주십시오.', dx(9), dy(16)));
    checkBox(b, dx(9), dy(34), '게임 중의 BGM을 듣는다', s.bgm, (v) => (s.bgm = v));
    checkBox(b, dx(9), dy(49), '게임 중의 효과음을 듣는다', s.se, (v) => (s.se = v));
    checkBox(b, dx(9), dy(64), '전투시에 윈도우를 자동적으로 최대화', s.autoMaximize, (v) => (s.autoMaximize = v));
    checkBox(b, dx(9), dy(79), '전투시에 축소 전장도를 자동적으로 표시', s.autoMinimap, (v) => (s.autoMinimap = v));
    checkBox(b, dx(9), dy(94), '클릭할 때가지 대화창을 닫지 않는다', s.keepDialog, (v) => (s.keepDialog = v));
    groupBox(b, dx(9), dy(113), dx(170), dy(22), '메시지 대기시간');
    radioGroup(b, [{ x: dx(29), y: dy(122), text: '길다' }, { x: dx(82), y: dy(122), text: '보통' }, { x: dx(135), y: dy(122), text: '짧다' }], s.messageWait, (i) => (s.messageWait = i as 0 | 1 | 2));
    groupBox(b, dx(9), dy(142), dx(170), dy(22), '장수 이동 속도');
    radioGroup(b, [{ x: dx(29), y: dy(151), text: '빠름' }, { x: dx(82), y: dy(151), text: '보통' }, { x: dx(135), y: dy(151), text: '느림' }], s.moveSpeed, (i) => (s.moveSpeed = i as 0 | 1 | 2));
    b.addChild(label('대화 상자의 상태', dx(9), dy(176)));
    combo(b, b, dx(98), dy(174), dx(69), ['타이프 1', '타이프 2'], s.dialogType, (i) => (s.dialogType = i as 0 | 1));
    const done = (ok: boolean): void => {
      win.destroy();
      if (ok) saveSettings(s);
      resolve(ok ? s : null);
    };
    button(b, dx(35), dy(196), dx(50), dy(14), 'OK', () => done(true));
    button(b, dx(104), dy(196), dx(50), dy(14), '취소', () => done(false));
  });
}

// ---- 소유 아이템 일람 ----

export interface OwnedWeaponRow {
  itemId: number;
  name: string;
  owner: string;
  attr: string;
  effect: string;
  level: number;
  exp: number;
  special: string;
}

/** 무기 일람 줄: 파티 장수가 장비한 무기·방어구·보조 + 창고 장비(소유자 빈칸). 영상 705s 순서(장수 → 무기·방어구) [근사]. */
export function ownedWeaponRows(state: GameState): OwnedWeaponRow[] {
  const out: OwnedWeaponRow[] = [];
  const push = (id: number, owner: string, level: number, exp: number): void => {
    const item = state.items[id];
    if (!item) return;
    const kind = itemKind(item);
    const eqLike = kind === 'weapon' || kind === 'armor';
    out.push({
      itemId: id,
      name: item.name,
      owner,
      attr: itemAttrName(item),
      effect: eqLike ? `+${itemPowerAtLevel(item, level)}` : itemSubEffectText(item),
      level: eqLike ? level : 0,
      exp: eqLike ? exp : 0,
      special: eqLike ? (isUniqueType(item.type) && item.specialEffectCode !== 255 ? '있음' : '없음') : '--',
    });
  };
  for (const pid of rosterIds(state)) {
    const e = effectiveEquip(state, pid);
    const name = state.personName(pid);
    if (e.weaponId >= 0) push(e.weaponId, name, e.weaponLevel, e.weaponExp ?? 0);
    if (e.armorId >= 0) push(e.armorId, name, e.armorLevel, e.armorExp ?? 0);
    if (e.accessoryId >= 0) push(e.accessoryId, name, 1, 0);
  }
  for (const [id] of state.itemBag) {
    const item = state.items[id];
    if (!item) continue;
    const k = itemKind(item);
    if (k !== 'weapon' && k !== 'armor' && k !== 'aux') continue;
    for (const c of bagCopies(state, id)) push(id, '', c.level, c.exp);
  }
  return out;
}

/** 도구 일람 줄(소모품: 이름·효과·개수). */
export function ownedToolRows(state: GameState): { itemId: number; name: string; effect: string; count: number }[] {
  const out: { itemId: number; name: string; effect: string; count: number }[] = [];
  for (const [id, n] of state.itemBag) {
    const item = state.items[id];
    if (!item || n <= 0) continue;
    const k = itemKind(item);
    if (k === 'weapon' || k === 'armor' || k === 'aux') continue;
    out.push({ itemId: id, name: item.name, effect: `${itemEfficacyName(item)} ${itemSubEffectText(item)}`.trim(), count: n });
  }
  return out;
}

export function openItemListWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const win = makeWindow(host.stage, '소유 아이템 일람', 288, 209);
    const b = win.body;
    const page = new Container();
    tabs(b, dx(1), dy(1), dx(286), dy(190), ['무기 일람', '도구 일람'], (i) => draw(i));
    b.addChild(page);
    const draw = (i: number): void => {
      for (const c of page.removeChildren()) c.destroy({ children: true });
      if (i === 0) {
        const list = listView<OwnedWeaponRow>(page, dx(2), dy(15), dx(283), dy(173), [
          { title: '이름', width: 128 },
          { title: '소유자', width: 60, align: 'center' },
          { title: '속성', width: 44, align: 'center' },
          { title: '효과', width: 44, align: 'right' },
          { title: 'Lv', width: 30, align: 'right' },
          { title: 'Exp', width: 34, align: 'right' },
          { title: '특수효과', width: 66, align: 'center' },
        ]);
        const rows: ListRow<OwnedWeaponRow>[] = ownedWeaponRows(host.state).map((r) => ({
          cells: [r.name, r.owner, r.attr, r.effect, r.level ? String(r.level) : '--', r.level ? String(r.exp) : '--', r.special],
          icon: host.itemIcon(r.itemId, 16),
          data: r,
        }));
        list.setRows(rows);
      } else {
        const list = listView<{ itemId: number }>(page, dx(2), dy(15), dx(213), dy(173), [
          { title: '이름', width: 128 },
          { title: '효과', width: 120 },
          { title: '개수', width: 60, align: 'right' },
        ]);
        list.setRows(ownedToolRows(host.state).map((r) => ({ cells: [r.name, r.effect, String(r.count)], icon: host.itemIcon(r.itemId, 16), data: { itemId: r.itemId } })));
      }
    };
    draw(0);
    button(b, dx(235), dy(194), dx(50), dy(14), '닫음', () => {
      win.destroy();
      resolve();
    });
  });
}

// ---- 보물 도감 ----

/** 보물 = 고유 아이템(uniqueFlag 1) 50개, 아이템 번호 순 [확인: DATA.E5 고유 아이템이 정확히 50개, 의천검 = 3번째 = 영상 「No. 3」]. */
export function treasureList(items: readonly Item[]): number[] {
  const out: number[] = [];
  items.forEach((it, i) => {
    if (it.uniqueFlag === 1) out.push(i);
  });
  return out;
}

/** 찾은 보물 = 지금 파티가 가진 것(장비 + 창고) [추정: 원작은 「한 번이라도 얻음」 표시를 따로 둘 수 있다 — 미확인]. */
export function foundTreasures(state: GameState): Set<number> {
  const s = new Set<number>();
  for (const pid of rosterIds(state)) {
    const e = effectiveEquip(state, pid);
    for (const id of [e.weaponId, e.armorId, e.accessoryId]) if (id >= 0) s.add(id);
  }
  for (const [id, n] of state.itemBag) if (n > 0) s.add(id);
  return s;
}

export function treasureCellText(no: number, item: Item | undefined, found: boolean): { title: string; sub: string } {
  const n = no < 10 ? ` ${no}` : String(no);
  if (!found || !item) return { title: `No.${n}: 미발견`, sub: '' };
  return { title: `No.${n}: ${item.name}`, sub: itemEfficacyName(item) };
}

export function openTreasureWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const ids = treasureList(host.state.items);
    const found = foundTreasures(host.state);
    const CW = dx(109) + 4;
    const CH = dy(40) + 4;
    const VIS = 6;
    const win = makeWindow(host.stage, '보물도감', (CW * 3 + 22) / 1.5, (CH * VIS + 34) / 1.5);
    const b = win.body;
    const grid = new Container();
    grid.position.set(2, 2);
    const mask = new Graphics().rect(2, 2, CW * 3, CH * VIS).fill(0xffffff);
    grid.mask = mask;
    b.addChild(grid, mask);
    let top = 0;
    const rows = Math.ceil(ids.length / 3);
    const draw = (): void => {
      for (const c of grid.removeChildren()) c.destroy({ children: true });
      for (let r = top; r < Math.min(rows, top + VIS); r++)
        for (let k = 0; k < 3; k++) {
          const i = r * 3 + k;
          const id = ids[i];
          if (id === undefined) continue;
          const cell = new Container();
          cell.position.set(k * CW, (r - top) * CH);
          const g = new Graphics();
          g.rect(0, 0, CW - 2, CH - 2).stroke({ color: C.shadow, width: 1, alignment: 0 });
          g.rect(1, 1, CW - 2, CH - 2).stroke({ color: C.light, width: 1, alignment: 0 });
          sunken(g, dx(7), dy(8), 32, 32);
          cell.addChild(g);
          const isFound = found.has(id);
          const t = treasureCellText(i + 1, host.state.items[id], isFound);
          cell.addChild(label(t.title, dx(32), dy(7), { color: isFound ? C.text : 0x9a9a9a }));
          if (t.sub) cell.addChild(label(t.sub, dx(32), dy(25)));
          if (isFound) {
            const sp = new Sprite();
            sp.position.set(dx(7), dy(8));
            cell.addChild(sp);
            void host.itemIcon(id, 32).then((tex) => {
              if (tex && !sp.destroyed) sp.texture = tex;
            });
          }
          grid.addChild(cell);
        }
    };
    draw();
    // 세로 스크롤(▲·▼·바퀴).
    const sx = CW * 3 + 4;
    const sg = new Graphics();
    sg.rect(sx, 2, 16, CH * VIS).fill(0xe0e0e0);
    b.addChild(sg);
    const scroll = (d: number): void => {
      top = Math.max(0, Math.min(rows - VIS, top + d));
      draw();
    };
    button(b, sx, 2, 16, 16, '▲', () => scroll(-1));
    button(b, sx, 2 + CH * VIS - 16, 16, 16, '▼', () => scroll(1));
    b.eventMode = 'static';
    b.on('wheel', (e: FederatedWheelEvent) => scroll(e.deltaY > 0 ? 1 : -1));
    b.addChild(label(`지금까지 발견한 보물: ${ids.filter((id) => found.has(id)).length} / ${ids.length}`, 8, CH * VIS + 12));
    button(b, win.w - dx(50) - 8, CH * VIS + 8, dx(50), dy(14), '닫음', () => {
      win.destroy();
      resolve();
    });
  });
}

// ---- 장수 일람 ----

export function openGeneralListWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const s = host.state;
    const win = makeWindow(host.stage, '장수 일람', 397, 177);
    const list = listView<number>(win.body, dx(4), dy(2), dx(389), dy(153), [
      { title: '이름', width: 90 },
      { title: '병과', width: 80 },
      { title: 'Lv', width: 36, align: 'right' },
      { title: 'Exp', width: 40, align: 'right' },
      { title: '무기', width: 120 },
      { title: '방어구', width: 110 },
    ]);
    list.setRows(
      rosterIds(s).map((pid) => {
        const e = effectiveEquip(s, pid);
        return {
          cells: [
            s.personName(pid),
            CLASS_NAMES[personClassId(s, pid)] ?? '',
            String(s.personLevel(pid)),
            String(s.personProgress.get(pid)?.exp ?? 0),
            e.weaponId >= 0 ? (s.items[e.weaponId]?.name ?? '') : '--',
            e.armorId >= 0 ? (s.items[e.armorId]?.name ?? '') : '--',
          ],
          data: pid,
        };
      }),
    );
    button(win.body, dx(343), dy(159), dx(50), dy(13), '닫음', () => {
      win.destroy();
      resolve();
    });
  });
}

// ---- 버전 정보 ----

export function openVersionWindow(host: WindowHost): Promise<void> {
  return new Promise((resolve) => {
    const win = makeWindow(host.stage, '버전 정보', 134, 70);
    win.body.addChild(label('三國志曹操傳 (웹 재구현)', dx(8), dy(10)));
    win.body.addChild(label('ekd5-web', dx(8), dy(26)));
    button(win.body, dx(42), dy(48), dx(50), dy(14), 'OK', () => {
      win.destroy();
      resolve();
    });
  });
}
