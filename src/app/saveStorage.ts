// localStorage 기반 10슬롯 세이브 저장소 + 파일 내보내기/가져오기. 원작처럼 슬롯 10개(SV00~SV09).
// localStorage는 프라이빗 모드·용량 초과·비활성화 등으로 언제든 던질 수 있어 모든 호출을 try/catch로 감싼다.
import type { SaveSlot } from './saveData.js';

export const SAVE_SLOT_COUNT = 10;
const STORAGE_KEY = 'ekd5-save-slots';

/** localStorage와 모양이 같은 최소 인터페이스 — 테스트에서 메모리 구현으로 주입한다. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function defaultStorage(): StorageLike | null {
  try {
    // Node(vitest) 환경은 localStorage가 없거나 설정 없이 던질 수 있다 — 있어도 동작을 확인해 본다.
    if (typeof localStorage === 'undefined') return null;
    const probe = '__ekd5_probe__';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

/** 메모리 전용 StorageLike(테스트, 혹은 localStorage를 쓸 수 없을 때 세션 동안만 쓰는 폴백). */
export class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function readSlots(storage: StorageLike): (SaveSlot | null)[] {
  const out: (SaveSlot | null)[] = new Array(SAVE_SLOT_COUNT).fill(null);
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return out;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return out;
    for (let i = 0; i < SAVE_SLOT_COUNT; i++) {
      const v = parsed[i];
      out[i] = v && typeof v === 'object' ? (v as SaveSlot) : null;
    }
  } catch {
    // 손상된 JSON — 빈 슬롯 10개로 취급
  }
  return out;
}

/** 슬롯 10개를 읽는다. storage가 없거나 실패하면 전부 null. */
export function loadSlots(storage: StorageLike | null = defaultStorage()): (SaveSlot | null)[] {
  if (!storage) return new Array(SAVE_SLOT_COUNT).fill(null) as (SaveSlot | null)[];
  try {
    return readSlots(storage);
  } catch {
    return new Array(SAVE_SLOT_COUNT).fill(null) as (SaveSlot | null)[];
  }
}

/** 슬롯 하나만 읽는다. */
export function loadSlot(index: number, storage: StorageLike | null = defaultStorage()): SaveSlot | null {
  if (index < 0 || index >= SAVE_SLOT_COUNT) return null;
  return loadSlots(storage)[index] ?? null;
}

const slotListeners = new Set<() => void>();

/** 슬롯을 쓰거나 지울 때마다 부른다(게임 안 「데이터 보존」 창에서 저장해도 HTML 저장 패널이 목록을 다시 그리게). 해제 함수를 돌려준다. */
export function onSlotsChanged(cb: () => void): () => void {
  slotListeners.add(cb);
  return () => slotListeners.delete(cb);
}

function notifySlotsChanged(): void {
  for (const cb of slotListeners) {
    try {
      cb();
    } catch {
      // 듣는 쪽 오류가 저장 성공 여부를 바꾸지 않게 한다.
    }
  }
}

/** 슬롯 하나를 쓴다. 성공 여부를 돌려준다(쿼터 초과 등으로 실패할 수 있음 — 호출 쪽이 사용자에게 알려야 한다). */
export function saveSlot(index: number, slot: SaveSlot, storage: StorageLike | null = defaultStorage()): boolean {
  if (index < 0 || index >= SAVE_SLOT_COUNT) return false;
  if (!storage) return false;
  try {
    const slots = readSlots(storage);
    slots[index] = slot;
    storage.setItem(STORAGE_KEY, JSON.stringify(slots));
    notifySlotsChanged();
    return true;
  } catch {
    return false;
  }
}

/** 슬롯 하나를 지운다. */
export function deleteSlot(index: number, storage: StorageLike | null = defaultStorage()): boolean {
  if (index < 0 || index >= SAVE_SLOT_COUNT) return false;
  if (!storage) return false;
  try {
    const slots = readSlots(storage);
    slots[index] = null;
    storage.setItem(STORAGE_KEY, JSON.stringify(slots));
    notifySlotsChanged();
    return true;
  } catch {
    return false;
  }
}

/** 슬롯을 JSON 파일로 내보낼 Blob(브라우저에서 <a download> 로 저장 트리거는 UI 쪽 책임). */
export function exportSlotToBlob(slot: SaveSlot): Blob {
  return new Blob([JSON.stringify(slot, null, 2)], { type: 'application/json' });
}

/** 파일/Blob에서 슬롯을 읽어 들인다. 형식이 아니면 던진다(호출 쪽이 사용자에게 안내). */
export async function importSlotFromFile(file: Blob): Promise<SaveSlot> {
  const text = await file.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('세이브 파일(JSON)이 아닙니다');
  }
  if (!parsed || typeof parsed !== 'object' || typeof (parsed as SaveSlot).version !== 'number' || !(parsed as SaveSlot).gameState) {
    throw new Error('세이브 파일 형식이 아닙니다');
  }
  return parsed as SaveSlot;
}
