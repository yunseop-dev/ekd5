// 「장수 정보」 묶음(출진 대화상자 236 오른쪽 · 구입 327 · 장비 328 오른쪽의 능력치/장비 칸) 그리기.
import { Container, Graphics, Sprite } from 'pixi.js';
import { itemKind } from '../../town/items.js';
import { type PersonSheet, SHEET_STATS } from '../../town/personSheet.js';
import { itemEfficacyName, itemSubEffectText } from '../../town/shop.js';
import { isUniqueType, itemPowerAtLevel, statOf } from '../../battle/items.js';
import type { Item } from '../../data/master.js';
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
 * 막대 최대치는 [추정]: HP 500·MP 250(영상 2431s 조조 HP 117 막대 ≈24%, MP 33 ≈15%), Exp 100, 능력치 400(사기 300).
 * 막대 색: HP 초록·MP 노랑·Exp 분홍·나머지 파랑 [확인: 영상 2431s, D37].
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
    ['HP', sheet.maxHp, 500, 0x20b020],
    ['MP', sheet.maxMp, 250, 0xd8c820],
    ['Exp', sheet.exp, 100, 0xf070d0],
    ['공격력', sheet.atk, 400, 0x1040d0],
    ['정신력', sheet.spi, 400, 0x1040d0],
    ['방어력', sheet.def, 400, 0x1040d0],
    ['순발력', sheet.agi, 400, 0x1040d0],
    ['사기', sheet.mor, 300, 0x1040d0],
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

export type EquipPanelSlot = 'weapon' | 'armor' | 'aux';

/**
 * 구입(327)·장비(328) 오른쪽 아래 「능력치 8종 + 장비 3칸」(좌표는 대화상자 328 기준, 327 은 x 가 +4 DLU) [확인: RT_DIALOG].
 * preview 를 주면 「+999」 칸(1016~1019)에 차이를 보인다(양수 +n, 음수 -n, 같으면 비움).
 * hover 는 마우스가 올라간 장비 칸(장비 창만): 제목 칸을 강조색으로 칠하고(`0x46de1a`), 값 칸은 그 장비를 뺀 값, 차이 칸은 검은 글씨다(`0x46aeab`).
 */
export function equipStatsPanel(
  host: TownScreenHost,
  parent: Container,
  xOff: number,
  sheet: PersonSheet,
  preview: PersonSheet | null,
  hover: { slot: EquipPanelSlot; without: PersonSheet } | null = null,
): Container {
  const c = new Container();
  parent.addChild(c);
  const statY = [84, 98, 118, 132, 146, 160, 174, 188];
  SHEET_STATS.forEach((s, i) => {
    const y = dy(statY[i]!);
    c.addChild(label(s.label, dx(247 + xOff), y));
    const v = sheet[s.key] as number;
    const next = preview ?? hover?.without;
    c.addChild(label(String(preview || !hover ? v : hover.without[s.key]), dx(274 + xOff), y, { align: 'right', w: dx(15) }));
    if (next) {
      const d = (next[s.key] as number) - v;
      const color = !preview ? C.text : d > 0 ? 0x0000c0 : 0xc00000;
      if (d !== 0) c.addChild(label(d > 0 ? `+${d}` : String(d), dx(291 + xOff), y, { align: 'right', w: dx(17), color }));
    }
  });
  // 제목 칸(1391/1394/1397)은 실행 중 "무기: %s"·"방어구: %s"·"보조: %s"(0x48fd38~), 없으면 "없음"으로 바뀐다 [확인: 문자열].
  const slots: [string, EquipPanelSlot, number][] = [
    ['무기', 'weapon', 22],
    ['방어구', 'armor', 86],
    ['보조', 'aux', 150],
  ];
  slots.forEach(([title, key, gy], i) => {
    const slot = sheet[key];
    const boxH = i === 2 ? 53 : 63;
    const g = new Graphics();
    sunken(g, dx(309 + xOff), dy(gy), dx(79), dy(boxH));
    c.addChild(g);
    const item = slot ? host.state.items[slot.itemId] : undefined;
    const lit = hover?.slot === key;
    // 강조색(COLOR_HIGHLIGHT)은 제목 칸(72×8 DLU) 전체를 채운다(`0x4732f8`).
    if (lit) c.addChild(new Graphics().rect(dx(313 + xOff), dy(gy + 4), dx(72), dy(8)).fill(C.select));
    c.addChild(label(`${title}: ${item ? item.name : '없음'}`, dx(313 + xOff), dy(gy + 4), { color: lit ? C.selectText : C.text }));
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
        // Exp 막대: 분홍 + 「10/100」 글자(영상 2409s, D36) [확인].
        const full = slot.exp >= 0xff;
        bar(c, dx(351 + xOff), dy(gy + 27), dx(31), dy(9), full ? 1 : slot.exp / 100, 0xf070d0);
        c.addChild(label(full ? 'MAX' : `${slot.exp}/100`, dx(351 + xOff), dy(gy + 27) + 1, { align: 'right', w: dx(31) - 3, size: 11 }));
      }
      // 효과 줄: 「공격력 +16」 + 다음 줄 특수 효과 이름(「공격 방어 보조」, 효능 표 0x495fa8) [확인: 영상 2409s, D36].
      const lines = equipEffectLines(item, slot.level);
      lines.forEach((t, k) => c.addChild(label(t, dx(313 + xOff), dy(gy + (i < 2 ? 42 : 40) + k * 10))));
    }
  });
  return c;
}

const STAT_LABELS = ['공격력', '방어력', '정신력', '순발력', '사기', 'HP', 'MP', '이동력', '획득 Exp'];

/** 장비 칸 효과 줄(무기·방어구 = 「능력치 +위력」 + 고유 효과 이름, 보조 = 효능 이름 + 값). */
export function equipEffectLines(item: Item, level: number): string[] {
  const kind = itemKind(item);
  if (kind === 'weapon' || kind === 'armor') {
    const out = [`${STAT_LABELS[statOf(item.type)] ?? '효과'} +${itemPowerAtLevel(item, level)}`];
    if (isUniqueType(item.type) && item.specialEffectCode !== 255) {
      const name = itemEfficacyName(item);
      if (name) out.push(name);
    }
    return out;
  }
  const name = itemEfficacyName(item);
  const v = itemSubEffectText(item);
  // 값 255(전부)는 괄호로 감싼다(`0x463fad` 앞 갈래 「%s (%s)」).
  return [name ? (v && v !== '--' ? `${name} ${v === 'ALL' ? '(ALL)' : v}` : name) : v];
}
