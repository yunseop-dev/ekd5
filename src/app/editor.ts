// 모드/편집 도구(M2). ?editor 로 들어온다. 사람 눈에 보이는 대로 간단한 DOM UI — 데이터
// 폴더 선택(startScreen.ts 와 같은 방식) -> 표 편집(장수/아이템/병과) + EEX 텍스트 편집기 ->
// 수정된 파일 내려받기 / 플레이어로 미리보기.
import { Application } from 'pixi.js';
import { decodeCp932 } from '../data/codec.js';
import type { GameFiles } from '../data/fs.js';
import {
  type ParsedSection,
  type RawTable,
  type WDoc,
  type WSection,
  collectLockedStrings,
  decodeEexFile,
  disassembleSection,
  encodeEexFileFromParsedSections,
  parseSectionText,
} from '../data/eexWriter.js';
import { EQUIP_BASE } from '../data/eex.js';
import type { Class, Item, Master, Person } from '../data/master.js';
import { parseMaster } from '../data/master.js';
import { writeMaster } from '../data/masterWriter.js';
import { PixiRenderer } from '../scene/pixiRenderer.js';
import { GameState } from '../vm/state.js';
import { runGameLoop } from './gameLoop.js';
import { BrowserGameFiles } from './browserFiles.js';
import { DevServerGameFiles } from './devDataFiles.js';
import { OverlayGameFiles } from './overlayFiles.js';

interface FileWithRelPath extends File {
  webkitRelativePath: string;
}

interface EditorState {
  files: GameFiles;
  master: Master | null;
  dataE5Bytes: Uint8Array | null;
  masterDirty: boolean;
  /** 파일명(대문자, 원본 그대로) -> 디코드한 문서. */
  eexDocs: Map<string, WDoc>;
  eexDirty: Set<string>;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, html = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (html) e.innerHTML = html;
  return e;
}

function downloadBytes(name: string, bytes: Uint8Array): void {
  const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: name });
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** 무기/방어구 이름 추정(미확인): EEX 스크립트 인자(태그 59/60)가 쓰는 EQUIP_BASE 관례를
 * 장수 레코드의 weaponId/armorId 에도 그대로 적용해 봤다 — 원작이 실제로 같은 오프셋을 쓰는지는
 * 확인하지 못했다(미확인). 범위를 벗어나면 그냥 번호만 보여준다. */
function equipName(items: Item[], base: number, id: number): string {
  const k = base + id - 2;
  if (id >= 2 && k >= 0 && k < items.length) return items[k]!.name;
  return '';
}

function showError(host: HTMLElement, msg: string): void {
  host.textContent = msg;
  host.classList.add('ekd5-editor-error');
}
function clearError(host: HTMLElement): void {
  host.textContent = '';
  host.classList.remove('ekd5-editor-error');
}

export function mountEditor(root: HTMLElement): void {
  root.innerHTML = '';
  const wrap = el('div', { class: 'ekd5-editor' });
  root.appendChild(wrap);

  const params = new URLSearchParams(location.search);
  const dataUrl = params.get('dataUrl');

  const pickScreen = el(
    'div',
    {},
    `<h1>조조전(EKD5) 편집기 — M2</h1>
     <p>원본 데이터 폴더를 선택하세요(업로드되지 않고 브라우저 메모리에만 보관됩니다).</p>
     <div id="ed-drop" class="ekd5-drop">여기로 폴더를 드래그하거나 아래 버튼을 누르세요</div>
     <input id="ed-dir-input" type="file" multiple style="display:none" />
     <div id="ed-status"></div>`,
  );
  wrap.appendChild(pickScreen);

  const status = pickScreen.querySelector<HTMLDivElement>('#ed-status')!;
  const dropZone = pickScreen.querySelector<HTMLDivElement>('#ed-drop')!;
  const dirInput = pickScreen.querySelector<HTMLInputElement>('#ed-dir-input')!;
  dirInput.setAttribute('webkitdirectory', '');

  function start(files: GameFiles, label: string): void {
    status.textContent = `데이터 로드됨: ${label}`;
    pickScreen.remove();
    mountMain(wrap, files);
  }

  if (dataUrl) start(new DevServerGameFiles(dataUrl), `dev 서버(${dataUrl})`);

  dropZone.addEventListener('click', () => dirInput.click());
  dirInput.addEventListener('change', () => {
    if (dirInput.files && dirInput.files.length > 0) start(new BrowserGameFiles(dirInput.files), `${dirInput.files.length}개 파일`);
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
    async function walk(entry: FileSystemEntry): Promise<void> {
      if (entry.isFile) {
        await new Promise<void>((res) => (entry as FileSystemFileEntry).file((f) => (collected.push(f as FileWithRelPath), res())));
      } else if (entry.isDirectory) {
        const reader = (entry as FileSystemDirectoryEntry).createReader();
        const entries = await new Promise<FileSystemEntry[]>((res) => reader.readEntries(res));
        for (const en of entries) await walk(en);
      }
    }
    for (const item of Array.from(dt.items)) {
      const entry = item.webkitGetAsEntry?.();
      if (entry) await walk(entry);
    }
    if (collected.length > 0) start(new BrowserGameFiles(collected), `${collected.length}개 파일(드래그)`);
  }
}

function mountMain(wrap: HTMLElement, files: GameFiles): void {
  const state: EditorState = {
    files,
    master: null,
    dataE5Bytes: null,
    masterDirty: false,
    eexDocs: new Map(),
    eexDirty: new Set(),
  };

  const main = el(
    'div',
    { class: 'ekd5-editor-main' },
    `
    <div class="ekd5-editor-topbar">
      <button id="ed-tab-persons">장수</button>
      <button id="ed-tab-items">아이템</button>
      <button id="ed-tab-classes">병과</button>
      <button id="ed-tab-eex">EEX 편집기</button>
      <span class="ekd5-editor-spacer"></span>
      <span id="ed-dirty-count"></span>
      <button id="ed-download">수정된 파일 내려받기</button>
      <button id="ed-preview">플레이어로 미리보기</button>
    </div>
    <div id="ed-body"></div>
  `,
  );
  wrap.appendChild(main);
  const body = main.querySelector<HTMLDivElement>('#ed-body')!;
  const dirtyCount = main.querySelector<HTMLSpanElement>('#ed-dirty-count')!;

  function updateDirtyCount(): void {
    const n = (state.masterDirty ? 1 : 0) + state.eexDirty.size;
    dirtyCount.textContent = n > 0 ? `수정된 파일 ${n}개` : '';
  }

  async function ensureMaster(): Promise<Master> {
    if (!state.master) {
      state.dataE5Bytes = await state.files.read('DATA.E5');
      state.master = parseMaster(state.dataE5Bytes);
    }
    return state.master;
  }

  main.querySelector('#ed-tab-persons')!.addEventListener('click', () => void renderPersonsTab());
  main.querySelector('#ed-tab-items')!.addEventListener('click', () => void renderItemsTab());
  main.querySelector('#ed-tab-classes')!.addEventListener('click', () => void renderClassesTab());
  main.querySelector('#ed-tab-eex')!.addEventListener('click', () => renderEexTab());
  main.querySelector('#ed-download')!.addEventListener('click', () => void downloadAll());
  main.querySelector('#ed-preview')!.addEventListener('click', () => void openPreview());

  async function renderPersonsTab(): Promise<void> {
    const master = await ensureMaster();
    const classNames = master.classes.map((c, i) => `${i}:이동${c.move}`);
    body.innerHTML = `<table class="ekd5-ed-table" id="ed-persons-table"><thead><tr>
      <th>#</th><th>이름</th><th>얼굴기반</th><th>필살유형</th>
      <th>자질1</th><th>자질2</th><th>자질3</th><th>자질4</th><th>자질5</th>
      <th>HP</th><th>MP</th><th>병과</th><th>Lv</th><th>경험</th>
      <th>무기</th><th>무기이름</th><th>방어구</th><th>방어구이름</th>
    </tr></thead><tbody>${master.persons
      .map(
        (p, i) => `<tr data-idx="${i}">
      <td>${i}</td>
      <td><input data-f="name" value="${escapeAttr(p.name)}" size="8" /></td>
      <td><input data-f="faceBase" type="number" value="${p.faceBase}" size="4" /></td>
      <td><input data-f="criticalLineType" type="number" value="${p.criticalLineType}" size="2" /></td>
      ${p.aptitudes.map((a, k) => `<td><input data-f="apt${k}" type="number" value="${a}" size="2" /></td>`).join('')}
      <td><input data-f="hpBase" type="number" value="${p.hpBase}" size="4" /></td>
      <td><input data-f="mpBase" type="number" value="${p.mpBase}" size="3" /></td>
      <td><input data-f="classId" type="number" value="${p.classId}" size="3" title="${escapeAttr(classNames[p.classId] ?? '')}" /></td>
      <td><input data-f="level" type="number" value="${p.level}" size="3" /></td>
      <td><input data-f="exp" type="number" value="${p.exp}" size="3" /></td>
      <td><input data-f="weaponId" type="number" value="${p.weaponId}" size="3" /></td>
      <td class="ed-equip-name" data-kind="weapon">${escapeHtml(equipName(master.items, EQUIP_BASE[59]!, p.weaponId))}</td>
      <td><input data-f="armorId" type="number" value="${p.armorId}" size="3" /></td>
      <td class="ed-equip-name" data-kind="armor">${escapeHtml(equipName(master.items, EQUIP_BASE[60]!, p.armorId))}</td>
    </tr>`,
      )
      .join('')}</tbody></table>
    <p class="ekd5-editor-note">무기/방어구 이름은 EEX 스크립트 인자가 쓰는 오프셋 관례(EQUIP_BASE)를 장수 레코드에도 적용한 추정치다 — 원작이 실제로 같은 매핑을 쓰는지는 미확인.</p>
    <div id="ed-error" class="ekd5-editor-error"></div>`;

    const table = body.querySelector<HTMLTableElement>('#ed-persons-table')!;
    const errBox = body.querySelector<HTMLDivElement>('#ed-error')!;
    table.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const tr = input.closest('tr');
      if (!tr) return;
      const idx = Number(tr.dataset['idx']);
      const person = master.persons[idx]!;
      const field = input.dataset['f']!;
      try {
        applyPersonField(person, field, input.value);
        clearError(errBox);
        state.masterDirty = true;
        updateDirtyCount();
        if (field === 'weaponId') {
          tr.querySelector<HTMLElement>('.ed-equip-name[data-kind="weapon"]')!.textContent = equipName(
            master.items,
            EQUIP_BASE[59]!,
            person.weaponId,
          );
        }
        if (field === 'armorId') {
          tr.querySelector<HTMLElement>('.ed-equip-name[data-kind="armor"]')!.textContent = equipName(
            master.items,
            EQUIP_BASE[60]!,
            person.armorId,
          );
        }
      } catch (err) {
        showError(errBox, String(err instanceof Error ? err.message : err));
      }
    });
  }

  function applyPersonField(p: Person, field: string, raw: string): void {
    if (field === 'name') {
      p.name = raw;
      return;
    }
    if (field.startsWith('apt')) {
      const k = Number(field.slice(3));
      p.aptitudes[k as 0 | 1 | 2 | 3 | 4] = clampByte(raw);
      return;
    }
    const n = clampByte(raw);
    const n16 = clampU16(raw);
    switch (field) {
      case 'faceBase':
        p.faceBase = n16;
        return;
      case 'criticalLineType':
        p.criticalLineType = n;
        return;
      case 'hpBase':
        p.hpBase = n16;
        return;
      case 'mpBase':
        p.mpBase = n;
        return;
      case 'classId':
        p.classId = n;
        return;
      case 'level':
        p.level = n;
        return;
      case 'exp':
        p.exp = n;
        return;
      case 'weaponId':
        p.weaponId = n;
        return;
      case 'armorId':
        p.armorId = n;
        return;
      default:
        return;
    }
  }

  async function renderItemsTab(): Promise<void> {
    const master = await ensureMaster();
    body.innerHTML = `<table class="ekd5-ed-table" id="ed-items-table"><thead><tr><th>#</th><th>이름</th></tr></thead><tbody>
      ${master.items.map((it, i) => `<tr data-idx="${i}"><td>${i}</td><td><input data-f="name" value="${escapeAttr(it.name)}" size="16" /></td></tr>`).join('')}
    </tbody></table><div id="ed-error" class="ekd5-editor-error"></div>`;
    const table = body.querySelector<HTMLTableElement>('#ed-items-table')!;
    const errBox = body.querySelector<HTMLDivElement>('#ed-error')!;
    table.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const tr = input.closest('tr');
      if (!tr) return;
      const idx = Number(tr.dataset['idx']);
      const item = master.items[idx]!;
      try {
        item.name = input.value;
        clearError(errBox);
        state.masterDirty = true;
        updateDirtyCount();
      } catch (err) {
        showError(errBox, String(err instanceof Error ? err.message : err));
      }
    });
  }

  async function renderClassesTab(): Promise<void> {
    const master = await ensureMaster();
    body.innerHTML = `<table class="ekd5-ed-table" id="ed-classes-table"><thead><tr>
      <th>#</th><th>이동력</th><th>공격범위패턴</th><th>성장(7)</th><th>장비플래그(18)</th>
    </tr></thead><tbody>
      ${master.classes
        .map(
          (c, i) => `<tr data-idx="${i}">
        <td>${i}</td>
        <td><input data-f="move" type="number" value="${c.move}" size="3" /></td>
        <td><input data-f="attackRange" type="number" value="${c.attackRange}" size="3" /></td>
        <td>${c.growth.map((g, k) => `<input data-f="growth${k}" type="number" value="${g}" size="2" />`).join('')}</td>
        <td>${c.equip.map((g, k) => `<input data-f="equip${k}" type="number" value="${g}" size="2" />`).join('')}</td>
      </tr>`,
        )
        .join('')}
    </tbody></table><div id="ed-error" class="ekd5-editor-error"></div>`;
    const table = body.querySelector<HTMLTableElement>('#ed-classes-table')!;
    const errBox = body.querySelector<HTMLDivElement>('#ed-error')!;
    table.addEventListener('input', (e) => {
      const input = e.target as HTMLInputElement;
      const tr = input.closest('tr');
      if (!tr) return;
      const idx = Number(tr.dataset['idx']);
      const cls = master.classes[idx]!;
      const field = input.dataset['f']!;
      try {
        applyClassField(cls, field, input.value);
        clearError(errBox);
        state.masterDirty = true;
        updateDirtyCount();
      } catch (err) {
        showError(errBox, String(err instanceof Error ? err.message : err));
      }
    });
  }

  function applyClassField(c: Class, field: string, raw: string): void {
    const n = clampByte(raw);
    if (field === 'move') {
      c.move = n;
      return;
    }
    if (field === 'attackRange') {
      c.attackRange = n;
      return;
    }
    if (field.startsWith('growth')) {
      c.growth[Number(field.slice(6))] = n;
      return;
    }
    if (field.startsWith('equip')) {
      c.equip[Number(field.slice(5))] = n;
      return;
    }
  }

  function renderEexTab(): void {
    body.innerHTML = `
      <div class="ekd5-ed-eex-controls">
        <label>파일명: <input id="ed-eex-name" value="R_00.EEX" size="12" /></label>
        <button id="ed-eex-load">불러오기</button>
        <label>섹션: <select id="ed-eex-section"></select></label>
        <span id="ed-eex-info"></span>
      </div>
      <div class="ekd5-ed-eex-search">
        <label>전체 대사 찾기: <input id="ed-eex-find" size="20" /></label>
        <label>바꾸기: <input id="ed-eex-replace" size="20" /></label>
        <button id="ed-eex-replace-btn">파일 전체에서 바꾸기</button>
        <span id="ed-eex-replace-count"></span>
      </div>
      <textarea id="ed-eex-text" rows="24" cols="100" spellcheck="false"></textarea>
      <div>
        <button id="ed-eex-apply">이 섹션에 적용</button>
        <span id="ed-eex-dirty"></span>
      </div>
      <div id="ed-eex-locked"></div>
      <div id="ed-error" class="ekd5-editor-error"></div>
    `;
    const nameInput = body.querySelector<HTMLInputElement>('#ed-eex-name')!;
    const loadBtn = body.querySelector<HTMLButtonElement>('#ed-eex-load')!;
    const sectionSelect = body.querySelector<HTMLSelectElement>('#ed-eex-section')!;
    const info = body.querySelector<HTMLSpanElement>('#ed-eex-info')!;
    const textarea = body.querySelector<HTMLTextAreaElement>('#ed-eex-text')!;
    const applyBtn = body.querySelector<HTMLButtonElement>('#ed-eex-apply')!;
    const dirtyLabel = body.querySelector<HTMLSpanElement>('#ed-eex-dirty')!;
    const lockedPanel = body.querySelector<HTMLDivElement>('#ed-eex-locked')!;
    const errBox = body.querySelector<HTMLDivElement>('#ed-error')!;
    const findInput = body.querySelector<HTMLInputElement>('#ed-eex-find')!;
    const replaceInput = body.querySelector<HTMLInputElement>('#ed-eex-replace')!;
    const replaceBtn = body.querySelector<HTMLButtonElement>('#ed-eex-replace-btn')!;
    const replaceCount = body.querySelector<HTMLSpanElement>('#ed-eex-replace-count')!;

    let currentName = '';
    let currentSectionIdx = 0;
    // disassembleSection 이 "원본 바이트 보존" 문자열에 매긴 ~#N 토큰 -> 실제 바이트. 같은 섹션을
    // 다시 보여줄 때마다 새로 채우고, "적용"을 누를 때 반드시 이 표와 짝을 맞춰 다시 파싱한다
    // (eexWriter.ts RawTable 설명 참고) — 안 맞으면 그 극소수 문자열만 바이트가 깨진다.
    let currentRawTable: RawTable = [];

    function refreshDirtyLabel(): void {
      dirtyLabel.textContent = currentName && state.eexDirty.has(currentName.toUpperCase()) ? '(수정됨)' : '';
    }

    /** ~#N 토큰이 붙은 문자열(화면에 보이는 글자를 고쳐도 토큰을 안 지우면 저장 시 원본 바이트가
     * 그대로 유지되는 것들)을 옆에 간단히 안내한다 — 거의 항상 비어 있다(실제 데이터 기준 파일당
     * 0~1개 안팎). CP932 로도 읽어 봐서 화면 값과 다르면 참고용으로 같이 보여준다(비용이 싸서). */
    function renderLockedPanel(sec: WSection): void {
      const locked = collectLockedStrings(sec);
      if (locked.length === 0) {
        lockedPanel.innerHTML = '';
        return;
      }
      const items = locked
        .map((l, i) => {
          const alt = decodeCp932(l.raw, 'replace');
          const hint = alt !== l.value ? `CP932로 읽으면: ${escapeAttr(alt)}` : '원본 그대로(재인코드 불일치 없음)';
          return `<li title="${hint}">~#${i}: "${escapeHtml(l.value)}"</li>`;
        })
        .join('');
      lockedPanel.innerHTML = `<p class="ekd5-editor-note">이 섹션엔 원본 바이트를 그대로 보존한 문자열이 ${locked.length}개 있다
        (본문에 <code>~#N</code> 토큰으로 표시). 토큰을 남겨 두면 위 글자를 고쳐도 저장되는 바이트는 원본 그대로이고,
        토큰을 지우고 "적용"하면 보이는 글자 그대로 다시 인코드해서 저장한다. 목록에 마우스를 올리면 CP932 로 읽은 참고값을 보여준다.</p>
        <ul class="ekd5-ed-locked-list">${items}</ul>`;
    }

    function showSection(idx: number): void {
      const doc = state.eexDocs.get(currentName)!;
      const sec = doc.sections[idx]!;
      currentRawTable = [];
      textarea.value = disassembleSection(sec, currentRawTable);
      currentSectionIdx = idx;
      info.textContent = `섹션 ${idx}/${doc.sections.length - 1}, 트리거 ${sec.triggers.length}개`;
      renderLockedPanel(sec);
    }

    loadBtn.addEventListener('click', () => {
      void (async () => {
        clearError(errBox);
        const name = nameInput.value.trim().toUpperCase();
        try {
          if (!state.eexDocs.has(name)) {
            const bytes = await state.files.read(name);
            state.eexDocs.set(name, decodeEexFile(bytes));
          }
          currentName = name;
          const doc = state.eexDocs.get(name)!;
          sectionSelect.innerHTML = doc.sections.map((_, i) => `<option value="${i}">${i}</option>`).join('');
          sectionSelect.value = '0';
          showSection(0);
          refreshDirtyLabel();
        } catch (err) {
          showError(errBox, String(err instanceof Error ? err.message : err));
        }
      })();
    });
    sectionSelect.addEventListener('change', () => showSection(Number(sectionSelect.value)));

    applyBtn.addEventListener('click', () => {
      if (!currentName) return;
      try {
        // 텍스트를 파싱만 해 보고(문법 오류는 여기서 inline 에러로 보여준다), 성공하면 이 섹션의
        // "파싱된 트리 그대로"를 override 로 저장해 둔다 — 파일을 쓸 때
        // encodeEexFileFromParsedSections 가 그 트리를 그대로 쓴다(flat 본문으로 되돌릴 필요가
        // 없다, buildEexBytes 참고).
        const parsed = parseSectionText(textarea.value, currentRawTable);
        markEexSectionOverride(currentName, currentSectionIdx, parsed.triggers);
        state.eexDirty.add(currentName);
        updateDirtyCount();
        refreshDirtyLabel();
        clearError(errBox);
      } catch (err) {
        showError(errBox, String(err instanceof Error ? err.message : err));
      }
    });

    replaceBtn.addEventListener('click', () => {
      if (!currentName) return;
      try {
        const doc = state.eexDocs.get(currentName)!;
        const find = findInput.value;
        if (!find) return;
        let count = 0;
        for (const sec of doc.sections) {
          for (const t of sec.triggers) {
            const visit = (ins: { cond?: unknown; args: unknown[] }): void => {
              walkStrings(ins, (atom) => {
                if (typeof atom.value === 'string' && atom.value.includes(find)) {
                  atom.value = atom.value.split(find).join(replaceInput.value);
                  atom.raw = undefined;
                  count++;
                }
              });
            };
            visit(t.label as unknown as { cond?: unknown; args: unknown[] });
            for (const c of t.conds) visit(c as unknown as { cond?: unknown; args: unknown[] });
            for (const bstmt of t.body) visit(bstmt as unknown as { cond?: unknown; args: unknown[] });
          }
        }
        replaceCount.textContent = `${count}곳 바꿈`;
        if (count > 0) {
          state.eexDirty.add(currentName);
          eexOverrides.delete(currentName); // 전체 바꾸기는 doc 를 직접 고쳤으니 섹션별 override 는 버린다
          updateDirtyCount();
          refreshDirtyLabel();
          if (currentName) showSection(currentSectionIdx);
        }
        clearError(errBox);
      } catch (err) {
        showError(errBox, String(err instanceof Error ? err.message : err));
      }
    });
  }

  /** EEX 텍스트 편집기에서 "적용"한 섹션은 (IF 블록 트리를 다시 flat 하게 펼 필요 없이) 트리
   * 그대로 저장해 뒀다가 파일을 쓸 때 쓴다. 파일명 -> {섹션idx -> 파싱된 트리거 목록}. */
  const eexOverrides = new Map<string, Map<number, ParsedSection['triggers']>>();
  function markEexSectionOverride(name: string, sectionIdx: number, triggers: ParsedSection['triggers']): void {
    let m = eexOverrides.get(name);
    if (!m) {
      m = new Map();
      eexOverrides.set(name, m);
    }
    m.set(sectionIdx, triggers);
  }

  function buildEexBytes(name: string): Uint8Array {
    const doc = state.eexDocs.get(name)!;
    const overrides = eexOverrides.get(name);
    const parsedSections: ParsedSection[] = doc.sections.map((sec, i) => {
      const ov = overrides?.get(i);
      if (ov) return { triggers: ov };
      // override 없는 섹션은 지금 doc.sections[i] 를 텍스트로 냈다가 다시 파싱해 트리 형태로
      // 맞춘다(전체 바꾸기로 atom.value 만 바뀐 섹션 포함) — encodeEexFileFromParsedSections 가
      // ParsedSection(트리 보유) 하나의 형태만 받기 때문이다.
      const table: RawTable = [];
      const text = disassembleSection(sec, table);
      return parseSectionText(text, table);
    });
    return encodeEexFileFromParsedSections(doc, parsedSections);
  }

  async function downloadAll(): Promise<void> {
    if (state.masterDirty && state.master && state.dataE5Bytes) {
      try {
        const out = writeMaster(state.dataE5Bytes, state.master);
        downloadBytes('DATA.E5', out);
      } catch (err) {
        alert(`DATA.E5 내려받기 실패: ${String(err instanceof Error ? err.message : err)}`);
      }
    }
    for (const name of state.eexDirty) {
      try {
        downloadBytes(name, buildEexBytes(name));
      } catch (err) {
        alert(`${name} 내려받기 실패: ${String(err instanceof Error ? err.message : err)}`);
      }
    }
  }

  async function openPreview(): Promise<void> {
    const overlay = new Map<string, Uint8Array>();
    if (state.masterDirty && state.master && state.dataE5Bytes) {
      overlay.set('data.e5', writeMaster(state.dataE5Bytes, state.master));
    }
    for (const name of state.eexDirty) overlay.set(name.toLowerCase(), buildEexBytes(name));
    const overlayFiles = new OverlayGameFiles(state.files, overlay);

    const modal = el(
      'div',
      { class: 'ekd5-preview-modal' },
      `<div class="ekd5-preview-bar">
        <label>시작 시나리오 번호: <input id="ed-prev-n" type="number" value="0" min="0" /></label>
        <button id="ed-prev-start">시작</button>
        <button id="ed-prev-close">닫기</button>
      </div>
      <div id="ed-prev-canvas-host"></div>`,
    );
    document.body.appendChild(modal);
    modal.querySelector('#ed-prev-close')!.addEventListener('click', () => modal.remove());
    modal.querySelector('#ed-prev-start')!.addEventListener('click', () => {
      const n = Number((modal.querySelector('#ed-prev-n') as HTMLInputElement).value) || 0;
      void runPreview(overlayFiles, n, modal.querySelector<HTMLDivElement>('#ed-prev-canvas-host')!);
    });
  }

  async function runPreview(files: GameFiles, scenarioN: number, host: HTMLDivElement): Promise<void> {
    host.innerHTML = '';
    const app = new Application();
    await app.init({ width: 640, height: 480, backgroundColor: 0x000000, antialias: false });
    host.appendChild(app.canvas as HTMLCanvasElement);
    const gameState = new GameState();
    gameState.scenarioN = scenarioN;
    const renderer = new PixiRenderer(app, files, gameState);
    await renderer.preload();
    // 개발 전용(운영 빌드엔 없음): Playwright 등으로 미리보기를 자동 조작할 때 쓴다.
    if (import.meta.env.DEV) {
      (window as unknown as { __ekd5preview: unknown }).__ekd5preview = {
        advance: () => app.canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })),
        dialogText: () => renderer.debugDialogText(),
        renderer,
      };
    }
    await runGameLoop(files, renderer, gameState, {});
  }
}

function walkStrings(ins: { cond?: unknown; args: unknown[] }, visit: (atom: { value?: unknown; raw?: Uint8Array; tag: number }) => void): void {
  if (ins.cond) walkStrings(ins.cond as { cond?: unknown; args: unknown[] }, visit);
  const walkArgs = (args: unknown[]): void => {
    for (const a of args) {
      if (Array.isArray(a)) walkArgs(a);
      else visit(a as { value?: unknown; raw?: Uint8Array; tag: number });
    }
  };
  walkArgs(ins.args);
}

function clampByte(raw: string): number {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n)) throw new Error(`숫자가 아님: ${raw}`);
  if (n < 0 || n > 255) throw new Error(`0~255 범위를 벗어남: ${raw}`);
  return n;
}
function clampU16(raw: string): number {
  const n = Math.trunc(Number(raw));
  if (!Number.isFinite(n)) throw new Error(`숫자가 아님: ${raw}`);
  if (n < 0 || n > 65535) throw new Error(`0~65535 범위를 벗어남: ${raw}`);
  return n;
}
function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function escapeAttr(s: string): string {
  return escapeHtml(s).replace(/"/g, '&quot;');
}
