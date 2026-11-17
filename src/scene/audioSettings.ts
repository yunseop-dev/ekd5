// 소리 볼륨/음소거/오토플레이 잠금 해제를 전역에서 관리하는 작은 싱글턴. pixiRenderer.ts가 만드는
// HTMLAudioElement들은 생성 직후 registerAudio()로 등록만 하면 이후 볼륨/음소거 변경이 자동 반영된다.
// localStorage에 저장해 두지만(try/catch), 세션 동안은 메모리 값이 항상 진실이다(localStorage 실패해도
// 재생 자체는 영향받지 않는다).
const STORAGE_KEY = 'ekd5-audio-settings';

export interface AudioSettingsSnapshot {
  volume: number; // 0~1
  muted: boolean;
  unlocked: boolean; // 브라우저 오토플레이 정책 해제 여부(첫 클릭 이후 true)
}

type Listener = (s: AudioSettingsSnapshot) => void;

class AudioSettings {
  private volumeValue = 1;
  private mutedValue = false;
  private unlockedValue = false;
  private elements = new Set<WeakRef<HTMLAudioElement>>();
  private listeners = new Set<Listener>();

  constructor() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AudioSettingsSnapshot>;
        if (typeof parsed.volume === 'number') this.volumeValue = Math.max(0, Math.min(1, parsed.volume));
        if (typeof parsed.muted === 'boolean') this.mutedValue = parsed.muted;
      }
    } catch {
      // 무시 — 기본값(볼륨 1, 음소거 안 함) 사용
    }
  }

  get volume(): number {
    return this.volumeValue;
  }
  get muted(): boolean {
    return this.mutedValue;
  }
  get unlocked(): boolean {
    return this.unlockedValue;
  }

  private persist(): void {
    try {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ volume: this.volumeValue, muted: this.mutedValue }));
    } catch {
      // 저장 실패해도 메모리 값으로 계속 동작
    }
  }

  private applyToElement(el: HTMLAudioElement): void {
    el.volume = this.volumeValue;
    el.muted = this.mutedValue;
  }

  private applyAll(): void {
    for (const ref of this.elements) {
      const el = ref.deref();
      if (el) this.applyToElement(el);
    }
    const snap = this.snapshot();
    for (const l of this.listeners) l(snap);
  }

  snapshot(): AudioSettingsSnapshot {
    return { volume: this.volumeValue, muted: this.mutedValue, unlocked: this.unlockedValue };
  }

  setVolume(v: number): void {
    this.volumeValue = Math.max(0, Math.min(1, v));
    this.persist();
    this.applyAll();
  }

  setMuted(m: boolean): void {
    this.mutedValue = m;
    this.persist();
    this.applyAll();
  }

  toggleMuted(): void {
    this.setMuted(!this.mutedValue);
  }

  /** 새로 만든 HTMLAudioElement를 등록해 현재 볼륨/음소거를 즉시 적용하고, 이후 변경도 따라가게 한다. */
  registerAudio(el: HTMLAudioElement): void {
    this.applyToElement(el);
    this.elements.add(new WeakRef(el));
  }

  /** 브라우저 오토플레이 정책 해제: 사용자 제스처(첫 클릭) 핸들러 안에서 호출한다. 무음 재생을 한 번 시도해
   * 이후 스크립트가 거는 BGM/SE 재생이 막히지 않게 한다. 실패해도 조용히 무시(아직 제스처가 아니었을 수 있음 —
   * 다음 클릭에서 다시 시도됨). */
  unlock(): void {
    if (this.unlockedValue) return;
    try {
      const el = new Audio();
      el.muted = true;
      void el.play()
        .then(() => {
          this.unlockedValue = true;
          const snap = this.snapshot();
          for (const l of this.listeners) l(snap);
        })
        .catch(() => undefined);
    } catch {
      // 무시
    }
  }

  onChange(cb: Listener): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }
}

export const audioSettings = new AudioSettings();
