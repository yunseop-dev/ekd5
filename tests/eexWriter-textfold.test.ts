// 에디터 텍스트 포맷의 "~hex 꼬리 접기"(M2, editorfix) 전용 테스트. eexWriter.ts 의 설계 메모
// 참고: 실제 데이터(117파일/469섹션) 중 12,360개 문자열에서 꼬리가 꼭 필요한 건 3개뿐이라
// 대부분은 ~#N 토큰 없이 깔끔하게 보여야 하고, 꼭 필요한 소수만 토큰으로 원본 바이트를 지킨다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type RawTable,
  type WAtom,
  type WInstr,
  type WSection,
  type WTrigger,
  collectLockedStrings,
  decodeEexFile,
  disassembleSection,
  encodeParsedSection,
  encodeSection,
  parseSectionText,
} from '../src/data/eexWriter.js';
import { encodeCp949 } from '../src/data/codec.js';
import { DATA_DIR, hasDataDir, skipReason } from './helpers.js';

/** TALK(문자열 인자 1개짜리 op=20) 명령 하나만 든 최소 트리거/섹션을 만든다 — 글 하나만 걸고
 * 포맷/파싱을 확인하는 데 필요한 만큼만. */
function makeSectionWithString(atom: WAtom): WSection {
  const label: WInstr = { op: 2, args: [{ tag: 5, value: 'L', raw: encodeCp949('L') }], at: 0 };
  const talk: WInstr = { op: 20, args: [atom], at: 10 };
  const trigger: WTrigger = { at: 0, label, conds: [], body: [talk] };
  return { triggers: [trigger] };
}

function koreanAtom(text: string): WAtom {
  return { tag: 5, value: text, raw: encodeCp949(text) };
}

describe('EEX 텍스트 포맷 — ~hex 꼬리 접기', () => {
  it('raw 를 다시 인코드해도 바이트가 같으면(대부분의 경우) 꼬리가 전혀 안 붙는다', () => {
    const sec = makeSectionWithString(koreanAtom('안녕하세요'));
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    expect(text).toContain('"안녕하세요"');
    expect(text).not.toContain('~#');
    expect(table.length).toBe(0);
    expect(collectLockedStrings(sec).length).toBe(0);
  });

  it('raw 가 재인코드와 다르면(깨진 원본 바이트 등) 짧은 ~#N 토큰만 붙고 원본 바이트는 table 로 옮겨진다', () => {
    const weirdRaw = new Uint8Array([0x82, 0xff]); // CP949 로도 못 읽는 바이트 조합(치환 문자로 디코드됨)
    const atom: WAtom = { tag: 5, value: '�', raw: weirdRaw };
    const sec = makeSectionWithString(atom);
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    expect(text).toMatch(/~#0\b/);
    expect(table).toHaveLength(1);
    expect(table[0]).toEqual(weirdRaw);
    expect(collectLockedStrings(sec)).toEqual([{ value: '�', raw: weirdRaw }]);
  });

  it('토큰이 붙은 문자열을 그대로(안 건드리고) 파싱->인코드하면 원본 바이트와 완전히 같다', () => {
    const weirdRaw = new Uint8Array([0x82, 0xff]);
    const atom: WAtom = { tag: 5, value: '�', raw: weirdRaw };
    const sec = makeSectionWithString(atom);
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    const parsed = parseSectionText(text, table);
    const original = encodeSection(sec);
    const roundTripped = encodeParsedSection(parsed);
    expect(Buffer.from(roundTripped).equals(Buffer.from(original))).toBe(true);
  });

  it('토큰이 붙은 채로 화면 글자만 고쳐서 적용하면 — 기본은 원본 바이트 보존(고친 글자는 저장 안 됨)', () => {
    const weirdRaw = new Uint8Array([0x82, 0xff]);
    const atom: WAtom = { tag: 5, value: '�', raw: weirdRaw };
    const sec = makeSectionWithString(atom);
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    // 토큰(~#0)은 그대로 두고 따옴표 안 글자만 바꾼다.
    const edited = text.replace('"�"~#0', '"수정된 대사"~#0');
    const parsed = parseSectionText(edited, table);
    const talk = parsed.triggers[0]!.stmts[0]!;
    if (talk.kind !== 'stmt') throw new Error('stmt 기대');
    const writtenAtom = talk.instr.args[0] as WAtom;
    expect(writtenAtom.value).toBe('수정된 대사'); // 화면엔 고친 글자가 보이지만
    expect(writtenAtom.raw).toEqual(weirdRaw); // 저장되는 바이트는 원본 그대로(토큰을 안 지웠으니까)
  });

  it('토큰을 지우고 적용하면 — 보이는 글자 그대로 새로 인코드해서 저장한다(원본 바이트 드롭)', () => {
    const weirdRaw = new Uint8Array([0x82, 0xff]);
    const atom: WAtom = { tag: 5, value: '�', raw: weirdRaw };
    const sec = makeSectionWithString(atom);
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    // 토큰(~#0)까지 통째로 지우고 새 한글 대사로 바꾼다 — "드롭" 옵션.
    const edited = text.replace('"�"~#0', '"새 대사"');
    const parsed = parseSectionText(edited, table);
    const talk = parsed.triggers[0]!.stmts[0]!;
    if (talk.kind !== 'stmt') throw new Error('stmt 기대');
    const writtenAtom = talk.instr.args[0] as WAtom;
    expect(writtenAtom.value).toBe('새 대사');
    expect(writtenAtom.raw).toBeUndefined(); // raw 없음 -> encodeAtom 이 txtEncode(새 값)으로 새로 인코드
  });

  it('토큰 번호가 여러 개면(한 섹션에 꼬리가 필요한 문자열이 둘 이상) 순서대로 매겨진다', () => {
    const w1 = new Uint8Array([0x82, 0xff]);
    const w2 = new Uint8Array([0x83, 0xff]);
    const label: WInstr = { op: 2, args: [{ tag: 5, value: 'L', raw: encodeCp949('L') }], at: 0 };
    const t1: WInstr = { op: 20, args: [{ tag: 5, value: '�', raw: w1 }], at: 10 };
    const t2: WInstr = { op: 20, args: [{ tag: 5, value: '�', raw: w2 }], at: 20 };
    const sec: WSection = { triggers: [{ at: 0, label, conds: [], body: [t1, t2] }] };
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    expect(text).toContain('~#0');
    expect(text).toContain('~#1');
    expect(table).toEqual([w1, w2]);
  });

  it('/* ... */ 주석은 파서가 그냥 건너뛴다(에디터가 옆 패널 안내 대신 본문에 적어도 안전)', () => {
    const sec = makeSectionWithString(koreanAtom('안녕'));
    const table: RawTable = [];
    const text = disassembleSection(sec, table);
    const withComment = text.replace('"안녕"', '"안녕" /* CP932로 읽으면: 참고용 */');
    const parsed = parseSectionText(withComment, table);
    const talk = parsed.triggers[0]!.stmts[0]!;
    if (talk.kind !== 'stmt') throw new Error('stmt 기대');
    expect((talk.instr.args[0] as WAtom).value).toBe('안녕');
  });

  describe.skipIf(!hasDataDir)('실제 데이터 전수(117파일) — 꼬리가 필요한 문자열은 극소수', () => {
    if (!hasDataDir) {
      it.skip(skipReason(), () => {});
      return;
    }
    it('토큰(~#N)이 붙는 문자열은 파일 하나당 거의 없고, collectLockedStrings 개수와 토큰 개수가 섹션마다 일치한다', () => {
      const eexFiles = readdirSync(DATA_DIR).filter((n) => n.toUpperCase().endsWith('.EEX')).sort();
      let totalLocked = 0;
      for (const name of eexFiles) {
        const buf = readFileSync(join(DATA_DIR, name));
        const d = new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
        const doc = decodeEexFile(d);
        for (const sec of doc.sections) {
          const locked = collectLockedStrings(sec);
          totalLocked += locked.length;
          const table: RawTable = [];
          const text = disassembleSection(sec, table);
          const tokenCount = (text.match(/~#\d+/g) ?? []).length;
          expect(tokenCount).toBe(locked.length);
          expect(table.length).toBe(locked.length);
        }
      }
      // 전체 꼬리 필요 문자열이 극소수임을 느슨하게 확인(측정값: 117파일/12,375개 문자열 중 3개).
      expect(totalLocked).toBeLessThan(50);
    });
  });
});
