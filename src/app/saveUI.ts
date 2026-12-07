// 게임 중 저장 패널(원작 "파일 > 저장" 메뉴에 해당, ekd5-scene-notes.md 9.0). 10슬롯, localStorage +
// 내보내기(파일 다운로드)/가져오기. 불러오기는 시작 화면의 "이어하기"에서만 한다(startScreen.ts) —
// 실행 중인 게임 루프를 안전하게 중단할 방법이 없어, 불러오기는 늘 "새로고침 → 이어하기"로 유도한다
// (아래 "새로고침해서 불러오기" 버튼).
import type { GameState } from '../vm/state.js';
import { createSaveSlot, type SaveSlot } from './saveData.js';
import type { SaveAvailability } from './saveAvailability.js';
import { SAVE_SLOT_COUNT, deleteSlot, exportSlotToBlob, importSlotFromFile, loadSlots, saveSlot } from './saveStorage.js';

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

function slotSummary(slot: SaveSlot | null): string {
  if (!slot) return '(빈 슬롯)';
  return `${slot.fileLabel} · ${slot.chapterLabel} · 금 ${slot.gold} · 간웅도 ${slot.kanyuudo} · ${formatDate(slot.savedAt)}`;
}

export interface SaveUIHandle {
  destroy(): void;
  /** 패널을 펼친다(메뉴 「파일 > 저장/불러오기」·툴바에서). */
  open(): void;
}

/** 저장 패널을 마운트한다. availability는 "지금 저장해도 되는지"를 보여주는 읽기 전용 소스
 * (saveAvailability.ts의 createSaveAvailabilityTracker()가 돌려준 객체 + onChange). */
export function mountSaveUI(root: HTMLElement, state: GameState, availability: SaveAvailability, onAvailabilityChange: (cb: (a: SaveAvailability) => void) => void): SaveUIHandle {
  const el = document.createElement('div');
  el.className = 'ekd5-save-panel';
  el.innerHTML = `
    <button id="save-toggle" class="ekd5-save-toggle">저장</button>
    <div id="save-body" class="ekd5-save-body" style="display:none">
      <div id="save-status" class="ekd5-save-status"></div>
      <div id="save-slots"></div>
      <div class="ekd5-row">
        <label>가져오기: <input id="save-import" type="file" accept="application/json" /></label>
      </div>
      <div class="ekd5-row">
        <button id="save-reload">새로고침해서 불러오기(이어하기)</button>
      </div>
    </div>
  `;
  root.appendChild(el);

  const toggleBtn = el.querySelector<HTMLButtonElement>('#save-toggle')!;
  const body = el.querySelector<HTMLDivElement>('#save-body')!;
  const statusEl = el.querySelector<HTMLDivElement>('#save-status')!;
  const slotsEl = el.querySelector<HTMLDivElement>('#save-slots')!;
  const importInput = el.querySelector<HTMLInputElement>('#save-import')!;
  const reloadBtn = el.querySelector<HTMLButtonElement>('#save-reload')!;

  toggleBtn.addEventListener('click', () => {
    body.style.display = body.style.display === 'none' ? '' : 'none';
    if (body.style.display !== 'none') render();
  });
  reloadBtn.addEventListener('click', () => location.reload());

  let importTargetIndex = 0;

  function render(): void {
    // 전투 중 저장(과제 g5-26 보강)은 safe=true지만 reason에 "불러오면 처음부터 다시 시작"이 담겨 있다 —
    // 그 경우에만 상태줄에 덧붙여 사용자가 알고 저장하게 한다(다른 안전 상태는 reason이 UI 문구로 어색해
    // 그대로 보여주지 않는다, saveAvailability.ts).
    statusEl.textContent = availability.safe
      ? availability.reason.includes('전투 중')
        ? `지금 저장할 수 있음 — ${availability.reason}`
        : '지금 저장할 수 있음'
      : `지금은 저장할 수 없음 — ${availability.reason}`;
    slotsEl.innerHTML = '';
    const slots = loadSlots();
    for (let i = 0; i < SAVE_SLOT_COUNT; i++) {
      const slot = slots[i] ?? null;
      const row = document.createElement('div');
      row.className = 'ekd5-save-slot';
      row.innerHTML = `
        <span class="ekd5-save-slot-label">슬롯 ${i}: ${slotSummary(slot)}</span>
        <button data-act="save" data-idx="${i}">저장</button>
        <button data-act="export" data-idx="${i}" ${slot ? '' : 'disabled'}>내보내기</button>
        <button data-act="import" data-idx="${i}">가져오기 대상</button>
        <button data-act="delete" data-idx="${i}" ${slot ? '' : 'disabled'}>삭제</button>
      `;
      const saveBtn = row.querySelector<HTMLButtonElement>('[data-act="save"]')!;
      saveBtn.disabled = !availability.safe;
      saveBtn.addEventListener('click', () => {
        if (!availability.safe) return;
        if (slot && !confirm(`슬롯 ${i}을 덮어쓸까요?\n기존: ${slotSummary(slot)}`)) return;
        const newSlot = createSaveSlot(state);
        const ok = saveSlot(i, newSlot);
        statusEl.textContent = ok ? `슬롯 ${i}에 저장했습니다.` : '저장 실패 — 브라우저 저장소를 쓸 수 없습니다(프라이빗 모드/용량 초과 등).';
        render();
      });
      row.querySelector<HTMLButtonElement>('[data-act="export"]')!.addEventListener('click', () => {
        if (!slot) return;
        const blob = exportSlotToBlob(slot);
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `ekd5-save-${i}-${slot.fileLabel}.json`;
        a.click();
        URL.revokeObjectURL(url);
      });
      row.querySelector<HTMLButtonElement>('[data-act="import"]')!.addEventListener('click', () => {
        importTargetIndex = i;
        statusEl.textContent = `가져오기 대상 = 슬롯 ${i}. 아래 "가져오기"에서 파일을 고르세요.`;
      });
      row.querySelector<HTMLButtonElement>('[data-act="delete"]')!.addEventListener('click', () => {
        if (!slot) return;
        if (!confirm(`슬롯 ${i}을 지울까요?`)) return;
        deleteSlot(i);
        render();
      });
      slotsEl.appendChild(row);
    }
  }

  importInput.addEventListener('change', () => {
    void (async () => {
      const file = importInput.files?.[0];
      if (!file) return;
      try {
        const slot = await importSlotFromFile(file);
        const ok = saveSlot(importTargetIndex, slot);
        statusEl.textContent = ok ? `슬롯 ${importTargetIndex}로 가져왔습니다. "새로고침해서 불러오기"로 이어하세요.` : '가져오기 실패(저장소 오류)';
      } catch (err) {
        statusEl.textContent = `가져오기 실패: ${String(err instanceof Error ? err.message : err)}`;
      } finally {
        importInput.value = '';
        render();
      }
    })();
  });

  onAvailabilityChange(() => render());
  render();

  return {
    destroy() {
      el.remove();
    },
    open() {
      body.style.display = '';
      render();
    },
  };
}
