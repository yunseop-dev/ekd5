// 난수(LCG). 근거: ekd5-battle-notes-formula.md 0.1·1.
// 원본은 전역 시드 하나(0x4995dc)를 Rand_Seed 로 설정해 공유한다 — 노트에 "어디서 처음 시드를 넣는지"는
// 적혀 있지 않다(시작 시 시각 기반일 가능성이 높지만 미확인). 여기서는 호출부가 시드를 명시로 넘겨
// 재현 가능하게 한다(테스트·리플레이용). 전투 세션 하나가 Rng 인스턴스 하나를 들고 다니면 원작의
// 전역 시드 공유와 같은 효과(모든 RNG 소비가 한 줄로 이어짐)를 낸다.
//
// 조립 힌트: BattleSession 또는 그 상위(전투 시작 코드)가 new Rng(seed) 하나를 만들어 combat.ts/
// tactics.ts/ai.ts/items.ts 호출에 전부 같은 인스턴스를 넘긴다. RNG 소비 순서는 formula-notes 0.4 끝의
// "RNG 호출 순서" 문단과 정확히 같아야 한다(테스트가 이를 검증한다).

const LCG_MULT = 0x41c64e6d;
const LCG_INC = 0x3039;

export class Rng {
  private seed: number;

  constructor(seed: number) {
    this.seed = seed >>> 0;
  }

  /** Rand_Seed(x)(0x482060). */
  setSeed(seed: number): void {
    this.seed = seed >>> 0;
  }

  /** 디버그·리플레이용 현재 시드. */
  getSeed(): number {
    return this.seed;
  }

  /** Rand15()(0x482040): seed = seed*0x41C64E6D + 0x3039(32비트 랩어라운드); return (seed>>16)&0x7FFF. */
  rand15(): number {
    // Math.imul 은 32비트 부호 있는 곱을 반환하지만 비트 패턴은 부호 없는 곱과 같다.
    // + LCG_INC(0x3039 = 12345)는 배정도 범위 안이라 정밀도 손실이 없고, >>> 0 으로 다시 32비트 부호 없음으로 접는다.
    this.seed = (Math.imul(this.seed, LCG_MULT) + LCG_INC) >>> 0;
    return (this.seed >>> 16) & 0x7fff;
  }

  /** Rand_Below(n)(0x482070): n < 2 ? 0 : Rand15() % n. */
  below(n: number): number {
    if (n < 2) return 0;
    return this.rand15() % n;
  }

  /** Rand_Percent(p)(0x482090): Rand_Below(100) < p. */
  percent(p: number): boolean {
    return this.below(100) < p;
  }
}

/** 결정적 리플레이용: 호출 순서를 기록해 두고 같은 순서로 재생하는 가짜 RNG(테스트 전용). */
export class ScriptedRng extends Rng {
  private readonly queue: number[];
  private i = 0;
  constructor(belowResults: readonly number[]) {
    super(0);
    this.queue = [...belowResults];
  }
  override rand15(): number {
    throw new Error('ScriptedRng 는 below()/percent() 만 지원한다(rand15 직접 호출 금지)');
  }
  override below(n: number): number {
    if (n < 2) return 0;
    const v = this.queue[this.i];
    if (v === undefined) throw new Error(`ScriptedRng 큐 소진(${this.i}번째 호출)`);
    this.i++;
    return v % n;
  }
  override percent(p: number): boolean {
    return this.below(100) < p;
  }
  get consumed(): number {
    return this.i;
  }
}
