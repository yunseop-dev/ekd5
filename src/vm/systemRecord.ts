// 게임 전체 공용 기록(원작 `SVCMN.E5S` 108바이트, 쓰기 `0x41c730`·읽기 `0x41c804`). 세이브 슬롯과 따로 있어 새 게임을 시작해도, 다른 슬롯을 불러와도 남는다.
//   바이트 0~2      본 엔딩(GAME_END `0x417cc6`, 번호 0~2)
//   바이트 3 + 번호  얻은 보물(고유 아이템, 아이템 번호 0~103)
//   바이트 0x6b     대화 상자 무늬(환경 설정 — 웹은 hud/gameSettings.ts 가 맡아 여기서는 쓰지 않는다)
// 보물을 적는 곳: ITEM_GET(`0x416ac8`), BATTLE_REWARD(`0x41906f`), 우리 편 장수의 장비 지정(PERSON_EQUIP → `0x408399`).
// 읽는 곳: 보물도감(`0x472743`), 타이틀 엔딩 표시(`0x42e497`), 허자장 튜토리얼(`0x437124`).
import type { Item } from '../data/master.js';

export const ENDING_COUNT = 3;
const ITEM_COUNT = 104;
const KEY = 'ekd5-common-record';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export class SystemRecord {
  private readonly endings = new Set<number>();
  private readonly items = new Set<number>();
  private readonly store: Store | null;

  /** store 가 없으면 메모리에만 둔다(테스트, 저장소를 못 쓰는 브라우저). */
  constructor(store: Store | null = null) {
    this.store = store;
    try {
      const raw = JSON.parse(store?.getItem(KEY) ?? 'null') as { endings?: unknown; treasures?: unknown } | null;
      const ids = (v: unknown, count: number): number[] => (Array.isArray(v) ? v.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < count) : []);
      for (const n of ids(raw?.endings, ENDING_COUNT)) this.endings.add(n);
      for (const n of ids(raw?.treasures, ITEM_COUNT)) this.items.add(n);
    } catch {
      // 깨진 기록은 빈 기록으로 본다.
    }
  }

  private save(): void {
    try {
      this.store?.setItem(KEY, JSON.stringify({ endings: [...this.endings], treasures: [...this.items] }));
    } catch {
      // 저장 실패는 무시(세션 동안은 메모리 값)
    }
  }

  hasEnding(n: number): boolean {
    return this.endings.has(n);
  }

  /** 게임을 깬 횟수(`0x4bd388` = 본 엔딩의 수, 0~3). */
  get clears(): number {
    return this.endings.size;
  }

  /** GAME_END(n): 번호 0~2 만 적는다(`0x417cfa`). */
  addEnding(n: number): void {
    if (n < 0 || n >= ENDING_COUNT || this.endings.has(n)) return;
    this.endings.add(n);
    this.save();
  }

  hasTreasure(itemId: number): boolean {
    return this.items.has(itemId);
  }

  /** 얻은 아이템 가운데 보물(고유 아이템 `0x4099f0`)만 적는다. */
  addTreasures(itemIds: Iterable<number>, items: readonly Item[]): void {
    const before = this.items.size;
    for (const id of itemIds) if (id < ITEM_COUNT && items[id]?.uniqueFlag === 1) this.items.add(id);
    if (this.items.size !== before) this.save();
  }

  /** 보물도감 완성(`0x4bd380`): 고유 아이템이 모두 적혀 있는가. */
  treasuresComplete(items: readonly Item[]): boolean {
    const ids = treasureIds(items);
    return ids.length > 0 && ids.every((id) => this.items.has(id));
  }
}

/** 보물 = 고유 아이템(uniqueFlag 1) 50개, 아이템 번호 순 [확인: DATA.E5 고유 아이템이 정확히 50개, 의천검 = 3번째 = 영상 「No. 3」]. */
export function treasureIds(items: readonly Item[]): number[] {
  return items.flatMap((it, i) => (it.uniqueFlag === 1 && i < ITEM_COUNT ? [i] : []));
}

/** 브라우저 저장소에 이어 쓰는 기록. */
export function openSystemRecord(): SystemRecord {
  try {
    return new SystemRecord(typeof localStorage === 'undefined' ? null : localStorage);
  } catch {
    return new SystemRecord(); // 저장소 접근 자체가 막힌 브라우저
  }
}
