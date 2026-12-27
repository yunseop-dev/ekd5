// 공격 전 「손해 N 명중 P%」 미리보기 숫자(D23). combat.ts 의 같은 공식을 RNG 없이 부른다:
// - 손해 = Calc_PhysDamage(A, T, random=0, counter=0)(`0x43dd5b`) — 분산 RNG·명중 판정 없이 기대 피해, HP 를 넘지 않음.
// - 명중 = Calc_PhysHitChance(A, T)(`0x43d61d`), 혼란 대상이면 100.
// 원작 팝업 `0x44261e` 이 같은 함수를 random=0·counter=0 으로 부른다(`0x4427f2`~`0x442838`) [확인]. 범위 공격이어도 커서를 올린 대상 하나의
// 값만 보인다(함께 맞을 유닛의 피해 표시는 없다). 영상 277s 「손해 27 명중 90%」(조조 Lv3 →
// 황건적 Lv1)와 비교는 tests/scene/battleUiPreview.test.ts 에서 한다.
import { physDamage, physHitChance } from '../../battle/combat.js';
import { computeCombatStats, terrainEffect } from '../../battle/combatStats.js';
import { familyOf, isRangedFamily } from '../../battle/family.js';
import { equipEffectValue, hasEquipEffect } from '../../battle/items.js';
import type { BattleSession } from '../../battle/session.js';
import { Ailment, type BattleUnit } from '../../battle/types.js';

export interface AttackPreview {
  damage: number;
  hitRate: number;
  /** 미리보기 뒤 대상 HP(막대의 빨간 부분 = hp − hpAfter). */
  hpAfter: number;
}

function terrainEffOf(session: BattleSession, u: BattleUnit): number {
  const t = session.terrainAt(u.x, u.y);
  if (t === null) return 10;
  return terrainEffect(u.classId, t, session.getMoveTable());
}

/** 간접 공격 병과(0x38 간접 방어에 막힌다) — combat.ts 와 같은 분류. */
function isRanged(classId: number): boolean {
  return isRangedFamily(familyOf(classId));
}

export function attackPreview(session: BattleSession, attackerSlot: number, targetSlot: number): AttackPreview | null {
  const a = session.units[attackerSlot];
  const t = session.units[targetSlot];
  if (!a || !t) return null;
  const classes = session.getClasses();
  const items = session.getItems();
  const as = computeCombatStats(a, classes, items);
  const ts = computeCombatStats(t, classes, items);
  const confused = (t.ailments & Ailment.Confusion) !== 0;
  const hitRate = physHitChance(
    as.agi,
    ts.agi,
    isRanged(a.classId),
    hasEquipEffect(0x38, ts.equipment),
    confused,
    equipEffectValue(0x27, as.equipment),
    equipEffectValue(0x35, ts.equipment),
    equipEffectValue(0x37, ts.equipment),
  );
  const noRng = { percent: () => true, below: () => 0 } as unknown as Parameters<typeof physDamage>[2];
  const d = physDamage(
    { level: a.level, classId: a.classId, stats: as, terrainEff: terrainEffOf(session, a) },
    { hp: t.hp, classId: t.classId, stats: ts, terrainEff: terrainEffOf(session, t), confused },
    noRng,
    false,
    false,
  );
  return { damage: d.value, hitRate, hpAfter: Math.max(0, t.hp - d.value) };
}
