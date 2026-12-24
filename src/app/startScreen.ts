// 시작 화면: 데이터 폴더 선택(드래그&드롭 또는 <input webkitdirectory>) + 시나리오 번호 + 이어하기.
import { setUserBgmFiles } from '../scene/bgmFolder.js';
import type { GameFiles } from '../data/fs.js';
import type { BattleSnapshot } from '../vm/battleSnapshot.js';
import type { SerializedGameState } from './saveData.js';
import { SAVE_SLOT_COUNT, loadSlots } from './saveStorage.js';
import { BrowserGameFiles } from './browserFiles.js';
import { DevServerGameFiles } from './devDataFiles.js';

export interface StartResult {
  files: GameFiles;
  scenarioN: number;
  /** "이어하기"로 골랐으면 그 슬롯의 GameState 스냅샷(직렬화된 것, main.ts가 deserializeGameState로 되먹인다). */
  resumeState?: SerializedGameState;
  /** 전투 중에 저장한 슬롯이면 그 전투 상태. */
  resumeBattle?: BattleSnapshot;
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
      <button id="ekd5-start-btn" disabled>시작(새 게임)</button>
      <div class="ekd5-row">
        <label>BGM 폴더(선택, Track02.mp3 등 — 없으면 무음): <input id="ekd5-bgm-input" type="file" multiple style="display:none" /></label>
        <button id="ekd5-bgm-btn">BGM 폴더 선택</button>
        <span id="ekd5-bgm-status"></span>
      </div>
      <h2>이어하기</h2>
      <div id="ekd5-continue-list"></div>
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

    // ---- BGM 폴더(선택) ----
    const bgmBtn = wrap.querySelector<HTMLButtonElement>('#ekd5-bgm-btn')!;
    const bgmInput = wrap.querySelector<HTMLInputElement>('#ekd5-bgm-input')!;
    const bgmStatus = wrap.querySelector<HTMLSpanElement>('#ekd5-bgm-status')!;
    bgmInput.setAttribute('webkitdirectory', '');
    bgmBtn.addEventListener('click', () => bgmInput.click());
    bgmInput.addEventListener('change', () => {
      if (bgmInput.files && bgmInput.files.length > 0) {
        setUserBgmFiles(new BrowserGameFiles(bgmInput.files));
        bgmStatus.textContent = `${bgmInput.files.length}개 파일 등록됨`;
      }
    });

    // ---- 이어하기(localStorage 세이브 슬롯) ----
    const continueList = wrap.querySelector<HTMLDivElement>('#ekd5-continue-list')!;
    function renderContinueList(): void {
      continueList.innerHTML = '';
      const slots = loadSlots();
      const any = slots.some((s) => s !== null);
      if (!any) {
        continueList.textContent = '(저장된 슬롯 없음)';
        return;
      }
      for (let i = 0; i < SAVE_SLOT_COUNT; i++) {
        const slot = slots[i];
        if (!slot) continue;
        const row = document.createElement('div');
        row.className = 'ekd5-row';
        const date = (() => {
          try {
            return new Date(slot.savedAt).toLocaleString('ko-KR');
          } catch {
            return slot.savedAt;
          }
        })();
        row.innerHTML = `<button data-idx="${i}">슬롯 ${i} 이어하기</button> <span>${slot.fileLabel} · ${slot.chapterLabel} · 금 ${slot.gold} · 간웅도 ${slot.kanyuudo} · ${date}</span>`;
        const btn = row.querySelector('button')!;
        btn.addEventListener('click', () => {
          if (!files) {
            status.textContent = '먼저 원본 데이터 폴더를 선택하세요(이어하기도 데이터 파일이 필요합니다).';
            return;
          }
          resolve({ files, scenarioN: slot.gameState.scenarioN as number, resumeState: slot.gameState, resumeBattle: slot.battle });
        });
        continueList.appendChild(row);
      }
    }
    renderContinueList();
  });
}
