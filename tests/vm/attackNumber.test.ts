// 물리 공격 타격마다 대상 칸에 그리는 숫자(play-bugs22 4번). 원작 반응 단계 `0x404684`~`0x40475f`:
// HP 피해(+0x84) ≠ 0 → `0x451ad1(대상, 값, 0x12, 0x18)`, 아니고 MP 피해(+0x254) ≠ 0 → `0x451ad1(대상, 값, 0x45, 0x18)`,
// 둘 다 0 → 효과음(0x1e + 필살)만. `0x451ad1` 은 `"%u"`(`0x498ac8`)로 숫자만 찍는다 — 「필살! N」「빗나감」「방어」「상태이상!」 없음.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { strikeNumber, strikeReactionSe } from '../../src/vm/attackFx.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';

describe('타격 숫자(strikeNumber)', () => {
  it('HP 피해는 HP 색 숫자, 필살이어도 값만', () => {
    expect(strikeNumber({ damage: 63, mpDamage: 0 })).toEqual({ value: 63, mp: false });
  });

  it('MP방어(0x3C)로 MP 만 깎이면 MP 색 숫자', () => {
    expect(strikeNumber({ damage: 0, mpDamage: 12 })).toEqual({ value: 12, mp: true });
  });

  it('빗나감·막음(피해 0)은 숫자 없음 — 효과음만(0x1e + 필살)', () => {
    expect(strikeNumber({ damage: 0, mpDamage: 0 })).toBeNull();
    expect(strikeReactionSe({ damage: 0, mpDamage: 0, critical: true })).toBe(0x1f);
  });

  it('렌더러에 떠오르는 글자(필살!·빗나감·방어·상태이상!·EXP+)가 남아 있지 않다', () => {
    const src = readFileSync(fileURLToPath(new URL('../../src/scene/pixiRenderer.ts', import.meta.url)), 'utf-8');
    expect(src).not.toContain('spawnBattleFloatText');
    for (const label of ["'빗나감'", "'방어'", "'상태이상!'", '`필살! ', '`EXP+']) expect(src).not.toContain(label);
  });
});

describe.skipIf(!hasDataDir)('EKD5.EXE 숫자 형식', () => {
  it('0x498ac8 의 형식 문자열은 "%u" 하나(앞뒤 "%s"·"Lv%2u")', () => {
    const exe = readFileSync(join(DATA_DIR, 'EKD5.EXE'));
    const at = exe.indexOf(Buffer.from('%u\0\0%s\0\0Lv%2u\0', 'latin1'));
    expect(at).toBeGreaterThan(0);
  });
});
