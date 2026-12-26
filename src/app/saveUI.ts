// 캔버스 밖 개발·관리용 저장 패널. 게임 안의 「파일 > 저장」·툴바는 원작 모양 창(scene/saveDialog.ts)을 연다 — 이 패널은
// 내보내기·가져오기·삭제와 「불러오기」에 쓴다. 10슬롯, localStorage +
// 내보내기(파일 다운로드)/가져오기. 불러오기는 시작 화면의 "이어하기"에서만 한다(startScreen.ts) —
// 실행 중인 게임 루프를 안전하게 중단할 방법이 없어, 불러오기는 늘 "새로고침 → 이어하기"로 유도한다
// (아래 "새로고침해서 불러오기" 버튼).
import type { SaveSlot } from './saveData.js';
import type { SaveContext } from './saveContext.js';
import type { SaveAvailability } from './saveAvailability.js';
import { SAVE_SLOT_COUNT, deleteSlot, exportSlotToBlob, importSlotFromFile, loadSlots, onSlotsChanged, saveSlot } from './saveStorage.js';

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
  // 게임 안 「데이터 보존」 창과 같은 설명(전투 중이면 「… - (제 n턴)」, saveTitle.ts)을 앞에 둔다. 옛 세이브에는 없다.
  const head = slot.title ? `${slot.title} · ` : '';
  return `${head}${slot.fileLabel} · ${slot.chapterLabel} · 금 ${slot.gold} · 간웅도 ${slot.kanyuudo} · ${formatDate(slot.savedAt)}`;
}

export interface SaveUIHandle {
  destroy(): void;
  /** 패널을 펼친다(메뉴 「파일 > 저장/불러오기」·툴바에서). */
  open(): void;
}

/** 저장 패널을 마운트한다. availability는 "지금 저장해도 되는지"를 보여주는 읽기 전용 소스
 * (saveAvailability.ts의 createSaveAvailabilityTracker()가 돌려준 객체 + onChange). */
export function mountSaveUI(root: HTMLElement, context: SaveContext, availability: SaveAvailability, onAvailabilityChange: (cb: (a: SaveAvailability) => void) => void): SaveUIHandle {
  const el = document.createElement('div');
  el.className = 'ekd5-save-panel';
  el.innerHTML = `
    <button id="save-toggle" class="ekd5-save-toggle">저장</button>
    <div id="save-body" class="ekd5-save-body" style="display:none">
      <div id="save-status" class="ekd5-save-status"></div>
      <div id="save-notice" class="ekd5-save-status"></div>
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
  // 마지막 동작 결과(저장·가져오기·가져오기 대상). 저장 가능 여부 줄(statusEl)은 render 가 매번 다시 쓰므로 따로 둔다 —
  // 예전에는 같은 줄에 썼다가 바로 뒤 render() 가 「지금은 저장할 수 없음 — …」으로 덮어 가져오기 성공 문구가 사라졌다.
  const noticeEl = el.querySelector<HTMLDivElement>('#save-notice')!;
  const slotsEl = el.querySelector<HTMLDivElement>('#save-slots')!;
  const importInput = el.querySelector<HTMLInputElement>('#save-import')!;
  const reloadBtn = el.querySelector<HTMLButtonElement>('#save-reload')!;

  const isOpen = (): boolean => body.style.display !== 'none';
  // 저장 가능 여부는 availability 알림 없이도 바뀐다 — 전투 중 저장 가능(saveContext.canSave)은 전투 페이즈와 아군 조작
  // 대기에 달려 있는데 onBattle 알림은 전투 시작 때 한 번뿐이다. 그래서 패널이 열려 있는 동안만 가볍게(0.5초) 상태 줄을
  // 비교해 바뀌었으면 다시 그린다. 예전에는 열어 둔 채 전투에 들어가면 「저장할 수 없음 — 전투 중」·꺼진 버튼이 남았다.
  let lastStatus = '';
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  function statusText(): string {
    return context.canSave() ? '지금 저장할 수 있음' : `지금은 저장할 수 없음 — ${availability.reason}`;
  }
  function syncPolling(): void {
    if (isOpen() && pollTimer === null) {
      pollTimer = setInterval(() => {
        if (statusText() !== lastStatus) render();
      }, 500);
    } else if (!isOpen() && pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  }

  toggleBtn.addEventListener('click', () => {
    body.style.display = isOpen() ? 'none' : '';
    if (isOpen()) render();
    syncPolling();
  });
  reloadBtn.addEventListener('click', () => location.reload());

  let importTargetIndex = 0;

  function render(): void {
    lastStatus = statusText();
    statusEl.textContent = lastStatus;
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
      saveBtn.disabled = !context.canSave();
      saveBtn.addEventListener('click', () => {
        if (!context.canSave()) return;
        if (slot && !confirm(`슬롯 ${i}을 덮어쓸까요?\n기존: ${slotSummary(slot)}`)) return;
        const newSlot = context.makeSlot();
        const ok = saveSlot(i, newSlot);
        noticeEl.textContent = ok ? `슬롯 ${i}에 저장했습니다.` : '저장 실패 — 브라우저 저장소를 쓸 수 없습니다(프라이빗 모드/용량 초과 등).';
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
        noticeEl.textContent = `가져오기 대상 = 슬롯 ${i}. 아래 "가져오기"에서 파일을 고르세요.`;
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
        noticeEl.textContent = ok ? `슬롯 ${importTargetIndex}로 가져왔습니다. "새로고침해서 불러오기"로 이어하세요.` : '가져오기 실패(저장소 오류)';
      } catch (err) {
        noticeEl.textContent = `가져오기 실패: ${String(err instanceof Error ? err.message : err)}`;
      } finally {
        importInput.value = '';
        render();
      }
    })();
  });

  onAvailabilityChange(() => render());
  // 게임 안 「데이터 보존」 창 저장·다른 경로의 삭제도 목록(내보내기·삭제 버튼)에 바로 반영한다.
  const offSlots = onSlotsChanged(() => render());
  render();

  return {
    destroy() {
      offSlots();
      if (pollTimer !== null) clearInterval(pollTimer);
      pollTimer = null;
      el.remove();
    },
    open() {
      body.style.display = '';
      render();
      syncPolling();
    },
  };
}
