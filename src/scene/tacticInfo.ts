// 「책략 정보」 창(RT_DIALOG 285, 175×147 DLU, 제목 없음). 여는 곳 `0x47216c`: 전투 책략 목록의 오른쪽 단추(`0x46780d`)와 장수 정보
// 책략 탭의 줄(왼쪽·오른쪽 단추 모두, `0x40e690` → `0x46780d`). 채우기 `0x471b87`, 범위 그림 `0x471d1f`·`0x471e4e`, 자리 `0x471abc`.
import { Graphics, Sprite, type Container, type Texture } from 'pixi.js';
import { attackCells } from '../battle/attackRange.js';
import type { Tactic } from '../data/master.js';
import { HIT_COLORS, hitAreaFromImage, hitAreaPixels, hitAreaRuns, type HitColor } from './battleUi/generalInfoModel.js';
import { tacticEffectName } from './battleUi/menus.js';
import { C, dx, dy, groupBox, infoOkButton, label, makeInfoWindow, sunken, wrapByWidth } from './town/winKit.js';

/** 책략 설명 = IMSG 150 + 책략 번호, 번호 < 68 일 때만(`0x40c372`). */
export const TACTIC_DESCRIPTION_BASE = 0x96;
export function tacticDescription(imsg: readonly string[], tacticId: number): string {
  return tacticId >= 0 && tacticId < 0x44 ? (imsg[TACTIC_DESCRIPTION_BASE + tacticId] ?? '') : '';
}

export interface TacticInfoData {
  name: string;
  iconIndex: number;
  effect: string;
  /** 책략 레코드의 소비 MP 그대로(장비로 줄어든 값이 아니다, `0x4281a0`). */
  mp: number;
  description: string;
  /** HITAREA.E5 그림 번호(사정, 0xFF 면 16 — `0x471d89`). */
  rangeImage: number;
  /** EFFAREA.E5 그림 번호(효과 범위, 0xFF 면 1 — `0x471eb2`). */
  effectImage: number;
  /** HITAREA 그림을 못 읽을 때 칸 규칙으로 그릴 사정 번호. */
  rangePattern: number;
}

export function tacticInfoData(tactics: readonly Tactic[], imsg: readonly string[], tacticId: number): TacticInfoData | null {
  const t = tactics[tacticId];
  if (!t) return null;
  return {
    name: t.name,
    iconIndex: t.animation,
    effect: tacticEffectName(t.effectType),
    mp: t.mpCost,
    description: tacticDescription(imsg, tacticId),
    rangeImage: t.rangePattern === 0xff ? 0x10 : t.rangePattern,
    effectImage: t.areaPattern === 0xff ? 1 : t.areaPattern,
    rangePattern: t.rangePattern,
  };
}

export interface TacticInfoHost {
  stage: Container;
  /** MgcIcon.dll 32×32 그림. */
  tacticIcon(iconIndex: number): Texture | null;
  /** HITAREA.E5·EFFAREA.E5 의 n번 그림(64×64 팔레트 번호). */
  areaImage(file: 'HITAREA.E5' | 'EFFAREA.E5', n: number): Promise<ArrayLike<number> | null>;
}

export function openTacticInfo(host: TacticInfoHost, d: TacticInfoData | null): Promise<void> {
  if (!d) return Promise.resolve();
  return new Promise((resolve) => {
    const close = (): void => {
      if (win.root.destroyed) return;
      win.destroy();
      resolve();
    };
    const win = makeInfoWindow(host.stage, 175, 147, close);
    const b = win.body;
    const iconBox = new Graphics();
    sunken(iconBox, dx(12), dy(6), 34, 34, C.face);
    b.addChild(iconBox);
    const tex = host.tacticIcon(d.iconIndex);
    if (tex) {
      const sp = new Sprite(tex);
      sp.position.set(dx(12) + 1, dy(6) + 1);
      b.addChild(sp);
    }
    b.addChild(label(d.name, dx(39), dy(12)));
    const box = new Graphics();
    sunken(box, dx(4), dy(32), dx(97), dy(29));
    b.addChild(box);
    b.addChild(label('효과', dx(10), dy(37)), label(':', dx(39), dy(38)), label(d.effect, dx(49), dy(37)));
    b.addChild(label('소비 MP', dx(10), dy(49)), label(':', dx(39), dy(49)), label(String(d.mp), dx(80), dy(49), { align: 'right', w: dx(12) }));
    const desc = new Graphics();
    sunken(desc, dx(4), dy(66), dx(112), dy(66));
    b.addChild(desc);
    wrapByWidth(d.description, dx(112) - 8)
      .slice(0, 7)
      .forEach((l, i) => b.addChild(label(l, dx(4) + 4, dy(66) + 3 + i * 13)));
    // 범위 그림 64×64 둘 — 묶음 칸 안 SS_SUNKEN 66×66.
    const area = (title: string, y: number, file: 'HITAREA.E5' | 'EFFAREA.E5', n: number, fallback: HitColor[] | null): void => {
      groupBox(b, dx(120), dy(y), dx(51), dy(58), title);
      const g = new Graphics();
      const x0 = dx(124) + Math.round((dx(43) - 66) / 2);
      const y0 = dy(y + 10) + Math.round((dy(43) - 66) / 2);
      sunken(g, x0, y0, 66, 66);
      b.addChild(g);
      const pic = new Graphics();
      pic.position.set(x0 + 1, y0 + 1);
      b.addChild(pic);
      const paint = (px: readonly HitColor[]): void => {
        pic.clear();
        for (const r of hitAreaRuns(px, 64)) pic.rect(r.x, r.y, r.w, 1).fill(HIT_COLORS[r.color]);
      };
      if (fallback) paint(fallback);
      void host.areaImage(file, n).then((img) => {
        if (img && !pic.destroyed) paint(hitAreaFromImage(img));
      });
    };
    area('가능 범위', 4, 'HITAREA.E5', d.rangeImage, hitAreaPixels(attackCells(d.rangePattern, 3, 3, 7, 7)));
    area('영향 범위', 68, 'EFFAREA.E5', d.effectImage, null);
    infoOkButton(win, dx(126), dy(131), dx(45), dy(13), close);
  });
}
