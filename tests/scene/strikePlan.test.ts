// 공격 27단계(`0x404849`)의 틱 표와, 연출이 전투 결과·난수를 건드리지 않는지.
import { describe, expect, it } from 'vitest';
import { type AttackResult, type StrikeResult, resolveAttack } from '../../src/battle/combat.js';
import { Rng } from '../../src/battle/rng.js';
import type { RGB } from '../../src/data/gfx.js';
import { brightenRgba, tintRgba } from '../../src/data/fxBlend.js';
import { type StrikeStep, strikePlan, strikeTicks } from '../../src/scene/strikePlan.js';
import { presentStrikeLead } from '../../src/vm/attackFx.js';
import { attackDisplayStart, presentAttackExp, presentStrikeResult, withDisplayState } from '../../src/vm/resultFx.js';
import { LogRenderer, nameOf, setup } from '../battle/resultSetup.js';
import { hasDataDir } from '../helpers.js';

const strike = (o: Partial<StrikeResult> = {}): StrikeResult => ({
  targetSlot: 1, others: [], hit: true, critical: false, critLinePick: null, damage: 30, mpDamage: 0, ailmentsApplied: 0, killed: false,
  targetHpBefore: 100, targetMpBefore: 0, targetHpAfter: 70, targetMpAfter: 0, armorExp: 0, armorLevelUp: null, armorItemExp: null, beanHeal: 0, ...o,
});
/** [시작 틱, 단계] 로 늘어놓는다. */
function at(steps: StrikeStep[], pick: (s: StrikeStep) => unknown): [number, unknown][] {
  let t = 0;
  const out: [number, unknown][] = [];
  for (const s of steps) {
    const v = pick(s);
    if (v !== undefined) out.push([t, v]);
    t += s.ticks;
  }
  return out;
}
const pose = (s: StrikeStep): unknown => (s.target ? (s.target.show === 'still' ? 'still' : [s.target.show.pose, s.target.show.push, ...s.target.show.tone]) : undefined);

describe('공격 27단계 틱 표', () => {
  it('근접: 0 평소 → 2 첫 장·휘두름 소리 → 12·13·14 → 13 소리와 번쩍임 → 17 숫자 → 25 평소, 모두 27틱', () => {
    const p = strikePlan(strike(), false, 0x20);
    expect(strikeTicks(p)).toBe(27);
    expect(at(p, (s) => s.attacker?.frame)).toEqual([[0, 'still'], [2, 0], [8, 0], [12, 1], [13, 2], [14, 3], [25, 'still']]);
    expect(at(p, (s) => s.se)).toEqual([[2, 0x20], [13, 0x23]]);
    expect(at(p, pose)).toEqual([[13, ['hit', 4, 12]], [14, ['hit', 4, 12]], [15, ['hit', 0]], [25, 'still']]);
    expect(at(p, (s) => s.number)).toEqual([[17, { index: 0, value: 30, mp: false }]]);
    expect(at(p, (s) => s.clock)).toEqual([[0, true], [8, true]]);
  });
  it('궁병·궁기병만 둘째 장으로 8틱 더 겨눈다(`0x404ea6`)', () => {
    const p = strikePlan(strike(), true, 0x20);
    expect(strikeTicks(p)).toBe(35);
    expect(at(p, (s) => s.attacker?.frame).slice(0, 4)).toEqual([[0, 'still'], [2, 0], [8, 1], [20, 1]]);
    expect(at(p, (s) => s.se)).toEqual([[2, 0x20], [21, 0x23]]);
  });
  it('필살: SE33 뒤 1틱씩 여섯 번 밝히고(+1·1·2·2·3·3), 둘째 틱에 노란 색조, 8px 밀림', () => {
    const p = strikePlan(strike({ critical: true }), false, 0x20);
    expect(strikeTicks(p)).toBe(33);
    expect(at(p, (s) => (s.stage === 8 ? s.attacker!.tone : undefined))).toEqual([
      [8, []], [9, [1]], [10, [1, 1]], [11, [1, 1, 2]], [12, [1, 1, 2, 2]], [13, [1, 1, 2, 2, 3]], [14, [1, 1, 2, 2, 3, 3]],
    ]);
    expect(at(p, (s) => s.se)).toEqual([[2, 0x20], [8, 33], [19, 0x24]]);
    expect(at(p, pose)).toEqual([[19, ['hit', 8, 12]], [20, ['hit', 8, 12, 'yellow']], [21, ['hit', 0]], [31, 'still']]);
    expect(strikeTicks(strikePlan(strike({ critical: true }), true, 0x20))).toBe(41);
  });
  it('막기·회피(피해 0): 막기 그림 8px, 번쩍임·숫자 없음, 공격자를 본 채 남는다. MP 방어는 맞은 것이다', () => {
    const p = strikePlan(strike({ hit: false, damage: 0 }), false, 0x20);
    expect(at(p, pose)).toEqual([[13, ['guard', 8]], [14, ['guard', 8]], [15, ['guard', 0]], [25, 'still']]);
    expect(at(p, (s) => s.se).at(-1)).toEqual([13, 0x1e]);
    expect(at(p, (s) => s.turnTarget)).toEqual([[13, true]]);
    expect(at(p, (s) => s.number)).toEqual([]);
    expect(at(strikePlan(strike({ damage: 0, mpDamage: 9 }), false, 0x20), (s) => s.number)).toEqual([[17, { index: 0, value: 9, mp: true }]]);
  });
  it('이미 쓰러진 대상을 다시 치면 평소 모습 그대로, 소리는 7(`0x40517d`)', () => {
    const p = strikePlan(strike({ targetHpBefore: 0, targetHpAfter: 0, damage: 0 }), false, 0x20);
    expect(at(p, pose)).toEqual([[13, 'still'], [14, 'still'], [15, 'still'], [25, 'still']]);
    expect(at(p, (s) => s.se).at(-1)).toEqual([13, 7]);
  });
  it('함께 맞은 대상은 하나씩 4틱 뒤 반응, 2틱 뒤 숫자·소리, 끝에서도 4틱씩(대상마다 +10틱). 밀림·번쩍임은 없다', () => {
    const p = strikePlan(strike({ critical: true, others: [strike({ targetSlot: 2, damage: 7 }), strike({ targetSlot: 3, damage: 0, hit: false })] }), false, 0x20);
    expect(strikeTicks(p)).toBe(33 + 20);
    const tail = p.filter((s) => s.stage >= 17);
    expect(at(tail, (s) => s.number)).toEqual([[0, { index: 0, value: 30, mp: false }], [6, { index: 1, value: 7, mp: false }]]);
    expect(at(tail, pose)).toEqual([[4, ['hit', 0]], [10, ['guard', 0]], [20, 'still'], [24, 'still'], [28, 'still']]);
    expect(at(tail, (s) => s.se)).toEqual([[6, 0x24], [12, 0x1f]]); // 소리는 첫 대상의 필살을 따른다
    // 쓰러져 있던 대상은 4틱만 지난다
    expect(strikeTicks(strikePlan(strike({ others: [strike({ targetHpBefore: 0 })] }), false, 0))).toBe(27 + 4 + 4);
  });
});

describe('맞는 순간의 색(`0x432970`·`0x432aee`)', () => {
  // 앞 16칸은 비우고 51 간격 색 216개를 깐 팔레트.
  const pal: RGB[] = Array.from({ length: 256 }, (_, n): RGB => (n < 16 || n >= 232 ? [0, 0, 0] : [Math.floor((n - 16) / 36) * 51, (Math.floor((n - 16) / 6) % 6) * 51, ((n - 16) % 6) * 51]));
  it('+12 는 희게, 색조 (15, 15, 4)는 노랗게, 투명은 그대로', () => {
    const px = (r: number, g: number, b: number, a = 255) => new Uint8Array([r, g, b, a]);
    expect([...brightenRgba(px(102, 102, 102), 12, pal)]).toEqual([255, 255, 255, 255]);
    const y = tintRgba(px(102, 102, 102), 15, 15, 4, pal);
    expect([y[0]! > 200, y[1]! > 200, y[2]! < 100]).toEqual([true, true, true]);
    expect(tintRgba(px(0, 0, 0, 0), 15, 15, 4, pal)[3]).toBe(0);
  });
});

describe.skipIf(!hasDataDir)('연출은 전투 결과를 바꾸지 않는다', () => {
  it('같은 시드: 연출을 다 돌린 쪽과 돌리지 않은 쪽의 결과·유닛·다음 난수가 같다', async () => {
    for (let seed = 1; seed <= 40; seed++) {
      const run = async (present: boolean) => {
        const b = setup();
        b.sou.classId = seed % 2 ? 17 : 0; // 십자 범위 / 군웅
        Object.assign(b.foe2, { x: 7, y: 5 });
        const rng = new Rng(seed);
        const res = resolveAttack(b.session, b.sou.slot, b.foe.slot, rng);
        if (present) {
          const r = new LogRenderer(b.session);
          await withDisplayState(b.session, attackDisplayStart(res), async () => {
            for (let hit: AttackResult | null = res; hit; hit = hit.counter) {
              for (const st of hit.strikes) {
                await presentStrikeLead(b.state, r, b.session, hit.attackerSlot, st);
                strikePlan(st, false, 0);
                for (const h of [st, ...st.others]) await presentStrikeResult(r, b.session, nameOf, h, true, hit.attackerSlot);
              }
              await presentAttackExp(r, b.session, nameOf, hit);
            }
          });
        }
        const units = b.session.units.map((u) => u && [u.hp, u.mp, u.level, u.exp, u.equip, u.dir]);
        return JSON.stringify([res, units, rng.below(1 << 15), rng.below(1 << 15)]);
      };
      expect(await run(true), `시드 ${seed}`).toBe(await run(false));
    }
  });
});
