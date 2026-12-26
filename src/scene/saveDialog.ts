// 원작 「데이터 보존」 창(RT_DIALOG 338, 257×139 DLU)과 그 위의 확인 상자(339 「확인」·340 예/아니오) [확인: EKD5.EXE 리소스].
// 목록은 열 머리 없는 리스트 뷰(No·Lv·설명), 아이콘은 그룹 아이콘 137(금색 새). 영상 366 s·1243~1248 s 와 대조했다.
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent, type Texture } from 'pixi.js';
import { EMPTY_SLOT_TEXT, SAVED_TEXT, saveConfirmText, slotLevelText, slotNumberText } from '../app/saveTitle.js';
import { C, DLU_X, button, dx, dy, label, makeWindow, openGuard, patternFill, sunken, textWidth } from './town/winKit.js';

export interface SaveRow {
  level: number | null;
  title: string;
}

export interface SaveDialogStore {
  canSave(): boolean;
  rows(): (SaveRow | null)[];
  save(index: number): boolean;
}

const ROW_H = 14;
const COL_LV = 42;
const COL_TEXT = 84;
const BUTTON_W = 75;
const BUTTON_H = 21;

export interface MessageBoxOptions {
  title: string;
  text: string;
  buttons: string[];
  icon: Texture | null;
}

export interface MessageBox {
  root: Container;
  /** 단추를 누른 것처럼 답한다(헤드리스 확인용 — 연 직후 누름 막기를 거치지 않는다). */
  choose(index: number): void;
  answer: Promise<number>;
}

/** 아이콘 + 가운데 맞춘 글 + 단추. 첫 단추가 기본 단추(검은 테두리). answer = 누른 단추 번호. */
export function messageBox(stage: Container, o: MessageBoxOptions): MessageBox {
  const lines = o.text.split('\n');
  const textW = Math.max(...lines.map(textWidth));
  const w = Math.max(o.buttons.length > 1 ? dx(121) : dx(63), 48 + textW + 18);
  const win = makeWindow(stage, o.title, w / DLU_X, 57, 640, 480, { veilAlpha: 0 });
  if (o.icon) {
    const icon = new Sprite(o.icon);
    icon.position.set(dx(7), dy(7));
    win.body.addChild(icon);
  }
  lines.forEach((l, i) => win.body.addChild(label(l, 48, 12 + i * 15, { align: 'center', w: win.w - 48 - 12 })));
  let resolve!: (i: number) => void;
  const answer = new Promise<number>((r) => (resolve = r));
  const gap = 20;
  const total = o.buttons.length * BUTTON_W + (o.buttons.length - 1) * gap;
  const choose = (i: number): void => {
    if (win.root.destroyed) return;
    win.destroy();
    resolve(i);
  };
  const accepts = openGuard();
  o.buttons.forEach((text, i) => {
    const x = Math.round((win.w - total) / 2) + i * (BUTTON_W + gap);
    button(win.body, x, dy(36), BUTTON_W, BUTTON_H, text, () => choose(i), accepts);
    if (i === 0) win.body.addChild(new Graphics().rect(x - 1, dy(36) - 1, BUTTON_W + 2, BUTTON_H + 2).stroke({ color: C.dark, width: 1, alignment: 0 }));
  });
  return { root: win.root, choose, answer };
}

/**
 * 「데이터 보존」 창. 줄을 누르면 확인 → 저장 → 「저장했습니다.」 → 닫힘(true). 「아니오」면 목록으로, 취소·×면 false.
 * 저장할 수 없는 때(연출 중 등)에는 줄을 눌러도 안내만 한다.
 */
export function openSaveDialog(stage: Container, store: SaveDialogStore, icon: Texture | null): Promise<boolean> {
  return new Promise((done) => {
    let busy = false;
    const close = (saved: boolean): void => {
      win.destroy();
      done(saved);
    };
    const win = makeWindow(stage, '데이터 보존', 257, 139, 640, 480, { veilAlpha: 0, onClose: () => close(false) });
    win.body.addChild(label('저장할 곳을 선택해 주십시오.', dx(4), dy(4)));

    const list = new Container();
    list.position.set(dx(4), dy(15));
    const w = dx(249);
    const h = dy(102);
    patternFill(list, 0, 0, w, h);
    list.addChild(sunken(new Graphics(), 0, 0, w, h));
    for (const x of [COL_LV, COL_TEXT]) list.addChild(new Graphics().rect(x, 2, 1, h - 4).fill(C.shadow));
    const rowsLayer = new Container();
    rowsLayer.position.set(2, 2);
    list.addChild(rowsLayer);
    win.body.addChild(list);

    const rows = store.rows();
    let hover = -1;
    const drawRows = (): void => {
      for (const c of rowsLayer.removeChildren()) c.destroy({ children: true });
      rows.forEach((row, i) => {
        const rc = new Container();
        rc.label = `save-row-${i}`;
        rc.position.set(0, i * ROW_H);
        const on = i === hover;
        const color = on ? C.selectText : C.text;
        if (on) rc.addChild(new Graphics().rect(0, 0, w - 4, ROW_H).fill(C.select));
        rc.addChild(
          label(slotNumberText(i), 3, 1, { color }),
          label(slotLevelText(row?.level ?? null), row ? COL_LV + 3 : COL_LV + 12, 1, { color }),
          label(row?.title ?? EMPTY_SLOT_TEXT, COL_TEXT + 4, 1, { color }),
        );
        rc.eventMode = 'static';
        rc.cursor = 'pointer';
        rc.hitArea = new Rectangle(0, 0, w - 4, ROW_H);
        rc.on('pointerover', () => {
          if (hover !== i && !busy) {
            hover = i;
            // 이벤트를 처리 중인 줄을 바로 없애지 않게 다음 차례에 다시 그린다.
            queueMicrotask(() => {
              if (!rowsLayer.destroyed) drawRows();
            });
          }
        });
        rc.on('pointertap', (e: FederatedPointerEvent) => {
          e.stopPropagation();
          void pick(i);
        });
        rowsLayer.addChild(rc);
      });
    };

    const pick = async (i: number): Promise<void> => {
      if (busy) return;
      busy = true;
      hover = i;
      drawRows();
      if (!store.canSave()) {
        await messageBox(stage, { title: '저장', text: '지금은 저장할 수 없습니다.', buttons: ['OK'], icon }).answer;
        busy = false;
        return;
      }
      const title = store.rows()[i]?.title ?? EMPTY_SLOT_TEXT;
      if ((await messageBox(stage, { title: '저장', text: saveConfirmText(i, title), buttons: ['예', '아니오'], icon }).answer) !== 0) {
        busy = false;
        return;
      }
      const ok = store.save(i);
      // 저장 실패(브라우저 저장소 오류)는 원작에 없는 경우라 문구를 따로 둔다.
      await messageBox(stage, { title: '확인', text: ok ? SAVED_TEXT : '저장할 수 없었습니다.', buttons: ['OK'], icon }).answer;
      if (ok) close(true);
      else busy = false;
    };

    drawRows();
    button(win.body, dx(203), dy(121), dx(50), dy(14), '취소', () => {
      if (!busy) close(false);
    });
  });
}
