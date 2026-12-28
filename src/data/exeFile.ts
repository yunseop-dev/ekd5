// 원본 실행 파일 EKD5.EXE 는 여러 곳(버튼 그림·커서·창 그림·대사)이 쓰므로 파일 접근 객체마다 한 번만 읽어 나눠 쓴다.
import type { GameFiles } from './fs.js';

const cache = new WeakMap<GameFiles, Promise<Uint8Array | null>>();

/** EKD5.EXE 바이트. 없거나 못 읽으면 null. */
export function readExeOnce(files: GameFiles): Promise<Uint8Array | null> {
  let exe = cache.get(files);
  if (!exe) {
    exe = files.read('EKD5.EXE').catch(() => null);
    cache.set(files, exe);
  }
  return exe;
}
