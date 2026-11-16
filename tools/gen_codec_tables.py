#!/usr/bin/env python3
"""CP932(Shift-JIS)·CP949(한글 확장 EUC-KR) 전체 디코드 테이블을 파이썬 codecs 모듈에서
그대로 뽑아 JSON으로 만든다. 브라우저/Node TextDecoder('shift_jis'|'euc-kr')는 WHATWG 표준
범위만 구현해서, 한글판 로컬라이즈 도구가 깨뜨린 라벨 문자열(ekd5-analysis.md 4.7, CP949
확장 영역 0x81~0xA0 리드바이트 포함) 일부를 파이썬과 다르게 디코드한다. txt()가 파이썬
eex_decode.py 와 바이트 단위로 똑같이 동작하도록, TS 쪽은 TextDecoder 대신 이 테이블로 직접
디코드한다.

출력 구조: {"singleByte": number[256] (-1=단독 바이트로 무효/리드바이트), "doubleByte":
{"<lead>": {"<trail>": codepoint, ...}, ...}}
"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'src', 'data')


def build_table(codec):
    single = [-1] * 256
    for b in range(256):
        try:
            s = bytes([b]).decode(codec)
        except UnicodeDecodeError:
            continue
        if len(s) == 1:
            single[b] = ord(s)
    double = {}
    for lead in range(256):
        row = {}
        for trail in range(256):
            try:
                s = bytes([lead, trail]).decode(codec)
            except UnicodeDecodeError:
                continue
            if len(s) == 1:
                row[str(trail)] = ord(s)
        if row:
            double[str(lead)] = row
    return {'singleByte': single, 'doubleByte': double}


def main():
    os.makedirs(OUT, exist_ok=True)
    for codec, fname in (('cp932', 'cp932-table.json'), ('cp949', 'cp949-table.json')):
        table = build_table(codec)
        path = os.path.join(OUT, fname)
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(table, f, ensure_ascii=False, separators=(',', ':'))
        n_double = sum(len(v) for v in table['doubleByte'].values())
        print('wrote', path, 'single-valid', sum(1 for v in table['singleByte'] if v != -1), 'double-valid', n_double)


if __name__ == '__main__':
    main()
