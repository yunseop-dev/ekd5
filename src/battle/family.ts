// 병과(53종) → 병과 계열(27종). 계열 = 이동 테이블(DATA.E5 블록 4) 행 번호. formula-notes 0.3, 0x407bc0.

/** 계열 이름(인덱스 = 계열 번호). */
export const FAMILY_NAMES: readonly string[] = [
  '군주', '보병', '궁병', '기병', '궁기병', '포차', '무도가', '적병', '책사', '풍수사',
  '도사', '기마책사', '무희', '서량기병', '황건적', '해적', '곰부대', '맹호대', '제독', '주술사',
  '선인', '물자대', '식량대', '나무인형', '흙인형', '황제', '민중',
];

/** 무효 계열(이동 전부 불가, 지형 효과 0). */
export const INVALID_FAMILY = 27;

/** Person_GetClassFamily: 병과 ≤ 38 ? 병과/3 : 병과 < 53 ? 병과 − 26 : 27. */
export function familyOf(classId: number): number {
  if (classId <= 38) return Math.floor(classId / 3);
  if (classId < 53) return classId - 26;
  return INVALID_FAMILY;
}

/** 3단계 병과 사슬에 속하는가(병과 ≤ 38). 단계 = 병과 % 3. */
export function hasClassStages(classId: number): boolean {
  return classId <= 38;
}

/** 책략가 계열 IsMage(0x44214e). */
export function isMageFamily(family: number): boolean {
  return family === 8 || family === 9 || family === 10 || family === 11 || family === 18 || family === 19 || family === 20;
}

/** 간접(원거리) 계열 IsRanged(0x4421be): 궁병·궁기병·포차. */
export function isRangedFamily(family: number): boolean {
  return family === 2 || family === 4 || family === 5;
}

/** 기마 계열(0x4420cf): 군주·기병·궁기병·기마책사·서량기병·맹호대·선인 — AI 행동 순번(`0x44fad1`)과 걷기 속도(`0x44450c`)가 본다. */
export function isMountedFamily(family: number): boolean {
  return family === 0 || family === 3 || family === 4 || family === 11 || family === 13 || family === 17 || family === 20;
}
