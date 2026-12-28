// 허자장 튜토리얼 글 읽기(data/tutorialText.ts). 원본과의 대조는 EKD5.EXE 가 있을 때만 돈다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { peVaToOffset } from '../../src/data/peResources.js';
import { fnv1a, parseTutorialText, TUTORIAL_TEXT_HASHES } from '../../src/data/tutorialText.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

describe('튜토리얼 글 읽기', () => {
  it('파일이 없거나 PE 가 아니면 null', () => {
    expect(parseTutorialText(null)).toBeNull();
    expect(parseTutorialText(new Uint8Array(0))).toBeNull();
    expect(parseTutorialText(new Uint8Array(4096).fill(0x41))).toBeNull();
  });

  it('FNV-1a 32', () => {
    expect(fnv1a(new TextEncoder().encode('a'))).toBe(0xe40c292c);
  });
});

describe.skipIf(!hasDataDir)('튜토리얼 글 — 원본 EKD5.EXE', () => {
  const exe = (): Uint8Array => new Uint8Array(readFileSync(join(DATA_DIR, 'EKD5.EXE')));

  it('목록의 모든 주소를 읽는다(깨진 글자 없음)', () => {
    const text = parseTutorialText(exe())!;
    expect(text.size).toBe(TUTORIAL_TEXT_HASHES.length);
    expect([...text.values()].filter((s) => s === '' || s.includes('�'))).toEqual([]);
  });

  it('목록은 원작 문자열 구간(`0x496c90`~`0x498740`)을 빠짐없이 덮는다', () => {
    const d = exe();
    const toOffset = peVaToOffset(d);
    const found: number[] = [];
    for (let p = toOffset(0x496c90)!, va = 0x496c90; va <= 0x498740; p++, va++) if (d[p] !== 0 && (va === 0x496c90 || d[p - 1] === 0)) found.push(va);
    expect(found).toEqual(TUTORIAL_TEXT_HASHES.map(([va]) => va));
  });

  it('글자 하나만 달라도(다른 판본) 전부 버린다', () => {
    const d = exe();
    d[peVaToOffset(d)(0x498740)!]! ^= 1;
    expect(parseTutorialText(d)).toBeNull();
  });
});
