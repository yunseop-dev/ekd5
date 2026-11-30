// 구입(RT_DIALOG 327, 395×227 DLU)·매각(329, 313×227 DLU) 대화상자 [확인: EKD5.EXE 리소스, 목록 열·칸 글자는 town/shopModel.ts].
// 구입: 왼쪽 「상품 일람」 탭(무기상/도구상) + 목록, 소지금·종료. 오른쪽 장수 콤보·Lv·얼굴·능력치 8종(+미리보기)·장비 3칸·뒤로/다음.
// 매각: 「창고 일람」 탭(무기상/도구상) + 목록, 소지금·종료.
// 목록 줄을 고르면(한 번 누름) 오른쪽에 그 상품을 장비했을 때의 능력치 차이를 보이고, 두 번 누르면(더블클릭) 확인 상자 →
// 도구는 수량 입력(대화상자 320 "구입수 ( 1 - n ):") → 거래. 문구는 EXE 문자열("구입해도 좋습니까?" 0x48fdcb 등) 그대로.
import { Container, Graphics } from 'pixi.js';
import { MAX_TOOL_COUNT, bagCount, buyItem, effectiveEquip, sellItem } from '../../town/inventory.js';
import { buyPrice, canPersonClassEquip, equipSlotOf, itemKind, sellPrice } from '../../town/items.js';
import { personClassId } from '../../town/inventory.js';
import { personSheet, rosterIds } from '../../town/personSheet.js';
import { COLUMNS, GRAY, type ItemRow, LIST_COLUMNS, buyRows, sellRows } from '../../town/shopModel.js';
import type { PersonEquip } from '../../vm/state.js';
import type { TownScreenHost } from './host.js';
import { equipStatsPanel, facePanel } from './personPanel.js';
import { C, alertBox, button, combo, confirmBox, dx, dy, groupBox, label, listView, makeWindow, quantityBox, sunken, tabs, type ListRow } from './winKit.js';

/** 상점 탭 이름(문자열 표 0x48fcc8 / 0x48fce0: "무기상", "도구상") [확인]. */
export const SHOP_TAB_TITLES = ['무기상', '도구상'];

function toListRows(host: TownScreenHost, rows: ItemRow[]): ListRow<ItemRow>[] {
  return rows.map((r) => ({
    cells: r.cells,
    icon: host.itemIcon(r.itemId, 16),
    colors: r.gray.map((g) => (g ? GRAY : undefined)),
    data: r,
  }));
}

function goldBox(parent: Container, xLabel: number, xVal: number, wVal: number, y: number, gold: number): void {
  parent.addChild(label('소지금', dx(xLabel), dy(y) + 1));
  const g = new Graphics();
  sunken(g, dx(xVal), dy(y - 1), dx(wVal), dy(10), C.face);
  parent.addChild(g, label(String(gold), dx(xVal), dy(y - 1) + 1, { align: 'right', w: dx(wVal) - 4 }));
}

/** 상품을 이 장수가 장비했다고 쳤을 때의 장비(미리보기). 장비할 수 없거나 소모품이면 null. */
function previewEquip(host: TownScreenHost, personId: number, itemId: number): PersonEquip | null {
  const state = host.state;
  const item = state.items[itemId];
  if (!item) return null;
  const slot = equipSlotOf(item);
  if (!slot) return null;
  if (state.classes.length > 0 && !canPersonClassEquip(state.classes, personClassId(state, personId), item)) return null;
  const cur = { ...effectiveEquip(state, personId) };
  if (slot === 'weapon') return { ...cur, weaponId: itemId, weaponLevel: 1 };
  if (slot === 'armor') return { ...cur, armorId: itemId, armorLevel: 1 };
  return { ...cur, accessoryId: itemId };
}

export function openBuyScreen(host: TownScreenHost): Promise<void> {
  return new Promise((resolve) => {
    const state = host.state;
    const win = makeWindow(host.stage, '구입', 395, 227);
    const roster = rosterIds(state);
    let personIdx = 0;
    let tab: 0 | 1 = 0;
    let previewItem: number | null = null;

    groupBox(win.body, dx(3), dy(2), dx(238), dy(204), '상품 일람');
    const left = new Container();
    win.body.addChild(left);
    const right = new Container();
    win.body.addChild(right);
    const goldLayer = new Container();
    win.body.addChild(goldLayer);
    // 가운데 세로 구분선(245,1,1,225) [확인].
    win.body.addChild(sunken(new Graphics(), dx(245), dy(1), 2, dy(225)));

    let list: ReturnType<typeof listView<ItemRow>> | null = null;
    const buildList = (): void => {
      for (const c of left.removeChildren()) c.destroy({ children: true });
      tabs(left, dx(5), dy(11), dx(233), dy(192), SHOP_TAB_TITLES, (i) => {
        tab = i as 0 | 1;
        previewItem = null;
        buildList();
        drawRight();
      }).setActive(tab);
      const cols = (tab === 0 ? LIST_COLUMNS.buyWeapons : LIST_COLUMNS.buyTools).map((k) => COLUMNS[k]);
      // 무기상 목록 1457 은 229 DLU, 도구상 목록 1003 은 189 DLU 폭 [확인].
      list = listView<ItemRow>(left, dx(7), dy(26), dx(tab === 0 ? 229 : 189), dy(175), cols, {
        onSelect: (r) => {
          previewItem = r ? r.itemId : null;
          drawRight();
        },
        onActivate: (r) => void doBuy(r),
      });
      list.setRows(toListRows(host, buyRows(state, tab, roster[personIdx]!)));
    };

    const drawGold = (): void => {
      for (const c of goldLayer.removeChildren()) c.destroy({ children: true });
      goldBox(goldLayer, 135, 161, 27, 213, state.gold);
    };

    const drawRight = (): void => {
      for (const c of right.removeChildren()) c.destroy({ children: true });
      const pid = roster[personIdx]!;
      combo(right, win.body, dx(251), dy(5), dx(95), roster.map((id) => state.personName(id)), personIdx, (i) => {
        personIdx = i;
        buildList();
        drawRight();
      });
      const sheet = personSheet(state, pid);
      right.addChild(label('Lv', dx(351), dy(7)), label(String(sheet.level), dx(363), dy(7), { align: 'right', w: dx(9) }));
      facePanel(host, right, 260, 21, pid);
      const pe = previewItem !== null ? previewEquip(host, pid, previewItem) : null;
      equipStatsPanel(host, right, 4, sheet, pe ? personSheet(state, pid, pe) : null);
      button(right, dx(250), dy(209), dx(40), dy(14), '뒤로', () => {
        personIdx = (personIdx + roster.length - 1) % roster.length;
        buildList();
        drawRight();
      });
      button(right, dx(290), dy(209), dx(40), dy(14), '다음', () => {
        personIdx = (personIdx + 1) % roster.length;
        buildList();
        drawRight();
      });
    };

    const refresh = (): void => {
      const sel = list?.selectedIndex() ?? -1;
      list?.setRows(toListRows(host, buyRows(state, tab, roster[personIdx]!)));
      if (sel >= 0) list?.select(sel);
      drawGold();
      drawRight();
    };

    const doBuy = async (row: ItemRow): Promise<void> => {
      const item = state.items[row.itemId];
      if (!item) return;
      const price = buyPrice(item);
      if (price === null) return;
      let qty = 1;
      if (itemKind(item) === 'consumable') {
        const maxQty = Math.min(MAX_TOOL_COUNT - bagCount(state, row.itemId), Math.floor(state.gold / price));
        if (maxQty <= 0) {
          await alertBox(host.stage, '구입', state.gold < price ? '금이 부족합니다.' : '구입할 필요는 없습니다.');
          return;
        }
        // "구입할 양을 입력해 주십시오." + 수치 입력 상자 "구입수 ( %d - %d ):" [확인: 문자열 0x48fe59/0x48ff90].
        const n = await quantityBox(host.stage, `구입수 ( 1 - ${maxQty} ):`, 1, maxQty);
        if (n === null) return;
        qty = n;
      } else if (state.gold < price) {
        await alertBox(host.stage, '구입', '금이 부족합니다.');
        return;
      }
      if (!(await confirmBox(host.stage, '구입', `${item.name}  ${price * qty}\n구입해도 좋습니까?`))) return;
      const r = buyItem(state, row.itemId, qty);
      if (!r.ok) await alertBox(host.stage, '구입', r.reason ?? '구입할 수 없습니다.');
      refresh();
    };

    buildList();
    drawGold();
    drawRight();
    button(win.body, dx(197), dy(209), dx(41), dy(15), '종료', () => {
      win.destroy();
      resolve();
    });
  });
}

export function openSellScreen(host: TownScreenHost): Promise<void> {
  return new Promise((resolve) => {
    const state = host.state;
    const win = makeWindow(host.stage, '매각', 313, 227);
    let tab: 0 | 1 = 0;
    groupBox(win.body, dx(3), dy(2), dx(307), dy(204), '창고 일람');
    const left = new Container();
    win.body.addChild(left);
    const goldLayer = new Container();
    win.body.addChild(goldLayer);
    let list: ReturnType<typeof listView<ItemRow>> | null = null;

    const buildList = (): void => {
      for (const c of left.removeChildren()) c.destroy({ children: true });
      tabs(left, dx(5), dy(11), dx(302), dy(192), SHOP_TAB_TITLES, (i) => {
        tab = i as 0 | 1;
        buildList();
      }).setActive(tab);
      const cols = (tab === 0 ? LIST_COLUMNS.sellWeapons : LIST_COLUMNS.sellTools).map((k) => COLUMNS[k]);
      // 무기 목록 1457 은 298 DLU, 도구 목록 1003 은 188 DLU 폭 [확인].
      list = listView<ItemRow>(left, dx(7), dy(26), dx(tab === 0 ? 298 : 188), dy(175), cols, { onActivate: (r) => void doSell(r) });
      list.setRows(toListRows(host, sellRows(state, tab)));
    };
    const drawGold = (): void => {
      for (const c of goldLayer.removeChildren()) c.destroy({ children: true });
      goldBox(goldLayer, 189, 216, 28, 213, state.gold);
    };
    const refresh = (): void => {
      list?.setRows(toListRows(host, sellRows(state, tab)));
      drawGold();
    };

    const doSell = async (row: ItemRow): Promise<void> => {
      const item = state.items[row.itemId];
      if (!item) return;
      const kind = itemKind(item);
      const unit = sellPrice(item, kind === 'weapon' || kind === 'armor' ? row.level : 0);
      if (unit === null) {
        await alertBox(host.stage, '매각', '매각할 수 없습니다.');
        return;
      }
      let qty = 1;
      if (kind === 'consumable') {
        const have = bagCount(state, row.itemId);
        // "매각할 양을 입력해 주십시오." + "매각수 ( %d - %d ):" [확인: 문자열 0x48fe91/0x48ffa8].
        const n = await quantityBox(host.stage, `매각수 ( 1 - ${have} ):`, 1, have);
        if (n === null) return;
        qty = n;
      }
      if (!(await confirmBox(host.stage, '매각', `${item.name}  ${unit * qty}\n매각해도 좋습니까?`))) return;
      const r = sellItem(state, row.itemId, qty, row.level);
      if (!r.ok) await alertBox(host.stage, '매각', r.reason ?? '매각할 수 없습니다.');
      refresh();
    };

    buildList();
    drawGold();
    button(win.body, dx(257), dy(209), dx(50), dy(15), '종료', () => {
      win.destroy();
      resolve();
    });
  });
}
