// TALK 블록 분해(splitTalkBlocks) + 대사 페이지 나눔(paginateDialogBody, 사용자 보고 14). 근거: ekd5-scene-notes.md 3.1.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections, type Trigger } from '../../src/data/eex.js';
import { paginateDialogBody, splitTalkBlocks } from '../../src/vm/dialog.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe('splitTalkBlocks', () => {
  it('"&이름\\n본문" 하나면 블록 하나', () => {
    expect(splitTalkBlocks('&조조\n천하를 호령하리라.')).toEqual([{ speakerName: '조조', body: '천하를 호령하리라.' }]);
  });
  it('"&이름\\n본문" 이 여러 번 오면 블록도 그만큼', () => {
    expect(splitTalkBlocks('&원소\n여포?\n누구냐?\n&조조\n여포를 모르느냐?')).toEqual([
      { speakerName: '원소', body: '여포?\n누구냐?' },
      { speakerName: '조조', body: '여포를 모르느냐?' },
    ]);
  });
});

describe('paginateDialogBody(0x42fa65 Dialog_Show 페이지 넘김, 사용자 보고 14)', () => {
  it('화자 있음(3줄/페이지): 3줄이면 한 페이지', () => {
    expect(paginateDialogBody('한\n두\n세', 3)).toEqual(['한\n두\n세']);
  });
  it('4줄이면 3줄+1줄 두 페이지로 나뉜다(자동 줄바꿈 없이 \\n 로만 센다)', () => {
    expect(paginateDialogBody('한\n두\n세\n네', 3)).toEqual(['한\n두\n세', '네']);
  });
  it('6줄이면 정확히 2페이지(3+3) — 넘치지 않는다', () => {
    const lines = ['여포를 모르느냐?', '천하 무쌍의 호걸이지.', '지금 검을 뽑아 봐라.', '저 놈에게 죽음을 당할 뿐이다.', '지금은 가만히 따르기만', '하는 것이 좋을 것이다.'];
    const pages = paginateDialogBody(lines.join('\n'), 3);
    expect(pages).toEqual([lines.slice(0, 3).join('\n'), lines.slice(3, 6).join('\n')]);
    expect(pages.every((p) => p.split('\n').length <= 3)).toBe(true);
  });
  it('화자 없음(4줄/페이지)', () => {
    expect(paginateDialogBody('한\n두\n세\n네\n다섯', 4)).toEqual(['한\n두\n세\n네', '다섯']);
  });
  it('빈 본문은 페이지가 없다 — 원작 페이지 루프는 첫 글자가 0 이면 기다리지 않고 끝난다(0x42ffd5·말풍선 0x42f833)', () => {
    expect(paginateDialogBody('', 3)).toEqual([]);
    expect(paginateDialogBody('', 4)).toEqual([]);
  });

  it('「\\n&」로 시작하는 TALK: 앞의 빈 블록(화자 없음)은 페이지 0장, 곽가 블록만 보인다(R_10 0x1d28, TALK 0x415a60)', () => {
    const blocks = splitTalkBlocks('\n&곽가\n그러나\n&곽가\n지금은');
    expect(blocks).toEqual([
      { speakerName: '', body: '' },
      { speakerName: '곽가', body: '그러나' },
      { speakerName: '곽가', body: '지금은' },
    ]);
    expect(blocks.map((b) => paginateDialogBody(b.body, b.speakerName ? 3 : 4).length)).toEqual([0, 1, 1]);
  });

  it('끝의 줄바꿈은 빈 쪽을 만들지 않는다(R_02 병사 대사, 영상 1257 s)', () => {
    expect(paginateDialogBody('예.\n현재 동맹군은 낙양을 향한 진군을\n재개했다는 보고입니다.\n', 3)).toHaveLength(1);
    expect(paginateDialogBody('한\n\n', 3)).toEqual(['한']);
    expect(paginateDialogBody('\n', 3)).toEqual(['']);
  });
});

describe.skipIf(!hasDataDir)('실제 R_01.EEX 「황제 폐위」 대사(사용자 보고 14)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('R_10 0x1d28 「\\n&곽가…」 TALK 는 빈 페이지 없이 곽가 대사 두 블록(각 1쪽)으로 나온다', () => {
    const buf = readFileSync(`${DATA_DIR}/R_10.EEX`);
    const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const offs = sections(d);
    const triggers: Trigger[] = offs.flatMap((off, i) => section(d, off, i + 1 < offs.length ? offs[i + 1]! : d.length, true));
    const talk = triggers.flatMap((t) => t.body).find((instr) => instr[0] === 0x1d28 && instr[1] === 0x14);
    expect(talk).toBeDefined();
    const raw = (talk![2][0] as [number, string])[1];
    expect(raw.startsWith('\n&곽가')).toBe(true);
    const pages = splitTalkBlocks(raw).map((b) => paginateDialogBody(b.body, b.speakerName ? 3 : 4));
    expect(pages.map((p) => p.length)).toEqual([0, 1, 1]);
    expect(pages.flat().every((p) => p.length > 0)).toBe(true);
  });

  it('조조 대사가 6줄 — 지금까지는 한 번에 다 나와 창을 넘쳤다. 3줄씩 2페이지로 나뉜다', () => {
    const buf = readFileSync(`${DATA_DIR}/R_01.EEX`);
    const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    const offs = sections(d);
    const triggers: Trigger[] = offs.flatMap((off, i) => section(d, off, i + 1 < offs.length ? offs[i + 1]! : d.length, true));
    const trigger = triggers.find((t) => t.label === '황제 폐위');
    expect(trigger).toBeDefined();
    const talk = trigger!.body.find((instr) => instr[1] === 0x14 && String((instr[2][0] as [number, string])[1] ?? '').includes('여포를 모르느냐'));
    expect(talk).toBeDefined();
    const raw = (talk![2][0] as [number, string])[1];
    const blocks = splitTalkBlocks(raw);
    const choHandeok = blocks.find((b) => b.speakerName === '조조')!;
    expect(choHandeok.body.split('\n').length).toBe(6);
    const pages = paginateDialogBody(choHandeok.body, 3);
    expect(pages.length).toBe(2);
    expect(pages[0]!.split('\n')).toEqual(['여포를 모르느냐?', '천하 무쌍의 호걸이지.', '지금 검을 뽑아 봐라.']);
    expect(pages[1]!.split('\n')).toEqual(['저 놈에게 죽음을 당할 뿐이다.', '지금은 가만히 따르기만', '하는 것이 좋을 것이다.']);
  });
});
