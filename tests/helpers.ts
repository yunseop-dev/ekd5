// 테스트 공통: 원본 데이터 폴더/골든 폴더가 없으면 테스트를 우아하게 건너뛴다.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTutorialText } from '../src/data/tutorialText.js';

export const DATA_DIR = process.env['EKD5_DATA'] ?? '/Users/bez/development/rea-test/ekd5';
export const GOLDEN_DIR = fileURLToPath(new URL('./golden/', import.meta.url));

export const hasDataDir = existsSync(DATA_DIR);
export const hasGoldenDir = existsSync(GOLDEN_DIR);

export function skipReason(): string {
  if (!hasDataDir) return `원본 데이터 폴더를 찾을 수 없음: ${DATA_DIR} — 테스트 건너뜀`;
  if (!hasGoldenDir) return `골든 데이터 폴더를 찾을 수 없음: ${GOLDEN_DIR} (tools/golden.py 실행 필요) — 테스트 건너뜀`;
  return '';
}

export function readGoldenJson<T>(name: string): T {
  return JSON.parse(readFileSync(join(GOLDEN_DIR, name), 'utf-8')) as T;
}

/** 원본 EKD5.EXE 에서 읽은 허자장 튜토리얼 글을 주소로 꺼낸다(원본이 있을 때만 부른다). 저장소에는 글을 두지 않는다. */
export function originalTutorialText(): (va: number) => string {
  const text = parseTutorialText(readFileSync(join(DATA_DIR, 'EKD5.EXE')));
  return (va) => {
    const s = text?.get(va);
    if (s === undefined) throw new Error(`EKD5.EXE 의 튜토리얼 글을 읽지 못함: 0x${va.toString(16)}`);
    return s;
  };
}
