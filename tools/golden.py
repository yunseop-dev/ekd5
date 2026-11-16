#!/usr/bin/env python3
"""TS 포팅과 대조할 골든 데이터를 만든다. 반드시 ekd5/ 데이터 폴더 안에서,
또는 EKD5_DATA 환경변수로 그 경로를 지정해 실행한다. ekd5-tools/*.py 를
sys.path 로 불러와 쓰되 그 파일들은 절대 고치지 않는다.

출력(ekd5-web/tests/golden/, .gitignore 로 커밋 제외됨):
  ls12.json  — Ls12 컨테이너 파일마다 엔트리별 SHA-1(압축 해제 결과)
  eex.json   — EEX 파일마다 섹션별 디코드 구조(JSON, 튜플은 리스트로)
  gfx.json   — 얼굴 0/8/223, 유닛 108 MOV 0프레임, MMAP 0번(팔레트 0) 의 RGBA SHA-1

실행: python3 tools/golden.py   (ekd5-web/ 안에서 실행해도 되고, 다른 곳이어도 됨 —
      경로는 모두 DATA_DIR/OUT_DIR 로 고정했다)
"""
import glob
import hashlib
import json
import os
import sys

TOOLS_DIR = '/Users/bez/development/rea-test/ekd5-tools'
DATA_DIR = os.environ.get('EKD5_DATA', '/Users/bez/development/rea-test/ekd5')
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(os.path.dirname(HERE), 'tests', 'golden')

sys.path.insert(0, TOOLS_DIR)
import ls12 as L  # noqa: E402
import eex_decode as E  # noqa: E402
import ekd5_gfx as G  # noqa: E402


def sha1(b):
    return hashlib.sha1(b).hexdigest()


def gen_ls12(out):
    result = {}
    for path in sorted(glob.glob(os.path.join(DATA_DIR, '*'))):
        if not os.path.isfile(path):
            continue
        with open(path, 'rb') as f:
            sig = f.read(4)
        if sig != b'Ls12':
            continue
        name = os.path.basename(path)
        parts = L.load(path)
        result[name] = [sha1(p) for p in parts]
        print('ls12', name, len(parts), 'entries')
    with open(os.path.join(out, 'ls12.json'), 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=1, sort_keys=True)


def conv(x):
    """Python 튜플 → JSON 배열. dict/list 는 재귀적으로, 그 외 값은 그대로."""
    if isinstance(x, tuple):
        return [conv(e) for e in x]
    if isinstance(x, list):
        return [conv(e) for e in x]
    if isinstance(x, dict):
        return {k: conv(v) for k, v in x.items()}
    return x


def gen_eex(out):
    result = {}
    total = 0
    for path in sorted(glob.glob(os.path.join(DATA_DIR, '*.EEX'))):
        name = os.path.basename(path)
        with open(path, 'rb') as f:
            d = f.read()
        offs = E.sections(d)
        secs = []
        for i, o in enumerate(offs):
            end = offs[i + 1] if i + 1 < len(offs) else len(d)
            trigs = E.section(d, o, end, strict=True)
            secs.append(conv(trigs))
        result[name] = secs
        total += len(secs)
        print('eex', name, len(secs), 'sections')
    print('eex total sections:', total)
    with open(os.path.join(out, 'eex.json'), 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=1, sort_keys=True)


def gen_gfx(out):
    pal = G.palette(os.path.join(DATA_DIR, 'PMPALET.E5'), 0)

    def to_rgba(indexed, transparent=None):
        buf = bytearray(len(indexed) * 4)
        for i, c in enumerate(indexed):
            r, g, b = pal[c]
            a = 0 if (transparent is not None and c == transparent) else 255
            buf[i * 4:i * 4 + 4] = bytes((r, g, b, a))
        return bytes(buf)

    faces = L.load(os.path.join(DATA_DIR, 'FACE.E5'))
    face_hashes = {str(i): sha1(to_rgba(faces[i])) for i in (0, 8, 223)}

    mov = L.load(os.path.join(DATA_DIR, 'UNIT_MOV.E5'))
    w, h = 48, 48
    set108 = mov[108]
    frame0 = set108[0:w * h]
    unit_hash = sha1(to_rgba(frame0, transparent=0))

    mmap = L.load(os.path.join(DATA_DIR, 'MMAP.E5'))
    mmap0 = mmap[0]
    mmap_hash = sha1(to_rgba(mmap0))

    result = {
        'faces': face_hashes,
        'unit_mov_108_frame0': unit_hash,
        'mmap_0_pal_0': mmap_hash,
    }
    print('gfx', result)
    with open(os.path.join(out, 'gfx.json'), 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=1, sort_keys=True)


def main():
    assert os.path.isdir(DATA_DIR), f'game data folder not found: {DATA_DIR}'
    os.makedirs(OUT_DIR, exist_ok=True)
    gen_ls12(OUT_DIR)
    gen_eex(OUT_DIR)
    gen_gfx(OUT_DIR)
    print('golden data written to', OUT_DIR)


if __name__ == '__main__':
    main()
