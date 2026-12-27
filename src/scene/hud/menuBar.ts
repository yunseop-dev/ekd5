// 원작 창 메뉴바(「파일 / 기능 / 정보」, RT_MENU APPMENU)를 캔버스 바로 위 DOM 으로 그린다(Win95 모양, 캔버스와 같은 1.5배).
// 켜짐 규칙은 commands.ts commandEnabled — 연출 중에는 제목까지 회색이다(영상 267s). 명령 실행은 HudCommandSink 가 맡는다.
import { APP_MENU, type CmdId, commandEnabled, menuTitleEnabled, type UiModeInput } from './commands.js';

export interface HudCommandSink {
  modeInput(): UiModeInput;
  run(cmd: CmdId): void;
}

const CSS = `
.ekd5-menubar{display:flex;gap:0;background:#c0c0c0;height:27px;align-items:stretch;font-family:'GulimChe','굴림체',Gulim,'Malgun Gothic',sans-serif;font-size:18px;color:#000;user-select:none;border-bottom:1px solid #808080;box-shadow:0 1px 0 #fff;position:relative;width:960px}
.ekd5-menubar .mb-title{padding:2px 12px;cursor:default;line-height:22px}
.ekd5-menubar .mb-title.off{color:#808080;text-shadow:1px 1px 0 #fff}
.ekd5-menubar .mb-title.open{background:#000080;color:#fff;text-shadow:none}
.ekd5-menubar .mb-drop{position:absolute;top:27px;background:#c0c0c0;border:2px outset #fff;box-shadow:1px 1px 0 #000;z-index:400;min-width:210px;padding:2px 0}
.ekd5-menubar .mb-item{padding:3px 28px 3px 28px;white-space:nowrap;line-height:22px}
.ekd5-menubar .mb-item.off{color:#808080;text-shadow:1px 1px 0 #fff}
.ekd5-menubar .mb-item:not(.off):hover{background:#000080;color:#fff}
.ekd5-menubar .mb-sep{border-top:1px solid #808080;border-bottom:1px solid #fff;margin:4px 2px}
`;

export interface MenuBarHandle {
  el: HTMLElement;
  refresh(): void;
  destroy(): void;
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

  const close = (): void => {
    drop?.remove();
    drop = null;
    openIndex = -1;
    titles.forEach((t) => t.classList.remove('open'));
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
      el.remove();
    },
  };
}
