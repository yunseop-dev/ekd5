/**
 * 정보 > 승리 조건(명령 106, `0x44be6c`)의 메시지 상자에 넣을 글. 0x19 가 보관한 글이 비었거나 250바이트(CP949, 한글 2바이트) 이상이면
 * 「현재는 표시할 수 없습니다.」(`0x49897c`)로 대신한다.
 */
export function conditionsMenuText(stored: string): string {
  let bytes = 0;
  for (const ch of stored) bytes += ch.charCodeAt(0) < 0x80 ? 1 : 2;
  return bytes === 0 || bytes >= 250 ? '현재는 표시할 수 없습니다.' : stored;
}
