// 전투 시작 배너(0x5a BATTLE_START_BANNER)에 보일 "OO 전투" 제목(ekd5-scene-notes.md 13절).
//
// 원작 근거: IMSG.E5 레코드 250~348 = "Hex Battle Name Start ( MAX : 18 Bytes )" 구간이고,
// 레코드 250+k 가 S_k.EEX의 전투 이름이다(ekd5-analysis.md 3.5, op 0x11 SET_NEXT_SCENARIO 분기
// 대상·실제 IMSG.E5 내용과 대조해 [확인]: 250=영천 전투, 251=사수관 전투, 252=호로관 전투 …).
// k 는 BattleSession.mapIndex — SCENE_SETUP(모드 3) tag21(전투 맵 번호)이고, 58개 전투 모두 S 파일
// 번호와 같다(executor.ts SCENE_SETUP 주석, battleOps.ts finalizeBattle).
const BATTLE_NAME_RECORD_BASE = 250;

/** IMSG.E5를 못 읽었거나(데이터 폴더 일부만 있음) 범위를 벗어났을 때 쓰는 대체 문구(기존 배너 문구 그대로). */
export const FALLBACK_BATTLE_TITLE = '전투 개시';

/** mapIndex(= S_k.EEX의 k) → "OO 전투" 제목. names는 state.battleNames(IMSG.E5 전체 레코드, imsg.ts). */
export function battleTitleFor(mapIndex: number, names: readonly string[]): string {
  const name = names[BATTLE_NAME_RECORD_BASE + mapIndex];
  return name && name.trim().length > 0 ? name : FALLBACK_BATTLE_TITLE;
}
