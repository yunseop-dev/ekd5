// 구입·매각 창 전용 위젯: 아이콘 탭, 「이름 | 병과」 콤보, 상인 말풍선, 수치 입력·확인 상자.
// winKit.ts(공용)의 위젯 모양을 바꾸지 않으려고 따로 둔다. 근거는 각 함수 주석.
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import { DIALOG_COLORS, dialogInnerLayout } from '../dialogLayout.js';
import { quantityEditValue } from '../../town/shop.js';
import type { TownScreenHost } from './host.js';
import { type Button, type Combo, type Tabs, C, DROP_ROW_H, PERSON_COMBO_SE, ROW_HOVER, WIN_FONT, blockDialogKeys, button, centeredTop, comboFocus, dx, dy, getRowPattern, getWindowPattern, label, makeWindow, openDropList, openGuard, patternFill, playClosingSound, playDialogSound, raised, sunken, tabFocus, textWidth } from './winKit.js';

// ---- 아이콘 탭(SysTabControl32 + 이미지 목록 0x49d594 = CmdIcon.dll) ----

/**
 * 탭 머리 = 16×16 아이콘 + 글자. 구입·매각 탭은 CmdIcon.dll 이미지 목록(`0x40bbea`: 100 부터 4장)을 쓰고
 * 무기상 iImage 0(칼), 도구상 iImage 2(콩)이다(`0x474366`~`0x474402`, TCM_SETIMAGELIST·TCM_INSERTITEM) [확인].
 */
export function iconTabs(parent: Container, x: number, y: number, w: number, h: number, titles: string[], icons: (Texture | null)[], onChange: (i: number) => void): Pick<Tabs, 'setActive' | 'focus' | 'view'> {
  const view = new Container();
  view.position.set(x, y);
  const g = new Graphics();
  const heads = new Container();
  view.addChild(g, heads);
  let act = 0;
  const TAB_H = 21;
  const go = (i: number): void => {
    if (act === i) return;
    playDialogSound(0); // `0x46cf90`(winKit tabs 와 같다)
    act = i;
    draw();
    onChange(i);
  };
  const draw = (): void => {
    g.clear();
    raised(g, 0, TAB_H, w, h - TAB_H);
    for (const c of heads.removeChildren()) c.destroy({ children: true });
    let tx = 2;
    titles.forEach((title, i) => {
      const icon = icons[i] ?? null;
      const tw = textWidth(title) + 14 + (icon ? 20 : 0);
      const isAct = i === act;
      const hc = new Container();
      hc.position.set(isAct ? tx - 2 : tx, isAct ? 0 : 2);
      const hh = isAct ? TAB_H + 1 : TAB_H - 2;
      const ww = isAct ? tw + 4 : tw;
      const hg = new Graphics();
      if (getWindowPattern()) patternFill(hc, 0, 0, ww, hh);
      else hg.rect(0, 0, ww, hh).fill(C.face);
      hg.moveTo(0, hh).lineTo(0, 0).lineTo(ww - 1, 0).stroke({ color: C.light, width: 1, alignment: 0 });
      hg.moveTo(ww - 1, 0).lineTo(ww - 1, hh).stroke({ color: C.dark, width: 1, alignment: 0 });
      hc.addChild(hg);
      let lx = 7 + (isAct ? 2 : 0);
      if (icon) {
        const sp = new Sprite(icon);
        sp.position.set(lx, Math.round((hh - 16) / 2));
        hc.addChild(sp);
        lx += 20;
      }
      hc.addChild(label(title, lx, Math.round((hh - 13) / 2)));
      hc.eventMode = 'static';
      hc.cursor = 'pointer';
      hc.hitArea = new Rectangle(0, 0, ww, hh);
      // 누르는 순간 바뀐다(표준 SysTabControl32).
      hc.on('pointerdown', (e: FederatedPointerEvent) => {
        if (e.button !== 2) go(i);
      });
      heads.addChild(hc);
      tx += tw;
    });
  };
  draw();
  parent.addChild(view);
  return {
    view,
    focus: (id, group) => tabFocus(id, group, heads, w, TAB_H, () => act, go),
    setActive(i: number) {
      act = i;
      draw();
    },
  };
}

// ---- 「이름 | 병과」 콤보(1098, CBS_DROPDOWNLIST|CBS_OWNERDRAWVARIABLE) ----

export interface NameClassItem {
  name: string;
  cls: string;
  /** 인수로 클래스 업할 수 있는 병과(classUpReady) — 병과 글자가 짙은 빨강(`0x46c601`~`0x46c62f`). */
  red?: boolean;
}

const DARK_RED = 0x800000;
/** 콤보 줄(`0x46c4xx`): 이름, 세로 선 두 줄(C0C0C0 + 흰색), 병과. 올린 줄은 바탕 0xAA 무늬에 흰 글자. */
function comboRow(rc: Container, w: number, h: number, half: number, it: NameClassItem | undefined, paint: 'normal' | 'hot'): void {
  const hot = paint === 'hot';
  const tex = getRowPattern(hot ? 0xaa : 0x13);
  if (tex) patternFill(rc, 0, 0, w, h, tex);
  else rc.addChild(new Graphics().rect(0, 0, w, h).fill(hot ? ROW_HOVER.fill : C.window));
  rc.addChild(new Graphics().rect(half, 0, 1, h).fill(C.face).rect(half + 1, 0, 1, h).fill(C.light));
  const ink = hot ? ROW_HOVER.text : 0x202020;
  rc.addChild(label(it?.name ?? '', 0, 1, { color: ink, align: 'center', w: half }));
  rc.addChild(label(it?.cls ?? '', half + 2, 1, { color: !hot && it?.red ? DARK_RED : ink, align: 'center', w: w - half - 2 }));
}

/**
 * 장수 콤보: 원작 1098 은 소유자 그리기 콤보(style 0x50210023)라 한 칸에 이름(왼쪽 반)·세로 줄·병과(오른쪽 반)를 그린다
 * [확인: RT_DIALOG 327, 영상 12s 「조조 | 군웅 ▼」]. 꺼지면 글자 회색·펼침 막음(도구상 탭, 영상 20s).
 */
export function nameClassCombo(parent: Container, overlayHost: Container, x: number, y: number, w: number, items: NameClassItem[], index: number, onChange: (i: number) => void): Pick<Combo, 'focus'> & { setEnabled(v: boolean): void } {
  const view = new Container();
  view.position.set(x, y);
  const H = 20;
  const BTN = 17;
  const half = Math.round((w - BTN - 2) / 2);
  let enabled = true;
  let cur = index;
  let popup: (() => void) | null = null;
  const g = new Graphics();
  const nameT = label('', 2, 3, { align: 'center', w: half });
  const clsT = label('', 2 + half, 3, { align: 'center', w: w - BTN - 2 - half });
  view.addChild(g, nameT, clsT);
  const draw = (): void => {
    g.clear();
    sunken(g, 0, 0, w, H, enabled ? C.window : undefined);
    g.moveTo(2 + half, 3).lineTo(2 + half, H - 3).stroke({ color: C.shadow, width: 1, alignment: 0 });
    raised(g, w - BTN, 2, BTN - 2, H - 4);
    g.poly([w - BTN + 4, 8, w - 6, 8, w - BTN / 2 - 1, 12]).fill(enabled ? C.dark : C.disabled);
    const it = items[cur];
    nameT.text = it?.name ?? '';
    clsT.text = it?.cls ?? '';
    nameT.style.fill = enabled ? C.text : C.disabled;
    clsT.style.fill = !enabled ? C.disabled : it?.red ? DARK_RED : C.text;
  };
  draw();
  const close = (): void => {
    popup?.();
    popup = null;
  };
  const cancelled = (): void => playDialogSound(PERSON_COMBO_SE.cancel);
  const choose = (i: number): void => {
    playDialogSound(PERSON_COMBO_SE.choose);
    cur = i;
    draw();
    onChange(cur);
  };
  view.eventMode = 'static';
  view.hitArea = new Rectangle(0, 0, w, H);
  // 누르는 순간 펼쳐진다(표준 COMBOBOX).
  view.on('pointerdown', (e: FederatedPointerEvent) => {
    if (!enabled || e.button === 2) return;
    if (popup) {
      close();
      return;
    }
    playDialogSound(PERSON_COMBO_SE.open);
    popup = openDropList({
      overlayHost,
      anchor: view,
      anchorH: H,
      w,
      count: items.length,
      current: cur,
      drawRow: (rc, i, on) => comboRow(rc, w - 2, DROP_ROW_H, half, items[i], on ? 'hot' : 'normal'),
      pick: (i) => {
        close();
        if (i !== cur) choose(i);
      },
      outside: (onAnchor) => {
        close();
        if (!onAnchor) cancelled();
      },
    });
  });
  parent.addChild(view);
  return {
    focus: (id, group) => comboFocus(id, group, { view, w, h: H, count: items.length, index: () => cur, choose, isOpen: () => popup !== null, close, cancelled, enabled: () => enabled }),
    setEnabled(v: boolean) {
      enabled = v;
      view.cursor = v ? 'pointer' : 'default';
      if (!v) close();
      draw();
    },
  };
}

// ---- 상인 말풍선(448×96 대사창, 얼굴 왼쪽) ----

export interface MerchantBalloon {
  setText(body: string): void;
  destroy(): void;
}

const BALLOON_W = 448;
const BALLOON_H = 96;
/** 말풍선 자리: 클라이언트 (16,56) 고정이고 상점 창을 끌어 옮겨도 그대로다(`0x420c53` 이 게임 화면에 바로 그린다). */
export const BALLOON_POS = { x: 16, y: 56 } as const;
/** 말풍선과 함께 뜨는 상자(320·346)의 위 끝: 게임 창 가운데, 단 말풍선 아래 끝보다 위로 올라가지 않는다(`0x46fbce`). */
const underBalloon = (hDlu: number): number => Math.max(BALLOON_POS.y + BALLOON_H, centeredTop(hDlu));

/**
 * 구입 확인 말풍선: 원작 `0x46fa12` 가 대사창 그리기(`0x46f440`~`0x46f545`)로 담당 장수 얼굴·이름·문구를 띄운 채
 * 수치 입력(320)·확인(346) 상자를 연다. 수치가 바뀌면 문구만 다시 쓴다(`0x46fe4e`) [확인]. 창 모양은 화자 있는 대사창
 * (448×96, 얼굴 왼쪽 = side 1)과 같다 [확인: 영상 27s 이전 얼굴 말풍선].
 */
export function merchantBalloon(stage: Container, host: TownScreenHost, personId: number, body: string): MerchantBalloon {
  const root = new Container();
  root.position.set(BALLOON_POS.x, BALLOON_POS.y);
  const L = dialogInnerLayout(1);
  const art = host.dialogArt?.() ?? null;
  if (art) {
    root.addChild(art.skin.frame(art.pal, 0, BALLOON_W, BALLOON_H));
    root.addChild(art.skin.panel(art.pal, L.panel, L.cornerLeft, L.cornerRight));
    const tail = art.skin.innerTail(art.pal, L.innerTail.x, L.innerTail.y, L.innerTail.left);
    if (tail) root.addChild(tail);
  } else {
    // 그림 파일이 없을 때: 양피지 색 사각형 + 흰 글상자.
    const g = new Graphics().rect(0, 0, BALLOON_W, BALLOON_H).fill(0xc8c090).stroke({ color: 0x404040, width: 1, alignment: 0 });
    g.roundRect(L.cornerLeft.x, L.panel.y, L.cornerRight.x + 16 - L.cornerLeft.x, L.panel.h, 12).fill(0xf8f8f8);
    root.addChild(g);
  }
  const tex = host.faceTexture(personId);
  if (tex) {
    const sp = new Sprite(tex);
    sp.position.set(L.face.x, L.face.y);
    root.addChild(sp);
  }
  const palColor = (idx: number, fb: number): number => {
    const c = art?.pal[idx];
    return c ? (c[0] << 16) | (c[1] << 8) | c[2] : fb;
  };
  const name = new Text({ text: host.state.personName(personId), style: new TextStyle({ fill: palColor(DIALOG_COLORS.name, 0x0000ff), fontFamily: WIN_FONT, fontSize: 16 }) });
  name.resolution = 2;
  name.position.set(L.name.x, L.name.y);
  const text = new Text({ text: body, style: new TextStyle({ fill: palColor(DIALOG_COLORS.body, 0x000000), fontFamily: WIN_FONT, fontSize: 16, lineHeight: 20 }) });
  text.resolution = 2;
  text.position.set(L.body.x, L.body.y);
  root.addChild(name, text);
  stage.addChild(root);
  return {
    setText(s: string) {
      text.text = s;
    },
    destroy() {
      root.destroy({ children: true });
    },
  };
}

/** 장비 구입·해제 때 빈 칸이 없으면 창고 담당 장수가 하는 말(`0x498fa0`·`0x498fb8`). */
export const EQUIP_FULL_TEXT = '창고가 꽉 차 있습니다.';

/**
 * 말풍선만 띄우고 기다린다(`0x46fa12` 종류 0 → `0x46f545`): 아무 단추나 떼면 닫히고, 키는 듣지 않는다.
 * 원작이 300ms 마다 바꾸는 것은 마우스 커서 그림이다(대화 중 커서는 웹이 따로 다루지 않는다).
 */
export async function merchantSay(host: TownScreenHost, personId: number, body: string): Promise<void> {
  const balloon = merchantBalloon(host.stage, host, personId, body);
  await new Promise<void>((resolve) => {
    const veil = new Container();
    veil.label = 'say-veil';
    veil.eventMode = 'static';
    veil.hitArea = new Rectangle(0, 0, 640, 480);
    blockDialogKeys(veil);
    veil.on('pointerup', (e: FederatedPointerEvent) => {
      e.stopPropagation();
      veil.destroy();
      resolve();
    });
    host.stage.addChild(veil);
  });
  balloon.destroy();
}

// ---- 수치 입력(320)·확인(346) 상자 — 버튼 글자 「구입」 ----

/**
 * 수치 입력(대화상자 320 「수치 입력」 131×53 DLU: 글자 1436 + 편집칸 1437 + 위아래 1438 + 확인/취소) [확인: 리소스].
 * 구입 때는 확인 단추 글자가 「구입」(0x48ff80 — `0x46fa12` 모드 1)이고, 수치가 바뀔 때마다 onChange 로 말풍선을 다시 쓴다.
 * 휠·키보드 위/아래로도 바꾸고, 숫자 키·Backspace 로 직접 고친다(편집칸 ES_NUMBER, quantityEditValue). 취소면 null.
 */
export function merchantQuantityBox(stage: Container, prompt: string, min: number, max: number, okText: string, onChange: (n: number) => void, closing: number | null = null): Promise<number | null> {
  return new Promise((resolve) => {
    const win = makeWindow(stage, '수치 입력', 131, 53, 640, 480, { y: underBalloon(53), escape: () => done(null) });
    let v = min;
    let text = String(min);
    win.body.addChild(label(prompt, dx(7), dy(11)));
    const box = new Graphics();
    sunken(box, dx(81), dy(7), dx(29), dy(16), C.window);
    box.rect(dx(81) + 1, dy(7) + 1, dx(29) - 2, dy(16) - 2).stroke({ color: C.dark, width: 1, alignment: 0 });
    const vt = label(text, dx(81) + 4, dy(7) + 5, { align: 'right', w: dx(29) - 8 });
    win.body.addChild(box, vt);
    let okBtn: Button | null = null;
    // 편집칸 갱신(`0x47027e`): 0 이면 칸을 비우고 확인 단추를 끈다 — 말풍선은 호출부가 onChange(0) 으로 「1개당」 문구로 바꾼다.
    const show = (n: number): void => {
      v = n;
      text = n > 0 ? String(n) : '';
      vt.text = text;
      okBtn?.setEnabled(n > 0);
      onChange(n);
    };
    const set = (n: number): void => {
      const next = Math.max(min, Math.min(max, n));
      if (next === v) return;
      show(next);
    };
    // 숫자 입력(편집칸 1437 = ES_NUMBER, 캐럿은 늘 끝 — `EM_SETSEL(자릿수)`): 글자를 뒤에 붙이거나 지운 뒤 quantityEditValue 로 고친다.
    const typeText = (next: string): void => show(quantityEditValue(next === '' ? 0 : Number(next), max));
    const spin = (yy: number, up: boolean): void => {
      const c = new Container();
      c.position.set(dx(111), yy);
      const sw = dx(12);
      const sh = dy(8);
      const g = raised(new Graphics(), 0, 0, sw, sh);
      const cxm = sw / 2;
      if (up) g.poly([cxm - 3, sh / 2 + 2, cxm + 3, sh / 2 + 2, cxm, sh / 2 - 2]).fill(C.dark);
      else g.poly([cxm - 3, sh / 2 - 2, cxm + 3, sh / 2 - 2, cxm, sh / 2 + 2]).fill(C.dark);
      c.addChild(g);
      c.eventMode = 'static';
      c.cursor = 'pointer';
      c.hitArea = new Rectangle(0, 0, sw, sh);
      c.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        set(v + (up ? 1 : -1));
      });
      win.body.addChild(c);
    };
    spin(dy(7), true);
    spin(dy(15), false);
    win.body.eventMode = 'static';
    win.body.on('wheel', (e: FederatedWheelEvent) => {
      e.stopPropagation();
      set(v + (e.deltaY < 0 ? 1 : -1));
    });
    // 편집칸이 처음 초점을 받는다(`0x4700d0` SetFocus). 숫자·Backspace·위아래는 편집칸에 초점이 있을 때만 듣는다.
    const editKey = (key: string): boolean => {
      if (key === 'ArrowUp') set(v + 1);
      else if (key === 'ArrowDown') set(v - 1);
      else if (/^[0-9]$/.test(key)) {
        if (text.length < 9) typeText(text + key);
      } else if (key === 'Backspace') typeText(text.slice(0, -1));
      else return key === 'ArrowLeft' || key === 'ArrowRight';
      return true;
    };
    const done = (r: number | null): void => {
      win.destroy();
      resolve(r);
    };
    const accepts = openGuard();
    okBtn = button(win.body, dx(12), dy(31), dx(50), dy(14), okText, () => (closing === null ? done(v) : void playClosingSound(win, closing).then(() => done(v))), accepts);
    const cancel = button(win.body, dx(71), dy(31), dx(50), dy(14), '취소', () => done(null), accepts);
    const edit = new Container();
    edit.position.set(dx(81), dy(7));
    win.body.addChild(edit);
    win.setFocus(() => [okBtn!.focus('ok', 1), cancel.focus('cancel', 1), { id: 'edit', view: edit, w: dx(29), h: dy(16), key: editKey }], { initial: 'edit', def: 'ok' });
  });
}

/**
 * 확인(대화상자 346 「확인」 122×28 DLU, 단추 두 개) — 무기·방어구 구입 때 말풍선과 함께 뜬다. 모드 1 이면 첫 단추가 「구입」
 * (`0x46fa70`) [확인]. 둘째 단추는 리소스 글자 「아니오」 그대로다(`0x46fa12` 는 단추 1 만 바꾼다).
 */
export function merchantConfirmBox(stage: Container, okText: string, closing: number | null = null): Promise<boolean> {
  return new Promise((resolve) => {
    const win = makeWindow(stage, '확인', 122, 28, 640, 480, { y: underBalloon(28), enter: () => ok(), escape: () => done(false) });
    const done = (v: boolean): void => {
      win.destroy();
      resolve(v);
    };
    const ok = (): void => (closing === null ? done(true) : void playClosingSound(win, closing).then(() => done(true)));
    const accepts = openGuard();
    const yes = button(win.body, dx(7), dy(7), dx(50), dy(14), okText, ok, accepts);
    const no = button(win.body, dx(64), dy(7), dx(50), dy(14), '아니오', () => done(false), accepts);
    win.setFocus(() => [yes.focus('yes', 1), no.focus('no', 1)]);
  });
}
