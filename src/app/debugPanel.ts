// 디버거 패널: 현재 파일/섹션/트리거/명령 오프셋, 256 플래그, 간웅도, 금, 시나리오 번호,
// 시나리오 점프 입력, 미구현 opcode 로그, 소리(BGM 트랙·볼륨·음소거).
import { NAME } from '../data/eex.js';
import type { Instruction } from '../data/eex.js';
import { audioSettings } from '../scene/audioSettings.js';
import type { BattlePhaseControls } from '../vm/executor.js';
import type { GameLoopHooks } from './gameLoop.js';
import type { GameState } from '../vm/state.js';

export interface DebugPanelHandle {
  hooks: GameLoopHooks;
  onJump: (cb: (n: number) => void) => void;
  destroy: () => void;
}

/** getBgmTrack: 디버거에 보여줄 "지금 재생 중인 BGM 트랙 번호" 조회 함수(main.ts가 renderer.currentBgmTrack을 넘긴다).
 * BGM은 원작 CD-DA라 파일이 없을 수 있으니, 트랙 번호 자체는 보여 주되 "소리 남/무음"은 별도 표시한다. */
export function mountDebugPanel(root: HTMLElement, state: GameState, getBgmTrack?: () => number): DebugPanelHandle {
  root.innerHTML = '';
  // 게임 화면 아래에 둔다 — 오른쪽은 전장 지도 창 자리다. 제목을 누르면 접힌다.
  const el = document.createElement('details');
  el.open = true;
  el.className = 'ekd5-debug';
  el.innerHTML = `
    <summary>디버거</summary>
    <div><b>파일</b>: <span id="dbg-file">-</span></div>
    <div><b>섹션</b>: <span id="dbg-section">-</span></div>
    <div><b>트리거</b>: <span id="dbg-trigger">-</span></div>
    <div><b>명령</b>: <span id="dbg-instr">-</span></div>
    <div><b>간웅도</b>: <span id="dbg-kanyuudo">0</span> / 100</div>
    <div><b>금</b>: <span id="dbg-gold">0</span></div>
    <div><b>시나리오 n</b>: <span id="dbg-n">0</span></div>
    <div><b>얼굴 플래그</b>: <span id="dbg-faceflags">0x00</span></div>
    <div><b>나이 단계</b>: <span id="dbg-agestage">0</span></div>
    <div class="ekd5-row">
      <input id="dbg-jump" type="number" value="0" min="0" style="width:4em" />
      <button id="dbg-jump-btn">이 번호로 점프</button>
    </div>
    <div class="ekd5-row"><b>BGM 트랙</b>: <span id="dbg-bgm">-(CD 오디오 없음)</span></div>
    <div class="ekd5-row">
      <label>볼륨 <input id="dbg-volume" type="range" min="0" max="100" value="100" /></label>
      <button id="dbg-mute-btn">음소거</button>
      <span id="dbg-unlocked"></span>
    </div>
    <div id="dbg-freeroam-wrap" style="display:none"><b>자유 행동 입력 대기</b>: <ul id="dbg-freeroam"></ul></div>
    <div id="dbg-battle-wrap" style="display:none"><b>전투</b>: <span id="dbg-battle">-</span>
      <div class="ekd5-row"><button id="dbg-battle-win">즉시 승리</button><button id="dbg-battle-lose">즉시 패배</button></div>
    </div>
    <div><b>미구현 opcode</b>: <ul id="dbg-unimpl"></ul></div>
    <details><summary>플래그 256개</summary><div id="dbg-flags" class="ekd5-flags"></div></details>
  `;
  root.appendChild(el);

  const fileEl = el.querySelector<HTMLElement>('#dbg-file')!;
  const sectionEl = el.querySelector<HTMLElement>('#dbg-section')!;
  const triggerEl = el.querySelector<HTMLElement>('#dbg-trigger')!;
  const instrEl = el.querySelector<HTMLElement>('#dbg-instr')!;
  const kanyuudoEl = el.querySelector<HTMLElement>('#dbg-kanyuudo')!;
  const goldEl = el.querySelector<HTMLElement>('#dbg-gold')!;
  const nEl = el.querySelector<HTMLElement>('#dbg-n')!;
  const faceFlagsEl = el.querySelector<HTMLElement>('#dbg-faceflags')!;
  const ageStageEl = el.querySelector<HTMLElement>('#dbg-agestage')!;
  const flagsEl = el.querySelector<HTMLElement>('#dbg-flags')!;
  const jumpInput = el.querySelector<HTMLInputElement>('#dbg-jump')!;
  const jumpBtn = el.querySelector<HTMLButtonElement>('#dbg-jump-btn')!;
  const freeRoamWrap = el.querySelector<HTMLElement>('#dbg-freeroam-wrap')!;
  const freeRoamList = el.querySelector<HTMLElement>('#dbg-freeroam')!;

  const battleWrap = el.querySelector<HTMLElement>('#dbg-battle-wrap')!;
  const battleEl = el.querySelector<HTMLElement>('#dbg-battle')!;
  // 전투 중 "즉시 승리/패배": 전투 루프의 controls.forceOutcome 을 건다. 화면이 지금 플레이어 입력을 기다리는 중이면
  // renderer 가 controls.ended 를 보고 페이즈를 끝내야 루프가 마무리된다(PixiRenderer 자리표시는 오버레이 선택이 우선).
  let battleControls: BattlePhaseControls | null = null;
  el.querySelector<HTMLButtonElement>('#dbg-battle-win')!.addEventListener('click', () => battleControls?.forceOutcome('win'));
  el.querySelector<HTMLButtonElement>('#dbg-battle-lose')!.addEventListener('click', () => battleControls?.forceOutcome('lose'));

  const flagBoxes: HTMLSpanElement[] = [];
  for (let i = 0; i < 256; i++) {
    const b = document.createElement('span');
    b.className = 'ekd5-flag';
    b.title = String(i);
    flagsEl.appendChild(b);
    flagBoxes.push(b);
  }

  // ---- 소리(BGM 트랙 표시 + 볼륨/음소거, audioSettings.ts 전역 싱글턴) ----
  const bgmEl = el.querySelector<HTMLElement>('#dbg-bgm')!;
  const volumeInput = el.querySelector<HTMLInputElement>('#dbg-volume')!;
  const muteBtn = el.querySelector<HTMLButtonElement>('#dbg-mute-btn')!;
  const unlockedEl = el.querySelector<HTMLElement>('#dbg-unlocked')!;
  volumeInput.value = String(Math.round(audioSettings.volume * 100));
  volumeInput.addEventListener('input', () => audioSettings.setVolume(Number(volumeInput.value) / 100));
  muteBtn.addEventListener('click', () => audioSettings.toggleMuted());
  const unsubscribeAudio = audioSettings.onChange((s) => {
    volumeInput.value = String(Math.round(s.volume * 100));
    muteBtn.textContent = s.muted ? '음소거 해제' : '음소거';
    unlockedEl.textContent = s.unlocked ? '' : '(아직 클릭 안 함 — 오토플레이 막혀 있을 수 있음)';
  });
  muteBtn.textContent = audioSettings.muted ? '음소거 해제' : '음소거';
  unlockedEl.textContent = audioSettings.unlocked ? '' : '(아직 클릭 안 함 — 오토플레이 막혀 있을 수 있음)';

  function refreshState(): void {
    kanyuudoEl.textContent = String(state.kanyuudo);
    goldEl.textContent = String(state.gold);
    nEl.textContent = String(state.scenarioN);
    faceFlagsEl.textContent = `0x${state.faceFlags.toString(16).padStart(2, '0')}`;
    ageStageEl.textContent = String(state.ageStage);
    if (getBgmTrack) {
      const t = getBgmTrack();
      bgmEl.textContent = t < 0 ? '정지' : `${t}(원작 CD 트랙 ${t + 2}번, 파일 없으면 무음)`;
    }
    for (let i = 0; i < 256; i++) flagBoxes[i]!.classList.toggle('on', state.flags[i] === true);
    const b = state.battle;
    if (b) battleEl.textContent = `맵 ${b.mapIndex} · 턴 ${b.turn + 1}/${b.setup.turnLimit} · 페이즈 ${b.phase}`;
  }
  const timer = setInterval(refreshState, 200);

  const hooks: GameLoopHooks = {
    onFile(name) {
      fileEl.textContent = name;
    },
    onSection(index, total) {
      sectionEl.textContent = `${index + 1} / ${total}`;
    },
    onTrigger(label) {
      triggerEl.textContent = label ?? '(라벨 없음)';
    },
    onInstr(instr: Instruction) {
      const [at, op] = instr;
      instrEl.textContent = `@${at} 0x${op.toString(16)} ${NAME[op] ?? '?'}`;
    },
    onFreeRoam(info) {
      freeRoamList.innerHTML = '';
      if (!info) {
        freeRoamWrap.style.display = 'none';
        return;
      }
      freeRoamWrap.style.display = '';
      for (const t of info.talkTargets) {
        const li = document.createElement('li');
        li.textContent = `말 걸기: ${state.personName(t.personId)}(#${t.personId})${t.label ? ` — ${t.label}` : ''}`;
        freeRoamList.appendChild(li);
      }
      const sortieLi = document.createElement('li');
      sortieLi.textContent = '출진 버튼 사용 가능';
      freeRoamList.appendChild(sortieLi);
    },
    onBattle(_session, controls) {
      battleControls = controls;
      battleWrap.style.display = controls ? '' : 'none';
    },
    onScenario(n, fileName) {
      nEl.textContent = String(n);
      fileEl.textContent = fileName;
    },
    onHalt(reason) {
      instrEl.textContent = `(정지: ${reason})`;
    },
    onError(err) {
      instrEl.textContent = `(오류: ${String(err)})`;
    },
  };

  let onJumpCb: ((n: number) => void) | null = null;
  jumpBtn.addEventListener('click', () => {
    const n = Number(jumpInput.value) || 0;
    onJumpCb?.(n);
  });

  return {
    hooks,
    onJump(cb) {
      onJumpCb = cb;
    },
    destroy() {
      clearInterval(timer);
      unsubscribeAudio();
    },
  };
}

/** SceneRenderer.logUnimplemented 콜백에서 호출해 목록을 갱신한다. */
export function appendUnimplemented(root: HTMLElement, op: number, name: string, at: number): void {
  const ul = root.querySelector<HTMLElement>('#dbg-unimpl');
  if (!ul) return;
  const li = document.createElement('li');
  li.textContent = `0x${op.toString(16)} ${name} @${at}`;
  ul.appendChild(li);
  while (ul.children.length > 50) ul.removeChild(ul.firstChild!);
}
