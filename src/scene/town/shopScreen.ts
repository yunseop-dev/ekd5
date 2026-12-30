// 구입(RT_DIALOG 327, 395×227 DLU)·매각(329, 313×227 DLU) 대화상자 [확인: EKD5.EXE 리소스, 목록 열·칸 글자는 town/shopModel.ts].
// 구입: 왼쪽 「상품 일람」 탭(무기상/도구상) + 목록, 소지금·종료. 오른쪽 장수 콤보·Lv·얼굴·능력치 8종(+미리보기)·장비 3칸·뒤로/다음.
// 매각: 「창고 일람」 탭(무기상/도구상) + 목록, 소지금·종료.
// 구입: 목록 줄에 마우스를 올리면(줄 전체 파란 띠) 오른쪽에 그 상품을 장비했을 때의 능력치 차이를 보이고(`0x46a3bb`), 한 번 누르면
// 상인(담당 장수) 말풍선 + 수치 입력(도구, 수량에 따라 문구가 바뀜)·확인 상자(장비) → 「구입」 한 번으로 거래(`0x46a4e0`~`0x46a6f9`).
// 매각: 한 번 누르면 상인 말풍선 + 확인 상자(장비 `0x46d030`)·수치 입력(도구 `0x46d4e7`) → 거래. Lv 3 일반 장비를 팔면 열매를 덤으로 받는다(`0x40d989`).
import { Container, Graphics } from 'pixi.js';
import { MAX_TOOL_COUNT, bagCount, buyItem, effectiveEquip, sellItem, sellUnstored, storageFullFor } from '../../town/inventory.js';
import { buyPrice, canPersonClassEquip, equipSlotOf, itemKind, sellPrice } from '../../town/items.js';
import { personClassId } from '../../town/inventory.js';
import { buyConfirmText, buyUnitPriceText, sellConfirmText, sellGiftText, sellQuantityText, shopKeepers, topicParticle } from '../../town/shop.js';
import { personSheet, rosterIds } from '../../town/personSheet.js';
import { COLUMNS, type ColumnKind, type ItemRow, LIST_COLUMNS, buyRows, itemRowColors, itemRowCompare, sellRows, unstoredSellRow } from '../../town/shopModel.js';
import type { PersonEquip } from '../../vm/state.js';
import { itemInfoData, openItemInfo } from '../itemInfo.js';
import type { TownScreenHost } from './host.js';
import type { DialogFocus } from './dialogFocus.js';
import { type ShopPersonPanel, shopPersonPanel } from './shopPersonPanel.js';
import { EQUIP_FULL_TEXT, iconTabs, merchantBalloon, merchantConfirmBox, merchantQuantityBox, merchantSay } from './shopWidgets.js';
import { C, TITLE_H, alertBox, button, dx, dy, groupBox, label, listView, makeWindow, playDialogSound, sunken, tabs, type ListRow, type ListView, type Tabs } from './winKit.js';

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
    let closed = false;
    const close = (): void => {
      if (closed) return;
      closed = true;
      win.destroy();
      resolve();
    };
    // 제목 막대 오른쪽 × 단추(대화상자 style WS_SYSMENU) = 종료 [확인: 영상 12s, D-S4].
    const win = makeWindow(host.stage, '구입', 395, 227, 640, 480, { onClose: () => close(), enter: close, escape: close });
    const roster = rosterIds(state);
    const rosterItems = roster.map((id) => ({ name: state.personName(id), cls: personSheet(state, id).className }));
    let personIdx = 0;
    let tab: 0 | 1 = 0;
    let previewItem: number | null = null;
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

    let list: ListView<ItemRow> | null = null;
    let tabBar: Pick<Tabs, 'setActive' | 'focus'> | null = null;
    let person: ShopPersonPanel | null = null;
    let focus: DialogFocus | null = null;
    const buyListRows = (): ListRow<ItemRow>[] => toListRows(host, tab === 0 ? LIST_COLUMNS.buyWeapons : LIST_COLUMNS.buyTools, buyRows(state, tab, roster[personIdx]!));
    const buildList = (): void => {
      for (const c of left.removeChildren()) c.destroy({ children: true });
      const icons = [host.commandIcon?.(0) ?? null, host.commandIcon?.(2) ?? null];
      tabBar = iconTabs(left, dx(5), dy(11), dx(233), dy(192), SHOP_TAB_TITLES, icons, (i) => {
        tab = i as 0 | 1;
        previewItem = null;
        buildList();
        drawRight();
      });
      tabBar.setActive(tab);
      const cols = (tab === 0 ? LIST_COLUMNS.buyWeapons : LIST_COLUMNS.buyTools).map((k) => COLUMNS[k]);
      // 무기상 목록 1457 은 229 DLU. 도구상 목록 1003 은 리소스상 189 DLU 지만 원작 화면(20s·1633s)에서는 무기상과 같은 폭으로
      // 이름·효능·효과·재고·가격 5칸이 가로 스크롤 없이 다 보인다(D-S5/B09) — 같은 폭(229)으로 그린다 [확인: 영상, 크기 조정 코드 미확인].
      list = listView<ItemRow>(left, dx(7), dy(26), dx(229), dy(175), cols, {
        onSelect: (r) => {
          previewItem = r ? r.itemId : null;
          drawRight();
        },
        onActivate: (r) => void doBuy(r),
        onInfo: (r) => showInfo(host, r),
        compare: itemRowCompare(state, tab === 0 ? LIST_COLUMNS.buyWeapons : LIST_COLUMNS.buyTools),
      });
      list.setRows(buyListRows());
    };

    const drawGold = (): void => {
      for (const c of goldLayer.removeChildren()) c.destroy({ children: true });
      goldBox(goldLayer, 135, 161, 27, 213, state.gold);
    };

    const drawRight = (): void => {
      for (const c of right.removeChildren()) c.destroy({ children: true });
      const pid = roster[personIdx]!;
      const sheet = personSheet(state, pid);
      // 미리보기(장비 뒤 차이)는 무기상 탭에서만 — 도구상 탭은 장수 칸 전체가 꺼진다(D-S6).
      const pe = tab === 0 && previewItem !== null ? previewEquip(host, pid, previewItem) : null;
      person = shopPersonPanel(host, right, win.body, {
        roster: rosterItems,
        index: personIdx,
        sheet,
        preview: pe ? personSheet(state, pid, pe) : null,
        enabled: tab === 0,
        onPerson: (i) => {
          if (i < 0 || i >= roster.length || i === personIdx) return;
          personIdx = i;
          list?.setRows(buyListRows());
          drawRight();
        },
      });
      focus?.refresh();
    };

    const refresh = (): void => {
      list?.setRows(buyListRows());
      drawGold();
      drawRight();
    };

    /** 구입 창 틀의 화면 자리(말풍선·수치 입력 상자를 영상과 같은 상대 자리에 두려고). */
    const frameOrigin = (): { x: number; y: number } => {
      const p = win.body.getGlobalPosition();
      const s = host.stage.toLocal(p);
      return { x: s.x - 3, y: s.y - 3 - TITLE_H };
    };

    const doBuy = async (row: ItemRow): Promise<void> => {
      if (busy) return;
      const item = state.items[row.itemId];
      if (!item) return;
      const price = buyPrice(item);
      if (price === null) return;
      playDialogSound(0); // 살 수 있는 줄을 누르면(`0x46a4b1`·`0x46abd0` → `0x467374`)
      const merchant = shopKeepers(state.shops, state.scenarioN)?.merchant ?? 0;
      const o = frameOrigin();
      // 상인 말풍선(448×96, 얼굴 왼쪽): 영상 27s 에서 구입 창 틀 기준 (−5, +37) ≈ 대사창 왼쪽 자리 x 16 [추정: 자리].
      const bx = 16;
      const by = Math.round(o.y + 37);
      // 수치 입력·확인 상자: 영상 27s 에서 구입 창 틀 기준 (+198, +138) [추정: 자리].
      const qx = Math.round(o.x + 198);
      const qy = Math.round(o.y + 138);
      busy = true;
      try {
        if (itemKind(item) === 'consumable') {
          const maxQty = Math.min(MAX_TOOL_COUNT - bagCount(state, row.itemId), Math.floor(state.gold / price));
          if (maxQty <= 0) {
            await alertBox(host.stage, '구입', `${item.name}${topicParticle(item.name)} 창고에 충분히 있습니다.\n구입할 필요는 없습니다.`); // 0x48ff08
            return;
          }
          // 수치 입력(320, 「구입수 ( 1 - n ):」 0x48ff90)과 상인 말풍선 「%s%s %d개로 금 %d 입니다.」(0x48fde0)를 함께 띄우고
          // 수량이 바뀔 때마다 문구를 다시 쓴다. 「구입」 한 번으로 끝 — 뒤에 확인 상자는 없다 [확인: 영상 23~33s, D-S7/D-S8].
          const balloon = merchantBalloon(host.stage, host, merchant, bx, by, buyConfirmText(item.name, price, 1));
          let n: number | null;
          try {
            n = await merchantQuantityBox(host.stage, qx, qy, `구입수 ( 1 - ${maxQty} ):`, 1, maxQty, '구입', (q) => balloon.setText(q > 0 ? buyConfirmText(item.name, price, q) : buyUnitPriceText(item.name, price)));
          } finally {
            balloon.destroy();
          }
          if (n === null) return;
          const r = buyItem(state, row.itemId, n);
          if (!r.ok) await alertBox(host.stage, '구입', r.reason ?? '구입할 수 없습니다.');
        } else {
          // 창고가 가득이면 값을 묻기 전에 창고 담당 장수가 알린다(`0x46a516`~`0x46a55e`).
          if (storageFullFor(state, row.itemId)) {
            await merchantSay(host, shopKeepers(state.shops, state.scenarioN)?.storekeeper ?? 0, by, EQUIP_FULL_TEXT);
            return;
          }
          // 무기·방어구·보조구: 상인 말풍선 「%s%s 금 %d 입니다.\n구입해도 좋습니까?」(0x48fdb8) + 확인 상자(346) 「구입」 [확인: 코드 `0x46a5c6`~`0x46a60e`].
          const balloon = merchantBalloon(host.stage, host, merchant, bx, by, buyConfirmText(item.name, price, null));
          let ok: boolean;
          try {
            ok = await merchantConfirmBox(host.stage, qx, qy, '구입');
          } finally {
            balloon.destroy();
          }
          if (!ok) return;
          playDialogSound(9); // 확인 상자 346 의 「구입」(`0x46fd9d`). 도구의 수치 입력 320 은 구입이면 내지 않는다(`0x47044e`).
          const r = buyItem(state, row.itemId, 1);
          if (!r.ok) await alertBox(host.stage, '구입', r.reason ?? '구입할 수 없습니다.');
        }
      } finally {
        busy = false;
        if (!closed) refresh();
      }
    };

    buildList();
    drawGold();
    drawRight();
    const quit = button(win.body, dx(197), dy(209), dx(41), dy(15), '종료', () => close());
    focus = win.setFocus(() => [quit.focus('quit'), list!.focus('list', 1), tabBar!.focus('tab', 1), person!.combo.focus('person', 1), person!.back.focus('back', 2), person!.next.focus('next', 2)]);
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
    const win = makeWindow(host.stage, '매각', 313, 227, 640, 480, { enter: close, escape: close });
    let tab: 0 | 1 = 0;
    groupBox(win.body, dx(3), dy(2), dx(307), dy(204), '창고 일람');
    const left = new Container();
    win.body.addChild(left);
    const goldLayer = new Container();
    win.body.addChild(goldLayer);
    let list: ReturnType<typeof listView<ItemRow>> | null = null;
    let tabBar: Tabs | null = null;
    let focus: DialogFocus | null = null;
    const sellListRows = (): ListRow<ItemRow>[] => toListRows(host, tab === 0 ? LIST_COLUMNS.sellWeapons : LIST_COLUMNS.sellTools, unstored ? [unstoredSellRow(state, unstored), ...sellRows(state, 0)] : sellRows(state, tab));

    const buildList = (): void => {
      for (const c of left.removeChildren()) c.destroy({ children: true });
      tabBar = tabs(left, dx(5), dy(11), dx(302), dy(192), SHOP_TAB_TITLES, (i) => {
        tab = i as 0 | 1;
        buildList();
        focus?.refresh();
      });
      tabBar.setActive(tab);
      if (unstored) tabBar.view.eventMode = 'none';
      const cols = (tab === 0 ? LIST_COLUMNS.sellWeapons : LIST_COLUMNS.sellTools).map((k) => COLUMNS[k]);
      // 무기 목록 1457 은 298 DLU, 도구 목록 1003 은 188 DLU 폭 [확인].
      list = listView<ItemRow>(left, dx(7), dy(26), dx(tab === 0 ? 298 : 188), dy(175), cols, {
        onActivate: (r) => void doSell(r),
        onInfo: (r) => showInfo(host, r),
        compare: itemRowCompare(state, tab === 0 ? LIST_COLUMNS.sellWeapons : LIST_COLUMNS.sellTools),
      });
      list.setRows(sellListRows());
    };
    const drawGold = (): void => {
      for (const c of goldLayer.removeChildren()) c.destroy({ children: true });
      goldBox(goldLayer, 189, 216, 28, 213, state.gold);
    };
    const refresh = (): void => {
      list?.setRows(sellListRows());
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
        // 자리는 구입 창과 같게 둔다 [추정].
        const p = host.stage.toLocal(win.body.getGlobalPosition());
        const by = Math.round(p.y - 3 - TITLE_H + 37);
        const qx = Math.round(p.x - 3 + 150);
        const qy = Math.round(p.y - 3 - TITLE_H + 138);
        let qty = 1;
        if (kind === 'consumable') {
          // 수치 입력(`0x46d56e`, 1 ~ 가진 수) 하나로 끝난다 — 뒤에 확인 상자는 없다. 말풍선 = 0x48fe10, 빈 칸이면 0x48fe78.
          const have = bagCount(state, row.itemId);
          const balloon = merchantBalloon(host.stage, host, merchant, 16, by, sellQuantityText(item.name, unit, 1));
          try {
            const n = await merchantQuantityBox(host.stage, qx, qy, `매각수 ( 1 - ${have} ):`, 1, have, '매각', (q) => balloon.setText(sellQuantityText(item.name, unit, q)));
            if (n === null) return;
            qty = n;
          } finally {
            balloon.destroy();
          }
        } else {
          const balloon = merchantBalloon(host.stage, host, merchant, 16, by, sellConfirmText(item, row.level, unit));
          try {
            if (!(await merchantConfirmBox(host.stage, qx, qy, '매각'))) return;
          } finally {
            balloon.destroy();
          }
        }
        // 「매각」 단추: 장비 `0x46fdad`, 도구 `0x47046a`. 전투 중이거나 마을 단추판이 없으면(`0x46fa37`~`0x46fa4c`) 보통 예/아니오 상자(340)라 나지 않는다 —
        // 창고가 가득 차 연 창은 그 경우다.
        if (!unstored) playDialogSound(10);
        const r = row.unstored ? sellUnstored(state, row.itemId, row.level) : sellItem(state, row.itemId, qty, row.level, row.exp);
        sold = r.ok;
        if (!r.ok) await alertBox(host.stage, '매각', r.reason ?? '매각할 수 없습니다.');
        else if (r.gift !== undefined) {
          drawGold();
          const gift = state.items[r.gift];
          await merchantSay(host, merchant, by, sellGiftText(item.name, row.level, gift?.name ?? ''));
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

    buildList();
    drawGold();
    const quit = button(win.body, dx(257), dy(209), dx(50), dy(15), '종료', close);
    quit.setEnabled(!unstored);
    // 새 장비를 넣느라 연 창은 종료와 탭이 꺼져 있어(`0x47130a`·`0x47139f`) 처음 초점이 목록이고 Tab 으로도 떠나지 않는다.
    focus = win.setFocus(() => [quit.focus('quit'), list!.focus('list', 1), { ...tabBar!.focus('tab', 1), enabled: () => !unstored }]);
  });
}
