// BGM은 원작에서 CD-DA 오디오 트랙이라 ekd5/ 데이터 폴더에는 파일이 없다(ekd5-scene-notes.md 5절).
// 사용자가 별도로 트랙 파일(Track02.mp3 등)을 모아 둔 폴더를 고르면 pixiRenderer.playBgm이 거기서도
// 찾아본다 — 없으면 조용히 무음(기존 동작 그대로)이라 필수 기능이 아니다.
//
// 파일명 규칙(ekd5-scene-notes.md 5절 "BGM(0x24)"): 스크립트 트랙 번호 n(CD 트랙 n+2) → 데이터 트랙(1번)을
// 뺀 오디오 전용 순번 n+1(1부터). 그래서 `Track${n+1}`로 찾는다(예: 스크립트 트랙 1 → Track02).
import type { GameFiles } from '../data/fs.js';

let userBgmFiles: GameFiles | null = null;

export function setUserBgmFiles(files: GameFiles | null): void {
  userBgmFiles = files;
}

export function getUserBgmFiles(): GameFiles | null {
  return userBgmFiles;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** 스크립트 BGM 트랙 번호(n) → 사용자 폴더에서 시도할 파일명 후보들(오디오 트랙 순번 n+1 기준, 대소문자/확장자 몇 가지). */
export function userBgmFileCandidates(scriptTrack: number): string[] {
  const audioTrackNo = scriptTrack + 1;
  const p = pad2(audioTrackNo);
  return [`Track${p}.mp3`, `Track${p}.ogg`, `track${p}.mp3`, `track${p}.ogg`];
}
