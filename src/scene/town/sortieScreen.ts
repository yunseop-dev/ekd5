// 출진 「장수 선택」 대화상자(RT_DIALOG 236, 410×303 DLU) [확인: EKD5.EXE 리소스·`0x46087d` 프로시저].
// 왼쪽: 후보 격자(400×296, 7열 × 56×72 칸: 유닛 그림 48×48 + "Lv. %2d" + 이름) → "출진장수 - n/m" → 선택 패널(400×128,
//       8열 × 50×64 칸). 오른쪽: 「장수 정보」(얼굴·이름·병과·Lv·자질 5종·능력치 막대). 아래: 결정/취소.
// 칸에 마우스를 올리면 오른쪽 장수 정보가 그 장수로 바뀌고, 누르면 선택/해제(강제는 고정, 최대 수 상한).
// 영상 2431s(D37) [확인]: 격자·선택 패널 바탕은 파란 돌 무늬, 고른 장수는 「Lv.」가 빨강이고 그림이 어둡다, 이름은 흰 글씨,
// 격자 오른쪽 아래에 「부대속성순」「〈레벨〉순」 정렬 단추, 출진장수 칸은 하늘색 돌 타일(빈 칸에 ▽).
import { Container, Graphics, Rectangle, Sprite, TilingSprite, type FederatedPointerEvent, type Texture } from 'pixi.js';
import { personClassId } from '../../town/inventory.js';
import { personSheet } from '../../town/personSheet.js';
import {
  type SortieRoster,
  initialSortieSelection,
  sortieCellPos,
  sortieCountText,
  sortieSlotPos,
  sortieTextColor,
  toggleSortie,
} from '../../town/sortieModel.js';
import type { TownScreenHost } from './host.js';
import { sortieInfoPanel } from './personPanel.js';
import { button, dx, dy, label, makeWindow, sunken } from './winKit.js';

const GRID_W = 400; // 0x48f8b0
const GRID_H = 296; // 0x48f8b4
const LOWER_W = 400; // 0x48f8c0
const LOWER_H = 128; // 0x48f8c4
const COUNT_H = 14; // 1388 정적 컨트롤 높이(9 DLU)

/** 결정이면 고른 명단(강제 포함), 취소면 null. */
export function openSortieScreen(host: TownScreenHost, roster: SortieRoster): Promise<number[] | null> {
  return new Promise((resolve) => {
    const win = makeWindow(host.stage, '장수 선택', 410, 303);
    let selected = initialSortieSelection(roster);
    let hovered: number | null = roster.candidates[0] ?? null;
    // 정렬(격자 오른쪽 아래 단추): 강제 인원은 늘 앞에 두고 나머지만 다시 늘어놓는다 [추정: 강제 칸 처리 미확인].
    let sortKey: 'class' | 'level' | null = null;
    const order = (): number[] => {
      const head = roster.candidates.slice(0, roster.forcedCount);
      const tail = roster.candidates.slice(roster.forcedCount);
      if (sortKey === 'class') tail.sort((a, b) => personClassId(host.state, a) - personClassId(host.state, b));
      else if (sortKey === 'level') tail.sort((a, b) => host.state.personLevel(b) - host.state.personLevel(a));
      return [...head, ...tail];
    };
    const blueBg = (w: number, h: number): Container => {
      const tex: Texture | null = host.pattern?.('blue') ?? null;
      if (!tex) return new Graphics().rect(0, 0, w, h).fill(0x102a8a);
      const t = new TilingSprite({ texture: tex, width: w, height: h });
      return t;
    };

    // 왼쪽 세로 배치(`0x460adc`~`0x460d4b`): 남는 높이를 위아래로 나눠 격자 → 글자 → 선택 패널 순서 [확인].
    const leftL = dx(4);
    const leftR = dx(4 + 270);
    const spare = win.h - (GRID_H + LOWER_H + 4) - COUNT_H;
    const gx = Math.round((leftL + leftR - GRID_W - 2) / 2);
    const gy = Math.max(0, Math.round(spare / 2));
    const grid = new Container();
    grid.position.set(gx + 1, gy + 1);
    const gridFrame = new Graphics();
    sunken(gridFrame, gx, gy, GRID_W + 2, GRID_H + 2);
    const countY = gy + GRID_H + 2;
    const countText = label('', gx, countY + 1);
    const lowerY = countY + COUNT_H + 2;
    const lower = new Container();
    lower.position.set(gx + 1, lowerY + 1);
    const lowerFrame = new Graphics();
    sunken(lowerFrame, gx, lowerY, LOWER_W + 2, LOWER_H + 2);
    win.body.addChild(gridFrame, grid, countText, lowerFrame, lower);

    const info = new Container();
    win.body.addChild(info);

    const colorOf = (kind: 'forced' | 'selected' | 'normal'): number => {
      // 팔레트 번호(0x28/0x1f/0x3a)를 PMPALET.E5 0번으로 풀었다 [추정: 이 화면이 그 팔레트를 쓰는지].
      const idx = kind === 'forced' ? 0x28 : kind === 'selected' ? 0x1f : 0x3a;
      return host.paletteColor(idx) ?? (kind === 'forced' ? 0xff0000 : kind === 'selected' ? 0x000000 : 0x0000ff);
    };

    const unitTex = new Map<number, Promise<import('pixi.js').Texture | null>>();
    const tex = (id: number) => {
      let p = unitTex.get(id);
      if (!p) {
        p = host.unitTexture(id);
        unitTex.set(id, p);
      }
      return p;
    };

    const drawInfo = (): void => {
      for (const c of info.removeChildren()) c.destroy({ children: true });
      sortieInfoPanel(host, info, hovered !== null ? personSheet(host.state, hovered) : null);
    };

    const drawGrid = (): void => {
      for (const c of grid.removeChildren()) c.destroy({ children: true });
      grid.addChild(blueBg(GRID_W, GRID_H));
      order().forEach((id) => {
        const i = roster.candidates.indexOf(id); // 강제 판정(cursor)은 원래 순번으로
        const at = order().indexOf(id);
        const pos = sortieCellPos(at);
        if (pos.y + 64 > GRID_H) return; // 4줄(28명)까지 보인다 — 원작 격자도 고정 크기다 [추정: 28명 초과 처리 미확인]
        const cell = new Container();
        cell.position.set(pos.x, pos.y);
        const isSel = selected.includes(id);
        const sp = new Sprite();
        sp.position.set(4, -8);
        if (isSel) sp.tint = 0x505878; // 고른 장수는 그림이 어둡다(영상 2431s 조조·하후돈)
        cell.addChild(sp);
        void tex(id).then((t) => {
          if (t && !sp.destroyed) sp.texture = t;
        });
        const kind = sortieTextColor(roster, selected, id);
        void colorOf;
        const lvColor = kind === 'normal' ? 0xffffff : 0xff2020;
        cell.addChild(label(`Lv. ${String(host.state.personLevel(id)).padStart(2, ' ')}`, 0, 32, { color: lvColor, align: 'center', w: 56, size: 13 }));
        cell.addChild(label(host.state.personName(id), 0, 48, { color: 0xffffff, align: 'center', w: 56 }));
        cell.eventMode = 'static';
        cell.cursor = i < roster.forcedCount ? 'default' : 'pointer';
        cell.hitArea = new Rectangle(0, 0, 56, 64);
        cell.on('pointerover', () => {
          if (hovered !== id) {
            hovered = id;
            drawInfo();
          }
        });
        cell.on('pointertap', (e: FederatedPointerEvent) => {
          e.stopPropagation();
          selected = toggleSortie(roster, selected, id);
          hovered = id;
          drawAll();
        });
        grid.addChild(cell);
      });
    };

    const drawLower = (): void => {
      for (const c of lower.removeChildren()) c.destroy({ children: true });
      lower.addChild(blueBg(LOWER_W, LOWER_H));
      for (let i = 0; i < Math.min(16, Math.max(roster.max, selected.length)); i++) {
        const pos = sortieSlotPos(i);
        const slot = new Container();
        slot.position.set(pos.x, pos.y);
        const tileTex = host.pattern?.('tile') ?? null;
        if (tileTex) {
          const tl = new TilingSprite({ texture: tileTex, width: 48, height: 30 });
          tl.position.set(0, 26);
          tl.tint = 0xa8e0f0;
          slot.addChild(tl);
        }
        const g = new Graphics();
        if (!tileTex) g.rect(0, 26, 48, 30).fill(0x9ad0e8);
        g.rect(0.5, 26.5, 47, 29).stroke({ color: 0x305068, width: 1 });
        const id = selected[i];
        if (id === undefined) g.poly([16, 34, 32, 34, 24, 46]).stroke({ color: 0x406080, width: 1 });
        slot.addChild(g);
        if (id !== undefined) {
          const sp = new Sprite();
          sp.position.set(0, 8);
          slot.addChild(sp);
          void tex(id).then((t) => {
            if (t && !sp.destroyed) sp.texture = t;
          });
          slot.eventMode = 'static';
          slot.hitArea = new Rectangle(0, 8, 48, 48);
          slot.on('pointerover', () => {
            if (hovered !== id) {
              hovered = id;
              drawInfo();
            }
          });
        }
        lower.addChild(slot);
      }
    };

    const sortBtns = new Container();
    win.body.addChild(sortBtns);
    const drawSortButtons = (): void => {
      for (const c of sortBtns.removeChildren()) c.destroy({ children: true });
      const defs: ['class' | 'level', string, number][] = [
        ['class', '부대속성순', 0],
        ['level', '〈 레벨 〉순', 22],
      ];
      for (const [key, text, oy] of defs) {
        const b = new Container();
        b.position.set(gx + 1 + 303, gy + 1 + 247 + oy);
        const on = sortKey === key;
        const bg = new Graphics().rect(0, 0, 88, 19).fill({ color: on ? 0x5070b0 : 0x203c8c, alpha: 0.95 });
        bg.moveTo(0, 18).lineTo(0, 0).lineTo(87, 0).stroke({ color: 0x8aa8e8, width: 1, alignment: 0 });
        bg.moveTo(87, 0).lineTo(87, 18).lineTo(0, 18).stroke({ color: 0x0a1440, width: 1, alignment: 0 });
        b.addChild(bg, label(text, 0, 3, { color: on ? 0xc8d4f0 : 0xffffff, align: 'center', w: 88 }));
        b.eventMode = 'static';
        b.cursor = 'pointer';
        b.hitArea = new Rectangle(0, 0, 88, 19);
        b.on('pointertap', (e: FederatedPointerEvent) => {
          e.stopPropagation();
          sortKey = key;
          drawAll();
        });
        sortBtns.addChild(b);
      }
    };

    const drawAll = (): void => {
      countText.text = sortieCountText(selected.length, roster.max);
      drawSortButtons();
      drawGrid();
      drawLower();
      drawInfo();
    };
    drawAll();

    const done = (r: number[] | null): void => {
      win.destroy();
      resolve(r);
    };
    // 결정(1)·취소(2): (284,287,57,14)·(345,287,57,14) DLU [확인].
    button(win.body, dx(284), dy(287), dx(57), dy(14), '결정', () => done([...selected]));
    button(win.body, dx(345), dy(287), dx(57), dy(14), '취소', () => done(null));
  });
}
