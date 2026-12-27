// 전투 중 레벨업·인수(클래스 업) 연출. 모델은 이미 바뀐 뒤에 부른다(경험치·병과 적용은 battle/*).
//
// 레벨업 = Person_LevelUp(n, 표시 1)(`0x407758`). 경험치는 Person_AddExp(`0x408d42`)가 100 마다 LevelUp(1, 1) 을 불러 레벨마다
// 따로 나온다(공격 `0x406026`·책략 `0x4257a1`·도구 `0x41f9f3`·일기토 `0x44bb16`·턴 시작 `0x43f19b` 모두 표시 1). 표시 순서
// (`0x40787b`~`0x407986`):
//   1) 전투 중이면(`0x40bd02`) UNIT_ANIM(장수, 11, 0, 0)(`0x45976f`: 칸을 화면 가운데로 → 제자리 돌기 9장 → SPC 4 만세, 앞뒤 대기 없음)
//   2) SE 0x0b
//   3) 띠 「%s%s 레벨 %u%s 되었다!」(`0x495160`, `0x431c4c` 모드 2)
//   4) 책략 0..0x43 중 지금 병과의 습득 레벨 == 새 레벨인 것마다 띠 「책략「%s」%s 배웠다!」(`0x495178`)
// 대본 LEVEL_UP(0x39, `0x41708f`)은 표시 0 으로 불러 이 연출이 없다.
//
// 인수 = `0x41fa2b`(0x4C 처리기). 공용 도구 연출(`0x41ecb2`) → HP/MP 성장 반영 → UNIT_ANIM(장수, 11, 0, 0) → 병과 +1(`0x40e440`) →
//   SE 0x21 → 옛 병과 SPC 4(만세, UNIT_SPC +0x2400)를 16틱 동안 `0x432970((i >> 1) + 1)` 거듭(점점 하얗게)
//   → SE 0x0c → 새 병과 SPC 4 를 16틱 동안 `0x432970((16 − i) >> 1)`(매 틱 원본에서 다시, 하얀 데서 원래 색으로)
//   → 띠 「%s%s %s%s 클래스가 올라갔다!」(`0x4958f0`) → 새로 쓸 수 있게 된 책략마다 「책략「%s」%s 배웠다!」(`0x495910`)
//   → 이동 그림 다시 읽기(`0x441f8d`) → 평소 모습(`0x441e2a`).
import type { EquipLevelUp } from '../battle/combat.js';
import type { BattleSession } from '../battle/session.js';
import { tacticsLearnedAt } from '../battle/exp.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { classUpCaption, levelUpCaption, tacticLearnedCaption } from './josa.js';

const TICK = 50;
/** UNIT_ANIM 연출 11 = 제자리 돌기 9장 → SPC 4 만세. */
const ANIM_SPIN = 11;
const SE_LEVEL_UP = 0x0b;
const SE_CLASS_UP_OLD = 0x21;
const SE_CLASS_UP_NEW = 0x0c;
/** 변신 두 단계의 틱 수(`0x41fde0`·`0x41feb5`: 0x10). */
export const CLASS_UP_STEPS = 16;

type Fx = Pick<SceneRenderer, 'battleScrollTo' | 'battleUnitAnim' | 'playSe' | 'showMessage' | 'wait' | 'battleUnitFx' | 'battleEquipWindow'>;

/** UNIT_ANIM(장수, 11, 0, 0) — `0x45976f`: 그 장수의 맵 위 첫 유닛만, 칸을 화면 가운데로 → 돌기. */
async function spin(r: Fx, s: BattleSession, personId: number): Promise<void> {
  const u = s.unitOnMapOfPerson(personId);
  if (!u) return;
  await r.battleScrollTo(u.x, u.y);
  await r.battleUnitAnim(u.slot, ANIM_SPIN);
}

/**
 * 레벨 fromLevel → toLevel 레벨업 표시(레벨마다 한 번씩). classId = 그 장수의 지금 병과(책략 습득 검사). name = 띠에 쓸 이름.
 */
export async function presentLevelUps(r: Fx, s: BattleSession, personId: number, name: string, classId: number, fromLevel: number, toLevel: number): Promise<void> {
  const tactics = s.getTactics();
  const learnLevels = tactics.map((t) => t.learnLevel);
  for (let lv = fromLevel + 1; lv <= toLevel; lv++) {
    await spin(r, s, personId);
    r.playSe(SE_LEVEL_UP, 1);
    await r.showMessage(levelUpCaption(name, lv), { strip: true });
    for (const id of tacticsLearnedAt(classId, lv, learnLevels)) await r.showMessage(tacticLearnedCaption(tactics[id]?.name ?? ''), { strip: true });
  }
}

/**
 * 인수 클래스 업 연출. 모델은 resolveItemUse 가 이미 toClass 로 바꿨다 — 원작은 돌기(UNIT_ANIM 11)를 병과를 바꾸기 전에
 * 하므로 그동안만 fromClass 로 되돌려 그린다. learned = 새로 쓸 수 있게 된 책략 이름(ItemUseResult.learnedTactics 순서).
 */
export async function presentClassUp(
  r: Fx,
  s: BattleSession,
  slot: number,
  name: string,
  fromClass: number,
  toClass: number,
  toClassName: string,
  learned: readonly string[],
): Promise<void> {
  const u = s.units[slot];
  if (!u) return;
  u.classId = fromClass;
  try {
    await spin(r, s, u.personId);
  } finally {
    u.classId = toClass;
  }
  r.playSe(SE_CLASS_UP_OLD, 1);
  if (r.battleUnitFx) await r.battleUnitFx({ kind: 'classUpOld', slot, classId: fromClass });
  else await r.wait(CLASS_UP_STEPS * TICK);
  r.playSe(SE_CLASS_UP_NEW, 1);
  if (r.battleUnitFx) await r.battleUnitFx({ kind: 'classUpNew', slot, classId: toClass });
  else await r.wait(CLASS_UP_STEPS * TICK);
  await r.showMessage(classUpCaption(name, toClassName), { strip: true });
  for (const t of learned) await r.showMessage(tacticLearnedCaption(t), { strip: true });
  // `0x441f8d` + `0x441e2a`: 새 병과 이동 그림으로 평소 모습. 변신 그림·돌기 덮어쓰기를 지운다.
  if (r.battleUnitFx) await r.battleUnitFx({ kind: 'classUpEnd', slot });
  await r.battleUnitAnim(slot, 0);
}

/** 장비 레벨업 효과음(`0x4088c4`·`0x40895b` push 0xd). */
export const SE_EQUIP_LEVEL_UP = 0x0d;

/**
 * 장비 레벨업 표시(`0x4087df(장수, 슬롯)`, Person_AddItemExp `0x4086c6` 이 레벨마다 부른다). 전투 맵이면 UNIT_ANIM 12 → 무기는 7 → 1,
 * 방어구는 2 → 0 → 2틱 → 2 → 0 → 1 → SE 0x0d → 띠 「무기 레벨 업!」/「방어구 레벨 업!」. 그다음 화면 가운데 256×96 창(아이템 그림·이름·
 * Lv·장수 이름 「장비중」·능력치 「+옛 -> +새」)을 10틱 + 최대 40틱(클릭하면 바로) 띄운다(battleEquipWindow).
 */
export async function presentEquipLevelUps(r: Fx, s: BattleSession, personId: number, name: string, slot: 'weapon' | 'armor', up: EquipLevelUp): Promise<void> {
  for (let lv = up.from + 1; lv <= up.to; lv++) {
    const u = s.unitOnMapOfPerson(personId);
    if (u) {
      await r.battleScrollTo(u.x, u.y);
      const anims = slot === 'weapon' ? [12, 7, 1] : [12, 2, 0, -1, 2, 0, 1];
      for (const a of anims) {
        if (a < 0) await r.wait(2 * TICK);
        else await r.battleUnitAnim(u.slot, a);
      }
      r.playSe(SE_EQUIP_LEVEL_UP, 1);
      await r.showMessage(slot === 'weapon' ? '무기 레벨 업!' : '방어구 레벨 업!', { strip: true });
    }
    await r.battleEquipWindow?.({ itemId: up.itemId, level: lv, personName: name });
    if (u) await r.battleUnitAnim(u.slot, 0);
  }
}
