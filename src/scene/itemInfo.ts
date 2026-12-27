// 「아이템 정보」 창(RT_DIALOG 167, 204×145 DLU). 여는 곳 `0x40c2e7(창, 아이템, 레벨, 경험치)`: 아이템 목록의 줄(`0x4696ed`),
// 장수 정보 장비 탭의 그림(`0x47972d`), 보물 도감의 칸(`0x47234c`, 레벨 1·경험치 0). 채우기 `0x40ccc6`, 그림 `0x4721e2`, Exp 막대 `0x47226b`.
// 자리는 대화상자 템플릿의 (270, 400) DLU 지만 화면 밖이라 Windows 가 안으로 밀어 넣는다 — 여기서는 가운데에 둔다 [근사].
import { Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { Class, Item } from '../data/master.js';
import { canPersonClassEquip, itemKind } from '../town/items.js';
import { itemAttrName } from '../town/shop.js';
import { equipEffectLines } from './town/personPanel.js';
import { C, bar, button, dx, dy, groupBox, label, makeWindow, sunken, wrapByWidth } from './town/winKit.js';

/** 「장비 가능 부대」 13칸(1472~1484). 칸 번호 = 병과 계열(`0x406ca6`). */
export const CLASS_FAMILY_LABELS = ['군주계', '보병계', '궁병계', '기병계', '궁기병계', '포차계', '무도가계', '적병계', '책사계', '풍수사계', '도사계', '기마책사계', '무희계'] as const;

export interface ItemInfoData {
  itemId: number;
  name: string;
  /** 무기·방어구만(`0x40cbcf`). 그 밖은 null — Lv 글자까지 숨긴다. */
  level: number | null;
  exp: number | null;
  attr: string;
  /** 비매품(가격 255)은 「---」. */
  price: string;
  effects: string[];
  description: string;
  /** 계열별로 켜져 있는가. 소모품(종류 0x3F 이상)은 판정을 건너뛰어 모두 켜진 채다. */
  families: boolean[];
}

export function itemInfoData(items: readonly Item[], classes: readonly Class[], imsg: readonly string[], itemId: number, level: number, exp: number): ItemInfoData | null {
  const item = items[itemId];
  if (!item) return null;
  const kind = itemKind(item);
  const grows = kind === 'weapon' || kind === 'armor';
  return {
    itemId,
    name: item.name,
    level: grows ? level : null,
    exp: grows ? exp : null,
    attr: itemAttrName(item),
    price: item.price === 255 ? '---' : String(item.price * 100),
    effects: equipEffectLines(item, level),
    description: imsg[itemId] ?? '', // IMSG 0번부터 아이템 순서(`0x40c346`)
    // 계열의 첫 병과(0~12 계열 = 병과 3개씩)로 판정한다(`0x40ceb7`~`0x40cfe3`).
    families: CLASS_FAMILY_LABELS.map((_l, f) => kind === 'consumable' || canPersonClassEquip(classes, f * 3, item)),
  };
}

export interface ItemInfoHost {
  stage: Container;
  itemIcon(itemId: number, size: 16 | 32): Promise<Texture | null>;
}

export function openItemInfo(host: ItemInfoHost, d: ItemInfoData | null): Promise<void> {
  if (!d) return Promise.resolve();
  return new Promise((resolve) => {
    const close = (): void => {
      if (win.root.destroyed) return;
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '아이템 정보', 204, 145, 640, 480, { veilAlpha: 0, onClose: close });
    const b = win.body;
    const icon = new Graphics();
    sunken(icon, dx(10), dy(5), 34, 34, C.face);
    b.addChild(icon);
    const sp = new Sprite();
    sp.position.set(dx(10) + 1, dy(5) + 1);
    b.addChild(sp);
    void host.itemIcon(d.itemId, 32).then((t) => {
      if (t && !sp.destroyed) sp.texture = t;
    });
    b.addChild(label(d.name, dx(40), dy(5)));
    if (d.level !== null && d.exp !== null) {
      b.addChild(label('Lv', dx(46), dy(17)), label(String(d.level), dx(57), dy(17)), label('Exp', dx(73), dy(17)));
      bar(b, dx(86), dy(16), dx(40), dy(9), d.exp >= 0xff ? 1 : d.exp / 100, 0xf070d0);
      b.addChild(label(d.exp >= 0xff ? 'MAX' : `${d.exp}/100`, dx(86), dy(16) + 1, { align: 'right', w: dx(40) - 3, size: 11 }));
    }
    const box = new Graphics();
    sunken(box, dx(4), dy(32), dx(50), dy(31));
    b.addChild(box, label('속성:', dx(7), dy(38)), label(d.attr, dx(27), dy(38)), label('가격:', dx(7), dy(50)), label(d.price, dx(27), dy(50), { align: 'right', w: dx(23) }));
    groupBox(b, dx(57), dy(28), dx(78), dy(35), '효과');
    d.effects.slice(0, 2).forEach((t, i) => b.addChild(label(t, dx(61), dy(38 + 12 * i))));
    const desc = new Graphics();
    sunken(desc, dx(4), dy(68), dx(131), dy(56));
    b.addChild(desc);
    wrapByWidth(d.description, dx(131) - 8)
      .slice(0, 6)
      .forEach((l, i) => b.addChild(label(l, dx(4) + 4, dy(68) + 3 + i * 13)));
    groupBox(b, dx(138), dy(5), dx(62), dy(119), '장비 가능 부대');
    d.families.forEach((on, i) => b.addChild(label(CLASS_FAMILY_LABELS[i]!, dx(142), dy(16 + 8 * i), { align: 'center', w: dx(54), color: on ? C.text : C.disabled })));
    button(b, dx(155), dy(128), dx(45), dy(13), '확인', close);
  });
}
