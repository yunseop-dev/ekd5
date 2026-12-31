// 효과음 채널(객체 0x4c1128). 원작은 모든 효과음을 sndPlaySoundA 하나로 내므로 동시에 하나만 울린다 — 겹치지 않는다. BGM(CD, 0x4c1130)은 따로다.
// 재생 공통 `0x47699d`: 환경설정의 효과음이 꺼졌거나(0x1000) 반복 소리가 도는 중이면(+4) 새 소리는 모두 무시한다. 정지는 `0x476878`.

/**
 * 재생 방식.
 * - 숫자는 PLAY_SE(0x23, `0x476c2d`)의 둘째 인자: 0 반복(`0x4768f0`), 255 정지, 그 밖은 앞 소리를 끊고 한 번(`0x4768a0`(번호, 1)).
 *   2 이상은 원작이 그만큼 되풀이하지만(`0x476925`) 쓰는 대본이 없어 한 번만 낸다.
 * - 'keep': 같은 소리가 울리는 중이면 그대로 두고, 다른 소리면 끊는다(`0x4768a0`(번호, 0)) — 걷기·불·성문.
 * - 'idle': 아무 소리도 안 울릴 때만 낸다(`0x4768d3`) — 단추·탭·목록 머리.
 */
export type SeMode = number | 'keep' | 'idle';

/** HTMLAudioElement 가운데 쓰는 것. */
export interface SeAudio {
  loop: boolean;
  currentTime: number;
  readonly paused: boolean;
  readonly ended: boolean;
  play(): Promise<void>;
  pause(): void;
}

/** 번호 → 파일 이름(`0x476a51`~`0x476b36`). 범위 밖이면 null. */
export function seFile(id: number): string | null {
  const two = (n: number): string => String(n).padStart(2, '0');
  if (id >= 0 && id <= 42) return `SE${two(id)}.WAV`;
  if (id >= 100 && id <= 136) return `SE_M_${two(id - 100)}.WAV`;
  if (id >= 200 && id <= 208) return `SE_E_${two(id - 200)}.WAV`;
  return null;
}

export class SeChannel {
  private last = -1;
  private looping = false;
  private current: SeAudio | null = null;
  /** 파일을 읽는 중인 소리가 있는가. 원작은 부르는 즉시 울리므로 울리는 중으로 친다. */
  private loading = false;
  /** 창이 숨어 있다(suspend). 되풀이하는 소리는 돌아올 때까지 울리지 않는다. */
  private suspended = false;
  /** 가장 최근 재생·정지. 파일을 늦게 읽은 낡은 요청을 버린다. */
  private request = 0;

  private readonly load: (file: string) => Promise<SeAudio | null>;
  private readonly enabled: () => boolean;

  constructor(load: (file: string) => Promise<SeAudio | null>, enabled: () => boolean) {
    this.load = load;
    this.enabled = enabled;
  }

  play(id: number, mode: SeMode): void {
    if (mode === 255) {
      this.stop();
      return;
    }
    if (mode === 0) this.stop(); // 대본의 반복은 앞 반복까지 멈추고 새로 건다(`0x476c2d`)
    const file = seFile(id);
    if (!this.enabled() || this.looping || !file) return;
    const busy = this.loading || (this.current !== null && !this.current.paused && !this.current.ended);
    if (busy && (mode === 'idle' || (mode === 'keep' && this.last === id))) return;
    this.stop();
    this.last = id;
    this.looping = mode === 0;
    void this.start(file, mode === 0, this.request);
  }

  stop(): void {
    this.request++;
    this.current?.pause();
    this.current = null;
    this.loading = false;
    this.last = -1;
    this.looping = false;
  }

  /** 창 최소화(`0x476944`): 되풀이하는 소리만 끊는다. 되풀이 중이라는 표시는 남아 새 소리는 계속 무시된다. */
  suspend(): void {
    this.suspended = true;
    if (this.looping) this.current?.pause();
  }

  /** 되돌리기(`0x476962`): 되풀이하던 소리를 처음부터 다시 건다. */
  resume(): void {
    this.suspended = false;
    if (!this.looping || !this.current) return; // 아직 읽는 중이면 start 가 울린다
    this.current.currentTime = 0;
    void this.current.play().catch(() => undefined);
  }

  private async start(file: string, loop: boolean, request: number): Promise<void> {
    this.loading = true;
    const audio = await this.load(file);
    if (request !== this.request) return;
    this.loading = false;
    try {
      if (!audio) throw new Error(file);
      this.current = audio;
      audio.loop = loop;
      audio.currentTime = 0;
      if (loop && this.suspended) return;
      await audio.play();
    } catch {
      if (request === this.request) this.looping = false; // 울리지 못했으면 반복 중이 아니다(`0x476909`)
    }
  }
}
