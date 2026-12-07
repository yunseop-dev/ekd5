// 원작 영상 대조(compare/discrepancies.md D34·D35) 회귀 테스트: R_00 을 실제 스크립트로 돌려 조조가 합류한 뒤의
// 능력치가 원작 R_01 출진 창(P42_orig_t2431)·장비 창(P41_orig_t2409) 값과 같은지 본다.
// 원작(조조 군웅 Lv3, 의천검·가죽갑옷): 무력 82 지력 92 통솔력 98 민첩성 80 운 84 /
//   HP 117 MP 33 공격력 66 정신력 55 방어력 68 순발력 49 사기 51 이동력 6.
// 예전 재구현: 자질 41·46·49·40·42(절반), HP 112 MP 32, 63/52/65/46/48(모두 3 낮음).
// 근거: JOIN_PARTY `0x40c70f` 가 레벨 0 에서 LevelUp(3)(`0x407758`) → 성장 3 × g(군웅 3/3/3/3/3, HP 5, MP 1)
// (NPC 식 Person_CalcGrowth `0x408dbd` 는 (L−1) × g), 자질 표시는 `0x40743a(k, 1)` 이 값 << 1.
// 같은 영상의 NPC(유비 군웅 Lv7 HP 130, 장보 도사 Lv5 HP 92 MP 48)는 NPC 식 그대로라 함께 확인한다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import { BattleSession } from '../../src/battle/session.js';
import { statsAtLevel } from '../../src/battle/stats.js';
import { emptyDeployRecord, Faction, type EquipState } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { parseMaster } from '../../src/data/master.js';
import { personSheet } from '../../src/town/personSheet.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

/**
 * S_00 은 읽지 못하게 막아(게임 루프가 승패만 묻고 넘어간다 — 전투 없음, 레벨 그대로) R_01 에서 멈춘다.
 * R_00 이 끝난 상태(조조 합류·의천검 장착) = 원작 영상 R_01 출진 창 상태(S_00 경험치 36 은 레벨업 전).
 */
class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    const n = name.toUpperCase();
    if (n === 'S_00.EEX' || n === 'R_01.EEX') throw new Error(`테스트: ${n} 막음`);
    return this.inner.read(name);
  }
}

async function afterR00(): Promise<GameState> {
  const state = new GameState();
  // 브라우저(pixiRenderer.preload)처럼 DATA.E5 를 먼저 읽어 둔다 — R_00 의 JOIN_PARTY 가 병과 표로 합류 성장을 남긴다.
  const master = parseMaster(await new NodeGameFiles(DATA_DIR).read('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadShops(master.shops);
  state.loadTactics(master.tactics);
  state.loadBattleData(master.classes, master.moveTable, null);
  state.scenarioN = 0;
  await runGameLoop(new StopAtR01(), new FakeRenderer({ choiceAnswers: [0] }), state);
  return state;
}

describe.skipIf(!hasDataDir)('원작 영상 D34·D35: 조조 Lv3 능력치(R_00 합류 → R_01 출진 창)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('출진·장비 창 값(personSheet)이 원작 영상과 같다', async () => {
    const state = await afterR00();
    expect(state.scenarioN).toBe(2); // R_00 → (S_00 건너뜀) → R_01 차례
    const sheet = personSheet(state, 0);
    expect(sheet.className).toBe('군웅');
    expect(sheet.level).toBe(3);
    expect(state.items[sheet.weapon!.itemId]!.name).toBe('의천검');
    expect(state.items[sheet.armor!.itemId]!.name).toBe('가죽갑옷');
    expect([sheet.might, sheet.intellect, sheet.command, sheet.agility, sheet.luck]).toEqual([82, 92, 98, 80, 84]);
    expect([sheet.maxHp, sheet.maxMp]).toEqual([117, 33]);
    expect([sheet.atk, sheet.spi, sheet.def, sheet.agi, sheet.mor, sheet.move]).toEqual([66, 55, 68, 49, 51, 6]);
  }, 20000);

  it('전투 유닛(출진 슬롯) 능력치도 같은 값이다(마을 창 = 전투 정보 창)', async () => {
    const state = await afterR00();
    const records = Array.from({ length: 115 }, () => emptyDeployRecord());
    records[0] = { ...emptyDeployRecord(), personId: 0, x: 1, y: 1, faction: Faction.Player };
    const eq = state.currentEquip(0);
    const playerEquip = new Map<number, EquipState>([
      [
        0,
        {
          weaponId: eq.weaponId >= 0 ? eq.weaponId : null,
          weaponLevel: Math.max(1, eq.weaponLevel),
          weaponExp: 0,
          armorId: eq.armorId >= 0 ? eq.armorId : null,
          armorLevel: Math.max(1, eq.armorLevel),
          armorExp: 0,
          accessoryId: eq.accessoryId >= 0 ? eq.accessoryId : null,
        },
      ],
    ]);
    const s = BattleSession.create({
      records,
      setup: { turnLimit: 20, levelOffsetTag: 52, enemyLeader: null, allyLeader: 0, climate: 0, weatherStage: 1 },
      mapIndex: 0,
      grid: { w: 5, h: 5, terrain: new Uint8Array(25) },
      persons: state.persons,
      classes: state.classes,
      moveTable: state.moveTable,
      items: state.items,
      progress: state.personProgress,
      playerEquip,
    });
    const cao = s.unitOfPerson(0)!;
    expect(cao.level).toBe(3);
    expect([cao.maxHp, cao.maxMp]).toEqual([117, 33]);
    const st = computeCombatStats(cao, s.getClasses(), s.getItems());
    expect([st.atk, st.spi, st.def, st.agi, st.mor, st.movePower]).toEqual([66, 55, 68, 49, 51, 6]);
    // 전투가 끝나면 누적 성장이 그대로 영속화된다(3 × g).
    expect(new Map(s.progressSnapshot()).get(0)!.growth).toEqual([9, 9, 9, 9, 9, 15, 3]);
  }, 20000);

  it('영상의 NPC(동료 아님)는 NPC 식 (L−1) × g: 유비 군웅 Lv7 HP 130, 장보 도사 Lv5 HP 92 MP 48', async () => {
    const state = await afterR00();
    const id = (name: string) => state.persons.findIndex((p) => p.name === name);
    const liu = state.persons[id('유비')]!;
    const zb = state.persons[id('장보')]!;
    expect(statsAtLevel(liu, state.classes, liu.classId, 7).maxHp).toBe(130);
    const z = statsAtLevel(zb, state.classes, zb.classId, 5);
    expect([z.maxHp, z.maxMp]).toEqual([92, 48]);
  }, 20000);
});
