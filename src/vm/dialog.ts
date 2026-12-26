// TALK(0x14)/NARRATION_FULL(0x16) 문자열 분해. ekd5-scene-notes.md 3.1:
// "문자열을 & 블록 단위로 나눈다. &이름\n본문… 이 다음 \n& 전까지 한 블록"
export interface TalkBlock {
  speakerName: string;
  body: string;
}

/** "&이름\n본문\n&이름2\n본문2" 형태를 블록 목록으로 나눈다. */
export function splitTalkBlocks(raw: string): TalkBlock[] {
  const text = raw.startsWith('&') ? raw.slice(1) : raw;
  const parts = text.split('\n&');
  return parts.map((part) => {
    const nl = part.indexOf('\n');
    if (nl === -1) return { speakerName: part, body: '' };
    return { speakerName: part.slice(0, nl), body: part.slice(nl + 1) };
  });
}

/**
 * 대사 본문을 한 페이지(linesPerPage 줄)씩 나눈다(`0x42fa65 Dialog_Show`, 3.1 "줄"). 자동 줄바꿈은
 * 없다 — 본문의 명시적 \n 만으로 줄을 센다. 화자 있는 창은 3줄(`0x4742..`류, winY+30부터 20px 간격),
 * 화자 없는 가운데 창(NARRATION_FULL 포함)은 4줄(winY+20부터 30px 간격) — 둘 다 이 함수 하나로 처리하고
 * linesPerPage 만 다르게 부른다.
 * 빈 본문("")이면 페이지가 없다([]): 원작 페이지 루프는 첫 글자가 0 이면 바로 끝으로 가서(`0x42ffd5` → `0x4302ee`,
 * 말풍선 `0x42f833` → `0x42f9c0`) 창을 그렸다가 기다림 없이 되돌린다. R_10 `0x1d28` TALK 「\n&곽가…」 처럼 문자열이
 * `\n&` 로 시작하면 TALK(`0x415a60`)가 화자 없는 빈 블록을 먼저 Dialog_Show 에 넘기는데, 원작에서는 이 블록이 화면에
 * 보이지 않는다(좌우 전역 뒤집기 `0x42fb01` 같은 부수 효과만 남는다). "\n" 처럼 글자가 하나라도 있으면 빈 쪽 1장이다.
 */
export function paginateDialogBody(body: string, linesPerPage: number): string[] {
  if (body === '') return [];
  // 끝의 줄바꿈은 줄로 세지 않는다 — 원작은 3줄 뒤 \n 이 있어도 빈 쪽을 띄우지 않는다(영상 1257 s R_02).
  const lines = body.replace(/\n+$/, '').split('\n');
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += linesPerPage) {
    pages.push(lines.slice(i, i + linesPerPage).join('\n'));
  }
  return pages;
}
