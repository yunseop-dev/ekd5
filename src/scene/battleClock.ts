// 전투 틱(전투 구조체 `0x4be480` 의 B+5, 0~7 순환). 맵 위 유닛의 대기 발 바꿈·나룻배·불·상태 아이콘·독 색이 모두 이 값으로 움직인다.
// 원작은 저절로 흐르지 않고 `0x406ab0` 을 부르는 곳에서만 하나씩 오른다:
//  - 부대 고르기 루프(`0x450294`)·칸·대상 고르기 루프(`0x4562a4`)·빈 칸 지형 창(`0x457d03`): 8틱(400 ms) 타이머가 다 될 때마다.
//    화면 가장자리를 밀고 있는 동안은 오르지 않고, 밀기를 멈추면 2틱(100 ms) 뒤에 오른다(`0x456b32` 가 같은 타이머를 2로 건다).
//  - 적·우군의 범위·대상 표시(`0x4435e9`): 두 장면마다 하나. 공격 그림(`0x404849`): 0단계와 8단계에서 하나.
//  - 책략 결과 적용(`0x424b40`·`0x426ea8`): 틱 & 3 이 0·1 이면 둘(독 색이 보이는 쪽으로).
//  - 아군 차례를 시작할 때 0(`0x450208`).
// 그래서 대사·메뉴·걷기·결과 창 동안에는 그림이 멈춰 있다.
export const BATTLE_TICK_MS = 400;
/** 가장자리 스크롤 한 걸음 뒤의 대기. */
export const EDGE_TIMER_MS = 100;

export class BattleClock {
  private value = 0;
  private due = 0;

  get tick(): number {
    return this.value;
  }

  reset(): void {
    this.value = 0;
  }

  advance(n = 1): void {
    this.value = (this.value + n) & 7;
  }

  /** 책략 결과 적용을 시작할 때. */
  advanceForResult(): void {
    if ((this.value & 3) < 2) this.advance(2);
  }

  /**
   * 입력 루프 안의 한 프레임. scrolling = 이번 프레임에 가장자리를 밀고 있다. scale = 개발용 배속.
   */
  poll(now: number, scrolling: boolean, scale = 1): void {
    if (scrolling) {
      this.due = now + EDGE_TIMER_MS / scale;
      return;
    }
    if (now < this.due) return;
    this.advance();
    this.due = now + BATTLE_TICK_MS / scale;
  }
}
