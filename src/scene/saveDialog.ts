// 원작 「데이터 보존」 창(RT_DIALOG 338, 257×139 DLU)과 그 위의 확인 상자(339 「확인」·340 예/아니오) [확인: EKD5.EXE 리소스].
// 목록은 열 머리 없는 리스트 뷰(No·Lv·설명), 아이콘은 그룹 아이콘 137(금색 새). 영상 366 s·1243~1248 s 와 대조했다.
import { Container, Graphics, Rectangle, Sprite, type FederatedPointerEvent, type Texture } from 'pixi.js';
import { EMPTY_SLOT_TEXT, SAVED_TEXT, loadConfirmText, saveConfirmText, slotLevelText, slotNumberText } from '../app/saveTitle.js';
import type { FocusControl } from './town/dialogFocus.js';
import { C, DLU_X, DLU_Y, ROW_HOVER, button, dx, dy, getRowPattern, label, listKeyTarget, makeWindow, openGuard, patternFill, playDialogSound, sunken, textWidth } from './town/winKit.js';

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
  /** 글 맞춤(원작은 `0x476d79` 셋째 인자로 고른다). 기본 가운데. */
  align?: 'left' | 'center';
}

export interface MessageBox {
  root: Container;
  /** 단추를 누른 것처럼 답한다(헤드리스 확인용 — 연 직후 누름 막기를 거치지 않는다). */
  choose(index: number): void;
  answer: Promise<number>;
}

/** 메시지 상자 글의 줄 높이(굴림체 9pt). */
const MESSAGE_LINE_H = 12;

/**
 * 339·340 의 배치(`0x471437`): 글 칸은 (32,7) DLU 이고 템플릿 크기(340 = 82×21, 339 = 24×21)보다 글이 크면 창이 그만큼 커진다. 글이 낮으면
 * 세로 가운데로 내린다. 단추는 y 36 DLU 에서 커진 높이만큼 내려가고, 남는 폭을 단추 수 + 1 로 고르게 나눈 자리에 놓인다.
 */
export function messageBoxLayout(text: string, buttons: number): { w: number; h: number; textX: number; textY: number; textW: number; buttonXs: number[]; buttonY: number } {
  const lines = text.split('\n');
  const cellW = dx(buttons > 1 ? 82 : 24);
  const cellH = dy(21);
  const textW = Math.max(cellW, ...lines.map(textWidth));
  const textH = lines.length * MESSAGE_LINE_H;
  const extraH = Math.max(0, textH - cellH);
  const w = dx(buttons > 1 ? 121 : 63) + textW - cellW;
  const spare = w - buttons * BUTTON_W;
  return {
    w,
    h: dy(57) + extraH,
    textX: dx(32),
    textY: dy(7) + Math.max(0, Math.trunc((cellH - textH) / 2)),
    textW,
    buttonXs: Array.from({ length: buttons }, (_, i) => i * BUTTON_W + Math.trunc((spare * (i + 1)) / (buttons + 1))),
    buttonY: dy(36) + extraH,
  };
}

/** 아이콘 + 글 + 단추. 첫 단추가 기본 단추(검은 테두리). answer = 누른 단추 번호. */
export function messageBox(stage: Container, o: MessageBoxOptions): MessageBox {
  const at = messageBoxLayout(o.text, o.buttons.length);
  const win = makeWindow(stage, o.title, at.w / DLU_X, at.h / DLU_Y, 640, 480, {
    // Enter = 첫 단추(기본 단추), Esc = 마지막 단추(IDCANCEL → 「예」 6 이 아닌 결과, 단추 하나면 그 단추).
    enter: () => choose(0),
    // 339·340 에는 IDCANCEL(2) 단추가 없어 Esc 가 손잡이 없는 명령으로 오고, 그때만 SE01 이 난다(`0x46f3a6`~`0x46f3d0`).
    escape: () => {
      playDialogSound(1);
      choose(o.buttons.length - 1);
    },
  });
  if (o.icon) {
    const icon = new Sprite(o.icon);
    icon.position.set(dx(7), dy(7));
    win.body.addChild(icon);
  }
  o.text.split('\n').forEach((l, i) => win.body.addChild(label(l, at.textX, at.textY + i * MESSAGE_LINE_H, o.align === 'left' ? {} : { align: 'center', w: at.textW })));
  let resolve!: (i: number) => void;
  const answer = new Promise<number>((r) => (resolve = r));
  const choose = (i: number): void => {
    if (win.root.destroyed) return;
    win.destroy();
    resolve(i);
  };
  const accepts = openGuard();
  const buttons = o.buttons.map((text, i) => {
    const x = at.buttonXs[i]!;
    const b = button(win.body, x, at.buttonY, BUTTON_W, BUTTON_H, text, () => choose(i), accepts);
    if (i === 0) win.body.addChild(new Graphics().rect(x - 1, at.buttonY - 1, BUTTON_W + 2, BUTTON_H + 2).stroke({ color: C.dark, width: 1, alignment: 0 }));
    return b;
  });
  win.setFocus(() => buttons.map((b, i) => b.focus(String(i), 1)));
  return { root: win.root, choose, answer };
}

/**
 * 「데이터 보존」(338)·「데이터 불러오기」(337) 창의 공통 틀: 257×139 DLU, 안내 줄, 열 머리 없는 리스트 뷰(No·Lv·설명), 취소·× 단추.
 * 두 창은 제목·안내 줄만 다르다 [확인: EKD5.EXE RT_DIALOG 337·338]. 줄을 누르면 onPick(i) — true 를 돌려주면 창을 닫는다.
 */
function slotListWindow<T>(
  stage: Container,
  o: { /** 못 고르는 줄(`0x41e9b0`: 불러오기 창의 빈 칸)인가. */ disabled?: (row: SaveRow | null) => boolean; title: string; prompt: string; rows: () => (SaveRow | null)[]; onPick: (i: number) => Promise<T | null>; cancelValue: T },
): { answer: Promise<T>; pick(i: number): void } {
  let busy = false;
  let resolve!: (v: T) => void;
  const answer = new Promise<T>((r) => (resolve = r));
  const close = (v: T): void => {
    if (win.root.destroyed) return;
    win.destroy();
    resolve(v);
  };
  const cancel = (): void => {
    if (!busy) close(o.cancelValue);
  };
  const win = makeWindow(stage, o.title, 257, 139, 640, 480, { onClose: () => close(o.cancelValue), enter: () => cancel(), escape: () => cancel() });
  win.body.addChild(label(o.prompt, dx(4), dy(4)));

  const list = new Container();
  list.position.set(dx(4), dy(15));
  const w = dx(249);
  const h = dy(102);
  patternFill(list, 0, 0, w, h, getRowPattern(0x13) ?? undefined);
  list.addChild(sunken(new Graphics(), 0, 0, w, h));
  for (const x of [COL_LV, COL_TEXT]) list.addChild(new Graphics().rect(x, 2, 1, h - 4).fill(C.shadow));
  const rowsLayer = new Container();
  rowsLayer.position.set(2, 2);
  list.addChild(rowsLayer);
  win.body.addChild(list);

  const rows = o.rows();
  let hover = -1;
  // 줄은 한 번만 만들고 강조만 바꿔 칠한다. 원작 목록(`0x4671f9` 마우스 이동 = 커서 밑 줄 선택, `0x46728d` 왼쪽 단추 뗌 =
  // 그 줄 실행 `0x41d206`)은 마우스를 올려 두지 않고 바로 눌러도 한 번에 실행된다. 예전 웹은 pointerover 에서 줄을 새로
  // 만들어(누름과 같은 차례에 over 가 오면) 누른 줄이 없어져 pointertap 이 오지 않았다 — 첫 누름이 선택만 되던 결함.
  const paints: ((on: boolean) => void)[] = [];
  const paintRows = (): void => paints.forEach((paint, i) => paint(i === hover));
  rows.forEach((row, i) => {
    const rc = new Container();
    rc.label = `save-row-${i}`;
    rc.position.set(0, i * ROW_H);
    const off = o.disabled?.(row) ?? false;
    const bg = new Graphics().rect(0, 0, w - 4, ROW_H).fill(off ? ROW_HOVER.disabledFill : ROW_HOVER.fill);
    const texts = [
      label(slotNumberText(i), 3, 1),
      label(slotLevelText(row?.level ?? null), row ? COL_LV + 3 : COL_LV + 12, 1),
      label(row?.title ?? EMPTY_SLOT_TEXT, COL_TEXT + 4, 1),
    ];
    rc.addChild(bg, ...texts);
    paints.push((on) => {
      bg.visible = on;
      for (const t of texts) t.style.fill = off ? ROW_HOVER.disabledText : on ? ROW_HOVER.text : C.text;
    });
    rc.eventMode = 'static';
    rc.cursor = 'pointer';
    rc.hitArea = new Rectangle(0, 0, w - 4, ROW_H);
    rc.on('pointerover', () => {
      if (hover !== i && !busy) {
        hover = i;
        paintRows();
      }
    });
    rc.on('pointertap', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      if (e.button === 2) return; // 줄 위 오른쪽 단추는 빈 함수(`0x46728d` 0x205 → vtable `0x48f6c0` +0x38 `0x4750b0`)
      if (off || busy) return;
      playDialogSound(0); // 고를 수 있는 줄만(`0x41d206` → `0x467374`). 빈 줄은 조용하다.
      void pick(i);
    });
    rowsLayer.addChild(rc);
  });

  const pick = async (i: number): Promise<void> => {
    if (busy || win.root.destroyed) return;
    busy = true;
    hover = i;
    paintRows();
    const v = await o.onPick(i);
    if (v !== null) close(v);
    else busy = false;
  };

  paintRows();
  const cancelBtn = button(win.body, dx(203), dy(121), dx(50), dy(14), '취소', () => cancel());
  // 목록(1487)에 초점이 있으면 화살표가 고른 줄만 옮긴다. Enter 는 줄을 실행하지 않는다(기본 단추가 없다).
  const listFocus: FocusControl = {
    id: 'list',
    view: list,
    w,
    h,
    group: 1,
    key: (key) => {
      const next = listKeyTarget(key, hover, rows.length, rows.length);
      if (next === null) return key === 'ArrowLeft' || key === 'ArrowRight';
      hover = next;
      paintRows();
      return true;
    },
    mark: () => null,
    blur: () => {
      hover = -1;
      paintRows();
    },
  };
  win.setFocus(() => [cancelBtn.focus('cancel', 1), listFocus]);
  return { answer, pick: (i) => void pick(i) };
}

/**
 * 「데이터 보존」 창. 줄을 누르면 확인 → 저장 → 「저장했습니다.」 → 닫힘(true). 「아니오」면 목록으로, 취소·×면 false.
 * 저장할 수 없는 때(연출 중 등)에는 줄을 눌러도 안내만 한다.
 */
export function openSaveDialog(stage: Container, store: SaveDialogStore, icon: Texture | null): Promise<boolean> {
  return slotListWindow<boolean>(stage, {
    title: '데이터 보존',
    prompt: '저장할 곳을 선택해 주십시오.',
    rows: () => store.rows(),
    cancelValue: false,
    onPick: async (i) => {
      if (!store.canSave()) {
        await messageBox(stage, { title: '저장', text: '지금은 저장할 수 없습니다.', buttons: ['OK'], icon }).answer;
        return null;
      }
      const title = store.rows()[i]?.title ?? EMPTY_SLOT_TEXT;
      if ((await messageBox(stage, { title: '저장', text: saveConfirmText(i, title), buttons: ['예', '아니오'], icon }).answer) !== 0) return null;
      const ok = store.save(i);
      // 저장 실패(브라우저 저장소 오류)는 원작에 없는 경우라 문구를 따로 둔다.
      await messageBox(stage, { title: '확인', text: ok ? SAVED_TEXT : '저장할 수 없었습니다.', buttons: ['OK'], icon }).answer;
      return ok ? true : null;
    },
  }).answer;
}

export interface LoadDialog {
  /** 고른 슬롯 번호(확인에서 「예」), 취소·×면 null. */
  answer: Promise<number | null>;
  /** 줄을 누른 것처럼(헤드리스 확인용). */
  pick(i: number): void;
}

/**
 * 「데이터 불러오기」 창(RT_DIALOG 337, 시작 메뉴 「저장 데이터를 불러온다」 `0x41c8c7` → `0x4710ee(0)`). 줄을 누르면
 * 「No.%2d: %s%s\n불러와도 좋습니까?」(`0x495770`, 제목 「불러오기」 `0x495790`, 조사 `0x40e9c8(설명, 2)` = 을/를, `0x41d286`)를 묻고
 * 「예」면 그 슬롯 번호로 닫힌다. 빈 슬롯은 회색이고 눌러도 아무것도 하지 않는다(`0x41e9b0` 고를 수 있는가 = 슬롯이 차 있거나 저장 창, `0x46730d`) [확인].
 */
export function openLoadDialog(stage: Container, rows: () => (SaveRow | null)[], icon: Texture | null): LoadDialog {
  return slotListWindow<number | null>(stage, {
    title: '데이터 불러오기',
    prompt: '불러올 데이터를 선택해 주십시오.',
    disabled: (row) => row === null,
    rows,
    cancelValue: null,
    onPick: async (i) => {
      const row = rows()[i];
      if (!row) return null;
      const yes = (await messageBox(stage, { title: '불러오기', text: loadConfirmText(i, row.title), buttons: ['예', '아니오'], icon }).answer) === 0;
      return yes ? i : null;
    },
  });
}
