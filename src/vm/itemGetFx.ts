// 전투 중 ITEM_GET(0x3d) 연출 — 핸들러 `0x4167c1` → 전투면 `0x45b8fb(아이템, 레벨, 되돌림, 받는 사람, 자막 1)`(map 노트 11절).
//   1) 받는 사람: 장수 번호, 0x400~0x402 = `0x45800b`(조건이 맞춘 유닛), 0x403 = `0x4580d0` — 맵 위이고 HP > 0 일 때만(vm/unitRefs.ts).
//   2) 찾으면 UNIT_ANIM(받는 사람, 1, 0, 0)(`0x45976f`: 칸을 화면 가운데로 → SPC 4 만세 + SE08, 앞뒤 대기 없음)
//      → SE14 → ITEM.E5[아이템] 32×32 아이콘을 칸 (+8, +7)에서 1px 씩 8틱 올림 → 5틱.
//   3) 자막 "%s%s 손에 넣었습니다!"(`0x498c14`, 이름 + 을/를 `0x40e9c8`) — `0x431c4c` 모드 2.
//   4) 창고에 넣기(`0x40deb3`/`0x40dc0a`) — 레벨 태그73(0 이면 자동), 상한이면 경험치 0xFF.
//   5) 되돌림(태그 38) ≠ 0 이고 받는 사람이 있으면 유닛을 다시 그린다(`0x441e2a` = 평소 모습).
// 아이템 번호 0xFFFF 이거나 ≥ 0x68(104) 이면 아무것도 하지 않는다(`0x416870`~`0x416884`).
import { UnitStatus } from '../battle/types.js';
import type { Arg } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { itemGetStoredCopy } from '../town/shop.js';
import { execBattleFxOp } from './battleFx.js';
import { itemGetCaption } from './josa.js';
import type { GameState } from './state.js';
import { storeItem } from './storeItem.js';
import { resolveUnitRef } from './unitRefs.js';

const NONE = 0xffff;
const TICK = 50;

function val(a: Arg | undefined): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return NONE;
}

/** 전투 중 ITEM_GET. args = (아이템 tag23, 레벨 tag73, 되돌림 tag38, 받는 사람 tag2). */
export async function presentBattleItemGet(state: GameState, r: SceneRenderer, args: Arg[]): Promise<void> {
  const s = state.battle;
  const itemId = val(args[0]);
  if (!s || itemId === NONE || itemId >= 0x68) return;
  const restore = val(args[2]) !== NONE && val(args[2]) !== 0;
  const person = resolveUnitRef(s, val(args[3]));
  const u = person === null ? null : s.unitOnMapOfPerson(person);
  if (u) {
    await execBattleFxOp(0x50, [[2, u.personId], [70, 1], [38, 0], [38, 0]], state, r);
    r.playSe(14, 1);
    // 아이콘 8틱 + 5틱 유지는 renderer 단계 하나(UnitFxStep itemIcon). 단계가 없는 renderer 도 시간은 같게 기다린다.
    if (r.battleUnitFx) await r.battleUnitFx({ kind: 'itemIcon', slot: u.slot, itemId });
    else await r.wait(13 * TICK);
  }
  const item = state.items[itemId];
  const name = item?.name;
  await r.showMessage(name ? itemGetCaption(name) : '아이템을 손에 넣었습니다!', { strip: true });
  // 레벨(태그73, 0 이면 동료 기준 레벨로 자동 `0x4168cb`) → 상한이면 경험치 0xFF(`0x45bc5c`~`0x45bd21`). town/shop.ts itemGetStoredCopy.
  const copy = item ? itemGetStoredCopy(item, state.partyBaseLevel(), val(args[1]) === NONE ? 0 : val(args[1])) : { level: 1, exp: 0 };
  await storeItem(state, r, itemId, copy.level, copy.exp);
  state.record.addTreasures([itemId], state.items); // `0x416ac8`
  // 되돌림은 `0x441e2a` 다시 그리기뿐(화면 맞춤 없음) — UNIT_ANIM 0 그림만.
  if (restore && u && u.status === UnitStatus.OnMap) await r.battleUnitAnim(u.slot, 0);
}
