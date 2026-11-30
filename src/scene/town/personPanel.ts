// 「장수 정보」 묶음(출진 대화상자 236 오른쪽 · 구입 327 · 장비 328 오른쪽의 능력치/장비 칸) 그리기.
import { Container, Graphics, Sprite } from 'pixi.js';
import { itemKind } from '../../town/items.js';
import { type PersonSheet, SHEET_STATS } from '../../town/personSheet.js';
import { itemEffectText, itemSubEffectText } from '../../town/shop.js';
import { isUniqueType } from '../../battle/items.js';
import type { TownScreenHost } from './host.js';
import { C, bar, dx, dy, groupBox, label, sunken } from './winKit.js';

/** 얼굴 칸(SS_SUNKEN, 44×57 DLU 안에 64×80 얼굴). */
export function facePanel(host: TownScreenHost, parent: Container, xDlu: number, yDlu: number, personId: number | null): void {
  const g = new Graphics();
  sunken(g, dx(xDlu), dy(yDlu), dx(44), dy(57), 0x000000);
  parent.addChild(g);
  if (personId === null) return;
  const tex = host.faceTexture(personId);
  if (!tex) return;
  const sp = new Sprite(tex);
  sp.position.set(dx(xDlu) + Math.round((dx(44) - 64) / 2), dy(yDlu) + Math.round((dy(57) - 80) / 2));
  parent.addChild(sp);
}

/**
 * 출진 대화상자 236 의 「장수 정보」(278,0,129,285 DLU) [확인: RT_DIALOG 236 좌표 그대로].
 * 이름·병과·Lv, 무력·지력·통솔력·민첩성·운, 그리고 HP·MP·Exp·공격력·정신력·방어력·순발력·사기 막대 + 이동력.
 * 막대 최대치는 [추정]: HP·MP 는 현재/최대(마을에서는 가득), Exp 100, 능력치 400(사기 300).
 */
export function sortieInfoPanel(host: TownScreenHost, parent: Container, sheet: PersonSheet | null): Container {
  const c = new Container();
  parent.addChild(c);
  groupBox(c, dx(278), dy(0), dx(129), dy(285), '장수 정보');
  facePanel(host, c, 281, 12, sheet ? sheet.id : null);
  if (!sheet) return c;
  c.addChild(label(sheet.name, dx(328), dy(13)));
  c.addChild(label(sheet.className, dx(328), dy(24)));
  c.addChild(label('Lv', dx(376), dy(24)), label(String(sheet.level), dx(391), dy(24), { align: 'right', w: dx(9) }));
  const apt: [string, number, number, number][] = [
    ['무력', sheet.might, 328, 38],
    ['지력', sheet.intellect, 328, 49],
    ['통솔력', sheet.command, 328, 60],
    ['민첩성', sheet.agility, 368, 38],
    ['운', sheet.luck, 368, 49],
  ];
  for (const [name, v, x, y] of apt) {
    c.addChild(label(name, dx(x), dy(y)));
    c.addChild(label(String(v), dx(x + 24), dy(y), { align: 'right', w: dx(11) }));
  }
  const rows: [string, number, number, number][] = [
    ['HP', sheet.maxHp, sheet.maxHp, 0x00a000],
    ['MP', sheet.maxMp, sheet.maxMp, 0x0060e0],
    ['Exp', sheet.exp, 100, 0xc0a000],
    ['공격력', sheet.atk, 400, 0xc00000],
    ['정신력', sheet.spi, 400, 0x8000c0],
    ['방어력', sheet.def, 400, 0x0080a0],
    ['순발력', sheet.agi, 400, 0x00a060],
    ['사기', sheet.mor, 300, 0xc06000],
  ];
  rows.forEach(([name, v, max, color], i) => {
    const gy = 75 + 23 * i;
    groupBox(c, dx(281), dy(gy), dx(123), dy(21), name);
    bar(c, dx(285), dy(gy + 10), dx(94), dy(7), max > 0 ? v / max : 0, color);
    c.addChild(label(String(v), dx(381), dy(gy + 10) - 2, { align: 'right', w: dx(18) }));
  });
  groupBox(c, dx(281), dy(259), dx(123), dy(21), '이동력');
  c.addChild(label(String(sheet.move), dx(381), dy(269) - 2, { align: 'right', w: dx(18) }));
  return c;
}

/**
 * 구입(327)·장비(328) 오른쪽 아래 「능력치 8종 + 장비 3칸」(좌표는 대화상자 328 기준, 327 은 x 가 +4 DLU) [확인: RT_DIALOG].
 * preview 를 주면 「+999」 칸(1016~1019)에 차이를 보인다(양수 +n, 음수 -n, 같으면 비움).
 */
export function equipStatsPanel(host: TownScreenHost, parent: Container, xOff: number, sheet: PersonSheet, preview: PersonSheet | null): Container {
  const c = new Container();
  parent.addChild(c);
  const statY = [84, 98, 118, 132, 146, 160, 174, 188];
  SHEET_STATS.forEach((s, i) => {
    const y = dy(statY[i]!);
    c.addChild(label(s.label, dx(247 + xOff), y));
    const v = sheet[s.key] as number;
    c.addChild(label(String(v), dx(274 + xOff), y, { align: 'right', w: dx(15) }));
    if (preview) {
      const d = (preview[s.key] as number) - v;
      if (d !== 0) c.addChild(label(d > 0 ? `+${d}` : String(d), dx(291 + xOff), y, { align: 'right', w: dx(17), color: d > 0 ? 0x0000c0 : 0xc00000 }));
    }
  });
  // 제목 칸(1391/1394/1397)은 실행 중 "무기: %s"·"방어구: %s"·"보조: %s"(0x48fd38~), 없으면 "없음"으로 바뀐다 [확인: 문자열].
  const slots: [string, PersonSheet['weapon'], number][] = [
    ['무기', sheet.weapon, 22],
    ['방어구', sheet.armor, 86],
    ['보조', sheet.aux, 150],
  ];
  slots.forEach(([title, slot, gy], i) => {
    const boxH = i === 2 ? 53 : 63;
    const g = new Graphics();
    sunken(g, dx(309 + xOff), dy(gy), dx(79), dy(boxH));
    c.addChild(g);
    const item = slot ? host.state.items[slot.itemId] : undefined;
    c.addChild(label(`${title}: ${item ? item.name : '없음'}`, dx(313 + xOff), dy(gy + 4)));
    // SS_ICON|SS_SUNKEN(1410~1412): 아이콘 칸은 32×32 큰 그림 크기에 맞춰진다.
    const ig = new Graphics();
    sunken(ig, dx(313 + xOff), dy(gy + 15), 34, 34, C.face);
    c.addChild(ig);
    if (item && slot) {
      const sp = new Sprite();
      sp.position.set(dx(313 + xOff) + 1, dy(gy + 15) + 1);
      c.addChild(sp);
      void host.itemIcon(slot.itemId, 32).then((t) => {
        if (t && !sp.destroyed) sp.texture = t;
      });
      const kind = itemKind(item);
      if (kind === 'weapon' || kind === 'armor') {
        c.addChild(label('Lv', dx(337 + xOff), dy(gy + 18)), label(String(slot.level), dx(351 + xOff), dy(gy + 18), { align: 'right', w: dx(8) }));
        c.addChild(label('Exp', dx(337 + xOff), dy(gy + 28)));
        bar(c, dx(351 + xOff), dy(gy + 27), dx(31), dy(9), slot.exp >= 0xff ? 1 : slot.exp / 100, 0xc0a000);
      }
      if (i < 2) {
        c.addChild(label(`효과 ${itemEffectText(item, slot.level)}`, dx(313 + xOff), dy(gy + 42)));
        if (isUniqueType(item.type) && item.specialEffectCode !== 255) c.addChild(label(`추가 ${itemSubEffectText(item)}`, dx(313 + xOff), dy(gy + 52)));
      } else {
        c.addChild(label(`효과 ${itemSubEffectText(item)}`, dx(313 + xOff), dy(gy + 40)));
      }
    }
  });
  return c;
}
