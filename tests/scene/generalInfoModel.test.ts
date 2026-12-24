// 장수 정보 대화상자(166) 탭 쪽 계산 — s01 C04(자질 ×2·라벨)·C05(탭 기억)·C06(부대특성 등급·병과 설명·공격 범위 그림).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { attackCells } from '../../src/battle/attackRange.js';
import { parseImsg } from '../../src/data/imsg.js';
import { parseMaster } from '../../src/data/master.js';
import { load as loadLs12 } from '../../src/data/ls12.js';
import {
  DEFAULT_GENERAL_TAB,
  aptitudeRows,
  classDescription,
  classGradeRows,
  hitAreaFromImage,
  hitAreaPixels,
  hitAreaRuns,
  lastGeneralInfoTab,
  rememberGeneralInfoTab,
  resetGeneralInfoTab,
  shownAptitude,
} from '../../src/scene/battleUi/generalInfoModel.js';
import { GENERAL_TABS } from '../../src/scene/battleUi/generalInfo.js';
import { DATA_DIR } from '../helpers.js';

describe('장수열전 기본 능력(C04)', () => {
  it('여포 저장값 [50,50,6,47,42] → 무력 100·지력 12·통솔 100·민첩 94·운 84(영상 1787s)', () => {
    const rows = aptitudeRows([50, 50, 6, 47, 42]);
    expect(rows.map((r) => [r.label, r.value])).toEqual([
      ['무력', 100],
      ['지력', 12],
      ['통솔', 100],
      ['민첩', 94],
      ['운', 84],
    ]);
  });
  it('화면 값 = 저장값 << 1', () => {
    expect(shownAptitude(41)).toBe(82);
    expect(shownAptitude(0)).toBe(0);
  });
});

describe('탭 기억(C05)', () => {
  afterEach(() => resetGeneralInfoTab());
  it('처음은 「능력」, 고른 탭을 다음에 연다(0x499280)', () => {
    expect(GENERAL_TABS[lastGeneralInfoTab()]).toBe('능력');
    expect(DEFAULT_GENERAL_TAB).toBe(2);
    rememberGeneralInfoTab(0);
    expect(GENERAL_TABS[lastGeneralInfoTab()]).toBe('장수열전');
    rememberGeneralInfoTab(9);
    expect(lastGeneralInfoTab()).toBe(0);
  });
});

describe('부대특성(C06)', () => {
  it('등급: 병과 성장 [4,4,1,2,2] → 공격력 S·정신력 C·방어력 S·순발 B·사기 B·이동력 6', () => {
    const rows = classGradeRows({ growth: [4, 4, 1, 2, 2, 6, 1], move: 6 });
    expect(rows.map((r) => `${r.label} ${r.value}`)).toEqual(['공격력 S', '정신력 C', '방어력 S', '순발 B', '사기 B', '이동력 6']);
    expect(classGradeRows({ growth: [3, 1, 1, 1, 1, 1, 1], move: 4 })[0]!.value).toBe('A');
  });
  it('병과 설명 = IMSG 350 + 병과, 53 이상은 없음', () => {
    const imsg: string[] = [];
    imsg[389] = '설명';
    expect(classDescription(imsg, 39)).toBe('설명');
    expect(classDescription(imsg, 53)).toBeNull();
  });
  it('공격 범위 그림: 사정 1 = 가운데 파랑 + 빨강 3×3 덩어리, 나머지는 회색 칸', () => {
    const px = hitAreaPixels(attackCells(1, 3, 3, 7, 7));
    expect(px).toHaveLength(64 * 64);
    const at = (x: number, y: number): string => px[y * 64 + x]!;
    expect(at(31, 31)).toBe('self');
    expect(at(22, 22)).toBe('fill');
    expect(at(27, 22)).toBe('fill'); // 범위 칸 사이 선도 빨강으로 이어진다
    expect(at(18, 18)).toBe('edge');
    expect(at(5, 5)).toBe('cell');
    expect(at(0, 0)).toBe('line');
    expect(hitAreaRuns(px, 64).reduce((n, r) => n + r.w, 0)).toBe(64 * 64);
  });
});

const hasData = existsSync(join(DATA_DIR, 'DATA.E5')) && existsSync(join(DATA_DIR, 'IMSG.E5')) && existsSync(join(DATA_DIR, 'HITAREA.E5'));
describe.skipIf(!hasData)('원본 데이터 대조', () => {
  it('여포(서량기병): 등급 S·C·S·B·B·6, 설명 IMSG 389', () => {
    const m = parseMaster(new Uint8Array(readFileSync(join(DATA_DIR, 'DATA.E5'))));
    const imsg = parseImsg(new Uint8Array(readFileSync(join(DATA_DIR, 'IMSG.E5'))));
    const p = m.persons.find((v) => v.name === '여포')!;
    expect(aptitudeRows(p.aptitudes).map((r) => r.value)).toEqual([100, 12, 100, 94, 84]);
    const rows = classGradeRows(m.classes[p.classId]);
    expect(rows.map((r) => r.value)).toEqual(['S', 'C', 'S', 'B', 'B', '6']);
    expect(classDescription(imsg, p.classId)).toBe('공격력과 방어력이 뛰어난 부대. 무관계에서 최강이라 해도 과언은 아니지만 책략에 약하다는 단점이 있다.');
  });
  it('HITAREA 1번 그림과 같은 칸 배치(선·칸·범위 테두리·범위 속·자기 칸 5색)', () => {
    const pic = loadLs12(new Uint8Array(readFileSync(join(DATA_DIR, 'HITAREA.E5'))))[1]!;
    const KEY: Record<number, string> = { 31: 'line', 29: 'cell', 38: 'edge', 40: 'fill', 58: 'self' };
    const px = hitAreaPixels(attackCells(1, 3, 3, 7, 7));
    let diff = 0;
    for (let i = 0; i < 64 * 64; i++) if (KEY[pic[i]!] !== px[i]) diff++;
    expect(diff).toBe(0);
  });
  it('HITAREA 그림 16장은 다섯 팔레트 번호만 쓴다(hitAreaFromImage 가 빠짐없이 옮긴다)', () => {
    const pics = loadLs12(new Uint8Array(readFileSync(join(DATA_DIR, 'HITAREA.E5'))));
    expect(pics).toHaveLength(16);
    for (const pic of pics) {
      const px = hitAreaFromImage(pic);
      for (let i = 0; i < 64 * 64; i++) expect([31, 29, 38, 40, 58]).toContain(pic[i]);
      expect(px).toHaveLength(64 * 64);
    }
  });
});
