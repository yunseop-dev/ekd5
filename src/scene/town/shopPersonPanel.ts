// 구입 창(RT_DIALOG 327) 오른쪽 장수 칸: 콤보(이름|병과)·Lv·얼굴·능력치 8종(지금 값 + 장비 뒤 차이, 움푹한 칸 두 개)·
// 장비 3칸(Exp 보라 막대 + 「n/100」)·뒤로/다음. 도구상 탭이면 칸 전체를 끈다(회색 글자, 얼굴 숨김) [확인: 영상 20s·1633s, D-S6/B09].
// 좌표는 RT_DIALOG 327 컨트롤 좌표(DLU) 그대로 [확인: 리소스 덤프].
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent } from 'pixi.js';
import { itemKind } from '../../town/items.js';
import { type PersonSheet, SHEET_STATS } from '../../town/personSheet.js';
import { itemInfoData, openItemInfo } from '../itemInfo.js';
import type { TownScreenHost } from './host.js';
import { equipEffectLines } from './personPanel.js';
import { type NameClassItem, nameClassCombo } from './shopWidgets.js';
import { type Button, type Combo, C, button, dx, dy, label, sunken } from './winKit.js';

/** 능력치 줄(라벨 1459~1466 y, 값 칸 1173…/차이 칸 1016… y). 라벨은 칸보다 2 DLU 아래(공격력부터) [확인: 327]. */
const STAT_ROWS: { labelY: number; boxY: number }[] = [
  { labelY: 83, boxY: 83 },
  { labelY: 98, boxY: 98 },
  { labelY: 119, boxY: 117 },
  { labelY: 134, boxY: 132 },
  { labelY: 148, boxY: 146 },
  { labelY: 162, boxY: 160 },
  { labelY: 176, boxY: 174 },
  { labelY: 190, boxY: 188 },
];

/** Exp 막대 색: 보라(영상 12s·1630s 「10/100」「24/100」 막대 칠) [추정: 압축 영상 색 표본 C892D2~D9C0FF 중 진한 쪽]. */
export const SHOP_EXP_BAR = 0xc070f0;

export interface ShopPersonPanelOpts {
  roster: NameClassItem[];
  index: number;
  sheet: PersonSheet;
  /** 고른 상품을 장비했을 때의 값(없으면 차이 칸 비움). */
  preview: PersonSheet | null;
  /** false = 도구상 탭(칸 전체 비활성). */
  enabled: boolean;
  onPerson(i: number): void;
}

function etched(g: Graphics, x: number, y: number, w: number, h: number): void {
  g.rect(x, y, w - 1, h - 1).stroke({ color: C.shadow, width: 1, alignment: 0 });
  g.rect(x + 1, y + 1, w - 1, h - 1).stroke({ color: C.light, width: 1, alignment: 0 });
}

/** 차이 글자(「+999」 칸 1016~1019): 양수 +n, 음수 -n, 0 이면 비움. */
export function diffText(d: number): string {
  if (d === 0) return '';
  return d > 0 ? `+${d}` : String(d);
}

/** 키보드 초점을 받는 컨트롤들. */
export interface ShopPersonPanel {
  combo: Pick<Combo, 'focus'>;
  back: Button;
  next: Button;
}

export function shopPersonPanel(host: TownScreenHost, parent: Container, overlay: Container, o: ShopPersonPanelOpts): ShopPersonPanel {
  const c = new Container();
  parent.addChild(c);
  const on = o.enabled;
  const fg = on ? C.text : C.disabled;
  const { sheet } = o;

  const combo = nameClassCombo(c, overlay, dx(251), dy(5), dx(95), o.roster, o.index, o.onPerson);
  combo.setEnabled(on);
  c.addChild(label('Lv', dx(351), dy(7), { color: fg }), label(String(sheet.level), dx(363), dy(7), { align: 'right', w: dx(9), color: fg }));

  // 얼굴 칸(1076): 켜져 있으면 검정 바탕 + 얼굴, 꺼지면 무늬 바탕 그대로 빈 칸.
  const fgph = new Graphics();
  sunken(fgph, dx(260), dy(21), dx(44), dy(57), on ? 0x000000 : undefined);
  c.addChild(fgph);
  if (on) {
    const tex = host.faceTexture(sheet.id);
    if (tex) {
      const sp = new Sprite(tex);
      sp.position.set(dx(260) + Math.round((dx(44) - 64) / 2), dy(21) + Math.round((dy(57) - 80) / 2));
      c.addChild(sp);
    }
  }

  // 능력치: 라벨 x 251, 값 칸 x 278(15×10), 차이 칸 x 295(15×10), 둘 다 SS_SUNKEN.
  const g = new Graphics();
  c.addChild(g);
  SHEET_STATS.forEach((s, i) => {
    const r = STAT_ROWS[i]!;
    c.addChild(label(s.label, dx(251), dy(r.labelY), { color: fg }));
    sunken(g, dx(278), dy(r.boxY), dx(15) + 2, dy(10));
    sunken(g, dx(295), dy(r.boxY), dx(15) + 2, dy(10));
    const v = sheet[s.key] as number;
    c.addChild(label(String(v), dx(278), dy(r.boxY) + 1, { align: 'right', w: dx(15) - 1, color: fg }));
    if (on && o.preview) {
      const d = (o.preview[s.key] as number) - v;
      const t = diffText(d);
      if (t) c.addChild(label(t, dx(295), dy(r.boxY) + 1, { align: 'right', w: dx(15) - 1, color: d > 0 ? 0x0000c0 : 0xc00000 }));
    }
  });

  // 장비 3칸(1424~1426 SS_ETCHEDFRAME): 제목·아이콘·Lv·Exp 막대·효과 줄.
  const slots: [string, PersonSheet['weapon'], number, number][] = [
    ['무기', sheet.weapon, 22, 63],
    ['방어구', sheet.armor, 86, 63],
    ['보조', sheet.aux, 150, 53],
  ];
  slots.forEach(([title, slot, gy, gh], i) => {
    etched(g, dx(313), dy(gy), dx(79), dy(gh));
    const item = slot ? host.state.items[slot.itemId] : undefined;
    c.addChild(label(`${title}: ${item ? item.name : '없음'}`, dx(317), dy(gy + 4), { color: fg }));
    // 아이콘 칸(1410~1412 SS_ICON|SS_SUNKEN): 32×32 큰 그림. 꺼지면 회색 실루엣(영상 20s).
    const ig = new Graphics();
    sunken(ig, dx(317), dy(gy + 16), 34, 34);
    c.addChild(ig);
    if (!item || !slot) return;
    const sp = new Sprite();
    sp.position.set(dx(317) + 1, dy(gy + 16) + 1);
    if (!on) sp.tint = 0x606060;
    c.addChild(sp);
    void host.itemIcon(slot.itemId, 32).then((t) => {
      if (t && !sp.destroyed) sp.texture = t;
    });
    const kind = itemKind(item);
    if (kind === 'weapon' || kind === 'armor') {
      c.addChild(label('Lv', dx(341), dy(gy + 18), { color: fg }), label(String(slot.level), dx(355), dy(gy + 18), { align: 'right', w: dx(8), color: fg }));
      c.addChild(label('Exp', dx(341), dy(gy + 28), { color: fg }));
      // Exp 막대(1422/1423 SS_SUNKEN 31×9): 바탕은 창 무늬 그대로, 연보라 칠 + 가운데 「n/100」. 꺼지면 빈 칸 [확인: 영상 12s·20s·1630s].
      const bx = dx(355);
      const by = dy(gy + 27);
      const bw = dx(31);
      const bh = dy(9);
      const bg = new Graphics();
      sunken(bg, bx, by, bw, bh);
      c.addChild(bg);
      if (on) {
        const full = slot.exp >= 0xff;
        const ratio = full ? 1 : Math.max(0, Math.min(1, slot.exp / 100));
        if (ratio > 0) bg.rect(bx + 1, by + 1, Math.max(1, Math.round((bw - 2) * ratio)), bh - 2).fill(SHOP_EXP_BAR);
        c.addChild(label(full ? 'MAX' : `${slot.exp}/100`, bx, by + 1, { align: 'center', w: bw, size: 11 }));
      }
    }
    const lines = equipEffectLines(item, slot.level);
    lines.forEach((t, k) => c.addChild(label(t, dx(317), dy(gy + (i < 2 ? 42 : 40) + k * 10), { color: fg })));
    if (!on) return;
    // 오른쪽 단추 = 낀 아이템의 정보(장비 창과 같은 `0x46c88b`). 왼쪽 단추는 아무 일도 없고, 도구상 탭에서는 칸이 꺼져 받지 않는다(`0x46bb6b`).
    const hit = new Container();
    hit.position.set(dx(313), dy(gy));
    hit.hitArea = new Rectangle(0, 0, dx(79), dy(gh));
    hit.eventMode = 'static';
    hit.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      const s = host.state;
      if (e.button === 2) void openItemInfo(host, itemInfoData(s.items, s.classes, s.imsg, slot.itemId, slot.level, slot.exp));
    });
    c.addChild(hit);
  });

  // 뒤로/다음(1027/1028): 첫 장수면 뒤로, 마지막 장수면 다음이 꺼진다 [확인: 영상 12s 조조일 때 뒤로 회색; 마지막 쪽은 미확인].
  const n = o.roster.length;
  const back = button(c, dx(250), dy(209), dx(40), dy(14), '뒤로', () => o.onPerson(o.index - 1));
  const next = button(c, dx(290), dy(209), dx(40), dy(14), '다음', () => o.onPerson(o.index + 1));
  back.setEnabled(on && o.index > 0);
  next.setEnabled(on && o.index < n - 1);
  return { combo, back, next };
}
