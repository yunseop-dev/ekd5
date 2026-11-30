// 필살(회심의 일격) 대사와 퇴각 대사가 IMSG.E5 의 몇 번 줄인지(EKD5.EXE `0x40c4b2`, `0x40c3fd`).
// - 필살 대사(`0x40c4b2(buf, 장수)`): 장수가 표 `0x495248`(21명)에 있으면 IMSG[700 + 표 순번](난수 없음).
//   없으면 IMSG[700 + 21 + 필살 대사 유형(장수 +0x26)·3 + Rand_Below(3)] (`0x40c519`).
//   PlayAnim(`0x405aa4`)은 필살 플래그(+0x604)가 켜졌을 때 Rand_Percent(25) 가 참이면 이 대사를 전투 대사(`0x45b63d`)로 띄운다.
// - 퇴각 대사(`0x40c3fd(buf, 장수)`): 장수 < 26 이면 IMSG[650 + 장수]("Retire Message Start ( Team Unit Only )" 바로 뒤).
// 두 경우 모두 본문의 "\n"(역슬래시 + n 두 글자)을 줄바꿈으로 바꾼다.

/** 고유 필살 대사를 가진 장수(표 `0x495248`, u32 × 21). 순번 k → IMSG[700 + k]. */
export const CRIT_LINE_PERSONS: readonly number[] = [0, 1, 2, 3, 6, 7, 9, 13, 15, 16, 17, 33, 34, 36, 57, 84, 95, 108, 109, 119, 32];

const CRIT_BASE = 700;
const RETREAT_BASE = 650;

/** 고유 대사 장수면 true — 이때는 대사 고르기 Rand_Below(3) 를 하지 않는다. */
export function hasOwnCritLine(personId: number): boolean {
  return CRIT_LINE_PERSONS.includes(personId);
}

/** 필살 대사 IMSG 번호. pick = Rand_Below(3) 결과(고유 대사 장수면 무시). */
export function critLineImsgIndex(personId: number, lineType: number, pick: number): number {
  const k = CRIT_LINE_PERSONS.indexOf(personId);
  if (k >= 0) return CRIT_BASE + k;
  return CRIT_BASE + CRIT_LINE_PERSONS.length + lineType * 3 + pick;
}

/** 퇴각 대사 IMSG 번호. 장수 ≥ 26 이면 null(`0x443ad0`·`0x40c3fd` 가 26 이상이면 아무것도 하지 않는다). */
export function retreatLineImsgIndex(personId: number): number | null {
  return personId >= 0 && personId < 0x1a ? RETREAT_BASE + personId : null;
}

/** IMSG 본문의 "\n" 두 글자를 줄바꿈으로(`0x40c3fd`·`0x40c4b2` 의 복사 루프). */
export function imsgText(raw: string): string {
  return raw.replace(/\\n/g, '\n');
}
