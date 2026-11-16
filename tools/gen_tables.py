#!/usr/bin/env python3
"""eex_decode.py / ekd5_gfx.py 의 테이블(SIG, PROG, NAME, SPECIAL_UNIT, EQUIP_BASE,
UNIQUE_GFX, CLASS_GFX)을 TS 쪽에서 쓸 JSON으로 내보낸다.

실행: python3 tools/gen_tables.py
출력: src/data/eex-tables.json, src/data/gfx-tables.json
원본 파이썬 모듈(ekd5-tools/*.py)은 읽기만 하고 절대 고치지 않는다.
"""
import json
import os
import sys

TOOLS_DIR = '/Users/bez/development/rea-test/ekd5-tools'
sys.path.insert(0, TOOLS_DIR)

import eex_decode as E  # noqa: E402
import ekd5_gfx as G  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(os.path.dirname(HERE), 'src', 'data')


def encode_prog_item(item):
    """PROG 안의 int(태그) / ('loop', n, sub) / ('cnt', ty) 를 JSON 값으로."""
    if isinstance(item, int):
        return item
    kind = item[0]
    if kind == 'loop':
        return {'loop': item[1], 'prog': [encode_prog_item(x) for x in item[2]]}
    if kind == 'cnt':
        return {'cnt': item[1]}
    raise ValueError(f'unknown PROG item {item!r}')


def encode_sig(sig):
    # sig: {op: (kind, [tags])}
    return {str(op): {'kind': kind, 'tags': list(tags)} for op, (kind, tags) in sig.items()}


def encode_prog(prog):
    return {str(op): [encode_prog_item(x) for x in items] for op, items in prog.items()}


def main():
    os.makedirs(OUT, exist_ok=True)

    eex_tables = {
        'SIG': encode_sig(E.SIG),
        'PROG': encode_prog(E.PROG),
        'NAME': {str(k): v for k, v in E.NAME.items()},
        'SPECIAL_UNIT': {str(k): v for k, v in E.SPECIAL_UNIT.items()},
        'EQUIP_BASE': {str(k): v for k, v in E.EQUIP_BASE.items()},
    }
    with open(os.path.join(OUT, 'eex-tables.json'), 'w', encoding='utf-8') as f:
        json.dump(eex_tables, f, ensure_ascii=False, indent=1, sort_keys=True)

    gfx_tables = {
        'UNIQUE_GFX': {str(k): v for k, v in G.UNIQUE_GFX.items()},
        'CLASS_GFX': list(G.CLASS_GFX),
    }
    with open(os.path.join(OUT, 'gfx-tables.json'), 'w', encoding='utf-8') as f:
        json.dump(gfx_tables, f, ensure_ascii=False, indent=1, sort_keys=True)

    print('wrote', os.path.join(OUT, 'eex-tables.json'))
    print('wrote', os.path.join(OUT, 'gfx-tables.json'))


if __name__ == '__main__':
    main()
