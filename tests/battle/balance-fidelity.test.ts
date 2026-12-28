// 균형 조사(balance 브랜치)에서 찾은 엔진 충실도 버그 회귀 테스트. 근거는 각 it 주석의 EXE 주소·노트 절.
// - JOIN_PARTY(0x3b → 0x40c70f): 합류 레벨 = 동료 기준 레벨(0x40c5d2) + 상대 레벨, 병과 단계 올림, 자동 장비(한 단계 낮춤), 이탈.
// - UNIT_EQUIP(0x48)/PERSON_EQUIP(0x3e): 스크립트 장비 ID = 카테고리 안 순번 + 2(0x4081dc), 레벨 0/생략 = 장수 레벨로 자동.
// - LEVEL_UP(0x39 → 0x407758): 실제로 레벨을 올린다.
// - 책략 경험치는 대상별 최댓값 하나(formula-notes 0.6, 0x423593).
// - 출진 장비(personEquip)가 전투에 들어가고, 전투 뒤 무기·방어구 레벨/경험치가 남는다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveTacticCast, usableTacticIds } from '../../src/battle/battleActions.js';
import { weatherKindOf } from '../../src/battle/tactics.js';
import { planAiAction } from '../../src/battle/ai.js';
import { scriptEquipLevel, scriptEquipToItemId } from '../../src/battle/items.js';
import { Ailment, emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { parseMaster } from '../../src/data/master.js';
import { execBattleOp, finalizeBattle, persistBattleEquip } from '../../src/vm/battleOps.js';
import { execStmts, runFile } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { runTurnStart } from '../../src/battle/turnStart.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

function freshState(): GameState {
  const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
  const master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const state = new GameState();
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, null);
  state.loadTactics(master.tactics);
  return state;
}

/** 태그 붙은 EEX 인자 모양([tag, value]). */
const t = (tag: number, v: number): [number, number] => [tag, v];

describe('스크립트 장비 ID 해석(0x4081dc) — 순수 함수', () => {
  it('카테고리 시작(무기 0·방어구 38·보조구 53) + 순번, 슬롯 값은 순번 + 2', () => {
    expect(scriptEquipToItemId(0, 25)).toBe(23); // R_00 조조 → 의천검
    expect(scriptEquipToItemId(0, 29)).toBe(27); // 여포 → 방천화극
    expect(scriptEquipToItemId(2, 11)).toBe(62); // 여포·관우 보조구 → 적토마
    expect(scriptEquipToItemId(1, 2)).toBe(38); // 방어구 첫 번째 = 가죽갑옷
    expect(scriptEquipToItemId(0, 0)).toBeNull(); // 0 = 그대로/자동
    expect(scriptEquipToItemId(0, 1)).toBeNull(); // 1 = 해제
    expect(scriptEquipToItemId(0, 0xffff)).toBeNull(); // 생략
  });
});

describe.skipIf(!hasDataDir)('엔진 충실도(실제 DATA.E5)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('스크립트 장비 레벨 0/생략 = 장수 레벨로 자동: 고유 min(Lv/4+1,9), 일반 Lv≥36?3:(Lv%12>>2)+1 (0x4082a5~0x408312)', () => {
    const state = freshState();
    const halberd = state.items[27]!; // 방천화극(고유)
    const dagger = state.items[0]!; // 단검(일반)
    expect(scriptEquipLevel(halberd, 30, 0)).toBe(8);
    expect(scriptEquipLevel(halberd, 50, 0xffff)).toBe(9);
    expect(scriptEquipLevel(dagger, 30, 0)).toBe(2); // 30%12=6 → 6>>2=1 → 2
    expect(scriptEquipLevel(dagger, 40, 0)).toBe(3);
    expect(scriptEquipLevel(dagger, 5, 7)).toBe(3); // 지정값은 최대 레벨(일반 3)로 자른다
  });

  it('UNIT_EQUIP(0x48): S_02 여포(119) (무기 29, 보조구 11) → 방천화극(27)·적토마(62), 레벨 생략 → 자동(예전: 이광궁 Lv65535·철곤봉)', () => {
    const state = freshState();
    execBattleOp(0x44, [], state);
    execBattleOp(0x45, [t(38, 0), t(38, 0), t(4, 20), t(62, 52), t(50, 0), t(2, 119), t(50, 0), t(2, 0), t(71, 0), t(34, 1)], state);
    const rec = state.battleDeploy!.records[35]!;
    Object.assign(rec, { ...emptyDeployRecord(), personId: 119, faction: Faction.Enemy, x: 5, y: 5 });
    execBattleOp(0x48, [t(2, 119), t(59, 29), t(73, 0xffff), t(60, 0xffff), t(73, 0xffff), t(61, 11)], state);
    expect(rec.equip).toEqual([27, 0xffff, 62]);
    expect(rec.equipLevel).toEqual([0, 0]);
    const session = finalizeBattle(state, 2)!;
    const lu = session.unitOfPerson(119)!;
    expect(lu.equip.weaponId).toBe(27);
    expect(lu.equip.accessoryId).toBe(62);
    expect(lu.equip.weaponLevel).toBe(Math.min(Math.floor(lu.level / 4) + 1, 9));
  });

  it('JOIN_PARTY(0x3b): 첫 합류(R_00 조조, rel 2)는 동료가 없어 기준 1 → Lv3, 다음 합류는 동료 평균(위 15명) + rel', () => {
    const state = freshState();
    state.joinParty(0, 0, 2);
    expect(state.personLevel(0)).toBe(3);
    expect(state.partyMembers.has(0)).toBe(true);
    // 조조가 Lv20 이 된 뒤 하후돈(병과 9 기병계 1단계) 합류: 기준 20 → Lv20, 병과 +1단계(10).
    state.personProgress.set(0, { level: 20, exp: 0, classId: 0 });
    state.joinParty(1, 0, 0);
    expect(state.personLevel(1)).toBe(20);
    expect(state.personProgress.get(1)!.classId).toBe(10);
    // 자동 장비(한 단계 낮춤): Lv20 → 등급 1(장창), 아이템 레벨 (20%12>>2)+1=3 → 낮춰서 2.
    const eq = state.currentEquip(1);
    expect(eq.weaponId).toBe(4);
    expect(eq.weaponLevel).toBe(2);
    // 기준은 동료 레벨 평균(조조 20, 하후돈 20) → rel 55(−5) 면 15.
    state.joinParty(2, 0, 55);
    expect(state.personLevel(2)).toBe(15);
    // 이미 동료면 아무것도 안 한다(R_09 전위 두 번 합류).
    state.personProgress.set(2, { level: 33, exp: 10, classId: 11 });
    state.joinParty(2, 0, 0);
    expect(state.personLevel(2)).toBe(33);
  });

  it('JOIN_PARTY 모드 0xFF = 이탈(R_11 전위): 동료에서 빠지고 장비는 창고로(0x40c74e)', () => {
    const state = freshState();
    state.joinParty(0, 0, 2);
    state.joinParty(16, 0, 0);
    const eq = state.currentEquip(16);
    state.joinParty(16, 255, 0);
    expect(state.partyMembers.has(16)).toBe(false);
    expect(state.itemBag.get(eq.weaponId)).toBe(1);
    expect(state.currentEquip(16).weaponId).toBe(-1);
  });

  it('PERSON_EQUIP(0x3e): R_00 (조조, 무기 25, 레벨 0) → 의천검(23), 레벨은 장수 레벨로 자동', () => {
    const state = freshState();
    state.joinParty(0, 0, 2);
    state.applyPersonEquip(0, 25, 0, 0, 0, 0);
    const eq = state.currentEquip(0);
    expect(eq.weaponId).toBe(23);
    expect(eq.weaponLevel).toBe(1); // 고유: min(3/4+1, 9) = 1
    expect(eq.armorId).toBe(state.persons[0]!.armorId); // 0 = 그대로(마스터 가죽갑옷)
  });

  it('출진 장비가 전투 유닛에 들어가고, 전투 뒤 무기 레벨/경험치가 personEquip 에 남는다', () => {
    const state = freshState();
    state.joinParty(0, 0, 2);
    state.applyPersonEquip(0, 25, 0, 0, 0, 0);
    state.sortieList = [0];
    state.sortieListBuilt = true;
    execBattleOp(0x44, [], state);
    const session = finalizeBattle(state, 0)!;
    const cheng = session.unitOfPerson(0)!;
    expect(cheng.equip.weaponId).toBe(23);
    expect(cheng.level).toBe(3);
    cheng.equip.weaponLevel = 2;
    cheng.equip.weaponExp = 40;
    persistBattleEquip(state, session);
    expect(state.currentEquip(0)).toMatchObject({ weaponId: 23, weaponLevel: 2, weaponExp: 40 });
  });

  it('LEVEL_UP(0x39): 전투 중이면 같은 장수 ID 유닛 전부의 레벨이 오르고 최대 HP 가 다시 계산된다(S_04 황건적 +1)', async () => {
    const state = freshState();
    execBattleOp(0x44, [], state);
    const recs = state.battleDeploy!.records;
    Object.assign(recs[35]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 3, y: 3, relLevel: 0 });
    Object.assign(recs[36]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 4, y: 3, relLevel: 0 });
    const session = finalizeBattle(state, 0)!;
    const before = session.units.filter((u) => u.personId === 474).map((u) => [u.level, u.maxHp]);
    // 실제 executor 분기를 탄다: LEVEL_UP(장수 474, +1) — S_04 그대로의 인자 모양.
    await execStmts([{ kind: 'stmt', instr: [0, 0x39, [t(2, 474), t(4, 1)]] }], { state, renderer: new FakeRenderer() });
    const after = session.units.filter((u) => u.personId === 474).map((u) => [u.level, u.maxHp]);
    expect(after.map((x) => x[0])).toEqual(before.map((x) => x[0]! + 1));
    expect(after[0]![1]).toBeGreaterThan(before[0]![1]!);
    expect(session.units.find((u) => u.personId === 474)!.hp).toBe(after[0]![1]); // 가득이었으면 새 최대치로
  });

  it('책략 경험치는 대상이 여럿이어도 최댓값 하나만(0x423593) — 예전에는 대상 수만큼 겹쳐 받았다', () => {
    const state = freshState();
    state.sortieList = [0];
    state.sortieListBuilt = true;
    execBattleOp(0x44, [], state);
    const recs = state.battleDeploy!.records;
    Object.assign(recs[0]!, { x: 5, y: 5 });
    // 지원 책략(진영 1)은 같은 편에만 효과가 나므로(0x437ea6 모드 1) 대상 둘을 우군 슬롯(15·16)에 둔다.
    // 예전에는 적 두 명에게 쏘았는데, 이제 적에게는 효과가 없다(formula-notes 10절).
    Object.assign(recs[15]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Ally, x: 6, y: 5, relLevel: 0 });
    Object.assign(recs[16]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Ally, x: 7, y: 5, relLevel: 0 });
    const session = finalizeBattle(state, 0)!;
    const cheng = session.unitOfPerson(0)!;
    cheng.mp = 99;
    // 39 소보급(지원, 진영1) 을 우군 두 명에게 — "같은 대상 둘"로 효과를 두 번 계산시키는 지원 책략으로 본다.
    const res = resolveTacticCast(session, cheng.slot, 39, [
      { x: 6, y: 5 },
      { x: 7, y: 5 },
    ], session.rng);
    const single = res.casterExpGained;
    expect(single).toBeGreaterThan(0);
    expect(single).toBeLessThanOrEqual(100);
    // 두 대상 각각의 값(같은 레벨이므로 같은 값)의 합이 아니라 하나만.
    expect(cheng.exp).toBe(single);
  });

  it('턴 시작 처리(formula 0.7): 성(지형 18) 25% 회복, 독 max(maxHP/10,1) 피해(죽지 않음), 증감 단계 ≥5 는 −1', () => {
    const state = freshState();
    const terrain = new Uint8Array(100).fill(0);
    terrain[5 * 10 + 5] = 18; // (5,5) 성
    state.battleGrids = [{ w: 10, h: 10, terrain }];
    state.sortieList = [0];
    state.sortieListBuilt = true;
    execBattleOp(0x44, [], state);
    Object.assign(state.battleDeploy!.records[0]!, { x: 5, y: 5 });
    Object.assign(state.battleDeploy!.records[35]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 1, y: 1, relLevel: 0 });
    const session = finalizeBattle(state, 0)!;
    const cheng = session.unitOfPerson(0)!;
    const foe = session.unitOfPerson(474)!;
    cheng.hp = 10;
    cheng.buffs[0] = 6;
    const events = runTurnStart(session, 'ally');
    expect(cheng.hp).toBe(10 + Math.floor((25 * cheng.maxHp) / 100));
    expect(cheng.buffs[0]).toBe(5);
    // 회복량이 있으면 결과 창(`0x452964`)을 띄울 유닛으로 돌려준다(`0x43f103`~`0x43f15f`).
    expect(events).toEqual([
      { kind: 'regen', slot: cheng.slot, before: { hp: 10, mp: cheng.mp }, hp: Math.floor((25 * cheng.maxHp) / 100), mp: 0, exp: 0, weaponExp: 0, armorExp: 0, growth: null, weaponLevelUp: null, armorLevelUp: null, weaponItemExp: null, armorItemExp: null },
    ]);
    // HP 가 가득이면 회복량이 0 으로 잘려 표시도 없다.
    cheng.hp = cheng.maxHp;
    expect(runTurnStart(session, 'ally')).toEqual([]);
    expect(cheng.buffs[0]).toBe(4); // 두 번 돌렸으므로 6 → 5 → 4
    // 적 쪽은 적군 페이즈 시작에만 처리된다.
    foe.ailments = Ailment.Poison;
    foe.hp = 3;
    runTurnStart(session, 'ally');
    expect(foe.hp).toBe(3);
    // 운 자질이 낮은 황건적은 독이 남을 수 있다 — HP 3 ≤ 피해면 피해가 HP−1 이라 1 이 남고, 1 아래로는 안 내려간다(`0x44ffb8`).
    const luckBackup = foe.aptitudes[4];
    foe.aptitudes[4] = 0; // 해제 확률 0
    runTurnStart(session, 'enemy');
    expect(foe.hp).toBe(1);
    foe.hp = 1;
    runTurnStart(session, 'enemy');
    expect(foe.hp).toBe(1);
    foe.aptitudes[4] = luckBackup!;
  });

  it('턴 시작 매턴 경험치(0x15)로 레벨이 오르면 표시거리에 오른 레벨 수가 남는다(`0x43f19b` 표시 1)', () => {
    const state = freshState();
    state.battleGrids = [{ w: 10, h: 10, terrain: new Uint8Array(100) }];
    state.sortieList = [0];
    state.sortieListBuilt = true;
    execBattleOp(0x44, [], state);
    Object.assign(state.battleDeploy!.records[0]!, { x: 5, y: 5 });
    const session = finalizeBattle(state, 0)!;
    const cheng = session.unitOfPerson(0)!;
    const acc = session.getItems().findIndex((it) => it?.type === 0x15);
    expect(acc).toBeGreaterThan(0);
    cheng.equip.accessoryId = acc;
    cheng.hp = cheng.maxHp;
    cheng.mp = cheng.maxMp;
    cheng.exp = 99;
    const lv = cheng.level;
    const [ev] = runTurnStart(session, 'ally');
    expect(ev).toBeDefined();
    expect(ev!.slot).toBe(cheng.slot);
    if (ev?.kind !== 'regen') throw new Error('매턴 경험치 표시거리가 없다');
    expect(ev.exp).toBeGreaterThan(0);
    expect(ev.growth!.before).toMatchObject({ level: lv, exp: 99 });
    expect(ev.growth!.after.level).toBe(lv + 1);
    expect(cheng.level).toBe(lv + 1);
  });

  it('책략 습득은 병과 습득 레벨 ≤ 현재 레벨(0.6/0.11), 날씨 종류는 climate[기후][단계](0.9), 불·물·바람·땅은 대상 지형 검사(0x422aba)', () => {
    const state = freshState();
    const terrain = new Uint8Array(100).fill(12); // 전부 강(12): 불 불가
    terrain[5 * 10 + 6] = 0; // (6,5)만 평지
    state.battleGrids = [{ w: 10, h: 10, terrain }];
    state.sortieList = [0];
    state.sortieListBuilt = true;
    execBattleOp(0x44, [], state);
    execBattleOp(0x45, [t(38, 0), t(38, 0), t(4, 20), t(62, 52), t(50, 0), t(2, 0xffff), t(50, 0), t(2, 0), t(71, 0), t(34, 1)], state);
    Object.assign(state.battleDeploy!.records[0]!, { x: 5, y: 5 });
    Object.assign(state.battleDeploy!.records[35]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 6, y: 5, relLevel: 0 });
    Object.assign(state.battleDeploy!.records[36]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 5, y: 6, relLevel: 0 });
    const session = finalizeBattle(state, 0)!;
    const cheng = session.unitOfPerson(0)!; // 군주(병과 0): 선풍(10) Lv1, 소보급(39) Lv6, 패기(63) Lv10
    cheng.mp = 99;
    expect(usableTacticIds(session, cheng.slot)).toContain(10);
    expect(usableTacticIds(session, cheng.slot)).not.toContain(39); // Lv1 < 6
    cheng.level = 6;
    expect(usableTacticIds(session, cheng.slot)).toContain(39);
    // 기후 0, 단계 1 → 종류 0(맑음): 불 책략이 막히지 않는다(예전: 단계 1 을 종류로 읽어도 맑음이었지만 단계 4 면 막혔다).
    session.setup.weatherStage = 4; // 기후 0 표 [0,0,0,1,2,3] → 종류 2(악천후)
    expect(weatherKindOf(0, 4)).toBe(2);
    session.setup.weatherStage = 1;
    // 선풍(바람, 종류 3)은 강(12)에 효과 없음, 평지(0)엔 있음.
    const r = resolveTacticCast(session, cheng.slot, 10, [{ x: 5, y: 6 }], session.rng);
    expect(r.targets).toEqual([]); // 지형이 안 맞는 유닛은 대상 목록에서 빠진다(`0x4279e1`)
  });

  it('제한 턴 초과로 진 뒤 남은 GAME_OVER 표시가 다음 파일(게임 오버 뒤 불러온 파일)을 곧바로 게임 오버로 만들지 않는다', async () => {
    const state = freshState();
    state.battleOverPending = true; // 제한 턴 초과 경로: 패배 본문 GAME_OVER 가 표시를 세운 채 BattleDefeatSignal 로 빠져나간 상태
    const bytes = new Uint8Array(readFileSync(join(DATA_DIR, 'R_00.EEX')));
    await expect(runFile(bytes, { state, renderer: new FakeRenderer() }, 'R_00.EEX')).resolves.toBeUndefined();
  });

  it('AI 책략(0x43c619 칸 점수 = max(공격, 책략)): 공격 점수 75 미만이면 0 인 책사 계열 적이 책략을 고른다(예전: 아무것도 안 함)', () => {
    const state = freshState();
    state.battleGrids = [{ w: 10, h: 10, terrain: new Uint8Array(100).fill(0) }];
    state.sortieList = [0];
    state.sortieListBuilt = true;
    execBattleOp(0x44, [], state);
    Object.assign(state.battleDeploy!.records[0]!, { x: 2, y: 5 });
    // 순욱(20, 병과 24 책사: 초열 Lv1)을 적 자리에, 모드 2(제자리) — 거리 2 라 근접 공격은 못 하고 초열(사정 13)만 닿는다.
    Object.assign(state.battleDeploy!.records[35]!, { ...emptyDeployRecord(), personId: 20, faction: Faction.Enemy, x: 4, y: 5, relLevel: 0, aiMode: 2 });
    const session = finalizeBattle(state, 0)!;
    const foe = session.unitOfPerson(20)!;
    const plan = planAiAction(session, foe.slot, session.rng);
    expect(plan.action).toBe('tactic');
    expect(plan.tacticId).toBe(0);
    expect(plan.tacticCenter).toEqual({ x: 2, y: 5 });
  });
});
