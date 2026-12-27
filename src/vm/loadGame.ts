/**
 * 게임 중 「불러오기」(명령 102, `0x41c979`)에서 고른 슬롯. 자유 행동·아군 차례의 입력 대기에서 renderer 가 던지면 실행 중인 파일을
 * 그대로 버리고 runGameLoop 까지 올라가 그 세이브로 바꾼 뒤 이어 돈다.
 */
export class LoadGameSignal {
  readonly slot: number;
  constructor(slot: number) {
    this.slot = slot;
  }
}
