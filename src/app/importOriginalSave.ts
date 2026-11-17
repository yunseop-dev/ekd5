// 원본 EKD5.EXE 세이브 파일(SV{nn}{D,E,S}.E5S) 파싱. ekd5-scene-notes.md §11 「세이브 파일」 참고.
//
// 슬롯 하나는 파일 3개로 나뉜다: SV{nn}D.E5S(21724B, 장수/마스터 쪽으로 추정) · SV{nn}E.E5S(10330B,
// EEX 실행 컨텍스트 0x49d708 스냅샷) · SV{nn}S.E5S(5891B, 전투 맵 번호 + 승리조건 문구로 추정).
// SVCMN.E5S(108B, 전 슬롯 공용)는 R_58 엔딩 달성 기록으로 보이나(GAME_END 0x0f, scene-notes §9) 이
// 모듈에서는 다루지 않는다 — GameState와 1:1 대응이 없다.
//
// **확인된 것은 E 파일의 flags[2048] 뿐이다.** `objdump -d --x86-asm-syntax=intel`로 세이브 함수
// (0x419ee0, this=ctx)·로드 함수(0x41a110)를 함수 시작(`push ebp; mov ebp, esp`)부터 끝(`ret`)까지
// 디스어셈블해 각 Stream::Write/Read(크기, 포인터) 호출의 오프셋을 전부 추적했다(세부 표는
// scene-notes.md §11). 실제 SV00~09E.E5S 10개를 이 오프셋으로 디코딩한 결과 전부 2~7개의 작은
// nonzero 항목(인덱스 11~502, 값은 항상 1)만 나와 FLAG_SET(`flags[n] = 값 != 0`, scene-notes §10.5)
// 과 정확히 들어맞는다 — 이것으로 오프셋을 확인했다고 본다[확인].
//
// gold·간웅도·scenarioN(정확한 값)·장수 레벨/경험치/장비·아이템·파티 구성원은 D/S 파일 어딘가에
// 있을 텐데, 이번 RE 범위(시간 제한)에서 오프셋을 확정하지 못했다[미확인] — battle-wire 브랜치가
// GameState에 추가할 수도 있는 레벨/경험치 필드를 추측해 끼워 맞추지 않기 위해, 이 모듈은 확인된
// 필드만 GameState에 반영하고 나머지는 원시 정보(참고용)로만 돌려준다.
import { decodeCp949 } from '../data/codec.js';
import type { GameState } from '../vm/state.js';

/** EEX 실행 컨텍스트(0x49d708) 전체 크기 중 세이브/로드가 다루는 부분의 바이트 레이아웃(파일 쓰기 순서).
 * 0x419ee0(Save)·0x41a110(Load) 둘 다 이 순서대로 Stream::Write/Read(크기, ctx+오프셋)를 부른다. */
const E_DEPLOY_SLOT_COUNT = 115; // PREBATTLE_44(0x44)가 쓰는 ctx+0x2044, 64B×115칸(scene-notes §10.5)
const E_DEPLOY_SLOT_FIELD_SIZES = [4, 1, 1, 4, 1, 2, 1, 1] as const; // ctx+0x2044/+0x2048/+0x2049/+0x204c/+0x2050/+0x2052/+0x2054/+0x2055
const E_DEPLOY_SLOT_BYTES = E_DEPLOY_SLOT_FIELD_SIZES.reduce((a, b) => a + b, 0); // 15
const E_DEPLOY_TOTAL_BYTES = E_DEPLOY_SLOT_COUNT * E_DEPLOY_SLOT_BYTES; // 1725

const E_BLOCK2_BYTES = 385 + 1 + 1 + 8; // ctx+0x3d10(385) + ctx+0x3d0e(1) + ctx+0x3d0f(1) + ctx+0x3d04(8), 용도 [미확인]

const E_FLAGS_OFFSET = E_DEPLOY_TOTAL_BYTES + E_BLOCK2_BYTES; // 2120
export const E_FLAG_COUNT = 2048; // ctx+0x38, dword[2048] (scene-notes §10.5 "세이브/로드 2048개 전부")

const E_FLAGS_BYTES = E_FLAG_COUNT * 4; // 8192
const E_TAIL_WORDS_OFFSET = E_FLAGS_OFFSET + E_FLAGS_BYTES; // ctx+0x2038, ctx+0x203c (4B씩) — 용도 [미확인]
export const E_EXPECTED_SIZE = E_TAIL_WORDS_OFFSET + 4 + 4 + 10; // 10330, 실제 SV*E.E5S 크기와 일치[확인]

/** SV{nn}E.E5S 파싱 결과. */
export interface OriginalEFile {
  /** ctx+0x38 dword[2048]을 그대로 state.flags에 넣을 수 있는 형태로(인덱스 = 플래그 번호, FLAG_SET과
   * 같은 규칙: 원래 값 != 0 → true). [확인: 오프셋, 실제 10개 세이브 디코딩 결과가 전부 "소수의 작은
   * 인덱스, 값은 항상 1"로 나와 FLAG_SET 규칙과 일치] */
  flags: boolean[];
  /** ctx+0x2044+i*64의 서브필드(전투 배치 슬롯 115개, 슬롯당 15바이트만 기록됨). 이 재구현은 "전투 중
   * 저장"을 지원하지 않으므로 BattleDeployBuilder로 변환하지 않는다 — 참고용 원시 바이트만 보존한다.
   * [확인: 오프셋/크기(objdump), 미확인: 8개 서브필드 각각의 정확한 의미] */
  deploySlotsRaw: Uint8Array[];
  /** ctx+0x2038, ctx+0x203c. 실제 세이브 10개 모두 값이 0 또는 1이라 게임 진행 변수(금/간웅도 등)로
   * 보이지는 않는다 — scene-notes §10.1의 "ctx+0x2c 실행 중 표시"류 내부 플래그로 추정[추정].
   * GameState에는 반영하지 않는다. */
  unknownCtxWords: readonly [number, number];
}

function readU32LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset]! | (bytes[offset + 1]! << 8) | (bytes[offset + 2]! << 16) | (bytes[offset + 3]! << 24);
}

/** SV{nn}E.E5S 바이트를 파싱한다. 크기가 10330이 아니면(다른 빌드/손상 파일) 예외를 던진다. */
export function parseOriginalEFile(bytes: Uint8Array): OriginalEFile {
  if (bytes.length !== E_EXPECTED_SIZE) {
    throw new Error(`SV*E.E5S 크기가 예상(${E_EXPECTED_SIZE})과 다름: ${bytes.length}`);
  }
  const deploySlotsRaw: Uint8Array[] = [];
  for (let i = 0; i < E_DEPLOY_SLOT_COUNT; i++) {
    const start = i * E_DEPLOY_SLOT_BYTES;
    deploySlotsRaw.push(bytes.slice(start, start + E_DEPLOY_SLOT_BYTES));
  }
  const flags: boolean[] = new Array(E_FLAG_COUNT).fill(false);
  for (let i = 0; i < E_FLAG_COUNT; i++) {
    flags[i] = readU32LE(bytes, E_FLAGS_OFFSET + i * 4) !== 0;
  }
  const w0 = readU32LE(bytes, E_TAIL_WORDS_OFFSET);
  const w1 = readU32LE(bytes, E_TAIL_WORDS_OFFSET + 4);
  return { flags, deploySlotsRaw, unknownCtxWords: [w0, w1] };
}

/** SV{nn}S.E5S 머리 부분 중 확인/추정 가능했던 것만. 나머지(큰 0xFFFF 채움 구간 등)는 손대지 않는다. */
export interface OriginalSHeader {
  /** 처음 2바이트. 세이브 슬롯/포맷 버전으로 추정되나 값 조합이 세이브마다 달라 확정하지 못했다.
   * (SV00·01 = [5,3], SV02~09 = [3,1]) [미확인] */
  headerBytes: readonly [number, number];
  /** 오프셋 2의 u16. scene-notes §3 "tag21 전투 맵(S 파일, 값 0~57)"과 범위가 같고, S00~01(값 2,3)이
   * 파일명 S_02/S_03.EEX 짐작과도 맞아떨어진다. scenarioN = mapIndex*2+1(홀수=S 파일, gameLoop.ts
   * 규칙)로 추정[추정] — 아직 실제 S_xx.EEX와 텍스트를 대조해 확정하지 못했다. */
  battleMapIndex: number;
  /** 오프셋 5부터 CP949로 디코딩한 문자열(널 종결, 최대 200바이트까지만 시도). 화면에 떠 있던
   * "승리조건" 문구로 보인다(SV00/01에서는 "승리조건\n   1. 장보와 장량의 …"처럼 읽힌다). SV02~09는
   * 같은 자리가 깨진 문자로 나와(헤더 바이트가 다른 포맷이거나 그 사이 메모리가 달랐던 것으로 보임)
   * 모든 슬롯에서 신뢰할 수 있는 해석은 아니다[미확인]. */
  victoryConditionText: string | null;
}

function decodeCp949NullTerminated(bytes: Uint8Array, offset: number, maxLen: number): string | null {
  const slice = bytes.slice(offset, offset + maxLen);
  const nul = slice.indexOf(0);
  const body = nul >= 0 ? slice.slice(0, nul) : slice;
  if (body.length === 0) return null;
  try {
    // 코드베이스 공용 CP949 디코더(data/codec.ts, EEX 대사 문자열과 같은 표) — replace 모드로 깨진
    // 바이트가 있어도 예외 대신 대체문자를 받는다(SV02~09S는 이 자리가 실제로 깨져 있다, 아래 주석).
    return decodeCp949(body, 'replace');
  } catch {
    return null;
  }
}

/** SV{nn}S.E5S 머리 부분을 읽는다. 전체 레이아웃(큰 0xFFFF 채움 구간 등)은 미확인이라 머리만 읽는다. */
export function parseOriginalSHeader(bytes: Uint8Array): OriginalSHeader {
  const headerBytes: [number, number] = [bytes[0] ?? 0, bytes[1] ?? 0];
  const battleMapIndex = (bytes[2] ?? 0) | ((bytes[3] ?? 0) << 8);
  const victoryConditionText = decodeCp949NullTerminated(bytes, 5, 200);
  return { headerBytes, battleMapIndex, victoryConditionText };
}

/** D/S 파일에 있을 것으로 짐작되는, 이번 RE에서 오프셋을 확정하지 못한 필드 — 구현 쪽에 "모른다"는
 * 사실을 명시적으로 남겨 두기 위한 목록(값을 함부로 추정해 넣지 않는다). */
export interface UnresolvedOriginalFields {
  gold: string;
  kanyuudo: string;
  partyMembers: string;
  personLevelExp: string;
  personEquip: string;
  items: string;
  scenarioNExact: string;
}

const UNRESOLVED: UnresolvedOriginalFields = {
  gold: 'D/S 파일 오프셋 미확인 — 이번 RE 범위 밖',
  kanyuudo: 'D/S 파일 오프셋 미확인 — 이번 RE 범위 밖',
  partyMembers: 'D 파일(추정 장수 마스터 배열) 오프셋 미확인',
  personLevelExp: 'D 파일(추정 21724B 장수 레코드) 오프셋 미확인 — battle-wire 쪽 레벨/경험치 필드와 임의로 맞추지 않음',
  personEquip: 'D 파일 오프셋 미확인',
  items: 'D/S 파일 오프셋 미확인',
  scenarioNExact: 'S 파일의 battleMapIndex*2+1은 추정일 뿐 EEX 상태+7(진행 번호) 원본 저장 위치를 직접 확인하지 못함',
};

/** 원본 세이브 슬롯 하나(D/E/S 세 파일)를 파싱한 결과. 확인된 필드만 값이 있고, 나머지는
 * `unresolved`에 왜 못 채웠는지 사유가 남는다. */
export interface OriginalSaveImport {
  e: OriginalEFile;
  s: OriginalSHeader;
  /** scenarioN 추정값(S 파일 battleMapIndex 기반, 홀수 시나리오 번호). 전투 세이브가 아니었던
   * 경우(S 파일이 없는 자유행동/R 파일 중 저장)는 이 포맷 자체가 다를 수 있어 null. */
  scenarioNGuess: number | null;
  unresolved: UnresolvedOriginalFields;
}

export function importOriginalSaveSlot(dBytes: Uint8Array, eBytes: Uint8Array, sBytes: Uint8Array): OriginalSaveImport {
  void dBytes; // D 파일은 아직 해독하지 못했다 — 받아 두기만 하고 쓰지 않는다(향후 분석용 시그니처만 유지).
  const e = parseOriginalEFile(eBytes);
  const s = parseOriginalSHeader(sBytes);
  const scenarioNGuess = Number.isFinite(s.battleMapIndex) ? s.battleMapIndex * 2 + 1 : null;
  return { e, s, scenarioNGuess, unresolved: UNRESOLVED };
}

/**
 * 확인된 필드(flags)만 GameState에 반영한다. gold·간웅도·파티·장비·아이템·정확한 scenarioN은
 * 건드리지 않는다(틀린 값을 넣는 것이 안 넣는 것보다 나쁘다) — 호출 쪽이 필요하면
 * `result.unresolved`를 UI에 보여줘 "이 항목은 원본에서 가져오지 못했다"고 알릴 수 있다.
 */
export function applyOriginalImportToGameState(result: OriginalSaveImport, state: GameState): void {
  for (let i = 0; i < result.e.flags.length; i++) state.flags[i] = result.e.flags[i]!;
  if (result.scenarioNGuess !== null) state.scenarioN = result.scenarioNGuess; // [추정]
}
