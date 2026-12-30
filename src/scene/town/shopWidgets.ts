// 구입·매각 창 전용 위젯: 아이콘 탭, 「이름 | 병과」 콤보, 상인 말풍선, 수치 입력·확인 상자.
// winKit.ts(공용)의 위젯 모양을 바꾸지 않으려고 따로 둔다. 근거는 각 함수 주석.
import { Container, Graphics, Rectangle, Sprite, Text, TextStyle, type FederatedPointerEvent, type FederatedWheelEvent, type Texture } from 'pixi.js';
import { DIALOG_COLORS, dialogInnerLayout } from '../dialogLayout.js';
import { quantityEditValue } from '../../town/shop.js';
import type { TownScreenHost } from './host.js';
import { type Button, type Combo, type Tabs, C, PERSON_COMBO_SE, WIN_FONT, button, comboFocus, dx, dy, getWindowPattern, label, makeWindow, openGuard, patternFill, playClosingSound, playDialogSound, raised, sunken, tabFocus, textWidth } from './winKit.js';

// ---- 아이콘 탭(SysTabControl32 + 이미지 목록 0x49d594 = CmdIcon.dll) ----

/**
 * 탭 머리 = 16×16 아이콘 + 글자. 구입·매각 탭은 CmdIcon.dll 이미지 목록(`0x40bbea`: 100 부터 4장)을 쓰고
 * 무기상 iImage 0(칼), 도구상 iImage 2(콩)이다(`0x474366`~`0x474402`, TCM_SETIMAGELIST·TCM_INSERTITEM) [확인].
 */
export function iconTabs(parent: Container, x: number, y: number, w: number, h: number, titles: string[], icons: (Texture | null)[], onChange: (i: number) => void): Pick<Tabs, 'setActive' | 'focus'> {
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
      hc.on('pointertap', (e: FederatedPointerEvent) => {
        e.stopPropagation();
        if (e.button === 2) return;
        go(i);
      });
      heads.addChild(hc);
      tx += tw;
    });
  };
  draw();
  parent.addChild(view);
  return {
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
  let popup: Container | null = null;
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
    clsT.style.fill = enabled ? C.text : C.disabled;
  };
  draw();
  const close = (): void => {
    popup?.destroy({ children: true });
    popup = null;
  };
  const choose = (i: number): void => {
    playDialogSound(PERSON_COMBO_SE.choose);
    cur = i;
    draw();
    onChange(cur);
  };
  view.eventMode = 'static';
  view.hitArea = new Rectangle(0, 0, w, H);
  view.on('pointertap', (e: FederatedPointerEvent) => {
    e.stopPropagation();
    if (!enabled || e.button === 2) return;
    if (popup) {
      close();
      return;
    }
    playDialogSound(PERSON_COMBO_SE.open);
    const p = new Container();
    const pos = overlayHost.toLocal(view.toGlobal({ x: 0, y: H }));
    p.position.set(pos.x, pos.y);
    const rowH = 16;
    const n = Math.min(items.length, 14);
    p.addChild(new Graphics().rect(0, 0, w, n * rowH + 2).fill(C.window).stroke({ color: C.dark, width: 1, alignment: 0 }));
    let start = Math.max(0, Math.min(cur - Math.floor(n / 2), items.length - n));
    const drawRows = (): void => {
      for (const c of p.children.slice(1)) c.destroy({ children: true });
      for (let i = start; i < start + n; i++) {
        const rc = new Container();
        rc.position.set(1, 1 + (i - start) * rowH);
        const on = i === cur;
        if (on) rc.addChild(new Graphics().rect(0, 0, w - 2, rowH).fill(C.select));
        const col = on ? C.selectText : C.text;
        rc.addChild(label(items[i]?.name ?? '', 1, 1, { color: col, align: 'center', w: half }));
        rc.addChild(new Graphics().moveTo(1 + half, 2).lineTo(1 + half, rowH - 2).stroke({ color: C.shadow, width: 1, alignment: 0 }));
        rc.addChild(label(items[i]?.cls ?? '', 1 + half, 1, { color: col, align: 'center', w: w - 2 - half }));
        rc.eventMode = 'static';
        rc.cursor = 'pointer';
        rc.hitArea = new Rectangle(0, 0, w - 2, rowH);
        const idx = i;
        rc.on('pointertap', (ev: FederatedPointerEvent) => {
          ev.stopPropagation();
          if (ev.button === 2) return;
          close();
          if (idx !== cur) choose(idx);
        });
        p.addChild(rc);
      }
    };
    drawRows();
    p.eventMode = 'static';
    p.on('wheel', (ev: FederatedWheelEvent) => {
      ev.stopPropagation();
      start = Math.max(0, Math.min(items.length - n, start + (ev.deltaY > 0 ? 2 : -2)));
      drawRows();
    });
    overlayHost.addChild(p);
    popup = p;
  });
  parent.addChild(view);
  return {
    focus: (id, group) => comboFocus(id, group, { view, w, h: H, count: items.length, index: () => cur, choose, isOpen: () => popup !== null, close, cancelled: () => playDialogSound(PERSON_COMBO_SE.cancel), enabled: () => enabled }),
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

/**
 * 구입 확인 말풍선: 원작 `0x46fa12` 가 대사창 그리기(`0x46f440`~`0x46f545`)로 담당 장수 얼굴·이름·문구를 띄운 채
 * 수치 입력(320)·확인(346) 상자를 연다. 수치가 바뀌면 문구만 다시 쓴다(`0x46fe4e`) [확인]. 창 모양은 화자 있는 대사창
 * (448×96, 얼굴 왼쪽 = side 1)과 같다 [확인: 영상 27s 이전 얼굴 말풍선]. 자리(x 16, y = 구입 창 위 + 37)는 영상 27s 에서 잰 값 [추정].
 */
export function merchantBalloon(stage: Container, host: TownScreenHost, personId: number, x: number, y: number, body: string): MerchantBalloon {
  const root = new Container();
  root.position.set(x, y);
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

/** 말풍선만 띄우고 아무 곳이나 누를 때까지 기다린다(`0x46fa12` 종류 0). */
export async function merchantSay(host: TownScreenHost, personId: number, y: number, body: string): Promise<void> {
  const balloon = merchantBalloon(host.stage, host, personId, 16, y, body);
  await new Promise<void>((resolve) => {
    const veil = new Container();
    veil.label = 'say-veil';
    veil.eventMode = 'static';
    veil.hitArea = new Rectangle(0, 0, 640, 480);
    veil.on('pointertap', (e: FederatedPointerEvent) => {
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
 * 휠·키보드 위/아래로도 바꾸고, 숫자 키·Backspace 로 직접 고친다(편집칸 ES_NUMBER, quantityEditValue). x,y = 창 틀 왼쪽 위(px). 취소면 null.
 */
export function merchantQuantityBox(stage: Container, x: number, y: number, prompt: string, min: number, max: number, okText: string, onChange: (n: number) => void, closing: number | null = null): Promise<number | null> {
  return new Promise((resolve) => {
    const win = makeWindow(stage, '수치 입력', 131, 53, 640, 480, { x, y, veilAlpha: 0, escape: () => done(null) });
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
 * (`0x46fa70`) [확인]. 둘째 단추 글자는 리소스 「아니오」 그대로인지 「취소」로 바뀌는지 [미확인] — 수치 입력과 맞춰 「취소」.
 */
export function merchantConfirmBox(stage: Container, x: number, y: number, okText: string, closing: number | null = null): Promise<boolean> {
  return new Promise((resolve) => {
    const win = makeWindow(stage, '확인', 122, 28, 640, 480, { x, y, veilAlpha: 0, enter: () => ok(), escape: () => done(false) });
    const done = (v: boolean): void => {
      win.destroy();
      resolve(v);
    };
    const ok = (): void => (closing === null ? done(true) : void playClosingSound(win, closing).then(() => done(true)));
    const accepts = openGuard();
    const yes = button(win.body, dx(7), dy(7), dx(50), dy(14), okText, ok, accepts);
    const no = button(win.body, dx(64), dy(7), dx(50), dy(14), '취소', () => done(false), accepts);
    win.setFocus(() => [yes.focus('yes', 1), no.focus('no', 1)]);
  });
}
