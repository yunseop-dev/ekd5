// 「데이터 보존」 창에서 이미 쓰인 슬롯을 고르고 확인창에서 「예」를 누르면 실제로 덮어쓰는가(S_19 보험 세이브 보고).
// 결론: 창·저장 경로는 정상이다. 플레이 스크립트는 캔버스 창이 아니라 개발용 HTML 패널(saveUI.ts)의 저장 단추를 눌렀는데,
// 그 패널은 덮어쓸 때 window.confirm() 을 띄우고, Playwright 는 대화상자 처리기를 걸지 않으면 confirm 을 자동으로 「취소」한다 —
// 그래서 T6~T11 저장이 하나도 써지지 않았고, 이어서 내보낸 파일(s19_t6~t11.json)은 모두 T5 저장 그대로였다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, type FederatedPointerEvent } from 'pixi.js';
import { openSaveDialog, type SaveRow } from '../../src/scene/saveDialog.js';
import { DOUBLE_CLICK_MS } from '../../src/scene/town/winKit.js';
import { MemoryStorage, loadSlot, saveSlot } from '../../src/app/saveStorage.js';
import type { SaveSlot } from '../../src/app/saveData.js';

let now = 1000;
beforeEach(() => {
  now = 1000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => void vi.restoreAllMocks());

const ev = { stopPropagation: () => {} } as unknown as FederatedPointerEvent;
const click = (c: Container): void => {
  c.emit('pointerdown', ev);
  c.emit('pointerup', ev);
};
function buttonsOf(root: Container): Container[] {
  const out: Container[] = [];
  const walk = (c: Container): void => {
    if (c.cursor === 'pointer') out.push(c);
    for (const child of c.children) walk(child as Container);
  };
  walk(root);
  return out;
}
function find(root: Container, label: string): Container | null {
  if (root.label === label) return root;
  for (const c of root.children) {
    const f = find(c as Container, label);
    if (f) return f;
  }
  return null;
}
const tick = () => new Promise((r) => setTimeout(r, 0));

describe('데이터 보존 창 — 같은 슬롯 덮어쓰기', () => {
  it('쓰인 슬롯을 고르고 확인창에서 「예」 → store.save(그 슬롯) → 「저장했습니다」 OK → 창이 닫힌다(true)', async () => {
    const rows: (SaveRow | null)[] = [{ level: 30, title: '하늘의 숙명 - 창정 전투 - (제 5턴)' }, ...new Array(9).fill(null)];
    const saved: number[] = [];
    const store = {
      canSave: () => true,
      rows: () => rows,
      save: (i: number) => {
        saved.push(i);
        rows[i] = { level: 30, title: '하늘의 숙명 - 창정 전투 - (제 6턴)' };
        return true;
      },
    };
    const stage = new Container();
    const done = openSaveDialog(stage, store, null);
    find(stage, 'save-row-0')!.emit('pointertap', ev);
    await tick();
    expect(stage.children).toHaveLength(2); // 확인창(예/아니오)
    now += DOUBLE_CLICK_MS;
    click(buttonsOf(stage.children[1] as Container)[0]!); // 「예」
    await tick();
    expect(saved).toEqual([0]);
    expect(stage.children).toHaveLength(2); // 「저장했습니다.」 OK
    now += DOUBLE_CLICK_MS;
    click(buttonsOf(stage.children[1] as Container)[0]!);
    expect(await done).toBe(true);
    expect(rows[0]!.title).toContain('제 6턴');
  });

  it('확인창에서 「아니오」면 저장하지 않고 목록으로 돌아간다', async () => {
    const store = { canSave: () => true, rows: () => [{ level: 1, title: 'x' }], save: vi.fn(() => true) };
    const stage = new Container();
    void openSaveDialog(stage, store, null);
    find(stage, 'save-row-0')!.emit('pointertap', ev);
    await tick();
    now += DOUBLE_CLICK_MS;
    click(buttonsOf(stage.children[1] as Container)[1]!); // 「아니오」
    await tick();
    expect(store.save).not.toHaveBeenCalled();
    expect(stage.children).toHaveLength(1);
  });

  it('저장소: 같은 슬롯에 다시 저장하면 새 내용으로 바뀐다', () => {
    const storage = new MemoryStorage();
    const slot = (title: string) => ({ version: 1, savedAt: '', scenarioN: 39, fileLabel: 'S_19', chapterLabel: '', gold: 0, kanyuudo: 0, gameState: {}, title }) as unknown as SaveSlot;
    expect(saveSlot(0, slot('(제 5턴)'), storage)).toBe(true);
    expect(saveSlot(0, slot('(제 6턴)'), storage)).toBe(true);
    expect(loadSlot(0, storage)?.title).toBe('(제 6턴)');
  });
});
