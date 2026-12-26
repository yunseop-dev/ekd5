// 시작 메뉴(RT_DIALOG 193)와 「데이터 불러오기」 창(RT_DIALOG 337) — 게임 오버 「예」 뒤에 나오는 캔버스 창.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Container, Text, type FederatedPointerEvent } from 'pixi.js';
import { START_MENU_ITEMS, StartMenuItem, openStartMenuWindow } from '../../src/scene/gameOverScreen.js';
import { openLoadDialog, type SaveRow } from '../../src/scene/saveDialog.js';
import { DOUBLE_CLICK_MS } from '../../src/scene/town/winKit.js';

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
function texts(root: Container): string[] {
  const out: string[] = [];
  const walk = (c: Container): void => {
    if (c instanceof Text) out.push(c.text);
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

describe('시작 메뉴(대화상자 193)', () => {
  it('제목 「三國志曹操傳」, 단추 4개(원작 순서), 닫기(×) 단추 없음', () => {
    const stage = new Container();
    openStartMenuWindow(stage);
    expect(texts(stage)).toEqual(['三國志曹操傳', ...START_MENU_ITEMS]);
    expect(buttonsOf(stage)).toHaveLength(4);
  });

  it('단추를 누르면 그 번호로 닫힌다(연 직후 누름은 막는다)', async () => {
    const stage = new Container();
    const menu = openStartMenuWindow(stage);
    click(buttonsOf(stage)[1]!); // 열자마자(더블클릭 둘째 누름) — 무시
    expect(stage.children).toHaveLength(1);
    now += DOUBLE_CLICK_MS;
    click(buttonsOf(stage)[1]!);
    expect(await menu.answer).toBe(StartMenuItem.Load);
    expect(stage.children).toHaveLength(0);
  });
});

describe('데이터 불러오기 창(대화상자 337)', () => {
  const rows: (SaveRow | null)[] = [{ level: 5, title: '조조 거병 - 영천 전투 - (제 3턴)' }, null, { level: 9, title: '조조 거병  사수관 조조군 본진' }];

  it('제목·안내 줄, 빈 슬롯은 눌러도 묻지 않는다', async () => {
    const stage = new Container();
    openLoadDialog(stage, () => rows, null);
    expect(texts(stage).slice(0, 2)).toEqual(['데이터 불러오기', '불러올 데이터를 선택해 주십시오.']);
    find(stage, 'save-row-1')!.emit('pointertap', ev);
    await tick();
    expect(stage.children).toHaveLength(1);
  });

  it('쓰인 슬롯 → 「불러오기」 확인(No. 3: …을\\n불러와도 좋습니까?) → 예 → 그 슬롯 번호', async () => {
    const stage = new Container();
    const dlg = openLoadDialog(stage, () => rows, null);
    find(stage, 'save-row-2')!.emit('pointertap', ev);
    await tick();
    expect(stage.children).toHaveLength(2);
    const box = stage.children[1] as Container;
    expect(texts(box)).toContain('불러오기');
    expect(texts(box)).toContain('No. 3: 조조 거병  사수관 조조군 본진을');
    expect(texts(box)).toContain('불러와도 좋습니까?');
    now += DOUBLE_CLICK_MS;
    click(buttonsOf(box)[0]!); // 예
    expect(await dlg.answer).toBe(2);
    expect(stage.children).toHaveLength(0);
  });

  it('마우스를 올리지 않고 바로 누른 첫 누름도 실행된다(over 가 누름과 같은 차례에 와도 줄을 새로 만들지 않는다, `0x46728d`)', async () => {
    const stage = new Container();
    openLoadDialog(stage, () => rows, null);
    const row = find(stage, 'save-row-2')!;
    row.emit('pointerover', ev); // 누름과 함께 오는 over(Pixi 는 누를 때 대상이 바뀌면 over 를 먼저 보낸다)
    await Promise.resolve();
    await tick();
    expect(row.destroyed).toBe(false);
    expect(find(stage, 'save-row-2')).toBe(row);
    row.emit('pointertap', ev);
    await tick();
    expect(stage.children).toHaveLength(2); // 「불러오기」 확인 상자
  });

  it('확인에서 아니오면 목록으로, 취소면 null', async () => {
    const stage = new Container();
    const dlg = openLoadDialog(stage, () => rows, null);
    find(stage, 'save-row-0')!.emit('pointertap', ev);
    await tick();
    now += DOUBLE_CLICK_MS;
    click(buttonsOf(stage.children[1] as Container)[1]!); // 아니오
    await tick();
    expect(stage.children).toHaveLength(1);
    const cancel = buttonsOf(stage).find((b) => texts(b).includes('취소'))!;
    click(cancel);
    expect(await dlg.answer).toBeNull();
  });
});
