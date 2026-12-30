// 장비 창 장비 칸 마우스 올림: 제목 강조(`0x46de1a`)와 그 장비를 뺀 능력치(`0x46dea9` → `0x46aeab`). 구입 창에는 없다(`0x4750b0` 빈 함수).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Container, type FederatedPointerEvent, type Rectangle, Text } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildEquipment, equipBonus } from '../../src/battle/items.js';
import { parseMaster } from '../../src/data/master.js';
import { openEquipScreen } from '../../src/scene/town/equipScreen.js';
import type { TownScreenHost } from '../../src/scene/town/host.js';
import { openBuyScreen } from '../../src/scene/town/shopScreen.js';
import { diffText } from '../../src/scene/town/personPanel.js';
import { C, dx } from '../../src/scene/town/winKit.js';
import { type PersonSheet, personSheet, previewItem, previewSheet, SHEET_STATS, toEquipState } from '../../src/town/personSheet.js';
import { grantItem, unequipItem } from '../../src/town/inventory.js';
import { shopStock } from '../../src/town/shop.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

const all = (c: Container): Container[] => [c, ...c.children.flatMap((k) => all(k as Container))];
const texts = (c: Container): Text[] => all(c).filter((t): t is Text => t instanceof Text);
const fire = (c: Container, type: string, button = 0): void => void c.emit(type as 'pointertap', { button, global: { x: 0, y: 0 }, stopPropagation: () => undefined } as unknown as FederatedPointerEvent);
const flush = () => new Promise((r) => setTimeout(r, 0));

describe.skipIf(!hasDataDir)('장비 칸 마우스 올림(실제 DATA.E5)', () => {
  beforeEach(() => void vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40));
  afterEach(() => void vi.restoreAllMocks());

  const make = () => {
    const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
    const m = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
    const state = new GameState();
    state.loadPersons(m.persons);
    state.loadItems(m.items);
    state.loadBattleData(m.classes, m.moveTable, null);
    state.shops = m.shops;
    state.scenarioN = 2;
    state.partyMembers.add(1);
    const stage = new Container();
    const host = { stage, state, itemIcon: async () => null, faceTexture: () => undefined, unitTexture: async () => null, unitPalette: () => [], paletteColor: () => null } as TownScreenHost;
    return { state, stage, host };
  };
  const slot = (stage: Container, k: string): Container => all(stage).find((c) => c.label === `equip-slot-${k}`)!;
  /** 강조된 제목들. */
  const lit = (stage: Container): string[] => texts(stage).filter((t) => /^(무기|방어구|보조): /.test(t.text) && t.style.fill === C.selectText).map((t) => t.text.split(':')[0]!);
  /** 능력치 줄: [값, 차이]. */
  const rows = (stage: Container): Record<string, string[]> => {
    const ts = texts(stage);
    return Object.fromEntries(
      SHEET_STATS.map((s) => {
        const y = ts.find((t) => t.text === s.label)!.y;
        return [s.key, ts.filter((t) => t.y === y && t.text !== s.label && /^[+-]?\d+$/.test(t.text) && t.x > 400 && t.x < 470).map((t) => t.text)];
      }),
    );
  };
  const plain = (s: PersonSheet) => Object.fromEntries(SHEET_STATS.map((k) => [k.key, [String(s[k.key])]]));

  it('올리면 그 칸만 강조하고 장비를 뺀 값과 차이를 보이며, 떠나면 되돌린다', async () => {
    const { state, stage, host } = make();
    void openEquipScreen(host);
    await flush();
    const now = personSheet(state, 0);
    expect(now.weapon).toBeTruthy();
    expect([lit(stage), rows(stage)]).toEqual([[], plain(now)]);
    for (const [k, name] of [['weapon', '무기'], ['armor', '방어구'], ['aux', '보조']] as const) {
      fire(slot(stage, k), 'pointerover');
      const next = previewSheet(state, now, k, null);
      const want = Object.fromEntries(SHEET_STATS.map((s) => {
        const d = (next[s.key] as number) - (now[s.key] as number);
        return [s.key, d === 0 ? [String(now[s.key])] : [String(next[s.key]), String(d)]];
      }));
      expect([lit(stage), rows(stage)]).toEqual([[name], want]);
      fire(slot(stage, k), 'pointerout');
      expect([lit(stage), rows(stage)]).toEqual([[], plain(now)]);
    }
    expect(previewSheet(state, now, 'weapon', null).atk).toBeLessThan(now.atk);
    // 왼쪽 단추를 누른 채(스크롤 막대를 끄는 중) 지나가면 강조하지 않는다.
    slot(stage, 'weapon').emit('pointerover', { buttons: 1 } as FederatedPointerEvent);
    expect(lit(stage)).toEqual([]);
    slot(stage, 'weapon').emit('pointermove', { buttons: 0 } as FederatedPointerEvent);
    expect(lit(stage)).toEqual(['무기']);
  });

  it('올린 채로 해제하면 빈 칸이 되어 제목만 강조된다. 아이템 정보가 떠 있는 동안에는 강조가 남는다', async () => {
    const { state, stage, host } = make();
    void openEquipScreen(host);
    await flush();
    fire(slot(stage, 'weapon'), 'pointerover');
    fire(slot(stage, 'weapon'), 'pointertap', 2);
    fire(slot(stage, 'weapon'), 'pointerout');
    expect(lit(stage)).toEqual(['무기']);
    const ok = all(stage).filter((c) => c.listenerCount('pointerup') && c.children.some((t) => t instanceof Text && t.text === '확인')).at(-1)!;
    fire(ok, 'pointerdown');
    fire(ok, 'pointerup');
    await flush();
    expect(lit(stage)).toEqual([]);

    fire(slot(stage, 'weapon'), 'pointerover');
    fire(slot(stage, 'weapon'), 'pointertap');
    const bare = personSheet(state, 0);
    expect(bare.weapon).toBeNull();
    expect([lit(stage), rows(stage), texts(stage).some((t) => t.text === '무기: 없음')]).toEqual([['무기'], plain(bare), true]);
  });

  it('구입 창의 장비 칸은 마우스를 올려도 아무 일이 없다', async () => {
    const { stage, host } = make();
    void openBuyScreen(host);
    await flush();
    const slots = all(stage).filter((c) => c.listenerCount('pointertap') && c.children.length === 0 && Math.round((c.hitArea as Rectangle | null)?.width ?? 0) === dx(79));
    expect(slots.length).toBeGreaterThan(0);
    const before = texts(stage).map((t) => t.text);
    for (const c of slots) fire(c, 'pointerover');
    expect([lit(stage), texts(stage).map((t) => t.text)]).toEqual([[], before]);
  });

  it('목록 줄에 올리면 장비 창·구입 창 모두 값은 바뀐 뒤의 값, 차이는 검은 글씨다(`0x46a3bb` → `0x46aeab`)', async () => {
    const run = async (openIt: (h: TownScreenHost) => Promise<void>, ready: (s: GameState) => { item: number; row: number }): Promise<void> => {
      const { state, stage, host } = make();
      const { item, row } = ready(state);
      void openIt(host);
      await flush();
      const now = personSheet(state, 0);
      const next = previewItem(state, now, item, 1)!;
      expect(next.atk).not.toBe(now.atk);
      const body = all(stage).find((c) => c.label === 'list-body')!;
      vi.spyOn(body, 'toLocal').mockReturnValue({ x: 5, y: row * 17 + 5 } as never);
      fire(body, 'pointermove');
      const atk = texts(stage).filter((t) => t.text === String(next.atk) || t.text === diffText(next.atk - now.atk));
      expect(atk.slice(-2).map((t) => [t.text, t.style.fill])).toEqual([[String(next.atk), C.text], [diffText(next.atk - now.atk), C.text]]);
      fire(body, 'pointerout');
      expect(texts(stage).some((t) => t.text === String(now.atk))).toBe(true);
      expect(texts(stage).some((t) => t.text === diffText(next.atk - now.atk) && t.x > 400 && t.x < 490)).toBe(false);
    };
    await run(openEquipScreen, (s) => (grantItem(s, 1, 1), { item: 1, row: 0 }));
    await run(openBuyScreen, (s) => {
      unequipItem(s, 0, 'weapon'); // 끼고 있는 것과 같은 상품뿐이라 먼저 푼다
      const stock = shopStock(s.shops, 2).weapons;
      const row = stock.findIndex((id) => (previewItem(s, personSheet(s, 0), id, 1)?.atk ?? personSheet(s, 0).atk) !== personSheet(s, 0).atk);
      return { item: stock[row]!, row };
    });
  });

  it('상한에 걸린 능력치도 장비 보정만큼 그대로 뺀다(`0x463dfb`)', () => {
    const { state } = make();
    const now = { ...personSheet(state, 0), atk: 400 };
    const eq = { ...toEquipState(state.currentEquip(0)), armorId: null, accessoryId: null };
    const bonus = equipBonus(0, buildEquipment(eq, state.items));
    expect(bonus).toBeGreaterThan(0);
    expect(previewSheet(state, now, 'weapon', null).atk).toBe(400 - bonus);
    expect(previewSheet(state, { ...now, weapon: null }, 'weapon', null).atk).toBe(400);
  });
});
