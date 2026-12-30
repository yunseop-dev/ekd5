// 장비 대화상자(RT_DIALOG 328, 391×225 DLU) [확인: EKD5.EXE 리소스·열 구성 `0x46dc9c`].
// 왼쪽 「창고 일람」 목록(이름·속성·Lv·Exp·효과·장비 ○/×). 오른쪽: 장수 콤보·Lv·얼굴·능력치 8종(+미리보기)·무기/방어구/보조 칸·
// 앞의 장수로/다음 장수로. 아래 종료.
// 콤보 줄은 「조조　　군웅」처럼 이름 + 병과(영상 2409s, D36) [확인].
// 목록 줄에 마우스를 올리면 미리보기(`0x46a3bb`), 한 번 누르면 그 장수에게 장비(`0x46dcfb`, 원래 장비는 창고로), 오른쪽 단추 = 아이템 정보.
// 장비할 수 없는 줄은 눌러도 아무 일도 없다. 오른쪽 장비 칸을 누르면 해제(창고로), 오른쪽 단추 = 아이템 정보.
// 장비 칸에 마우스를 올리면 제목이 강조되고 그 장비를 뺀 능력치가 보인다(`0x46dea9`). 구입 창(327)에는 이 동작이 없다(표 0x490394 가 빈 함수).
import { Container, Graphics, Rectangle, type FederatedPointerEvent } from 'pixi.js';
import { effectiveEquip, equipItem, personClassId, unequipItem } from '../../town/inventory.js';
import { canPersonClassEquip, equipSlotOf } from '../../town/items.js';
import { shopKeepers } from '../../town/shop.js';
import { personSheet, rosterIds, sheetWithoutSlot } from '../../town/personSheet.js';
import { COLUMNS, type ItemRow, LIST_COLUMNS, equipBagRows, itemRowColors, itemRowCompare } from '../../town/shopModel.js';
import type { PersonEquip } from '../../vm/state.js';
import { itemInfoData, openItemInfo } from '../itemInfo.js';
import type { DialogFocus } from './dialogFocus.js';
import type { TownScreenHost } from './host.js';
import { type EquipPanelSlot, equipStatsPanel, facePanel } from './personPanel.js';
import { EQUIP_FULL_TEXT, merchantSay } from './shopWidgets.js';
import { TITLE_H, alertBox, button, combo, dx, dy, groupBox, label, listView, makeWindow, playDialogSound, sunken, type Button, type Combo, type ListRow } from './winKit.js';

function previewWith(host: TownScreenHost, personId: number, row: ItemRow): PersonEquip | null {
  const state = host.state;
  const item = state.items[row.itemId];
  if (!item) return null;
  const slot = equipSlotOf(item);
  if (!slot) return null;
  if (state.classes.length > 0 && !canPersonClassEquip(state.classes, personClassId(state, personId), item)) return null;
  const cur = { ...effectiveEquip(state, personId) };
  if (slot === 'weapon') return { ...cur, weaponId: row.itemId, weaponLevel: row.level };
  if (slot === 'armor') return { ...cur, armorId: row.itemId, armorLevel: row.level };
  return { ...cur, accessoryId: row.itemId };
}

export function openEquipScreen(host: TownScreenHost): Promise<void> {
  return new Promise((resolve) => {
    const state = host.state;
    const close = (): void => {
      win.destroy();
      resolve();
    };
    const win = makeWindow(host.stage, '장비', 391, 225, 640, 480, { escape: close });
    const roster = rosterIds(state);
    let personIdx = 0;
    let preview: ItemRow | null = null;
    groupBox(win.body, dx(3), dy(1), dx(233), dy(199), '창고 일람');
    win.body.addChild(sunken(new Graphics(), dx(240), dy(1), 2, dy(224)));
    const right = new Container();
    win.body.addChild(right);
    let stats = new Container();
    /** 강조된 장비 칸(`[+0x28]`)과 지금 커서 밑의 칸. 아이템 정보·알림이 떠 있는 동안에는 강조가 그대로다(`0x46c71b`·`0x46c76c`). */
    let hoverSlot: EquipPanelSlot | null = null;
    let slotUnder: EquipPanelSlot | null = null;
    let popups = 0;
    const drawStats = (): void => {
      for (const c of stats.removeChildren()) c.destroy({ children: true });
      const pid = roster[personIdx]!;
      const sheet = personSheet(state, pid);
      const pe = preview ? previewWith(host, pid, preview) : null;
      equipStatsPanel(host, stats, 0, sheet, pe ? personSheet(state, pid, pe) : null, hoverSlot && { slot: hoverSlot, without: preview ? sheet : sheetWithoutSlot(state, sheet, hoverSlot) });
    };
    const syncHover = (): void => {
      if (popups > 0 || slotUnder === hoverSlot) return;
      hoverSlot = slotUnder;
      preview = null;
      drawStats();
    };
    const whilePopup = (p: Promise<unknown>): void => {
      popups += 1;
      void p.finally(() => {
        popups -= 1;
        if (!stats.destroyed) syncHover();
      });
    };

    const cols = LIST_COLUMNS.equipBag.map((k) => COLUMNS[k]);
    const toRows = (): ListRow<ItemRow>[] =>
      equipBagRows(state, roster[personIdx]!).map((r) => ({ cells: r.cells, icon: host.itemIcon(r.itemId, 16), colors: itemRowColors(LIST_COLUMNS.equipBag, r), enabled: r.enabled, data: r }));

    let person: Combo | null = null;
    let back: Button | null = null;
    let next: Button | null = null;
    let focus: DialogFocus | null = null;
    const drawRight = (): void => {
      for (const c of right.removeChildren()) c.destroy({ children: true });
      const pid = roster[personIdx]!;
      person = combo(right, win.body, dx(247), dy(6), dx(95), roster.map((id) => `${state.personName(id).padEnd(4, '\u3000')}${personSheet(state, id).className}`), personIdx, (i) => {
        personIdx = i;
        preview = null;
        list.setRows(toRows());
        drawRight();
      }, true);
      const sheet = personSheet(state, pid);
      right.addChild(label('Lv', dx(347), dy(8)), label(String(sheet.level), dx(359), dy(8), { align: 'right', w: dx(9) }));
      facePanel(host, right, 256, 22, pid);
      stats = new Container();
      right.addChild(stats);
      drawStats();
      back = button(right, dx(248), dy(207), dx(50), dy(14), '앞의 장수로', () => {
        personIdx = (personIdx + roster.length - 1) % roster.length;
        preview = null;
        list.setRows(toRows());
        drawRight();
      });
      next = button(right, dx(298), dy(207), dx(50), dy(14), '다음 장수로', () => {
        personIdx = (personIdx + 1) % roster.length;
        preview = null;
        list.setRows(toRows());
        drawRight();
      });
      focus?.refresh();
    };

    const refresh = (): void => {
      preview = null;
      list.setRows(toRows());
      drawRight();
    };

    const list = listView<ItemRow>(win.body, dx(7), dy(12), dx(224), dy(183), cols, {
      compare: itemRowCompare(state, LIST_COLUMNS.equipBag),
      onSelect: (r) => {
        preview = r;
        drawRight();
      },
      onActivate: (r) => {
        const res = equipItem(state, roster[personIdx]!, r.itemId, r.level, r.exp);
        if (res.ok) playDialogSound(9, 1); // `0x46dd83`(장비했을 때만)
        else void alertBox(host.stage, '장비', res.reason ?? '');
        refresh();
      },
      onInfo: (r) => void openItemInfo(host, itemInfoData(state.items, state.classes, state.imsg, r.itemId, r.level, r.exp ?? 0)),
    });
    list.setRows(toRows());
    drawRight();
    // 장비 칸(무기 22·방어구 86·보조 150 DLU)을 누르면 해제. 다시 그려도 커서 밑 칸이 바뀌지 않게 판정은 한 번만 만든다.
    const slots: [EquipPanelSlot, number, number][] = [
      ['weapon', 22, 63],
      ['armor', 86, 63],
      ['aux', 150, 53],
    ];
    for (const [slot, y, h] of slots) {
      const hit = new Container();
      hit.label = `equip-slot-${slot}`;
      hit.position.set(dx(309), dy(y));
      hit.hitArea = new Rectangle(0, 0, dx(79), dy(h));
      hit.eventMode = 'static';
      hit.cursor = 'pointer';
      // 목록 스크롤 막대 등을 끌고 지나가는 동안에는 그쪽이 마우스를 잡고 있어 올림이 없다. 놓은 뒤 움직이면 따라온다.
      const enter = (e: FederatedPointerEvent): void => {
        if (e.buttons & 1 || slotUnder === slot) return;
        slotUnder = slot;
        syncHover();
      };
      hit.on('pointerover', enter);
      hit.on('pointermove', enter);
      hit.on('pointerout', () => {
        if (slotUnder === slot) slotUnder = null;
        syncHover();
      });
      hit.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        const pid = roster[personIdx]!;
        if (e.button === 2) {
          // 오른쪽 단추 = 낀 아이템의 정보, 빈 칸은 조용하다(`0x46c88b`).
          const it = personSheet(state, pid)[slot];
          if (it) whilePopup(openItemInfo(host, itemInfoData(state.items, state.classes, state.imsg, it.itemId, it.level, it.exp)));
          return;
        }
        const r = unequipItem(state, pid, slot);
        // 풀었으면 SE01(`0x46dfd5`), 창고가 꽉 찼으면 SE00 뒤 알림(`0x46dfb9`), 빈 칸은 조용하다(`0x46df9a`).
        if (r.ok) playDialogSound(1);
        else if (r.reason === EQUIP_FULL_TEXT) playDialogSound(0);
        // 빈 칸이 없으면 창고 담당 장수가 알린다(`0x46a414`). 말풍선 자리는 구입 창과 같게 둔다 [추정].
        if (r.reason === EQUIP_FULL_TEXT) {
          const y = Math.round(host.stage.toLocal(win.body.getGlobalPosition()).y - 3 - TITLE_H + 37);
          whilePopup(merchantSay(host, shopKeepers(state.shops, state.scenarioN)?.storekeeper ?? 0, y, EQUIP_FULL_TEXT));
        }
        refresh();
      });
      win.body.addChild(hit);
    }
    const quit = button(win.body, dx(191), dy(206), dx(41), dy(15), '종료', close);
    focus = win.setFocus(() => [person!.focus('person'), back!.focus('back', 1), next!.focus('next', 1), quit.focus('quit', 2), list.focus('list', 2)]);
  });
}
