// 책략 연출 순서(src/vm/tacticFx.ts presentTactic, 원작 `0x423b57` + `0x424b40`). 합성 세션, 데이터 없이 fakeRenderer 호출 순서를 본다.
import { describe, expect, it } from 'vitest';
import type { TacticCastResult, TacticTargetEffect } from '../../src/battle/battleActions.js';
import { BattleSession } from '../../src/battle/session.js';
import { type DeployRecord, Faction, emptyDeployRecord } from '../../src/battle/types.js';
import { TACTIC_MEFF, presentTactic, tacticHitPose, tacticKind, tacticResultByte } from '../../src/vm/tacticFx.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function rec(personId: number, x: number, y: number, faction: Faction): DeployRecord {
  return { ...emptyDeployRecord(), personId, x, y, faction };
}

function session(): BattleSession {
  const records = Array.from({ length: 115 }, emptyDeployRecord);
  records[0] = rec(0, 2, 5, Faction.Player); // 시전자 조조
  records[1] = rec(1, 2, 6, Faction.Player);
  records[35] = rec(146, 6, 5, Faction.Enemy); // 첫 대상: 오른쪽
  records[36] = rec(147, 6, 6, Faction.Enemy);
  return BattleSession.create({
    records,
    setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
    mapIndex: 0,
    grid: { w: 12, h: 12, terrain: new Uint8Array(144).fill(3) },
    persons: [],
    classes: [],
    moveTable: [],
  });
}

const eff = (slot: number, o: Partial<TacticTargetEffect> = {}): TacticTargetEffect => ({
  slot, hit: true, hpDamage: 0, mpDamage: 0, heal: 0, mpHeal: 0, ailmentApplied: null, ailmentsCleared: false, buffChanges: [], killed: false, beanHeal: 0, ...o,
});
const cast = (tacticId: number, targets: TacticTargetEffect[]): TacticCastResult => ({
  casterSlot: 0, tacticId, targets, casterExpGained: 0, casterLevelUps: 0, weatherChangedTo: null, mpPaid: 0,
});
const trace = (r: FakeRenderer) =>
  r.calls.map((c) => (c.method === 'battleTacticStep' ? `step:${(c.args[0] as { kind: string }).kind}` : `${c.method}(${c.args.join(',')})`));

describe('책략 표(0x48f718·처리기 표)', () => {
  it('MEFF 번호는 DATA.E5 r[0x10] 이 아니라 EXE 표: id 0 → 0, 3 → MCALL0 + MEFF 1, 4 → 57', () => {
    expect(TACTIC_MEFF).toHaveLength(68);
    expect([TACTIC_MEFF[0], TACTIC_MEFF[3], TACTIC_MEFF[4], TACTIC_MEFF[38], TACTIC_MEFF[39]]).toEqual([0, 1, 57, -1, 9]);
    expect([tacticKind(0), tacticKind(22), tacticKind(31), tacticKind(39), tacticKind(53), tacticKind(58)]).toEqual([0x40, 0x50, 0x71, 0x80, 0xa0, 0xc0]);
  });

  it('반응 자세: 나쁜 효과 성공 → 맞음, 좋은 효과 성공 → 만세, 실패 → 막기', () => {
    expect(tacticHitPose(0x40, tacticResultByte(0x40, eff(35, { hpDamage: 30 })))).toBe('hit');
    expect(tacticHitPose(0x80, tacticResultByte(0x80, eff(1, { heal: 30 })))).toBe('cheer');
    expect(tacticHitPose(0x40, tacticResultByte(0x40, eff(35, { hit: false })))).toBe('guard');
  });
});

describe('presentTactic 호출 순서', () => {
  it('id 0 두 대상: SE08 → 첫 대상 칸 맞춤 → 시전자 자세 → 8틱 → SE39 + 자막 → 시전자 복귀 → MEFF(동시, 자세·숫자) → 유지 → 복귀·숫자 지움 → 실패 대상 MEFF 45', async () => {
    const s = session();
    const r = new FakeRenderer();
    await presentTactic(s, cast(0, [eff(35, { hpDamage: 42 }), eff(36, { hit: false })]), '책략0', r);
    expect(trace(r)).toEqual([
      'playSe(8,1)',
      'battleScrollTo(6,5)',
      'step:casterPose',
      'wait(400)',
      'playSe(39,1)',
      'step:caption',
      'step:restore',
      'battleScrollTo(6,5)',
      'step:meff',
      'wait(750)', // min(5 + 5·2, 20) = 15틱
      'step:restore',
      'step:clearNumbers',
      'step:applyStart', // 전투 틱 맞춤(`0x424b8a`)
      'step:reveal', // 대상마다 먼저 화면 맞춤(`0x424b40`)
      'step:reveal',
      'battleEffect(45,6,6)',
      'wait(400)',
    ]);
    expect(s.units[0]!.dir).toBe(1); // 시전자가 첫 대상(오른쪽)을 본다
    const meff = r.calls.find((c) => c.method === 'battleTacticStep' && (c.args[0] as { kind: string }).kind === 'meff')!.args[0];
    expect(meff).toEqual({
      kind: 'meff',
      id: 0,
      hits: [
        { slot: 35, x: 6, y: 5, pose: 'hit', value: 42, mp: false },
        { slot: 36, x: 6, y: 6, pose: 'guard', value: 0, mp: false },
      ],
    });
    const caption = r.calls.find((c) => c.method === 'battleTacticStep' && (c.args[0] as { kind: string }).kind === 'caption')!.args[0];
    expect(caption).toEqual({ kind: 'caption', text: '책략0', minMs: 1000 });
  });

  it('MCALL 책략(id 3): 연출 전에 MCALL0 을 읽고, 자막 뒤 첫 대상 칸에서 소환 → 4틱 → MEFF 1', async () => {
    const r = new FakeRenderer();
    await presentTactic(session(), cast(3, [eff(35, { hpDamage: 10 })]), '책략3', r);
    const t = trace(r);
    expect(t[0]).toBe('battleSummonLoad(0)');
    const iRestore = t.indexOf('step:restore');
    expect(t.slice(iRestore + 1, iRestore + 5)).toEqual(['battleScrollTo(6,5)', 'battleSummonPlay(6,5)', 'wait(200)', 'battleScrollTo(6,5)']);
    expect(t).toContain('step:meff');
  });

  it('HP 회복(39): 만세 자세·숫자, 능력 상승(53): 결과 적용 단계에서 MEFF 34', async () => {
    const r = new FakeRenderer();
    await presentTactic(session(), cast(39, [eff(1, { heal: 25 })]), '책략39', r);
    const meff = r.calls.find((c) => c.method === 'battleTacticStep' && (c.args[0] as { kind: string }).kind === 'meff')!.args[0] as { hits: unknown[] };
    expect(meff.hits).toEqual([{ slot: 1, x: 2, y: 6, pose: 'cheer', value: 25, mp: false }]);
    const r2 = new FakeRenderer();
    await presentTactic(session(), cast(53, [eff(1, { buffChanges: [{ index: 0, newLevel: 4 }] })]), '책략53', r2);
    expect(trace(r2).slice(-3)).toEqual(['step:reveal', 'battleEffect(34,2,6)', 'wait(400)']);
  });

  it('청룡(64, `0x427536`): 시전자 칸에서 자세·소환을 한 번, 그 뒤 뽑힌 대상마다 MEFF 와 결과 적용을 따로 되풀이한다', async () => {
    const r = new FakeRenderer();
    await presentTactic(session(), cast(64, [eff(36, { hpDamage: 9 }), eff(35, { hpDamage: 99 }), eff(36, { hpDamage: 8 })]), '청룡', r);
    const t = trace(r);
    expect(t[0]).toBe('battleSummonLoad(6)');
    expect(t.filter((c) => c === 'step:casterPose')).toHaveLength(1);
    expect(t.filter((c) => c.startsWith('battleSummonPlay'))).toEqual(['battleSummonPlay(2,5)']);
    expect(t.filter((c) => ['step:meff', 'step:applyStart', 'step:reveal'].includes(c))).toEqual(
      [0, 1, 2].flatMap(() => ['step:meff', 'step:applyStart', 'step:reveal']),
    );
    const hits = r.calls.flatMap((c) => (c.method === 'battleTacticStep' && (c.args[0] as { kind: string }).kind === 'meff' ? [(c.args[0] as { hits: { slot: number }[] }).hits.map((h) => h.slot)] : []));
    expect(hits).toEqual([[36], [35], [36]]);
  });

  it('현무(66, `0x4273a6`): 대상별 MEFF 없이 효과가 있는 대상마다 SE124 → 화면 맞춤 → 2틱. 백호(67)는 조용히 적용만', async () => {
    const run = async (id: number): Promise<{ calls: string[]; hp: number }> => {
      const s = session();
      const hp = s.units[1]!.hp;
      const r = new FakeRenderer();
      await presentTactic(s, cast(id, [eff(1, { heal: 5, kind: 0x80 }), eff(0, { kind: 0x71 }), eff(35, { hit: false })]), '사신', r);
      const calls = trace(r);
      return { calls: calls.slice(calls.indexOf('step:applyStart') + 1).filter((c) => !c.startsWith('step:reveal')), hp: s.units[1]!.hp - hp };
    };
    const black = await run(66);
    expect(black.hp).toBe(5);
    expect(black.calls.slice(0, 6)).toEqual(['playSe(124,1)', 'battleScrollTo(2,5)', 'wait(100)', 'playSe(124,1)', 'battleScrollTo(2,6)', 'wait(100)']);
    expect(black.calls.filter((c) => c === 'playSe(124,1)')).toHaveLength(2);
    const white = await run(67);
    expect(white.hp).toBe(5);
    for (const c of [black.calls, white.calls]) expect(c.some((v) => v.startsWith('battleEffect'))).toBe(false);
    expect(white.calls).not.toContain('playSe(124,1)');
  });

  it('날씨 책략(58~60, `0x426297`): 바뀌면 SE 0x86 → 30틱 → 날씨 창 연출(그림 종류가 바뀔 때만), 그대로면 MEFF 45', async () => {
    const run = async (o: Partial<TacticCastResult>): Promise<string[]> => {
      const r = new FakeRenderer();
      Object.assign(r, { battleWeatherChanged: async (c: { toKind: number }) => void r.calls.push({ method: 'weather', args: [c.toKind] }) });
      await presentTactic(session(), { ...cast(58, []), ...o }, '날씨', r);
      return trace(r);
    };
    const weather = { fromStage: 3, toStage: 0, fromKind: 2, toKind: 0, kindChanged: true };
    const changed = await run({ weatherChangedTo: 0, weather });
    expect(changed.slice(changed.indexOf('playSe(134,1)'), -1)).toEqual(['playSe(134,1)', 'wait(1500)', 'weather(0)']);
    expect(changed.some((c) => c.startsWith('battleEffect(45'))).toBe(false);
    const same = await run({ weatherChangedTo: 1, weather: { ...weather, kindChanged: false } });
    expect(same).toContain('playSe(134,1)');
    expect(same).not.toContain('weather(0)');
    const failed = await run({});
    expect(failed).toContain('battleEffect(45,2,5)');
    expect(failed).not.toContain('playSe(134,1)');
  });
});
