// 시작 화면: 데이터 폴더 선택(드래그&드롭 또는 <input webkitdirectory>) + 시나리오 번호.
import type { GameFiles } from '../data/fs.js';
import { BrowserGameFiles } from './browserFiles.js';
import { DevServerGameFiles } from './devDataFiles.js';

export interface StartResult {
  files: GameFiles;
  scenarioN: number;
}

/** webkitdirectory 사용 시 TS DOM 타입에 없는 속성이 있어 보강한다. */
interface FileWithRelPath extends File {
  webkitRelativePath: string;
}

export function mountStartScreen(root: HTMLElement): Promise<StartResult> {
  return new Promise((resolve) => {
    const params = new URLSearchParams(location.search);
    const dataUrl = params.get('dataUrl');

    root.innerHTML = '';
    const wrap = document.createElement('div');
    wrap.className = 'ekd5-start';
    wrap.innerHTML = `
      <h1>조조전(EKD5) 웹 재구현 — M1</h1>
      <p>원본 데이터 폴더를 선택하세요(업로드되지 않고 브라우저 메모리에만 보관됩니다).</p>
      <div id="ekd5-drop" class="ekd5-drop">여기로 폴더를 드래그하거나 아래 버튼을 누르세요</div>
      <input id="ekd5-dir-input" type="file" multiple style="display:none" />
      <div class="ekd5-row">
        <label>시작 시나리오 번호(n, 짝수=R_xx, 홀수=S_xx): <input id="ekd5-scenario" type="number" value="0" min="0" /></label>
      </div>
      <div id="ekd5-status"></div>
      <button id="ekd5-start-btn" disabled>시작</button>
    `;
    root.appendChild(wrap);

    const status = wrap.querySelector<HTMLDivElement>('#ekd5-status')!;
    const startBtn = wrap.querySelector<HTMLButtonElement>('#ekd5-start-btn')!;
    const scenarioInput = wrap.querySelector<HTMLInputElement>('#ekd5-scenario')!;
    const dirInput = wrap.querySelector<HTMLInputElement>('#ekd5-dir-input')!;
    dirInput.setAttribute('webkitdirectory', '');

    let files: GameFiles | null = null;

    function setFiles(f: GameFiles, countLabel: string): void {
      files = f;
      status.textContent = `데이터 로드됨: ${countLabel}`;
      startBtn.disabled = false;
    }

    if (dataUrl) {
      // 개발 서버 전용 경로: Playwright 등에서 폴더 업로드가 어려울 때 사용.
      setFiles(new DevServerGameFiles(dataUrl), `dev 서버(${dataUrl})`);
    }

    const dropZone = wrap.querySelector<HTMLDivElement>('#ekd5-drop')!;
    dropZone.addEventListener('click', () => dirInput.click());
    dirInput.addEventListener('change', () => {
      if (dirInput.files && dirInput.files.length > 0) {
        setFiles(new BrowserGameFiles(dirInput.files), `${dirInput.files.length}개 파일`);
      }
    });
    dropZone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropZone.classList.add('over');
    });
    dropZone.addEventListener('dragleave', () => dropZone.classList.remove('over'));
    dropZone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropZone.classList.remove('over');
      void handleDrop(e.dataTransfer);
    });

    async function handleDrop(dt: DataTransfer | null): Promise<void> {
      if (!dt) return;
      const collected: File[] = [];
      const items = Array.from(dt.items);
      async function walk(entry: FileSystemEntry): Promise<void> {
        if (entry.isFile) {
          await new Promise<void>((res) => {
            (entry as FileSystemFileEntry).file((f) => {
              collected.push(f as FileWithRelPath);
              res();
            });
          });
        } else if (entry.isDirectory) {
          const reader = (entry as FileSystemDirectoryEntry).createReader();
          const entries = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res));
          for (const e of entries) await walk(e);
        }
      }
      for (const item of items) {
        const entry = item.webkitGetAsEntry?.();
        if (entry) await walk(entry);
      }
      if (collected.length > 0) setFiles(new BrowserGameFiles(collected), `${collected.length}개 파일(드래그)`);
    }

    startBtn.addEventListener('click', () => {
      if (!files) return;
      const scenarioN = Number(scenarioInput.value) || 0;
      resolve({ files, scenarioN });
    });
  });
}
