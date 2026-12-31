// 출진 「장수 선택」 대화상자(RT_DIALOG 236, 410×303 DLU) [확인: EKD5.EXE 리소스·`0x46087d` 프로시저].
// 왼쪽: 후보 격자(400×296, 7열 × 56×72 칸: 유닛 그림 48×48 + "Lv. %2d" + 이름) → "출진장수 - n/m" → 선택 패널(400×128,
//       8열 × 50×64 칸). 오른쪽: 「장수 정보」(얼굴·이름·병과·Lv·자질 5종·능력치 막대). 아래: 결정/취소.
// 칸에 마우스를 올리면 오른쪽 장수 정보가 그 장수로 바뀌고, 누르면 선택/해제(강제는 고정, 최대 수 상한).
// 영상 2431s(D37)·40s·1671s [확인]: 격자·선택 패널 바탕은 파란 돌 무늬, 「Lv.」·이름은 흰 글씨. 격자 오른쪽 아래에 「부대속성순」「〈레벨〉순」 정렬 단추,
// 유닛 그림(sortieSprite.ts, `0x45ee6d`): 강제 출진 장수는 두 칸 모두 어둡고, 격자에서 고른 장수는 바탕에 녹아든다(영상 KJBCZ2WSJfk 220s).
// 「Lv.」 글자 테두리: 강제 0x28 빨강 / 고름 0x1f / 안 고름 0x3a 파랑, 이름 테두리는 마우스를 올린(강제 아닌) 장수만 빨강(`0x45eae9`).
// 출진장수 칸은 하늘색 돌 타일이고 ▽ 는 최소 인원까지의 칸에만 있다. 「결정」은 최소 인원 전에는 회색(B10·D-T2).
import { Container, Graphics, Rectangle, Sprite, Texture, type Text, type FederatedPointerEvent } from 'pixi.js';
import { personSheet } from '../../town/personSheet.js';
import {
  SORTIE_CELL_HIT,
  SORTIE_SORT_BACK,
  SORTIE_SLOT_HIT,
  SORTIE_SORT_BAND,
  SORTIE_SORT_LABELS,
  SORTIE_SORT_RECTS,
  type SortieRoster,
  type SortieSortState,
  initialSortieOrder,
  initialSortieSelection,
  initialSortieSortState,
  pressSortieSortButton,
  sortSortieOrder,
  sortieCanDecide,
  sortieCellAt,
  sortieCellPos,
  sortieCountText,
  sortieSlotAt,
  sortieSlotCount,
  sortieSlotKind,
  sortieSlotPos,
  sortieSortKey,
  sortieTextColor,
  toggleSortie,
} from '../../town/sortieModel.js';
import type { TownScreenHost } from './host.js';
import { sortieInfoPanel } from './personPanel.js';
import { showSortieSprite, type SortieSprites, sortieSprites } from './sortieSprite.js';
import { type Button, button, dx, dy, label, makeWindow, playClosingSound, playDialogSound, sunken } from './winKit.js';

const GRID_W = 400; // 0x48f8b0
const GRID_H = 296; // 0x48f8b4
const LOWER_W = 400; // 0x48f8c0
const LOWER_H = 128; // 0x48f8c4
const COUNT_H = 14; // 1388 정적 컨트롤 높이(9 DLU)
const hitRect = (r: { x: number; y: number; w: number; h: number }): Rectangle => new Rectangle(r.x, r.y, r.w, r.h);

/** 정렬 모드는 원작처럼 전역(0x498c30/0x498c3c)이라 대화상자를 닫아도 남는다(세이브에는 없다). */
let sortState: SortieSortState = initialSortieSortState();

/** 결정이면 고른 명단(강제 포함), 취소면 null. */
export function openSortieScreen(host: TownScreenHost, roster: SortieRoster): Promise<number[] | null> {
  return new Promise((resolve) => {
    // 처음 초점 = 취소(236 의 첫 탭 정지 단추이자 기본 단추), IDCANCEL 도 취소(`0x4609d1`).
    const win = makeWindow(host.stage, '장수 선택', 410, 303, 640, 480, { onClose: () => done(null), enter: () => done(null), escape: () => done(null) });
    let selected = initialSortieSelection(roster);
    /** 커서 밑 장수(`[+0x8]`). 격자·아래 패널의 빈 곳이면 null 이고, 두 판 밖으로 나가면 그대로다. */
    let hovered: number | null = roster.candidates[0] ?? null;
    /** 오른쪽 정보에 보이는 장수. 빈 곳으로 옮겨도 남는다. */
    let shown: number | null = hovered;
    // 격자 순서: 열 때 레벨→부대속성 순으로 정렬(B11), 단추를 누르면 지금 순서를 그 모드로 다시 정렬(강제 인원 포함) [확인].
    let gridOrder = initialSortieOrder(host.state, roster, sortState);
    const order = (): number[] => gridOrder;
    const background = (art: number, w: number, h: number): Container => {
      const tex = host.sortieArt?.(art) ?? null;
      return tex ? new Sprite(tex) : new Graphics().rect(0, 0, w, h).fill(0x102a8a);
    };

    // 왼쪽 세로 배치(`0x460adc`~`0x460d4b`): 남는 높이를 위아래로 나눠 격자 → 글자 → 선택 패널 순서 [확인].
    const leftL = dx(4);
    const leftR = dx(4 + 270);
    const spare = win.h - (GRID_H + LOWER_H + 4) - COUNT_H;
    const gx = Math.round((leftL + leftR - GRID_W - 2) / 2);
    const gy = Math.max(0, Math.round(spare / 2));
    const grid = new Container();
    grid.label = 'sortie-grid';
    grid.position.set(gx + 1, gy + 1);
    const gridFrame = new Graphics();
    sunken(gridFrame, gx, gy, GRID_W + 2, GRID_H + 2);
    const countY = gy + GRID_H + 2;
    const countText = label('', gx, countY + 1);
    const lowerY = countY + COUNT_H + 2;
    const lower = new Container();
    lower.label = 'sortie-lower';
    lower.position.set(gx + 1, lowerY + 1);
    const lowerFrame = new Graphics();
    sunken(lowerFrame, gx, lowerY, LOWER_W + 2, LOWER_H + 2);
    win.body.addChild(gridFrame, grid, countText, lowerFrame, lower);

    const info = new Container();
    win.body.addChild(info);

    /** 글자 테두리색(`0x41108b`). */
    const outlineOf = (kind: 'forced' | 'selected' | 'normal'): number => {
      const idx = kind === 'forced' ? 0x28 : kind === 'selected' ? 0x1f : 0x3a;
      return host.paletteColor(idx) ?? (kind === 'forced' ? 0xff0000 : kind === 'selected' ? 0x000000 : 0x0000ff);
    };

    const unitTex = new Map<number, Promise<SortieSprites | null>>();
    const tex = (id: number) => {
      let p = unitTex.get(id);
      if (!p) {
        p = host.unitTexture(id).then((t) => t && sortieSprites(t, roster.candidates.indexOf(id) < roster.forcedCount, host.unitPalette()));
        unitTex.set(id, p);
      }
      return p;
    };

    const drawInfo = (): void => {
      for (const c of info.removeChildren()) c.destroy({ children: true });
      sortieInfoPanel(host, info, shown !== null ? personSheet(host.state, shown) : null);
    };

    const redrawName = new Map<number, () => void>();
    /** 마우스를 올린 장수를 바꾼다: 오른쪽 정보 + 이름 테두리. 빈 곳(null)이면 테두리만 지우고 정보는 남긴다(`0x45eae9`). */
    const hover = (id: number | null): void => {
      if (hovered === id) return;
      const old = hovered;
      hovered = id;
      if (old !== null) redrawName.get(old)?.();
      if (id === null) return;
      redrawName.get(id)?.();
      if (shown === id) return;
      shown = id;
      drawInfo();
    };
    const cellUnder = (e: FederatedPointerEvent): number | null => {
      const p = grid.toLocal(e.global);
      return order()[sortieCellAt(p.x, p.y)] ?? null;
    };
    const slotUnder = (e: FederatedPointerEvent): number | null => {
      const p = lower.toLocal(e.global);
      return selected[sortieSlotAt(p.x, p.y)] ?? null;
    };

    /** 장수를 왼쪽 단추로 누른다: 격자와 출진장수 칸이 같은 길이다(`0x461376`·`0x4614ff` → `0x45f85d`). 빼면 SE01, 넣으면 SE15, 강제·정원 초과는 조용하다. */
    const pick = (id: number, e: FederatedPointerEvent): void => {
      e.stopPropagation();
      if (e.button === 2) {
        // 오른쪽 단추 = 장수 정보(`0x461201`·`0x461427` 의 0x205 → `0x45f7af` → `0x47b99b`). 고른 장수는 그대로고, 앞/다음 장수는 후보 차례다(`0x45e491`).
        void host.personInfo?.(id, roster.candidates);
        return;
      }
      const next = toggleSortie(roster, selected, id);
      if (next.length !== selected.length) playDialogSound(next.length < selected.length ? 1 : 15, 1);
      selected = next;
      // 누른 뒤 커서 밑을 다시 판정한다(`0x45f9b5`~`0x45fa4a`): 출진장수 칸에서 빼면 당겨진 다음 장수가 바로 올림 상태가 된다.
      const p = grid.toLocal(e.global);
      hovered = p.x >= 0 && p.x < GRID_W && p.y >= 0 && p.y < GRID_H ? cellUnder(e) : slotUnder(e);
      if (hovered !== null) shown = hovered;
      drawAll();
    };

    const drawGrid = (): void => {
      redrawName.clear();
      for (const c of grid.removeChildren()) c.destroy({ children: true });
      grid.addChild(background(3, GRID_W, GRID_H));
      order().forEach((id) => {
        const forced = roster.candidates.indexOf(id) < roster.forcedCount; // 강제 판정은 원래 순번으로
        const at = order().indexOf(id);
        const pos = sortieCellPos(at);
        if (pos.y + 64 > GRID_H) return; // 4줄(28명)까지 보인다 — 원작 격자도 고정 크기다 [추정: 28명 초과 처리 미확인]
        const cell = new Container();
        cell.position.set(pos.x, pos.y);
        cell.label = `sortie-cell-${id}`;
        const isSel = selected.includes(id);
        const sp = new Sprite();
        sp.position.set(4, -8);
        cell.addChild(sp);
        void tex(id).then((t) => {
          if (t && !sp.destroyed) showSortieSprite(sp, t, isSel);
        });
        const kind = sortieTextColor(roster, selected, id);
        cell.addChild(label(`Lv. ${String(host.state.personLevel(id)).padStart(2, ' ')}`, 0, 32, { color: 0xffffff, align: 'center', w: 56, size: 13, outline: outlineOf(kind) }));
        const nameLabel = (): Text => label(host.state.personName(id), 0, 48, { color: 0xffffff, align: 'center', w: 56, ...(id === hovered && !forced ? { outline: outlineOf('forced') } : {}) });
        let name = cell.addChild(nameLabel());
        redrawName.set(id, () => {
          name.destroy();
          name = cell.addChild(nameLabel());
        });
        cell.eventMode = 'static';
        cell.cursor = forced ? 'default' : 'pointer';
        cell.hitArea = hitRect(SORTIE_CELL_HIT);
        grid.addChild(cell);
      });
    };

    const drawLower = (): void => {
      for (const c of lower.removeChildren()) c.destroy({ children: true });
      lower.addChild(background(4, LOWER_W, LOWER_H));
      for (let i = 0; i < Math.min(16, Math.max(sortieSlotCount(roster), selected.length)); i++) {
        // 칸 그림 자리는 (열·50, 줄·64 + 13)(`0x460f37`~`0x460f65`), 유닛 그림은 (열·50 + 1, 줄·64 + 1)(`0x45f3f4`·`0x45f415`).
        const pos = sortieSlotPos(i);
        const slot = new Container();
        slot.position.set(pos.x, pos.y);
        const kind = sortieSlotKind(roster, i);
        const tileTex = host.sortieArt?.(kind === 'forced' ? 2 : kind === 'required' ? 1 : 0) ?? null;
        const tile = tileTex ? new Sprite(tileTex) : new Graphics().rect(0, 14, 50, 30).fill(0x9ad0e8);
        tile.position.set(-1, 12);
        slot.addChild(tile);
        const id = selected[i];
        if (id !== undefined) {
          const sp = new Sprite();
          slot.addChild(sp);
          void tex(id).then((t) => {
            if (t && !sp.destroyed) sp.texture = t.plain;
          });
          slot.eventMode = 'static';
          slot.hitArea = hitRect(SORTIE_SLOT_HIT);
        }
        lower.addChild(slot);
      }
    };

    /** 정렬 단추를 누르고 있는가(SetCapture)와 지금 눌린 모양인 단추(`[+0x104]`). 누르는 동안 칸은 올림을 받지 않는다(`0x4612b0`). */
    let sortHeld = false;
    let sortHot: 0 | 1 | null = null;
    /** 누름이 두 판 안에서 시작했는가(제목 막대·단추를 누른 채 끌고 온 뗌은 그쪽이 잡고 있다). */
    let armed = false;
    // 올림과 뗌은 판 전체가 받는다(`0x4612a7`·`0x461479`): 칸은 뗄 때 커서 밑의 장수를 고른다.
    for (const [panel, w, h, under] of [[grid, GRID_W, GRID_H, cellUnder], [lower, LOWER_W, LOWER_H, slotUnder]] as const) {
      panel.eventMode = 'static';
      panel.hitArea = new Rectangle(0, 0, w, h);
      panel.on('pointermove', (e: FederatedPointerEvent) => {
        if (!sortHeld) hover(under(e));
      });
      panel.on('pointerdown', () => {
        armed = true;
      });
      panel.on('pointerup', (e: FederatedPointerEvent) => {
        const id = armed ? under(e) : null;
        armed = false;
        if (id !== null) pick(id, e);
      });
      panel.on('pointerupoutside', () => {
        armed = false;
      });
    }

    const sortBtns = new Container();
    sortBtns.label = 'sort-buttons';
    sortBtns.position.set(gx + 1, gy + 1);
    sortBtns.eventMode = 'static';
    win.body.addChild(sortBtns);
    const art = host.sortieArt?.(3) ?? null;
    const sortBack = art ? new Texture({ source: art.source, frame: new Rectangle(SORTIE_SORT_BACK.x, SORTIE_SORT_BACK.y, SORTIE_SORT_BACK.w, SORTIE_SORT_BACK.h) }) : null;
    const drawSortButtons = (): void => {
      for (const c of sortBtns.removeChildren()) c.destroy({ children: true });
      if (sortBack) {
        const back = new Sprite(sortBack);
        back.position.set(SORTIE_SORT_BACK.x, SORTIE_SORT_BACK.y);
        sortBtns.addChild(back);
      }
      for (const key of [0, 1] as const) {
        const r = SORTIE_SORT_RECTS[key];
        const mode = key === 0 ? 1 : sortState.levelMode;
        const { dx: ox, dy: oy, w, h } = SORTIE_SORT_BAND;
        if (!sortBack) sortBtns.addChild(new Graphics().rect(r.x + ox, r.y + oy, w, h).fill(0x3070a0));
        const text = (x: number, y: number, idx: number, fallback: number): void => {
          sortBtns.addChild(label(SORTIE_SORT_LABELS[mode] ?? '', r.x + 4 + x, r.y + y, { color: host.paletteColor(idx) ?? fallback, size: 16 }));
        };
        // 글자는 고른 정렬 0x12(흰색)·아닌 것 0x18(회색)이고 (+2,+4) 에 0x1F 그림자가 있다. 누르는 동안은 그림자 없이 글자가 그 자리로 내려간다(`0x460158`).
        const [idx, fallback] = sortState.current === mode ? [0x12, 0xffffff] : [0x18, 0x909090];
        if (sortHot === key) text(ox, oy, idx, fallback);
        else {
          text(ox, oy, 0x1f, 0x000000);
          text(0, 0, idx, fallback);
        }
      }
    };
    const sortUnder = (e: FederatedPointerEvent): 0 | 1 | null => {
      const p = sortBtns.toLocal(e.global);
      const i = SORTIE_SORT_RECTS.findIndex((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
      return i < 0 ? null : (i as 0 | 1);
    };
    const setSortHot = (key: 0 | 1 | null): void => {
      if (sortHot === key) return;
      sortHot = key;
      drawSortButtons();
    };
    sortBtns.hitArea = { contains: (x: number, y: number) => SORTIE_SORT_RECTS.some((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) };
    sortBtns.cursor = 'pointer';
    sortBtns.on('pointerdown', (e: FederatedPointerEvent) => {
      if (e.button !== 0) {
        armed = true;
        return;
      }
      sortHeld = true;
      playDialogSound(0); // 누르는 순간 SE00(`0x45ffa6` → `0x45ffec`)
      setSortHot(sortUnder(e));
    });
    sortBtns.on('globalpointermove', (e: FederatedPointerEvent) => {
      if (sortHeld) setSortHot(sortUnder(e));
    });
    // 단추를 누르고 있지 않으면 올림은 밑의 칸으로 간다.
    sortBtns.on('pointermove', (e: FederatedPointerEvent) => {
      if (!sortHeld) hover(cellUnder(e));
    });
    const release = (e: FederatedPointerEvent): void => {
      if (e.button !== 0) {
        // 창 처리기 `0x461201` 은 왼쪽 단추(0x201)로만 `0x45ffa6` 을 부른다. 오른쪽 단추는 단추 밑의 격자 칸이 받는다.
        const id = sortHeld ? null : cellUnder(e);
        const ok = armed;
        armed = false;
        if (id !== null && ok) pick(id, e);
        return;
      }
      if (!sortHeld) return;
      sortHeld = false;
      // 처음 누른 단추가 아니라 뗀 자리의 단추를 실행한다. 단추 밖이면 취소(`0x460063`).
      const key = sortUnder(e);
      setSortHot(null);
      if (key === null) return;
      sortState = pressSortieSortButton(sortState, key);
      const mode = sortState.current;
      gridOrder = sortSortieOrder(gridOrder, (pid) => sortieSortKey(host.state, mode, pid));
      drawAll();
    };
    sortBtns.on('pointerup', release);
    sortBtns.on('pointerupoutside', release);

    const drawAll = (): void => {
      countText.text = sortieCountText(selected.length, sortieSlotCount(roster));
      decideBtn?.setEnabled(sortieCanDecide(roster, selected.length));
      drawSortButtons();
      drawGrid();
      drawLower();
      drawInfo();
    };
    let decideBtn: Button | null = null;
    drawAll();

    const done = (r: number[] | null): void => {
      win.destroy();
      sortBack?.destroy();
      resolve(r);
    };
    // 결정(1)·취소(2): (284,287,57,14)·(345,287,57,14) DLU [확인].
    decideBtn = button(win.body, dx(284), dy(287), dx(57), dy(14), '결정', () => {
      if (!sortieCanDecide(roster, selected.length)) return;
      void playClosingSound(win, 5).then(() => done([...selected])); // `0x46098e`~`0x4609a8`
    });
    decideBtn.setEnabled(sortieCanDecide(roster, selected.length));
    const cancelBtn = button(win.body, dx(345), dy(287), dx(57), dy(14), '취소', () => done(null));
    // 「결정」은 탭 정지가 아니라(0x58000000) 화살표로만 옮겨 간다.
    win.setFocus(() => [{ ...decideBtn!.focus('decide', 1), tab: false }, cancelBtn.focus('cancel', 1)]);
  });
}
