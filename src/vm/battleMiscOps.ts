// 그 밖의 전투 op(0x5a·0x5b·0x5d·0x6a·0x51·0x52·0x55·0x58). 근거: ekd5-battle-notes-map.md 9장 「날씨·기타 op」.
// 모델은 BattleSession(공유 파일)을 고치지 않으려고 여기 WeakMap(목표 지역)과 기존 세션 API 로만 바꾼다.
import type { BattleSession } from '../battle/session.js';
import { DIR_OFFSETS, GATE_KIND_MIN, UnitStatus, scriptDirToRuntime, type BattleUnit } from '../battle/types.js';
import { partyGrowth, rebaseGrowth } from '../battle/stats.js';
import type { Arg } from '../data/eex.js';
import { BATTLE_START_TEXT } from '../scene/turnBanner.js';
import { getSettings } from '../scene/hud/gameSettings.js';
import type { SceneRenderer } from '../scene/renderer.js';
import { canPersonClassEquip } from '../town/items.js';
import type { GameState, PersonEquip } from './state.js';
import { resolveUnitRef } from './unitRefs.js';
import { reappearFx } from './unitPresence.js';

const NONE = 0xffff;

function val(a: Arg | undefined): number {
  if (Array.isArray(a) && a.length === 2 && typeof a[0] === 'number' && typeof a[1] === 'number') return a[1];
  if (typeof a === 'number') return a;
  return NONE;
}

/** 목표 지역(전투 상태 B+0xc..+0xf = x1,y1,x2,y2, B+8 = 계속 표시 여부). */
export interface TargetArea {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /**
   * B+8: 태그 38 인자가 0xFFFF/0 이면 1, 그 밖이면 0. 1 이어도 화면에 늘 떠 있는 것은 아니다 — 「승리조건」(`0x44be6c`)을 볼 때
   * `0x45c0c7(0)` 이 이 값을 보고 다시 세 번 깜빡여 줄 뿐이다.
   */
  persistent: boolean;
}

const targetAreas = new WeakMap<BattleSession, TargetArea>();

/** 대본이 정해 둔 목표 지역(없으면 null). 좌표는 맵 크기 − 1 로 자른 값(원작처럼 정렬하지 않는다). */
export function targetAreaOf(s: BattleSession): TargetArea | null {
  return targetAreas.get(s) ?? null;
}

/**
 * SET_TURN_LIMIT(0x5d, NAME 표의 SHOW_TURNS, 핸들러 `0x41946e`): (모드 tag52, n).
 * 모드 0xFFFF·2 → 아무것도 안 함. 모드 0 → turn+1 < n 일 때만 제한 턴 = n. 모드 1 → 제한 턴 += n. 그 뒤 턴 표시 갱신(`0x44c03b`).
 */
export function setTurnLimit(s: BattleSession, mode: number, n: number): boolean {
  if (mode === NONE || mode === 2) return false;
  if (mode === 0) {
    if (s.turn + 1 >= (n & 0xff)) return false;
    s.setup.turnLimit = n & 0xff;
    return true;
  }
  if (mode === 1) {
    s.setup.turnLimit = (s.setup.turnLimit + n) & 0xff;
    return true;
  }
  // 모드 3 이상: 원작은 값을 바꾸지 않고 턴 표시만 다시 그린다.
  return true;
}

/** SHOW_TARGET_AREA(0x5b, `0x4190c1`): (x1, y1, x2, y2, 플래그 tag38). 좌표는 `0x45c0c7` 이 맵 크기 − 1 로 자른다. 깜빡임은 renderer.battleTargetArea. */
export function showTargetArea(s: BattleSession, x1: number, y1: number, x2: number, y2: number, flagArg: number): TargetArea {
  const flagV = flagArg === NONE ? 0 : flagArg;
  const w = s.grid?.w ?? 0xff;
  const h = s.grid?.h ?? 0xff;
  const cx = (v: number) => Math.min(v & 0xff, w - 1);
  const cy = (v: number) => Math.min(v & 0xff, h - 1);
  const area: TargetArea = { x1: cx(x1), y1: cy(y1), x2: cx(x2), y2: cy(y2), persistent: flagV === 0 };
  targetAreas.set(s, area);
  return area;
}

/**
 * 목표 지역을 보일 때 화면 가운데(`0x45701f`)에 둘 칸(`0x45c0c7`): 폭(x2 − x1)이 2 이하면 왼쪽 위 칸, 아니면 가운데(올림).
 * 두 끝이 뒤집혔으면(x1 > x2 또는 y1 > y2) 원작은 아무것도 하지 않는다 — null.
 */
export function targetAreaCenter(a: TargetArea): { x: number; y: number } | null {
  const w = a.x2 - a.x1;
  const h = a.y2 - a.y1;
  if (w < 0 || h < 0) return null;
  const mid = (from: number, d: number): number => (d > 2 ? from + Math.ceil(d / 2) : from);
  return { x: mid(a.x1, w), y: mid(a.y1, h) };
}

/** CLEAR_TARGET_AREA(0x6a, `0x419200`): B+8 = 0 → 「승리조건」 뒤에도 더 보이지 않는다. */
export function clearTargetArea(s: BattleSession): void {
  targetAreas.delete(s);
}

/**
 * UNITS_AFTER_BATTLE(0x51, `0x41867a`): 맵 위(상태 2) 115칸 전부 — 행동·이동 끝 비트 해제(+0xd &= ~6), 상태이상 0x1e(부동·금책·
 * 혼란·독) 해제, HP = 최대. MP·능력 단계·퇴장 유닛은 그대로. 승리 트리거 직후·전후 대화 앞에서 쓴다. 바뀐 유닛 수를 돌려준다.
 * HP 상한은 원작 HP 기준값(0x4075bb, 장비 보정 포함 여부 미확인)이다 — 여기서는 maxHp[추정].
 */
export function refreshUnitsAfterBattle(s: BattleSession): number {
  let n = 0;
  for (const u of s.units) {
    if (u.status !== UnitStatus.OnMap) continue;
    u.actionDone = false;
    u.moveDone = false;
    u.ailments &= ~0x1e & 0xff;
    u.hp = u.maxHp;
    n++;
  }
  return n;
}

/**
 * 병과 바꾸기(0x52, 디스패처 표 `0x4134ff`[0x52] → `0x413379` → `0x41712c`): (장수 tag2, 병과 tag3). 마을에서도 돈다.
 * - 전투 중이면 0x400~0x402 를 `0x45800b` 로 푼다. 장수 번호 ≥ 0x200 이면 아무 일도 없다.
 * - 장수 +0x2b = 병과(`0x40e440`) → 장비 3칸(`0x40e480`)을 새 병과로 검사(Person_CanEquip `0x407cf7`)해 못 쓰면 벗긴다
 *   (`0x4081b4` → `0x408168`: 그 칸 3바이트를 0xFF 로 채울 뿐 창고 `0x40dd7e` 를 부르지 않는다 — 벗긴 장비는 사라진다).
 * - 전투 중이면 유닛 그림을 새로 읽고(`0x441f8d`) 그 칸을 다시 그린다(`0x441e2a`). 현재 HP·MP 는 건드리지 않는다.
 * 능력치 성장은 장수 구조체에 쌓인 값이라 그대로고, 이후 레벨만 새 병과 성장이다. EEX 데이터에는 이 op 이 한 번도 나오지 않는다.
 * 병과를 쓴(`0x40e440`) 뒤 장비를 검사하는 곳은 이 핸들러뿐이고, 인수(`0x41fcd4`)·이야기 단계 병과(`0x444a93`~)는 장비를 벗기지 않는다.
 */
export function changePersonClass(state: GameState, ref: number, classId: number): boolean {
  const s = state.battle;
  const person = s ? resolveUnitRef(s, ref) : ref;
  if (person === null || person >= 0x200 || !state.classes[classId]) return false;
  const usable = (id: number | null): boolean => {
    const item = id === null || id < 0 ? undefined : state.items[id];
    return item === undefined || canPersonClassEquip(state.classes, classId, item);
  };
  const master = state.persons[person];
  const isParty = person === 0 || state.partyMembers.has(person);
  if (isParty && master && state.classes[master.classId]) {
    const cur = state.personProgress.get(person) ?? { level: state.personLevel(person), exp: 0 };
    state.personProgress.set(person, { ...cur, classId, growth: partyGrowth(master, state.classes, cur.level, cur.growth) });
  }
  if (isParty) {
    const next: PersonEquip = { ...state.currentEquip(person) };
    if (!usable(next.weaponId)) Object.assign(next, { weaponId: -1, weaponLevel: 0, weaponExp: 0 });
    if (!usable(next.armorId)) Object.assign(next, { armorId: -1, armorLevel: 0, armorExp: 0 });
    if (!usable(next.accessoryId)) next.accessoryId = -1;
    state.personEquip.set(person, next);
  }
  for (const u of s?.units ?? []) {
    if (u.personId !== person || u.status === UnitStatus.Empty) continue;
    if (state.classes[u.classId]) rebaseGrowth(u, state.classes);
    u.classId = classId;
    if (!usable(u.equip.weaponId)) Object.assign(u.equip, { weaponId: null, weaponLevel: 1, weaponExp: 0 });
    if (!usable(u.equip.armorId)) Object.assign(u.equip, { armorId: null, armorLevel: 1, armorExp: 0 });
    if (!usable(u.equip.accessoryId)) u.equip.accessoryId = null;
    const { hp, mp } = u;
    s!.refreshMaxHpMp(u);
    u.hp = hp;
    u.mp = mp;
  }
  return true;
}

/**
 * 퇴각 유닛 재등장(0x55, NAME 표의 BATTLE_UNIT_55, `0x417d2c` → `0x45b181`): (모드 tag64, 장수, 슬롯, x, y, 방향 tag43).
 * 모드 0(0xFFFF 포함) = 장수로, 1 = 출진 슬롯(< 15)으로 찾는다. 대상이 퇴각(상태 3)일 때만: 새로 생성하듯(`0x4448a1`)
 * HP·MP 최대, 능력 단계 3, 상태이상 0, 행동 비트 0, (x, y)(차 있으면 가장 가까운 빈칸)·방향을 놓고 맵 위로 올린다.
 * 대상이 없으면 null.
 */
export function reenterRetreatedUnit(s: BattleSession, mode: number, person: number, slot: number, x: number, y: number, scriptDir: number): BattleUnit | null {
  const m = mode === NONE ? 0 : mode;
  let u: BattleUnit | undefined;
  if (m === 0) {
    if (person >= 0x200) return null;
    u = s.units.find((v) => v.personId === person && v.status === UnitStatus.Retreated);
  } else if (m === 1) {
    if (slot >= 15) return null;
    u = s.units[slot];
  } else {
    return null;
  }
  if (!u || u.status !== UnitStatus.Retreated) return null;
  u.dir = scriptDirToRuntime(scriptDir === NONE ? 2 : scriptDir);
  u.hp = u.maxHp;
  u.mp = u.maxMp;
  for (let k = 0; k < u.buffs.length; k++) u.buffs[k] = 3;
  u.ailments = 0;
  u.actionDone = false;
  u.moveDone = false;
  u.x = x & 0xff;
  u.y = y & 0xff;
  const cell = s.nearestFreeCell(u.x, u.y, u.slot);
  u.x = cell.x;
  u.y = cell.y;
  u.status = UnitStatus.OnMap;
  return u;
}

/**
 * MAP_OBJECT2(0x58, `0x418af1`): (종류 tag66, 동작 tag67 0 놓기/그 밖 치우기, 지형 tag68, x, y, 화면맞춤 s4, 조용히 s5).
 * 놓기 = `0x458120`(x, y, 지형, 종류, s4, s5): 종류 0 → 지형 26, 1·2 → 27, **그 밖(성문 4~)은 인자 지형**을 적는다.
 * 치우기 = `0x4587a1`(x, y, 종류, s4): 같은 칸·종류만 지우고 지형을 되돌린다. 0x21 MAP_OBJECT 는 이 op 의 종류 0 판.
 */
export function mapObject2(s: BattleSession, kind: number, action: number, terrain: number, x: number, y: number): boolean {
  if (action === 0) {
    s.placeMapObject(x, y, kind);
    // session.placeMapObject 는 종류 > 2 에서 지형을 두므로 인자 지형을 여기서 적는다(0x4581c4~0x458209).
    const g = s.grid;
    if (kind > 2 && g && x >= 0 && y >= 0 && x < g.w && y < g.h && terrain !== NONE) g.terrain[y * g.w + x] = terrain & 0xff;
    return true;
  }
  return s.removeMapObject(x, y, kind);
}

const TICK = 50;
const TERRAIN_RIVER = 12;
const TERRAIN_WALL = 15;
const TERRAIN_GATE = 17;
const SE_GATE = 18;
/** 성문 소리 뒤 30틱, 마지막 칸 뒤 50틱(`0x4586e4`·`0x45876d`). */
const GATE_SE_WAIT = 30 * TICK;
const GATE_END_WAIT = 50 * TICK;

/** 상하좌우에 성문(17) 칸이 있는가(`0x4582ac`~`0x4583d0`, `0x458af1`~`0x458c48`). */
function gateNeighbor(s: BattleSession, x: number, y: number): boolean {
  return DIR_OFFSETS.some(([dx, dy]) => s.terrainAt(x + dx, y + dy) === TERRAIN_GATE);
}

/** 성문 소리에 맞춘 대기: 환경설정의 효과음(플래그 0x1000)이 꺼져 있으면 기다리지 않는다. */
async function gateWait(r: SceneRenderer, ms: number): Promise<void> {
  if (getSettings().se) await r.wait(ms);
}

async function gateSe(r: SceneRenderer, se: number, ms: number): Promise<void> {
  r.playSe(se, 'keep');
  await gateWait(r, ms);
}

/**
 * 기타 전투 op 하나. 처리했으면 true. 전투 세션이 없으면(`0x40bd02` 거짓) 원작처럼 아무것도 하지 않는다.
 */
export async function execBattleMiscOp(op: number, args: Arg[], state: GameState, r: SceneRenderer): Promise<boolean> {
  const a = (i: number) => val(args[i]);
  const handled = [0x1b, 0x51, 0x52, 0x55, 0x58, 0x5a, 0x5b, 0x5d, 0x6a];
  if (!handled.includes(op)) return false;
  const s = state.battle;
  switch (op) {
    case 0x1b: {
      // UNIT_STORY_EXIT(장수, 켬 tag39)(디스패처 표 0x4134ff[0x1b] → `0x416055`): 전투 중일 때만(`0x40bd02`) 그 장수의
      // 유닛(`0x479ccc`) +0x20 = (켬 ≠ 0)(`0x41b1c0`). +0x20 은 배치 때 1(`0x4447b3`)이고, 공용 퇴장 `0x4438a5` 모드 0 이
      // 이 값이 0 이면 퇴각 대사(`0x443ad0`)를 건너뛴다. S_10 전위 전사(TALK → 0x1b (16, 0) → 0x53)가 이 형태 —
      // 스크립트 대사 뒤에 「주공―! 죄송합니다―!」가 또 나오지 않는다. 전투 밖에서는 아무것도 하지 않는다.
      if (!s) return true;
      const u = s.unitOfPerson(a(0));
      if (u) u.retreatLine = a(1) !== 0;
      return true;
    }
    case 0x5a:
      // BATTLE_START_BANNER(`0x44db19`): 맵 뷰(0x4be9c8)를 어둡게 훑은 뒤 큰 글자 「작전개시」(문자열 `0x498a04`)를 20틱.
      // 모델 변화 없음. 정정(영상 693 s): 예전엔 IMSG 250+k 「OO 전투」를 이 배너 글자로 썼지만, 원작 배너 글자는 늘
      // 「작전개시」이고 「OO 전투」는 전투 진입 타이틀(executor SCENE_SETUP 모드 3 → battleTitleCard)에 나온다.
      await r.battleStartBanner?.(BATTLE_START_TEXT);
      return true;
    case 0x5b: {
      if (!s) return true;
      const area = showTargetArea(s, a(0), a(1), a(2), a(3), a(4));
      await r.battleTargetArea?.(area);
      return true;
    }
    case 0x6a:
      if (!s) return true;
      clearTargetArea(s);
      return true;
    case 0x5d:
      if (!s) return true;
      setTurnLimit(s, a(0), a(1));
      return true;
    case 0x51:
      if (!s) return true;
      refreshUnitsAfterBattle(s);
      return true;
    case 0x52:
      changePersonClass(state, a(0), a(1));
      return true;
    case 0x55: {
      if (!s) return true;
      const u = reenterRetreatedUnit(s, a(0), a(1), a(2), a(3), a(4), a(5));
      // 등장 연출(`0x45b181`): 인형 조건 `0x4593a1`(장수 0xa2~0xa9·병과 0x31/0x32)이면 화면 맞춤 → SE42 → 땅에서 솟음(12장 1틱씩),
      // 아니면 SE15 → 화면 맞춤(vm/unitPresence.ts reappearFx).
      if (u) {
        state.countSortie(u.personId); // 다시 Unit_Init 을 탄다(`0x45b296`·`0x45b3f2`)
        await reappearFx(r, u);
      }
      return true;
    }
    case 0x58: {
      if (!s) return true;
      const kind = a(0), action = a(1) === NONE ? 0 : a(1), terrain = a(2), x = a(3), y = a(4);
      const scroll = a(5) !== NONE && a(5) !== 0;
      const quiet = a(6) !== NONE && a(6) !== 0;
      if (action !== 0) {
        // 치우기 `0x4587a1`(x, y, 종류, s4): 조용히(s5) 인자가 없다. 종류가 다르면 아무것도 하지 않는다.
        if (s.mapObjectAt(x, y)?.kind !== kind) return true;
        if (scroll) await r.battleScrollTo(x, y);
        const gate = kind >= GATE_KIND_MIN && s.terrainAt(x, y) === TERRAIN_GATE;
        const paired = gate && gateNeighbor(s, x, y);
        // 두 칸 성문의 첫 칸(이웃이 아직 성문)에서 삐걱 소리, 마지막 칸을 연 뒤 여운(`0x458c4f`~`0x458cf1`).
        if (paired) await gateSe(r, SE_GATE, GATE_SE_WAIT);
        mapObject2(s, kind, action, terrain, x, y);
        if (gate && !paired) await gateWait(r, GATE_END_WAIT);
        return true;
      }
      if (scroll && !quiet) await r.battleScrollTo(x, y);
      if (kind < GATE_KIND_MIN) {
        if (!quiet && (kind === 0 || kind === 2)) r.playSe(19, 'keep');
        mapObject2(s, kind, action, terrain, x, y);
        if (!quiet) await r.wait(TICK);
        return true;
      }
      // 성문·얼음벽(`0x4584e1`~`0x45877e`): 소리는 지형에 따라 강 16 · 성벽 15 · 성문 18(두 칸 성문은 첫 칸에서만), 그다음 그린다.
      const paired = terrain === TERRAIN_GATE && gateNeighbor(s, x, y);
      if (!quiet) {
        if (terrain === TERRAIN_RIVER) r.playSe(16, 'keep');
        else if (terrain === TERRAIN_WALL) r.playSe(15, 'keep');
        else if (terrain === TERRAIN_GATE && !paired) await gateSe(r, SE_GATE, GATE_SE_WAIT);
      }
      mapObject2(s, kind, action, terrain, x, y);
      if (!quiet && paired) await gateWait(r, GATE_END_WAIT);
      return true;
    }
  }
  return false;
}
