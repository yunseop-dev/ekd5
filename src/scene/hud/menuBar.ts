// 원작 창 메뉴바(「파일 / 기능 / 정보」, RT_MENU APPMENU)를 캔버스 바로 위 DOM 으로 그린다(Win95 모양, 캔버스와 같은 1.5배).
// 키(Windows 표준 메뉴): Alt·F10 으로 들어가고 나오며, 좌우로 메뉴를, 위아래로 항목을 옮기고, Enter 로 고르고, Esc 로 한 단계 나온다(menuKey).
// 켜짐 규칙은 commands.ts commandEnabled — 연출 중에는 제목까지 회색이다(영상 267s). 명령 실행은 HudCommandSink 가 맡는다.
import { APP_MENU, type CmdId, commandEnabled, menuTitleEnabled, type UiModeInput } from './commands.js';

export interface HudCommandSink {
  modeInput(): UiModeInput;
  run(cmd: CmdId): void;
}

const CSS = `
.ekd5-menubar{display:flex;gap:0;background:#c0c0c0;height:27px;align-items:stretch;font-family:'GulimChe','굴림체',Gulim,'Malgun Gothic',sans-serif;font-size:18px;color:#000;user-select:none;border-bottom:1px solid #808080;box-shadow:0 1px 0 #fff;position:relative;width:100%}
.ekd5-menubar .mb-title{padding:2px 12px;cursor:default;line-height:22px}
.ekd5-menubar .mb-title.off{color:#808080;text-shadow:1px 1px 0 #fff}
.ekd5-menubar .mb-title.open{background:#000080;color:#fff;text-shadow:none}
.ekd5-menubar .mb-drop{position:absolute;top:27px;background:#c0c0c0;border:2px outset #fff;box-shadow:1px 1px 0 #000;z-index:400;min-width:210px;padding:2px 0}
.ekd5-menubar .mb-item{padding:3px 28px 3px 28px;white-space:nowrap;line-height:22px}
.ekd5-menubar .mb-item.off{color:#808080;text-shadow:1px 1px 0 #fff}
.ekd5-menubar .mb-item:not(.off):hover,.ekd5-menubar .mb-item.sel{background:#000080;color:#fff}
.ekd5-menubar .mb-item.off.sel{color:#808080;text-shadow:none}
.ekd5-menubar .mb-sep{border-top:1px solid #808080;border-bottom:1px solid #fff;margin:4px 2px}
`;

export interface MenuBarHandle {
  el: HTMLElement;
  refresh(): void;
  destroy(): void;
}

/** 메뉴 키보드 상태. title = 강조된 제목(−1 = 메뉴 밖), item = 펼친 목록에서 고른 줄(−1 = 펼치기만 함, null = 안 펼침). */
export interface MenuKeyState {
  title: number;
  item: number | null;
}
export const MENU_CLOSED: MenuKeyState = { title: -1, item: null };

/** 키 하나를 처리한 다음 상태(메뉴가 받지 않는 키면 null). run = 실행할 항목 줄. enabled 는 제목별 켜짐, 구분선은 건너뛴다. */
export function menuKey(key: string, s: MenuKeyState, menus: readonly { items: readonly { cmd: CmdId | null }[] }[], enabled: (title: number) => boolean): { state: MenuKeyState; run?: number } | null {
  const step = (from: number, d: number): number => {
    for (let i = 1; i <= menus.length; i++) {
      const t = (from + d * i + menus.length * i) % menus.length;
      if (enabled(t)) return t;
    }
    return -1;
  };
  if (key === 'Alt' || key === 'F10') return { state: s.title >= 0 ? MENU_CLOSED : { title: step(-1, 1), item: null } };
  if (s.title < 0) return null;
  const items = menus[s.title]!.items;
  const move = (from: number, d: number): number => {
    let i = from;
    do i = (i + d + items.length) % items.length;
    while (items[i]!.cmd === null);
    return i;
  };
  switch (key) {
    case 'Escape':
      return { state: s.item === null ? MENU_CLOSED : { title: s.title, item: null } };
    case 'ArrowLeft':
    case 'ArrowRight':
      return { state: { title: step(s.title, key === 'ArrowLeft' ? -1 : 1), item: s.item === null ? null : 0 } };
    case 'ArrowDown':
      return { state: { title: s.title, item: s.item === null ? 0 : move(s.item, 1) } };
    case 'ArrowUp':
      return { state: { title: s.title, item: s.item === null ? 0 : move(s.item < 0 ? 0 : s.item, -1) } };
    case 'Enter':
      if (s.item === null) return { state: { title: s.title, item: 0 } };
      return s.item < 0 ? { state: s } : { state: s, run: s.item };
    default:
      return { state: s }; // 메뉴에 있는 동안 다른 키는 게임으로 가지 않는다
  }
}

export function mountMenuBar(host: HTMLElement, sink: HudCommandSink): MenuBarHandle {
  if (!document.getElementById('ekd5-menubar-css')) {
    const st = document.createElement('style');
    st.id = 'ekd5-menubar-css';
    st.textContent = CSS;
    document.head.appendChild(st);
  }
  const el = document.createElement('div');
  el.className = 'ekd5-menubar';
  el.setAttribute('role', 'menubar');
  host.prepend(el);
  const titles: HTMLElement[] = [];
  let drop: HTMLElement | null = null;
  let openIndex = -1;
  let keys = MENU_CLOSED;

  const close = (): void => {
    drop?.remove();
    drop = null;
    openIndex = -1;
    titles.forEach((t) => t.classList.remove('open'));
    keys = MENU_CLOSED;
  };

  const open = (i: number): void => {
    close();
    const m = sink.modeInput();
    const def = APP_MENU[i]!;
    openIndex = i;
    titles[i]!.classList.add('open');
    drop = document.createElement('div');
    drop.className = 'mb-drop';
    drop.setAttribute('role', 'menu');
    drop.style.left = `${titles[i]!.offsetLeft}px`;
    for (const it of def.items) {
      if (it.cmd === null) {
        const s = document.createElement('div');
        s.className = 'mb-sep';
        drop.appendChild(s);
        continue;
      }
      const cmd = it.cmd;
      const row = document.createElement('div');
      const on = commandEnabled(cmd, m);
      row.className = `mb-item${on ? '' : ' off'}`;
      row.setAttribute('role', 'menuitem');
      row.textContent = it.label;
      row.dataset.cmd = String(cmd);
      row.addEventListener('pointerdown', (e) => {
        e.stopPropagation();
        if (!on) return;
        close();
        sink.run(cmd);
      });
      drop.appendChild(row);
    }
    el.appendChild(drop);
  };

  APP_MENU.forEach((def, i) => {
    const t = document.createElement('div');
    t.className = 'mb-title';
    t.textContent = def.title;
    t.setAttribute('role', 'menuitem');
    t.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (openIndex === i || t.classList.contains('off')) close();
      else open(i);
    });
    t.addEventListener('pointerenter', () => {
      if (openIndex >= 0 && openIndex !== i && !t.classList.contains('off')) open(i);
    });
    titles.push(t);
    el.appendChild(t);
  });

  /** 키로 옮긴 상태를 화면에 맞춘다. */
  const show = (s: MenuKeyState): void => {
    if (s.item === null) {
      close();
      if (s.title >= 0) titles[s.title]!.classList.add('open');
    } else {
      if (openIndex !== s.title) open(s.title);
      drop!.childNodes.forEach((n, i) => (n as HTMLElement).classList.toggle('sel', i === s.item));
    }
    keys = s;
  };
  const enabledTitle = (i: number): boolean => menuTitleEnabled(APP_MENU[i]!, sink.modeInput());
  let altAlone = false;
  const onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    // Alt 는 다른 키 없이 눌렀다 뗄 때 듣는다.
    if (e.type === 'keyup') {
      if (e.key !== 'Alt' || !altAlone) return;
    } else {
      altAlone = e.key === 'Alt' && !e.repeat;
      if (e.key === 'Alt') return;
    }
    if (keys.title < 0 && sink.modeInput().modal) return; // 창이 떠 있으면 본 창(메뉴)이 막혀 있다
    const from = openIndex >= 0 && keys.title < 0 ? { title: openIndex, item: -1 } : keys;
    const next = menuKey(e.key, from, APP_MENU, enabledTitle);
    if (!next) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (next.run === undefined) {
      show(next.state);
      return;
    }
    const cmd = APP_MENU[next.state.title]!.items[next.run]!.cmd!;
    if (!commandEnabled(cmd, sink.modeInput())) return;
    close();
    sink.run(cmd);
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKey, true);

  const onDocDown = (): void => close();
  document.addEventListener('pointerdown', onDocDown);

  const refresh = (): void => {
    const m = sink.modeInput();
    APP_MENU.forEach((def, i) => titles[i]!.classList.toggle('off', !menuTitleEnabled(def, m)));
  };
  const timer = setInterval(refresh, 250);
  refresh();

  return {
    el,
    refresh,
    destroy() {
      clearInterval(timer);
      document.removeEventListener('pointerdown', onDocDown);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('keyup', onKey, true);
      el.remove();
    },
  };
}
