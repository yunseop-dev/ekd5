// 구입(RT_DIALOG 327, 395×227 DLU)·매각(329, 313×227 DLU) 대화상자 [확인: EKD5.EXE 리소스, 목록 열·칸 글자는 town/shopModel.ts].
// 구입: 왼쪽 「상품 일람」 탭(무기상/도구상) + 목록, 소지금·종료. 오른쪽 장수 콤보·Lv·얼굴·능력치 8종(+미리보기)·장비 3칸·뒤로/다음.
// 매각: 「창고 일람」 탭(무기상/도구상) + 목록, 소지금·종료.
// 구입: 목록 줄에 마우스를 올리면(줄 전체 파란 띠) 오른쪽에 그 상품을 장비했을 때의 능력치 차이를 보이고(`0x46a3bb`), 한 번 누르면
// 상인(담당 장수) 말풍선 + 수치 입력(도구, 수량에 따라 문구가 바뀜)·확인 상자(장비) → 「구입」 한 번으로 거래(`0x46a4e0`~`0x46a6f9`).
// 매각: 한 번 누르면 상인 말풍선 + 확인 상자(장비 `0x46d030`)·수치 입력(도구 `0x46d4e7`) → 거래. Lv 3 일반 장비를 팔면 열매를 덤으로 받는다(`0x40d989`).
// 무기·방어구·보조구는 산 자리에서 고른 장수가 바로 장비하고, 끼고 있던 것은 창고로 간다(`0x46a821`).
import { Container, Graphics, type Texture } from 'pixi.js';
import { MAX_TOOL_COUNT, bagCount, buyAndEquip, buyItem, sellItem, sellUnstored, swapStorageFull } from '../../town/inventory.js';
import { buyPrice, itemKind, sellPrice } from '../../town/items.js';
import { buyConfirmText, buyUnitPriceText, sellConfirmText, sellGiftText, sellQuantityText, shopKeepers, toolFullText } from '../../town/shop.js';
import { classUpReady, personSheet, previewItem, rosterByNumber } from '../../town/personSheet.js';
import { COLUMNS, type ColumnKind, type ItemRow, LIST_COLUMNS, buyRows, itemRowColors, itemRowCompare, keepRowOrder, sellRows, unstoredSellRow } from '../../town/shopModel.js';
import { itemInfoData, openItemInfo } from '../itemInfo.js';
import { messageBox } from '../saveDialog.js';
import type { TownScreenHost } from './host.js';
import type { DialogFocus } from './dialogFocus.js';
import { type ShopPersonPanel, shopPersonPanel } from './shopPersonPanel.js';
import { EQUIP_FULL_TEXT, iconTabs, merchantBalloon, merchantConfirmBox, merchantQuantityBox, merchantSay } from './shopWidgets.js';
import { C, button, dx, dy, groupBox, label, listView, makeWindow, playDialogSound, sunken, type ListRow, type ListView, type Tabs } from './winKit.js';

/** 상점 탭 이름(문자열 표 0x48fcc8 / 0x48fce0: "무기상", "도구상") [확인]. */
export const SHOP_TAB_TITLES = ['무기상', '도구상'];

function toListRows(host: TownScreenHost, cols: readonly ColumnKind[], rows: ItemRow[]): ListRow<ItemRow>[] {
  return rows.map((r) => ({
    cells: r.cells,
    icon: host.itemIcon(r.itemId, 16),
    colors: itemRowColors(cols, r),
    enabled: r.enabled,
    data: r,
  }));
}

/** 오른쪽 단추 = 아이템 정보(`0x4696ed`). */
function showInfo(host: TownScreenHost, r: ItemRow): void {
  const s = host.state;
  void openItemInfo(host, itemInfoData(s.items, s.classes, s.imsg, r.itemId, r.level, r.exp ?? 0));
}

function goldBox(parent: Container, xLabel: number, xVal: number, wVal: number, y: number, gold: number): void {
  parent.addChild(label('소지금', dx(xLabel), dy(y) + 1));
  const g = new Graphics();
  sunken(g, dx(xVal), dy(y - 1), dx(wVal), dy(10), C.face);
  parent.addChild(g, label(String(gold), dx(xVal), dy(y - 1) + 1, { align: 'right', w: dx(wVal) - 4 }));
}

/** 탭 상자와 두 목록. 두 목록은 처음부터 있고 탭은 보이는 쪽만 바꿔(`0x46cf90`·`0x46da7f`) 정렬과 스크롤 자리가 따로 남는다. */
function shopPages(
  host: TownScreenHost,
  parent: Container,
  o: {
    w: number;
    listW: [number, number];
    cols: [readonly ColumnKind[], readonly ColumnKind[]];
    rows: (tab: 0 | 1) => ItemRow[];
    onTab: (tab: 0 | 1) => void;
    onSelect?: (r: ItemRow | null) => void;
    onActivate: (r: ItemRow) => void;
  },
): { tabBar: Pick<Tabs, 'focus' | 'view'>; list(): ListView<ItemRow>; refill(): void } {
  let tab: 0 | 1 = 0;
  const icons: (Texture | null)[] = [host.commandIcon?.(0) ?? null, host.commandIcon?.(2) ?? null];
  const tabBar = iconTabs(parent, dx(5), dy(11), dx(o.w), dy(192), SHOP_TAB_TITLES, icons, (i) => {
    lists[tab].view.visible = false;
    tab = i as 0 | 1;
    lists[tab].view.visible = true;
    o.onTab(tab);
  });
  const make = (t: 0 | 1): ListView<ItemRow> => {
    const list = listView<ItemRow>(parent, dx(7), dy(26), dx(o.listW[t]), dy(175), o.cols[t].map((k) => COLUMNS[k]), {
      onSelect: (r) => {
        if (t === tab) o.onSelect?.(r);
      },
      onActivate: o.onActivate,
      onInfo: (r) => showInfo(host, r),
      compare: itemRowCompare(host.state, o.cols[t]),
    });
    list.setRows(toListRows(host, o.cols[t], o.rows(t)));
    list.view.visible = t === 0;
    return list;
  };
  const lists = [make(0), make(1)] as const;
  return {
    tabBar,
    list: () => lists[tab],
    refill: () => lists.forEach((l, t) => l.setRows(toListRows(host, o.cols[t]!, keepRowOrder(l.rows(), o.rows(t as 0 | 1))), true)),
  };
}

export function openBuyScreen(host: TownScreenHost): Promise<void> {
  return new Promise((resolve) => {
    const state = host.state;
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      win.destroy();
      resolve();
    };
    // 제목 막대 오른쪽 × 단추(대화상자 style WS_SYSMENU) = 종료 [확인: 영상 12s, D-S4].
    const win = makeWindow(host.stage, '구입', 395, 227, 640, 480, { onClose: close, enter: close, escape: close });
    const roster = rosterByNumber(state);
    const rosterItems = roster.map((id) => {
      const p = personSheet(state, id);
      return { name: p.name, cls: p.className, red: classUpReady(p.classId, p.level) };
    });
    let personIdx = 0;
    let tab: 0 | 1 = 0;
    let hoverItem: number | null = null;
    let busy = false;

    groupBox(win.body, dx(3), dy(2), dx(238), dy(204), '상품 일람');
    const left = new Container();
    win.body.addChild(left);
    const right = new Container();
    win.body.addChild(right);
    const goldLayer = new Container();
    win.body.addChild(goldLayer);
    // 가운데 세로 구분선(245,1,1,225) [확인].
    win.body.addChild(sunken(new Graphics(), dx(245), dy(1), 2, dy(225)));

    let person: ShopPersonPanel | null = null;
    let focus: DialogFocus | null = null;
    const pages = shopPages(host, left, {
      w: 233,
      // 무기상 목록 1457 은 229 DLU. 도구상 목록 1003 은 리소스상 189 DLU 지만 원작 화면(20s·1633s)에서는 무기상과 같은 폭으로
      // 이름·효능·효과·재고·가격 5칸이 가로 스크롤 없이 다 보인다(D-S5/B09) — 같은 폭(229)으로 그린다 [확인: 영상, 크기 조정 코드 미확인].
      listW: [229, 229],
      cols: [LIST_COLUMNS.buyWeapons, LIST_COLUMNS.buyTools],
      rows: (t) => buyRows(state, t, roster[personIdx]!),
      onTab: (t) => {
        tab = t;
        hoverItem = null;
        drawRight();
      },
      onSelect: (r) => {
        hoverItem = r ? r.itemId : null;
        drawRight();
      },
      onActivate: (r) => void doBuy(r),
    });

    const drawGold = (): void => {
      for (const c of goldLayer.removeChildren()) c.destroy({ children: true });
      goldBox(goldLayer, 135, 161, 27, 213, state.gold);
    };

    const drawRight = (): void => {
      for (const c of right.removeChildren()) c.destroy({ children: true });
      const pid = roster[personIdx]!;
      const sheet = personSheet(state, pid);
      // 미리보기(장비 뒤 차이)는 무기상 탭에서만 — 도구상 탭은 장수 칸 전체가 꺼진다(D-S6).
      person = shopPersonPanel(host, right, win.body, {
        roster: rosterItems,
        index: personIdx,
        sheet,
        preview: tab === 0 && hoverItem !== null ? previewItem(state, sheet, hoverItem, 1) : null, // 상품은 늘 Lv 1(`0x468b6f`)
        enabled: tab === 0,
        onPerson: (i) => {
          if (i < 0 || i >= roster.length || i === personIdx) return;
          personIdx = i;
          pages.refill();
          drawRight();
        },
      });
      focus?.refresh();
    };

    const refresh = (): void => {
      pages.refill();
      drawGold();
      drawRight();
    };

    const doBuy = async (row: ItemRow): Promise<void> => {
      if (busy) return;
      const item = state.items[row.itemId];
      if (!item) return;
      const price = buyPrice(item);
      if (price === null) return;
      playDialogSound(0); // 살 수 있는 줄을 누르면(`0x46a4b1`·`0x46abd0` → `0x467374`)
      const keepers = shopKeepers(state.shops, state.scenarioN);
      const merchant = keepers?.merchant ?? 0;
      busy = true;
      try {
        if (itemKind(item) === 'consumable') {
          // 이미 99개면 수치 입력 상자는 뜨기 전에 닫히고(초기화 `0x470178` → `0x46fc6a`) 상인의 말만 누를 때까지 남는다.
          if (bagCount(state, row.itemId) >= MAX_TOOL_COUNT) {
            await merchantSay(host, merchant, toolFullText(item.name));
            return;
          }
          const maxQty = Math.min(MAX_TOOL_COUNT - bagCount(state, row.itemId), Math.floor(state.gold / price));
          // 수치 입력(320, 「구입수 ( 1 - n ):」 0x48ff90)과 상인 말풍선 「%s%s %d개로 금 %d 입니다.」(0x48fde0)를 함께 띄우고
          // 수량이 바뀔 때마다 문구를 다시 쓴다. 「구입」 한 번으로 끝 — 뒤에 확인 상자는 없다 [확인: 영상 23~33s, D-S7/D-S8].
          const balloon = merchantBalloon(host.stage, host, merchant, buyConfirmText(item.name, price, 1));
          let n: number | null;
          try {
            n = await merchantQuantityBox(host.stage, `구입수 ( 1 - ${maxQty} ):`, 1, maxQty, '구입', (q) => balloon.setText(q > 0 ? buyConfirmText(item.name, price, q) : buyUnitPriceText(item.name, price)));
          } finally {
            balloon.destroy();
          }
          if (n !== null) buyItem(state, row.itemId, n);
        } else {
          const pid = roster[personIdx]!;
          // 빼낸 장비를 넣을 칸이 없으면 값을 묻기 전에 창고 담당 장수가 알린다(`0x46a4ef`~`0x46a55e`). 빈 칸에 끼우는 것이면 막지 않는다.
          if (swapStorageFull(state, pid, row.itemId)) {
            await merchantSay(host, keepers?.storekeeper ?? 0, EQUIP_FULL_TEXT);
            return;
          }
          // 무기·방어구·보조구: 상인 말풍선 「%s%s 금 %d 입니다.\n구입해도 좋습니까?」(0x48fdb8) + 확인 상자(346) 「구입」 [확인: 코드 `0x46a5c6`~`0x46a60e`].
          const balloon = merchantBalloon(host.stage, host, merchant, buyConfirmText(item.name, price, null));
          let ok: boolean;
          try {
            ok = await merchantConfirmBox(host.stage, '구입', 9); // `0x46fd9d`. 도구의 수치 입력 320 은 구입이면 기다리지도 소리를 내지도 않는다(`0x47044e`).
          } finally {
            balloon.destroy();
          }
          if (ok) buyAndEquip(state, pid, row.itemId); // 고른 장수가 바로 장비한다(`0x46a821` → `0x46ad6b`)
        }
      } finally {
        busy = false;
        if (!closed) refresh();
      }
    };

    drawGold();
    drawRight();
    const quit = button(win.body, dx(197), dy(209), dx(41), dy(15), '종료', () => close());
    focus = win.setFocus(() => [quit.focus('quit'), pages.list().focus('list', 1), pages.tabBar.focus('tab', 1), person!.combo.focus('person', 1), person!.back.focus('back', 2), person!.next.focus('next', 2)]);
  });
}

export function openSellScreen(host: TownScreenHost): Promise<void> {
  return sellWindow(host, null).then(() => undefined);
}

/**
 * 창고 200칸이 가득 찬 채 새 장비를 얻었을 때의 매각 창(`0x471136`, 초기화 `0x471263`): 새 장비가 목록 맨 위에 끼고, 탭과 「종료」·닫기가 꺼져 있어
 * 하나를 팔아야 닫힌다. 돌려주는 값 = 새 장비를 팔았는가(그러면 창고에 넣지 않는다, `0x471214`).
 */
export function openForcedSellScreen(host: TownScreenHost, unstored: UnstoredCopy): Promise<boolean> {
  return sellWindow(host, unstored);
}

/** 창 앞의 안내(`0x40dc0a`). */
export const STORAGE_FULL_TEXT = '창고가 꽉 차 있습니다.\n장비품을 하나 매각해 주십시오.';

export interface UnstoredCopy {
  itemId: number;
  level: number;
  exp: number;
}

function sellWindow(host: TownScreenHost, unstored: UnstoredCopy | null): Promise<boolean> {
  return new Promise((resolve) => {
    const state = host.state;
    const finish = (soldNew: boolean): void => {
      win.destroy();
      resolve(soldNew);
    };
    const close = (): void => {
      if (!unstored) finish(false);
    };
    const win = makeWindow(host.stage, '매각', 313, 227, 640, 480, { onClose: close, closeDisabled: !!unstored, enter: close, escape: close });
    groupBox(win.body, dx(3), dy(2), dx(307), dy(204), '창고 일람');
    const left = new Container();
    win.body.addChild(left);
    const goldLayer = new Container();
    win.body.addChild(goldLayer);
    let focus: DialogFocus | null = null;
    const pages = shopPages(host, left, {
      w: 302,
      listW: [298, 188], // 무기 목록 1457·도구 목록 1003 의 폭 [확인]
      cols: [LIST_COLUMNS.sellWeapons, LIST_COLUMNS.sellTools],
      rows: (t) => (unstored && t === 0 ? [unstoredSellRow(state, unstored), ...sellRows(state, 0)] : sellRows(state, t)),
      onTab: () => focus?.refresh(),
      onActivate: (r) => void doSell(r),
    });
    if (unstored) pages.tabBar.view.eventMode = 'none';
    const drawGold = (): void => {
      for (const c of goldLayer.removeChildren()) c.destroy({ children: true });
      goldBox(goldLayer, 189, 216, 28, 213, state.gold);
    };
    const refresh = (): void => {
      pages.refill();
      drawGold();
    };

    let busy = false;
    const doSell = async (row: ItemRow): Promise<void> => {
      if (busy) return;
      let sold = false;
      const item = state.items[row.itemId];
      if (!item) return;
      const kind = itemKind(item);
      const unit = sellPrice(item, kind === 'weapon' || kind === 'armor' ? row.level : 0);
      if (unit === null) return;
      playDialogSound(0); // `0x46d476`·`0x46d70d` → `0x467374`
      busy = true;
      try {
        const merchant = shopKeepers(state.shops, state.scenarioN)?.merchant ?? 0;
        let qty = 1;
        // 「매각」 단추의 SE10: 장비 `0x46fdad`, 도구 `0x47046a`.
        if (kind === 'consumable') {
          // 수치 입력(`0x46d56e`, 1 ~ 가진 수) 하나로 끝난다 — 뒤에 확인 상자는 없다. 말풍선 = 0x48fe10, 빈 칸이면 0x48fe78.
          const have = bagCount(state, row.itemId);
          const balloon = merchantBalloon(host.stage, host, merchant, sellQuantityText(item.name, unit, 1));
          try {
            const n = await merchantQuantityBox(host.stage, `매각수 ( 1 - ${have} ):`, 1, have, '매각', (q) => balloon.setText(sellQuantityText(item.name, unit, q)), 10);
            if (n === null) return;
            qty = n;
          } finally {
            balloon.destroy();
          }
        } else if (unstored) {
          // 전투 중이거나 마을 단추판이 없으면(`0x46fa37`~`0x46fa4c`) 말풍선 없이 같은 문구의 예/아니오 상자(340, 제목 0x48ff88)다 —
          // 창고가 가득 차 연 창은 그 경우이고, 이때는 SE10 도 없다.
          const icon = (await host.messageIcon?.()) ?? null;
          if ((await messageBox(host.stage, { title: '매각', text: sellConfirmText(item, row.level, unit), buttons: ['예', '아니오'], icon }).answer) !== 0) return;
        } else {
          const balloon = merchantBalloon(host.stage, host, merchant, sellConfirmText(item, row.level, unit));
          try {
            if (!(await merchantConfirmBox(host.stage, '매각', 10))) return;
          } finally {
            balloon.destroy();
          }
        }
        const r = row.unstored ? sellUnstored(state, row.itemId, row.level) : sellItem(state, row.itemId, qty, row.level, row.exp);
        sold = r.ok;
        if (r.gift !== undefined) {
          drawGold();
          const gift = state.items[r.gift];
          const text = sellGiftText(item.name, row.level, gift?.name ?? '');
          if (unstored) await messageBox(host.stage, { title: '확인', text, buttons: ['OK'], icon: (await host.messageIcon?.()) ?? null }).answer;
          else await merchantSay(host, merchant, text);
        }
      } finally {
        busy = false;
      }
      if (unstored && sold) finish(!!row.unstored);
      else {
        refresh();
        if (sold) focus?.focus('list'); // 목록을 다시 채우고 초점을 준다(`0x46d43e`)
      }
    };

    drawGold();
    const quit = button(win.body, dx(257), dy(209), dx(50), dy(15), '종료', close);
    quit.setEnabled(!unstored);
    // 새 장비를 넣느라 연 창은 종료와 탭이 꺼져 있어(`0x47130a`·`0x47139f`) 처음 초점이 목록이고 Tab 으로도 떠나지 않는다.
    focus = win.setFocus(() => [quit.focus('quit'), pages.list().focus('list', 1), { ...pages.tabBar.focus('tab', 1), enabled: () => !unstored }]);
  });
}
