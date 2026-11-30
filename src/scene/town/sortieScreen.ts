// 출진 「장수 선택」 대화상자(RT_DIALOG 236, 410×303 DLU) [확인: EKD5.EXE 리소스·`0x46087d` 프로시저].
// 왼쪽: 후보 격자(400×296, 7열 × 56×72 칸: 유닛 그림 48×48 + "Lv. %2d" + 이름) → "출진장수 - n/m" → 선택 패널(400×128,
//       8열 × 50×64 칸). 오른쪽: 「장수 정보」(얼굴·이름·병과·Lv·자질 5종·능력치 막대). 아래: 결정/취소.
// 칸에 마우스를 올리면 오른쪽 장수 정보가 그 장수로 바뀌고, 누르면 선택/해제(강제는 고정, 최대 수 상한).
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent } from 'pixi.js';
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
      grid.addChild(new Graphics().rect(0, 0, GRID_W, GRID_H).fill(0x1c2a48));
      roster.candidates.forEach((id, i) => {
        const pos = sortieCellPos(i);
        if (pos.y + 64 > GRID_H) return; // 4줄(28명)까지 보인다 — 원작 격자도 고정 크기다 [추정: 28명 초과 처리 미확인]
        const cell = new Container();
        cell.position.set(pos.x, pos.y);
        const isSel = selected.includes(id);
        const bg = new Graphics().rect(0, 0, 56, 64).fill(isSel ? 0xd8d0a8 : 0x9aa4b8).stroke({ color: 0x000000, width: 1, alignment: 0 });
        cell.addChild(bg);
        const sp = new Sprite();
        sp.position.set(4, -8);
        cell.addChild(sp);
        void tex(id).then((t) => {
          if (t && !sp.destroyed) sp.texture = t;
        });
        const kind = sortieTextColor(roster, selected, id);
        const color = colorOf(kind);
        cell.addChild(label(`Lv. ${String(host.state.personLevel(id)).padStart(2, ' ')}`, 0, 32, { color, align: 'center', w: 56 }));
        cell.addChild(label(host.state.personName(id), 0, 48, { color, align: 'center', w: 56 }));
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
      lower.addChild(new Graphics().rect(0, 0, LOWER_W, LOWER_H).fill(0x1c2a48));
      for (let i = 0; i < Math.min(16, Math.max(roster.max, selected.length)); i++) {
        const pos = sortieSlotPos(i);
        const slot = new Container();
        slot.position.set(pos.x, pos.y);
        const g = new Graphics();
        sunken(g, 0, 8, 48, 48, 0x3a4a6a);
        slot.addChild(g);
        const id = selected[i];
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

    const drawAll = (): void => {
      countText.text = sortieCountText(selected.length, roster.max);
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
