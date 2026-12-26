// 「데이터 보존」 창의 줄·문구. 형식 문자열은 EKD5.EXE 그대로다 [확인: 0x93108~0x931ec]:
//   "미사용 저장 데이터" / "%s - %s - (제%2d턴)" / "%s - %s - 전투 종료" / "%s  %s" / "No.%2d" / "Lv.%2d" / "--"
//   "No.%2d: %s에\n저장해도 좋습니까?" / "저장" / "저장했습니다."
// 첫 %s 는 장 제목(위 띠 왼쪽 라벨) — 영상 1244 s 「조조 거병  사수관 조조군 본진」「 - 영천 전투 - 전투 종료」.
// 불러오기 확인은 "No.%2d: %s%s\n불러와도 좋습니까?"(`0x495770`, 둘째 %s = `0x40e9c8(설명, 2)` 을/를, `0x41d286`).

import { objectParticle } from '../vm/josa.js';

export const EMPTY_SLOT_TEXT = '미사용 저장 데이터';
export const SAVED_TEXT = '저장했습니다.';

const n2 = (n: number): string => String(n).padStart(2, ' ');

export function townSaveTitle(chapter: string, place: string): string {
  return `${chapter}  ${place}`;
}

export function battleSaveTitle(chapter: string, battle: string, turn: number): string {
  return `${chapter} - ${battle} - (제${n2(turn)}턴)`;
}

export function battleEndSaveTitle(chapter: string, battle: string): string {
  return `${chapter} - ${battle} - 전투 종료`;
}

export function slotNumberText(index: number): string {
  return `No.${n2(index + 1)}`;
}

export function slotLevelText(level: number | null): string {
  return level === null ? '--' : `Lv.${n2(level)}`;
}

export function saveConfirmText(index: number, title: string): string {
  return `${slotNumberText(index)}: ${title}에\n저장해도 좋습니까?`;
}

export function loadConfirmText(index: number, title: string): string {
  return `${slotNumberText(index)}: ${title}${objectParticle(title)}\n불러와도 좋습니까?`;
}
