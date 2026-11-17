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
