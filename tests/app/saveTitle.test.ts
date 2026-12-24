// 「데이터 보존」 창의 줄 형식(EKD5.EXE 0x93108~0x931ec 형식 문자열, 영상 1244 s 의 줄)과 상자 아이콘.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  battleEndSaveTitle,
  battleSaveTitle,
  saveConfirmText,
  slotLevelText,
  slotNumberText,
  townSaveTitle,
} from '../../src/app/saveTitle.js';
import { extractIconResource } from '../../src/data/peResources.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

describe('저장 슬롯 설명', () => {
  it('영상의 세 줄과 같은 형식', () => {
    expect(battleEndSaveTitle('', '영천 전투')).toBe(' - 영천 전투 - 전투 종료');
    expect(townSaveTitle('조조 거병', '사수관 조조군 본진')).toBe('조조 거병  사수관 조조군 본진');
    expect(battleSaveTitle('조조 거병', '사수관 전투', 2)).toBe('조조 거병 - 사수관 전투 - (제 2턴)');
  });

  it('번호·레벨·확인 문구', () => {
    expect([slotNumberText(0), slotNumberText(9)]).toEqual(['No. 1', 'No.10']);
    expect([slotLevelText(3), slotLevelText(null)]).toEqual(['Lv. 3', '--']);
    expect(saveConfirmText(3, '미사용 저장 데이터')).toBe('No. 4: 미사용 저장 데이터에\n저장해도 좋습니까?');
  });
});

describe.skipIf(!hasDataDir)('메시지 상자 아이콘', () => {
  it('EKD5.EXE 그룹 아이콘 137 의 32×32 그림(투명 바탕)', () => {
    const icon = extractIconResource(new Uint8Array(readFileSync(join(DATA_DIR, 'EKD5.EXE'))), 137, 32);
    expect(icon && [icon.width, icon.height]).toEqual([32, 32]);
    const alphas = icon!.rgba.filter((_, i) => i % 4 === 3);
    expect(alphas.some((a) => a === 0)).toBe(true);
    expect(alphas.some((a) => a === 255)).toBe(true);
  });
});
