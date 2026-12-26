// 이름·숫자 뒤 조사 고르기. 원작은 `0x40e9c8(이름, 종류)`(1 = 은/는, 2 = 을/를)와 `0x4105c9(수, 0)`(이/가)로 고른다.
// 숫자는 끝자리가 2·4·5·9(표 `0x4953e0`)면 받침 없는 꼴, 아니면 받침 있는 꼴이다.

/** 마지막 글자에 받침이 있는지. 한글 음절도 숫자도 아니면 null. */
export function hasFinalConsonant(word: string): boolean | null {
  const last = word.charCodeAt(word.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) return (last - 0xac00) % 28 !== 0;
  if (last >= 0x30 && last <= 0x39) return ![2, 4, 5, 9].includes(last - 0x30);
  return null;
}

function pick(word: string, withFinal: string, without: string): string {
  const f = hasFinalConsonant(word);
  if (f === null) return `${withFinal}(${without})`;
  return f ? withFinal : without;
}

/** 은/는 */
export const topicParticle = (word: string): string => pick(word, '은', '는');
/** 을/를 */
export const objectParticle = (word: string): string => pick(word, '을', '를');
/**
 * 로/으로(`0x40e9c8(이름, 10)`): 받침 없거나 ㄹ 받침이면 「로」, 다른 받침이면 「으로」, 한글이 아니면 「으로(로)」 [추정: 다른 종류와 같은 규칙].
 */
export function directionParticle(word: string): string {
  const last = word.charCodeAt(word.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    const jong = (last - 0xac00) % 28;
    return jong === 0 || jong === 8 ? '로' : '으로';
  }
  return pick(word, '으로', '로');
}
/** 이/가 */
export const subjectParticle = (word: string): string => pick(word, '이', '가');

/** 「OO을 손에 넣었습니다!」(EXE `0x495500`·`0x498c14` "%s%s 손에 넣었습니다!"). */
export function itemGetCaption(name: string): string {
  return `${name}${objectParticle(name)} 손에 넣었습니다!`;
}

/** 「OO은 레벨 N가 되었다!」(EXE `0x495160` "%s%s 레벨 %u%s 되었다!"). */
export function levelUpCaption(name: string, level: number): string {
  return `${name}${topicParticle(name)} 레벨 ${level}${subjectParticle(String(level))} 되었다!`;
}

/** 「OO은 XX으로 클래스가 올라갔다!」(EXE `0x4958f0` "%s%s %s%s 클래스가 올라갔다!", 인수 `0x41ffff`). */
export function classUpCaption(name: string, className: string): string {
  return `${name}${topicParticle(name)} ${className}${directionParticle(className)} 클래스가 올라갔다!`;
}

/** 「책략「XX」을 배웠다!」(EXE `0x495910` "책략「%s」%s 배웠다!", 조사 `0x40e9c8(이름, 2)`). */
export function tacticLearnedCaption(tacticName: string): string {
  return `책략「${tacticName}」${objectParticle(tacticName)} 배웠다!`;
}
