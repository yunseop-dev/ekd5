// 戦前処理 배치 통합: 실제 S_00.EEX 섹션 0(SORTIE_LIST/BATTLE_INIT/BATTLE_SETUP/ALLY_UNITS20/ENEMY_UNITS80/
// SORTIE_POS/UNIT_EQUIP/SCENE_SETUP 모드 3)을 실행한 직후의 BattleSession 이 map 노트 2.5 "실제 인자 예(S_00)"와
// 맞는지 확인한다. 戦前処理 뒤쪽 연출(官軍アニメ)이 관군 235·334 를 퇴장시키는 것까지 포함한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { BattleSession } from '../../src/battle/session.js';
import { baseLevel, unitLevel } from '../../src/battle/stats.js';
import { type BattleUnit, Faction, UnitStatus } from '../../src/battle/types.js';
import { isDefeat, isVictory } from '../../src/battle/victory.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { parseMaster } from '../../src/data/master.js';
import { runFile } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

function stateWithMaster(): GameState {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  return state;
}

/** S_00 을 돌려 전투 루프 시작 직전(戦前処理 직후)의 세션 사본과 세션 자체를 얻는다. 전투는 기본(즉시 승리)으로 끝낸다. */
async function deployS00(): Promise<{ state: GameState; snap: BattleUnit[]; session: BattleSession }> {
  const state = stateWithMaster();
  let snap: BattleUnit[] | null = null;
  let session: BattleSession | null = null;
  await runFile(readFile('S_00.EEX'), {
    state,
    renderer: new FakeRenderer(),
    debug: {
      onBattle(s) {
        if (s && !snap) {
          session = s;
          snap = s.units.map((u) => ({ ...u, buffs: [...u.buffs] as BattleUnit['buffs'] }));
        }
      },
    },
  }, 'S_00.EEX');
  if (!snap || !session) throw new Error('전투 루프가 시작되지 않았다');
  return { state, snap, session };
}

const byPerson = (units: BattleUnit[], id: number): BattleUnit => {
  const u = units.find((v) => v.personId === id);
  if (!u) throw new Error(`장수 ${id} 유닛 없음`);
  return u;
};

describe.skipIf(!hasDataDir)('S_00 배치(戦前処理 → BattleSession)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('BATTLE_SETUP: 제한 20턴, 레벨 보정 52(−2), 적 총대장 없음, 아군 총대장 조조, 기후 1·날씨 1, 맵 0', async () => {
    const { session } = await deployS00();
    expect(session.setup).toEqual({ turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 1, weatherStage: 1 });
    expect(session.mapIndex).toBe(0);
    expect(session.grid).not.toBeNull();
  });

  it('출진: SORTIE_LIST(최대 1) → 슬롯 0 조조, SORTIE_POS (7,0) 방향1(오른쪽) 숨김', async () => {
    const { snap, state } = await deployS00();
    const cao = snap[0]!;
    expect(cao.personId).toBe(0);
    expect(cao.faction).toBe(Faction.Player);
    expect([cao.x, cao.y]).toEqual([7, 0]);
    expect(cao.dir).toBe(1); // 스크립트 1 = 런타임 1(오른쪽, 항등 — 0x44bca7·0x44bc68)
    expect(cao.status).toBe(UnitStatus.Waiting);
    expect(cao.aiMode).toBe(7);
    expect(cao.level).toBe(state.persons[0]!.level);
    // 슬롯 1~14 는 비어 있다(최대 출진 1).
    expect(snap.slice(1, 15).every((u) => u.status === UnitStatus.Empty)).toBe(true);
  });

  it('ALLY_UNITS20: 유비(14,1)·관우(13,2)·장비(13,1) 숨김 우군, 레벨 = L0+6; 관군 210/211/234 는 맵 위', async () => {
    const { snap, state, session } = await deployS00();
    const L0 = baseLevel([state.persons[0]!.level], 52);
    expect(session.baseLevel).toBe(L0);
    const liubei = byPerson(snap, 32);
    expect(liubei.slot).toBe(15);
    expect(liubei.faction).toBe(Faction.Ally);
    expect([liubei.x, liubei.y]).toEqual([14, 1]);
    expect(liubei.status).toBe(UnitStatus.Waiting);
    expect(liubei.dir).toBe(3); // 스크립트 3 = 런타임 3(왼쪽)
    expect(liubei.level).toBe(unitLevel(L0, 6));
    expect([byPerson(snap, 3).x, byPerson(snap, 3).y]).toEqual([13, 2]);
    expect([byPerson(snap, 33).x, byPerson(snap, 33).y]).toEqual([13, 1]);
    for (const id of [210, 211, 234]) expect(byPerson(snap, id).status).toBe(UnitStatus.OnMap);
    expect([byPerson(snap, 210).x, byPerson(snap, 210).y]).toEqual([10, 17]);
    // 157(튜토리얼 안내역)은 숨김, v=30.
    expect(byPerson(snap, 157).status).toBe(UnitStatus.Waiting);
    expect(byPerson(snap, 157).level).toBe(unitLevel(L0, 30));
  });

  it('戦前処理 연출의 UNIT_WITHDRAW: 관군 235·334 는 퇴각(상태 3)', async () => {
    const { snap } = await deployS00();
    expect(byPerson(snap, 235).status).toBe(UnitStatus.Retreated);
    expect(byPerson(snap, 334).status).toBe(UnitStatus.Retreated);
  });

  it('ENEMY_UNITS80: 장보(9,11)·장량(10,11) 슬롯 35·36 적군, 맵 위, 레벨 = L0+4, HP > 0', async () => {
    const { snap, state } = await deployS00();
    const L0 = baseLevel([state.persons[0]!.level], 52);
    const zhangbao = byPerson(snap, 146);
    const zhangliang = byPerson(snap, 147);
    expect(zhangbao.slot).toBe(35);
    expect(zhangliang.slot).toBe(36);
    expect(zhangbao.faction).toBe(Faction.Enemy);
    expect([zhangbao.x, zhangbao.y]).toEqual([9, 11]);
    expect([zhangliang.x, zhangliang.y]).toEqual([10, 11]);
    // 추정: 0x47 의 숨김 태그 0xFFFF(생략)는 보임으로 본다.
    expect(zhangbao.status).toBe(UnitStatus.OnMap);
    expect(zhangbao.level).toBe(unitLevel(L0, 4));
    expect(zhangbao.hp).toBeGreaterThan(0);
    expect(zhangbao.hp).toBe(zhangbao.maxHp);
    // 황건적 474(6,16) 등 나머지 12명도 적군·맵 위.
    const enemies = snap.filter((u) => u.slot >= 35 && u.status !== UnitStatus.Empty);
    expect(enemies.length).toBe(14);
    expect(enemies.every((u) => u.faction === Faction.Enemy && u.status === UnitStatus.OnMap)).toBe(true);
  });

  it('배치 직후에는 승리도 패배도 아니다(맵 위 적 14명, 조조는 숨김 대기 = 생존)', async () => {
    const { session, snap } = await deployS00();
    // 세션은 이후 기본 진행(즉시 승리)으로 끝났으니 배치 직후 사본으로 다시 판정한다.
    expect(isVictory(snap, session.setup.enemyLeader)).toBe(false);
    expect(isDefeat(snap, session.setup.allyLeader)).toBe(false);
  });
});
