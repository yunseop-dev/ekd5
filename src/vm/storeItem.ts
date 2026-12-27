// 얻은 아이템 하나를 창고에 넣는다(Storage_Add `0x40dc0a`·소모품 `0x40deb3`). 장비 200칸이 가득 차 있으면 먼저 하나를 팔게 한다.
import type { SceneRenderer } from '../scene/renderer.js';
import { grantItem, storageFullFor } from '../town/inventory.js';
import type { GameState } from './state.js';

export async function storeItem(state: GameState, r: Pick<SceneRenderer, 'sellForFullStorage'>, itemId: number, level = 1, exp = 0): Promise<void> {
  if (r.sellForFullStorage && storageFullFor(state, itemId) && (await r.sellForFullStorage({ itemId, level, exp }))) return;
  grantItem(state, itemId, 1, level, exp);
}
