// 전투 연출 opcode(0x1f·0x4f·0x50·0x21·0x4d·0x6b·0x5c, 전투 중 0x31). 근거: ekd5-battle-notes-map.md 「전투 연출 op」.
// 모델(BattleSession: 방향·상태이상·HP·지형/맵 오브젝트)은 여기서 바꾸고, 화면은 SceneRenderer 의 전투 연출 메서드와
// wait/playSe 로 원작 순서·대기 시간(1틱 = 50 ms)을 따라 부른다. battleOps.ts(배치·등장·퇴장)와 나눠 둔 것은
// 이쪽 op 들이 비동기(대기·효과 재생)이기 때문이다.
import { facingToward, oppositeDir } from '../battle/facing.js';
import { UNIT_REF_ANY, UNIT_REF_ANY_ALLY, UNIT_REF_ANY_ENEMY, factionMatches, type BattleSession } from '../battle/session.js';
import { type BattleUnit, type Direction, UnitStatus } from '../battle/types.js';
import type { Arg } from '../data/eex.js';
import type { SceneRenderer } from '../scene/renderer.js';
import type { GameState } from './state.js';
import { withdrawWithFx } from './unitPresence.js';

const NONE = 0xffff;
/** 원작 대기 `0x4036a0(8)` + `0x42eaa0` = 8틱. */
const WAIT_8 = 400;

function val(a: Arg | undefined): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return NONE;
}

/** 태그 38 플래그: 생략(0xFFFF)이면 기본값, 아니면 "== 1" 만 참(핸들러가 `(v − 1) == 0` 으로 바꿔 넘긴다). */
function flag(v: number, dflt: boolean): boolean {
  return v === NONE ? dflt : v === 1;
}

/** 상태이상 값 → MEFF 번호(`0x44080f` k=6): 0x80(해제) → 44, 아니면 2→50, 4→51, 8→48, 0x10→49(뒤의 것이 이긴다). */
export function meffForAilment(value: number): number | null {
  if (value & 0x80) return 0x2c;
  let id: number | null = null;
  if (value & 0x02) id = 0x32;
  if (value & 0x04) id = 0x33;
  if (value & 0x08) id = 0x30;
  if (value & 0x10) id = 0x31;
  return id;
}

/** 능력 단계 변화 → MEFF 번호(`0x44080f` k=0~5): 낮아지면 [39,40,39,41,42,47], 높아지면 [34,35,34,36,37,46], 같으면 없음. */
export function meffForBuff(k: number, cur: number, next: number): number | null {
  const down = [0x27, 0x28, 0x27, 0x29, 0x2a, 0x2f];
  const up = [0x22, 0x23, 0x22, 0x24, 0x25, 0x2e];
  if (k < 0 || k > 5 || cur === next) return null;
  return cur > next ? down[k]! : up[k]!;
}

/** 특수 지정(0x400 누구든 / 0x401 아군 / 0x402 적군)을 맵 위 첫 유닛으로 푼다(`0x45800b` 추정). 그 밖은 그대로. */
function resolvePerson(s: BattleSession, person: number): number {
  if (person !== UNIT_REF_ANY && person !== UNIT_REF_ANY_ALLY && person !== UNIT_REF_ANY_ENEMY) return person;
  return s.onMapUnitsMatching(person)[0]?.personId ?? NONE;
}

/** 사각형 안 맵 위 유닛(`0x45cdde`·`0x45c808`: y 바깥 루프, x 안쪽 루프, 양 끝 포함, x1 ≤ x2 · y1 ≤ y2 일 때만). */
function unitsInRectOrdered(s: BattleSession, x1: number, y1: number, x2: number, y2: number, filter: number): BattleUnit[] {
  const out: BattleUnit[] = [];
  for (let y = y1; y <= y2; y++) {
    for (let x = x1; x <= x2; x++) {
      const u = s.unitAt(x, y);
      if (u && factionMatches(filter, u.faction)) out.push(u);
    }
  }
  return out;
}

/**
 * 한 유닛 한 항목 바꾸기(`0x45ca55`): 맵 위 유닛만. k ≤ 6 이면 먼저 그 유닛에 효과(MEFF)를 보이고(`0x44080f`: 칸을 화면
 * 가운데로 → 재생), 그다음 값을 바꾼다. k 0~5 능력 단계, 6 상태이상, 7 HP 피해(죽지 않음), 8 MP 피해.
 */
async function applyUnitChange(s: BattleSession, u: BattleUnit, k: number, value: number, r: SceneRenderer): Promise<void> {
  if (u.status !== UnitStatus.OnMap) return;
  if (k <= 6) {
    const id = k === 6 ? meffForAilment(value) : meffForBuff(k, u.buffs[k] ?? 3, value);
    if (id !== null) {
      await r.battleScrollTo(u.x, u.y);
      await r.battleEffect(id, u.x, u.y);
    }
  }
  if (k <= 5) s.setBuff(u.slot, k, value);
  else if (k === 6) s.applyAilment(u.slot, value);
  else if (k === 7) s.damageNonLethal(u.slot, value & 0xff, 'hp');
  else if (k === 8) s.damageNonLethal(u.slot, value & 0xff, 'mp');
}

/**
 * 전투 연출 op 하나. 처리했으면 true. 전투 세션이 없으면(`0x40bd02` 거짓) 원작처럼 아무것도 하지 않고 true.
 * 0x31 은 전투 중일 때만 이리로 온다(마을에서는 executor 가 인물 제거로 처리).
 */
export async function execBattleFxOp(op: number, args: Arg[], state: GameState, r: SceneRenderer): Promise<boolean> {
  const a = (i: number) => val(args[i]);
  const handled = [0x1f, 0x21, 0x31, 0x4d, 0x4f, 0x50, 0x5c, 0x6b];
  if (!handled.includes(op)) return false;
  const s = state.battle;
  if (!s) return true;
  switch (op) {
    case 0x1f:
      // 이름 표의 SCREEN_SHAKE 는 쓰임에서 붙인 이름이고, 핸들러 `0x416656` 은 (x tag4, y tag4)를 `0x45701f` 에 넘겨 그 칸을 화면
      // 가운데로 옮기기만 한다. 흔들림 폭·횟수·소리·자체 대기는 없다 — S_57 「揺れる」 블록이 x 11 과 13 을 WAIT 와 번갈아 불러
      // 화면이 두 칸(96px)씩 좌우로 흔들려 보인다. 옮기기가 끝난 뒤 다음 명령으로 간다.
      if (a(0) !== NONE && a(1) !== NONE) await r.battleScrollTo(a(0) & 0xff, a(1) & 0xff);
      return true;
    case 0x4f: {
      // UNIT_FACE(장수 A, 장수 B, 방향 tag43, 등돌림 s4, 화면맞춤 s5, 대기 s6) — `0x418375` → `0x459408`.
      // B 가 0xFFFF 면 A 를 그 방향(런타임 방향 0 위 1 오른쪽 2 아래 3 왼쪽, 변환 없이 +0xf 에 씀)으로, 아니면 A 가 B 를
      // 바라보게(s4 면 등지게). 이미 그 방향이면 아무것도 안 한다. 바꿀 때: s5 → 칸을 화면 가운데로 + 8틱,
      // SE06 → 방향 바꾸기 → s6 → 8틱. 기본값 s4 0, s5 1, s6 1.
      const ua = s.unitOnMapOfPerson(a(0));
      if (!ua) return true;
      const b = a(1);
      let next: Direction;
      if (b === NONE) {
        if (a(2) === NONE) return true;
        next = (a(2) & 3) as Direction;
        if (next === ua.dir) return true;
      } else {
        const ub = s.unitOnMapOfPerson(b);
        if (!ub) return true;
        const toward = facingToward(ua.x, ua.y, ub.x, ub.y);
        if (toward === null || toward === ua.dir) return true;
        next = flag(a(3), false) ? oppositeDir(toward) : toward;
      }
      if (flag(a(4), true)) {
        await r.battleScrollTo(ua.x, ua.y);
        await r.wait(WAIT_8);
      }
      r.playSe(6, 1);
      s.setDir(ua.slot, next);
      if (flag(a(5), true)) await r.wait(WAIT_8);
      return true;
    }
    case 0x50: {
      // UNIT_ANIM(장수, 연출 tag70, 앞대기 s3, 뒤대기 s4) — `0x418539` → `0x45976f`. 칸을 화면 가운데로 → (s3 이고 연출이
      // 0·11 이 아니면 8틱) → 연출(unitAnim.ts unitAnimPlan) → (s4 이고 0·11 이 아니면 8틱). 기본값 s3 1, s4 1.
      const anim = a(1);
      if (anim === NONE) return true;
      const u = s.unitOnMapOfPerson(a(0));
      if (!u) return true;
      const waits = anim !== 0 && anim !== 11;
      await r.battleScrollTo(u.x, u.y);
      if (waits && flag(a(2), true)) await r.wait(WAIT_8);
      await r.battleUnitAnim(u.slot, anim);
      if (waits && flag(a(3), true)) await r.wait(WAIT_8);
      return true;
    }
    case 0x21: {
      // MAP_OBJECT(x, y, 종류 tag16, 화면맞춤 s4, 조용히 s5) — `0x4162fa`. 종류 0 = 놓기(`0x458120`(x, y, 지형 26, 0, s4, s5)):
      // 지형을 불(26)로 바꾸고 오브젝트 층에 0(불)을 적는다. s4 이고 s5 가 아니면 칸을 화면 가운데로, s5 가 아니면 SE19 + 1틱.
      // 종류 1 = 치우기(`0x4587a1`(x, y, 0, s4)): 같은 칸·종류 0 오브젝트를 지우고 지형을 되돌린다. 기본값 s4 0, s5 0.
      const x = a(0);
      const y = a(1);
      const type = a(2);
      const scroll = flag(a(3), false);
      const quiet = flag(a(4), false);
      if (type === 0) {
        if (scroll && !quiet) await r.battleScrollTo(x, y);
        if (!quiet) r.playSe(19, 'keep');
        s.placeMapObject(x, y, 0);
        if (!quiet) await r.wait(50);
      } else if (type === 1) {
        if (!s.mapObjectAt(x, y)) return true;
        if (scroll) await r.battleScrollTo(x, y);
        s.removeMapObject(x, y, 0);
      }
      return true;
    }
    case 0x4d: {
      // UNIT_STATUS_SET(디코더 이름 MAGIC_EFFECT 는 틀림) — `0x4174fe`. (모드 tag65, 장수, 슬롯 i32, x1, y1, x2, y2, 진영 tag3,
      // 능력 k tag47, 단계 tag24, 상태이상 tag48, HP 피해 i32, MP 피해 i32). 모드 0 장수, 1 슬롯(맵 위일 때), 2 사각형+진영(기본 6 전부).
      // 항목 순서: 능력(k, 단계 0→0 1→3 2→6 그 밖 3) → 상태이상 → HP(0 이 아니면) → MP(0 이 아니면). 사각형은 항목마다 따로 훑는다.
      const mode = a(0);
      let targets: () => BattleUnit[];
      if (mode === 2) {
        const filter = a(7) === NONE ? 6 : a(7);
        const [x1, y1, x2, y2] = [a(3), a(4), a(5), a(6)];
        targets = () => unitsInRectOrdered(s, x1, y1, x2, y2, filter);
      } else {
        let person = a(1);
        if (mode === 1) {
          const su = s.units[a(2)];
          if (!su || su.status !== UnitStatus.OnMap) return true;
          person = su.personId;
        } else {
          person = resolvePerson(s, person);
        }
        targets = () => {
          const u = s.unitOnMapOfPerson(person);
          return u ? [u] : [];
        };
      }
      const k = a(8);
      if (k !== NONE) {
        const lv = a(9);
        const level = lv === 0 ? 0 : lv === 1 ? 3 : lv === 2 ? 6 : 3;
        for (const u of targets()) await applyUnitChange(s, u, k, level, r);
      }
      if (a(10) !== NONE) for (const u of targets()) await applyUnitChange(s, u, 6, a(10), r);
      if (a(11) !== 0 && a(11) !== NONE) for (const u of targets()) await applyUnitChange(s, u, 7, a(11), r);
      if (a(12) !== 0 && a(12) !== NONE) for (const u of targets()) await applyUnitChange(s, u, 8, a(12), r);
      return true;
    }
    case 0x6b: {
      // BATTLE_EFFECT(x, y, 번호 tag75, 화면맞춤) — `0x41645a`. 화면맞춤(생략도 참)이면 칸을 가운데로. 번호 109 = 미리 읽은
      // 소환 연출 재생(`0x423f11` → `0x403374`) + 4틱, 100~108 = MCALL(번호−100).E5 읽어 두기만(`0x423e97`), 그 밖 = MEFF.E5[번호].
      // 원작은 칸 가운데가 맵 뷰 밖이면 아무것도 하지 않는다 — 여기서는 화면맞춤 뒤라 늘 보인다고 본다 [추정].
      const id = a(2);
      if (id === NONE) return true;
      const x = a(0);
      const y = a(1);
      if (a(3) !== 0) await r.battleScrollTo(x, y);
      if (id === 109) {
        await r.battleSummonPlay(x, y);
        await r.wait(200);
      } else if (id >= 100) {
        await r.battleSummonLoad(id % 100);
      } else {
        await r.battleEffect(id, x, y);
      }
      return true;
    }
    case 0x5c: {
      // UNIT_BLINK(장수)(디코더 이름 UNIT_STATUS_WND? 는 틀림) — `0x41921d`. 맵 위 유닛을 화면 가운데로 → 강조 10틱 / 끔 10틱 × 3.
      const u = s.unitOnMapOfPerson(a(0));
      if (!u) return true;
      await r.battleScrollTo(u.x, u.y);
      for (let i = 0; i < 3; i++) {
        r.battleHighlight(u.slot);
        await r.wait(500);
        r.battleHighlight(null);
        await r.wait(500);
      }
      return true;
    }
    case 0x31: {
      // 전투 중 0x31(`0x4154ec` 전투 분기): (선택모드, 장수, x1, y1, x2, y2, 진영). 선택 0 = 장수 하나 → 유닛 +0x20 = 0 후
      // `0x45c7b0`(장수, 1, 0) = 공용 퇴장 루틴 `0x4438a5` 모드 1(SE06 앞모습 → SE17 아래부터 사라짐, vm/unitPresence.ts).
      // 그 밖 = 사각형(`0x45c808`, 진영 기본 6, 같은 인자 1, 0). 퇴각(상태 3)으로 본다 [추정].
      const story = { story: true, center: false };
      if (a(0) === 0) {
        const person = resolvePerson(s, a(1));
        const u = s.units.find((v) => s.matchesRef(v, person) && v.status !== UnitStatus.Empty && v.status !== UnitStatus.Retreated && v.status !== UnitStatus.Dead);
        if (u) await withdrawWithFx(state, r, s, u, story, false);
      } else {
        const filter = a(6) === NONE ? 6 : a(6);
        for (const u of unitsInRectOrdered(s, a(2), a(3), a(4), a(5), filter)) await withdrawWithFx(state, r, s, u, story, false);
      }
      return true;
    }
    default:
      return false;
  }
}
