// 시나리오 분기 battle condition 검증 (ekd5-analysis.md §4.8, ekd5-battle-notes-map.md §0.7).
// 각 테스트는 실제 S 파일의 戦前処理(섹션0)를 그대로 실행해 세션을 만든 뒤, battleDriver 없이
// checkBattleTriggers 로 戦中処理(섹션1) 트리거를 직접 평가한다(victory-defeat.test.ts의 S_18 패턴과 동일) —
// "실행 전 유닛 위치/HP를 조작 → 트리거가 스스로 평가해 분기" 이지 강제 승패(forceOutcome)가 아니다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BattleResult, BattleSession } from '../../src/battle/session.js';
import { Faction, UnitStatus, isAllySide } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { type Trigger, section, sections } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { checkBattleTriggers, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

/** S 파일 섹션 0(戦前処理)만 돌려 세션을 만들고, 섹션 1(戦中処理) 트리거를 돌려준다(victory-defeat.test.ts와 동형). */
async function prepareBattle(
  name: string,
  opts: { sortieList?: number[]; choiceAnswers?: number[]; chooseByText?: (lines: string[]) => number | undefined } = {},
): Promise<{ state: GameState; renderer: FakeRenderer; session: BattleSession; battleTriggers: Trigger[] }> {
  const state = new GameState();
  const master = parseMaster(readFile('DATA.E5'));
  state.loadPersons(master.persons);
  state.loadBattleData(master.classes, master.moveTable, loadHexzmap(readFile('HEXZMAP.E5')));
  state.sortieList = opts.sortieList ?? [0];
  state.sortieListBuilt = true; // 직접 세팅 — BATTLE_INIT(0x44)이 buildSortieList()로 덮어쓰지 않도록
  const data = readFile(name);
  const offs = sections(data);
  const renderer = new FakeRenderer({ choiceAnswers: opts.choiceAnswers, chooseByText: opts.chooseByText });
  await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer });
  if (!state.battle) throw new Error('세션이 만들어지지 않았다');
  return { state, renderer, session: state.battle, battleTriggers: section(data, offs[1]!, offs[2]!, true) };
}

/** 아군측(슬롯 0~34) 중 지정한 슬롯만 남기고 전부 퇴각시킨다(COND_UNIT_COUNT 임계값을 실제로 넘기기 위함). */
function retreatAllySideExcept(session: BattleSession, keepSlots: number[]): void {
  for (const u of session.units) {
    if (isAllySide(u.slot) && u.status === UnitStatus.OnMap && !keepSlots.includes(u.slot)) {
      session.withdraw(u.slot, false);
    }
  }
}

/** 적+제3세력 맵 위 유닛을 전부 퇴장(사망)시킨다(COND_VICTORY를 대규모 전투에서도 쉽게 재현하기 위함). */
function wipeEnemySide(session: BattleSession): void {
  for (const u of session.units) {
    if ((u.faction === Faction.Enemy || u.faction === Faction.Third) && u.status === UnitStatus.OnMap) {
      session.withdraw(u.slot, true);
    }
  }
}

describe.skipIf(!hasDataDir)('시나리오 분기 battle condition(ekd5-analysis.md §4.8)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  describe('S_24 유성(원상) — 곽가 생존(724) 분기', () => {
    it('CHOICE "원정을 중단한다"(2) 선택 후 곽가를 남동 탈출구역(22~23,20~23)으로 옮기면 724·100·0·624가 서고 승리로 끝난다', async () => {
      // 戦前処理가 PERSON_MOVE로 조조(0)·곽가(22)·장료(2)를 실제 좌표에 놓는다 — 전부 sortie 명단에 있어야 한다.
      const { state, session, battleTriggers } = await prepareBattle('S_24.EEX', { sortieList: [0, 22, 2], choiceAnswers: [1] });
      expect(state.flags[2]).toBe(true); // CHOICE_IS(2) 분기에서 선다(§4.8.1 #4)
      const gaokga = session.unitOfPerson(22)!;
      expect(gaokga.status).toBe(UnitStatus.OnMap);

      const ctx = { state, renderer: new FakeRenderer() };
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[724]).not.toBe(true); // 아직 탈출구역에 도달 전(256 이상 플래그는 세팅 전엔 undefined)

      gaokga.x = 23;
      gaokga.y = 21; // (22~23, 20~23) 구역 안
      await checkBattleTriggers(battleTriggers, ctx);

      expect(state.flags[724]).toBe(true); // 곽가 생존 확정(§4.8.3 영구 플래그 724)
      expect(state.flags[31]).toBe(true);
      expect(state.flags[100]).toBe(true);
      expect(state.flags[0]).toBe(true);
      expect(state.flags[624]).toBe(true);
      expect(session.result).toBe(BattleResult.Win);
    });

    it('CHOICE "행군을 계속한다"(1) 선택 후 원상(115)을 격파하면 724는 그대로 꺼진 채 승리로 끝난다', async () => {
      const { state, session, battleTriggers } = await prepareBattle('S_24.EEX', { sortieList: [0, 22, 2] }); // choiceAnswers 기본값([])=idx0=CHOICE_IS(1)
      expect(state.flags[2]).toBe(false);
      const ctx = { state, renderer: new FakeRenderer() };

      session.unitOfPerson(115)!.hp = 0; // 원상 HP 0
      await checkBattleTriggers(battleTriggers, ctx);

      expect(state.flags[724]).not.toBe(true); // 724는 S_24에서 이 트리거 하나로만 선다 — 계속 진행 경로에서는 절대 서지 않는다
      expect(state.flags[101]).toBe(true); // "원상 격파" 승리 트리거의 FLAG_SET
      expect(session.result).toBe(BattleResult.Win);
    });

    it('적을 전멸시켜도 724는 서지 않는다 — S_24의 범용 COND_VICTORY 트리거는 on{100,101}까지 요구해 사실상 죽은 코드다', async () => {
      // 발견: S_24 섹션1 마지막 COND_VICTORY 트리거는 `TEST_FLAGS on{100,101} off{0}`까지 조건에 건다.
      // 100/101은 "원상 격파"·"탈출" 두 승리 트리거가 각각 하나씩만 세우고 그 트리거들은 그 자리에서 이미
      // END_BATTLE/RETURN_TO_GAME으로 끝내 버리므로, 100과 101이 동시에 켜질 수 있는 정상 경로가 없다 —
      // 즉 이 트리거는 전멸만으로는 절대 발동하지 않는다(엔진 버그가 아니라 원작 스크립트 자체의 특성).
      const { state, session, battleTriggers } = await prepareBattle('S_24.EEX', { sortieList: [0, 22, 2] });
      const ctx = { state, renderer: new FakeRenderer() };
      wipeEnemySide(session);
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[724]).not.toBe(true);
      expect(session.result).toBe(BattleResult.Running); // 전멸만으로는 끝나지 않는다 — 724/원상격파 트리거를 타야 한다
    });
  });

  describe('S_20 여남 — 戦前処理 선택지의 SORTIE_POS 가 전투 시작 뒤에도 숨김 유닛이 나올 자리를 바꾼다(0x418241)', () => {
    const SORTIE = [0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11];
    const pick = (word: string) => (lines: string[]) => {
      const i = lines.findIndex((l) => l.includes(word));
      return i >= 0 ? i : undefined;
    };
    const appearSlots = async (state: GameState, renderer: FakeRenderer, slots: number[]) => {
      const body = slots.map((slot, i): Trigger['body'][number] => [i, 0x4c, [[64, 1], [2, 0xffff], [4, slot]]]);
      await runSection([{ at: 0, label: null, conds: [], body: [...body, [0xfffff, 0x00, []]] }], { state, renderer });
    };

    it('「물론 수송 부대」: 별동대 슬롯 3·5·7~10 이 수송로 (21~23, 20~24) 로, 2·4·6 이 여남성으로 나온다', async () => {
      const { state, renderer, session } = await prepareBattle('S_20.EEX', { sortieList: SORTIE, chooseByText: pick('수송') });
      expect(state.flags[2]).toBe(true);
      // ＨＥＸ自軍設定의 처음 자리(슬롯 8 = (12, 3))가 아니라 선택지 뒤 SORTIE_POS 자리
      const rec = (slot: number) => ({ x: session.deployRecords[slot]!.x, y: session.deployRecords[slot]!.y });
      expect(rec(8)).toEqual({ x: 22, y: 20 });
      expect(rec(9)).toEqual({ x: 22, y: 24 });
      expect(rec(10)).toEqual({ x: 23, y: 21 });
      expect(rec(2)).toEqual({ x: 1, y: 16 });
      // 戦前処理 끝(0x26e8~)의 UNIT_APPEAR(0x4c 모드 1)가 이 자리로 꺼낸다.
      const at = (slot: number) => ({ x: session.units[slot]!.x, y: session.units[slot]!.y });
      for (const slot of [3, 5, 7, 8, 9, 10, 2, 4, 6]) expect(session.units[slot]!.status).toBe(UnitStatus.OnMap);
      expect(at(3)).toEqual({ x: 22, y: 22 });
      expect(at(8)).toEqual({ x: 22, y: 20 });
      expect(at(9)).toEqual({ x: 22, y: 24 });
      expect(at(10)).toEqual({ x: 23, y: 21 });
      for (const slot of [2, 4, 6]) expect(at(slot).y).toBeGreaterThanOrEqual(15);
      // 다시 숨겨 두고 꺼내면: 화면은 레코드 자리로 맞추고(`0x45701f(레코드 x, y)`), 자리가 차 있으면 0x4411b0 규칙으로 옆 칸.
      session.units[8]!.status = UnitStatus.Waiting;
      session.units[9]!.x = 22;
      session.units[9]!.y = 20;
      renderer.calls.length = 0;
      await appearSlots(state, renderer, [8]);
      expect(session.units[8]!.status).toBe(UnitStatus.OnMap);
      expect(at(8)).not.toEqual({ x: 22, y: 20 });
      expect(Math.abs(at(8).x - 22) + Math.abs(at(8).y - 20)).toBeLessThanOrEqual(2);
    });

    it('「물론 여남성」: 슬롯 8~10 은 여남성 (0~3, 15~16) 쪽으로', async () => {
      const { session } = await prepareBattle('S_20.EEX', { sortieList: SORTIE, chooseByText: pick('여남성') });
      const rec = (slot: number) => ({ x: session.deployRecords[slot]!.x, y: session.deployRecords[slot]!.y });
      expect(rec(8)).toEqual({ x: 3, y: 16 });
      expect(rec(9)).toEqual({ x: 0, y: 15 });
      expect(rec(10)).toEqual({ x: 2, y: 15 });
    });

    it('SORTIE_POS 는 맵 위 유닛을 옮기지 않고, 적군 슬롯·빈 슬롯은 고치지 않는다', async () => {
      const { state, session } = await prepareBattle('S_20.EEX', { sortieList: SORTIE, chooseByText: pick('수송') });
      const cao = { x: session.units[0]!.x, y: session.units[0]!.y };
      const body: Trigger['body'] = [
        [0, 0x4b, [[4, 0], [4, 5], [4, 5], [43, 1], [38, 0]]],
        [1, 0x4b, [[4, 40], [4, 5], [4, 5], [43, 1], [38, 0]]],
        [2, 0x4b, [[4, 14], [4, 5], [4, 5], [43, 1], [38, 0]]],
        [0xfffff, 0x00, []],
      ];
      const enemyBefore = { ...session.deployRecords[40]! };
      await runSection([{ at: 0, label: null, conds: [], body }], { state, renderer: new FakeRenderer() });
      expect({ x: session.units[0]!.x, y: session.units[0]!.y }).toEqual(cao);
      expect(session.deployRecords[0]).toMatchObject({ x: 5, y: 5, scriptDir: 1, hidden: false });
      expect(session.deployRecords[40]).toEqual(enemyBefore);
      expect(session.deployRecords[14]!.personId).not.toBe(0); // 출진 11명 — 슬롯 14 는 빈 슬롯
    });
  });

  describe('S_27/S_28 적벽 — "퇴각한다/공격을 계속한다" 선택지의 실제 유닛 수 조건', () => {
    it.each([
      ['S_27.EEX', 727, undefined],
      // S_28 전제처리 자체에 "항복한다./퇴각한다./철저히 항전한다." CHOICE가 있고, 1·2번 선택지는 전중 트리거와는
      // 별개로 flag2를 미리 켜 버린다(그러면 우리가 보려는 전중 CHOICE의 TEST_FLAGS off{2,6} 가드가 영원히 막힌다) —
      // 3번("철저히 항전한다.")만 flag2를 건드리지 않는다.
      ['S_28.EEX', 728, 2],
    ] as const)('%s: 아군+우군<10 AND 적≥10 AND 북쪽 탈출구역(0~2,0~2)이 비어있을 때만 선택지가 뜬다(나무위키 "8명 이하"와 불일치 — 실제 임계값 10)', async (name, flagNo, preambleChoiceIdx) => {
      const { state, session, battleTriggers } = await prepareBattle(name, preambleChoiceIdx !== undefined ? { choiceAnswers: [preambleChoiceIdx] } : {});
      const ctx = { state, renderer: new FakeRenderer() };

      // 기본 배치 그대로는 적이 10명 이상이지만, S_27은 아군+우군이 17명이라 조건이 아직 거짓이다(10 미만이 아님).
      if (name === 'S_27.EEX') {
        expect(session.countUnits(4)).toBeGreaterThanOrEqual(10);
        await checkBattleTriggers(battleTriggers, ctx);
        expect(state.flags[6]).toBe(false); // "고전" 대사 트리거(선택지 노출)가 아직 안 돎
      }

      retreatAllySideExcept(session, [0]); // 조조만 남기고 퇴각 — 아군+우군을 10 미만으로
      expect(session.countUnits(4)).toBeLessThan(10);
      expect(session.countUnits(2)).toBeGreaterThanOrEqual(10); // 적은 그대로 10 이상
      expect(session.countUnits(0, { x1: 0, y1: 0, x2: 2, y2: 2 })).toBe(0); // 탈출구역 비어있음

      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[6]).toBe(true); // "적의 책략을 간파했으면서도 고전…" + CHOICE 노출(선택 전까지 평가된 적 없음)
      expect(state.flags[flagNo]).not.toBe(true); // 아직 선택지에 응답 안 함 — flag727/728 미설정
    });

    it('S_27: "퇴각한다" 선택 후 조조가 북쪽 탈출구역에 닿으면 727=0(탈출, 전멸승 아님)으로 전투가 끝난다', async () => {
      const { state, session, battleTriggers } = await prepareBattle('S_27.EEX', { choiceAnswers: [0] }); // idx0="퇴각한다."
      const ctx = { state, renderer: new FakeRenderer({ choiceAnswers: [0] }) };
      retreatAllySideExcept(session, [0]);
      await checkBattleTriggers(battleTriggers, ctx); // CHOICE 노출 + CHOICE_IS(1) 처리 → flag2=1(후퇴 선택)
      expect(state.flags[2]).toBe(true);

      const cc = session.unitOfPerson(0)!;
      cc.x = 1;
      cc.y = 1; // (0~2,0~2) 탈출구역 안
      await checkBattleTriggers(battleTriggers, ctx);

      expect(state.flags[30]).toBe(true);
      expect(state.flags[727]).toBe(false); // 명시적으로 0으로 설정(탈출 성공이지 전멸승이 아니다)
      expect(session.result).toBe(BattleResult.Win);
    });

    it('S_27: "공격을 계속한다" 선택 후 적을 전멸시키면(COND_VICTORY) 727=1(전멸승)로 끝난다', async () => {
      const { state, session, battleTriggers } = await prepareBattle('S_27.EEX', { choiceAnswers: [1] }); // idx1="공격을 계속한다."
      const ctx = { state, renderer: new FakeRenderer({ choiceAnswers: [1] }) };
      retreatAllySideExcept(session, [0]);
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[2]).toBe(false); // CHOICE_IS(2) 분기 — 퇴각 플래그는 안 선다

      wipeEnemySide(session);
      await checkBattleTriggers(battleTriggers, ctx);

      expect(state.flags[727]).toBe(true);
      expect(session.result).toBe(BattleResult.Win);
    });
  });

  describe('S_29 화용도 — 관우와의 조우', () => {
    it('관우에게 자비를 구하는 선택(1)도, 결투를 청하는 선택(2)도 결국 조조를 보내준다(629=1)', async () => {
      // 선택지 노출 자체가 COND_UNIT_IN_AREA(조조, (0,0)-(5,5))에 걸려 있다 — 전제처리의 기본 위치(33,10)는
      // 그 구역 밖이라 조조가 화용도 길목(구역 안)까지 와야 선택지가 뜬다.
      for (const idx of [0, 1] as const) {
        const { state, session, battleTriggers } = await prepareBattle('S_29.EEX', { choiceAnswers: [idx] });
        const ctx = { state, renderer: new FakeRenderer({ choiceAnswers: [idx] }) };
        const cc = session.unitOfPerson(0)!;
        cc.x = 3;
        cc.y = 3; // (0,0)-(5,5) 구역 안
        await checkBattleTriggers(battleTriggers, ctx);
        expect(state.flags[629]).toBe(true);
        expect(state.flags[100]).toBe(true);
        expect(state.flags[0]).toBe(true);
        expect(session.result).toBe(BattleResult.Win);
      }
    });
  });

  describe('S_35 한수 — 하후연↔황충 일기토(835)·턴제한/거점손실형 종료(735)', () => {
    it('하후연과 황충이 인접하면 일기토 후 하후연이 퇴장하고 835가 선다', async () => {
      // 하후연·장합·조홍·곽회는 ENEMY_UNITS80/UNIT_TABLE80에 없다 — 이 전투에서는 전부 조조 쪽 출진 명단
      // (슬롯 0~14)으로 들어오는 아군 장수들이다(정군산을 지키다 조조 본대의 증원을 기다리는 설정).
      const { state, session, battleTriggers } = await prepareBattle('S_35.EEX', { sortieList: [0, 6, 7, 12, 29] });
      const ctx = { state, renderer: new FakeRenderer() };
      const hxy = session.unitOfPerson(6)!; // 하후연
      const hc = session.unitOfPerson(36)!; // 황충
      expect(state.flags[835]).not.toBe(true);

      hxy.x = hc.x;
      hxy.y = hc.y - 1; // 상하좌우 인접
      await checkBattleTriggers(battleTriggers, ctx);

      expect(state.flags[835]).toBe(true);
      expect(state.flags[40]).toBe(true);
      // UNIT_WITHDRAW의 마지막 인자(tag38)가 1 — 하후연은 이 일기토에서 실제로 전사한다(정군산 전투의 실제
      // 결말과 일치). 0이면 퇴각이었을 테지만 여기서는 사망이다.
      expect(hxy.status).toBe(UnitStatus.Dead);
    });

    it('턴 20에서 적이 (23,16)에 깊숙이 도달했고(flag24) 적이 아직 10명 이상 남아 있으면 735(거점손실형 종료)로 끝난다', async () => {
      // flag24·flag25는 서로 다른 침투로(동/서)를 가리키지만 둘 다 "TEST_FLAGS off{24,25}"로 서로를 막는 한 쌍이다 —
      // 하나만 서면 된다(원작 설계: 어느 쪽이든 먼저 들어오면 그걸로 "깊이 들어왔다" 경보가 확정되고 반대쪽은 더 이상
      // 의미가 없어 같은 가드로 잠근다). 그래서 테스트도 하나만 세운다.
      //
      // flag24를 세우는 트리거 자체에 "퇴각한다./싸움을 계속한다." CHOICE가 딸려 있다 — "퇴각한다"를 고르면 그
      // 즉시 END_BATTLE(735=1)로 끝나 버리므로(정군산을 포기하는 또 다른 735 경로), 턴 20의 "敗北条件時" 분기를
      // 보려면 "싸움을 계속한다"(idx1)를 골라야 한다. "퇴각한다" 쪽은 넓은 사각형(0,0)-(27,35) 안의 아군+우군을
      // 전부 물린다 — 조조를 그 사각형 **안**으로 비켜 두면(예: (0,0)) 조조까지 퇴각해 버려 isDefeat()가
      // "슬롯0~15에 남은 유닛 0명"으로 패배 처리되는 부작용이 있었다(테스트 설계 함정이지 엔진 버그는 아니다).
      const { state, session, battleTriggers } = await prepareBattle('S_35.EEX');
      const ctx = { state, renderer: new FakeRenderer({ choiceAnswers: [1] }) }; // "싸움을 계속한다."

      const enemies = session.units.filter((u) => u.faction === Faction.Enemy && u.status === UnitStatus.OnMap);
      expect(enemies.length).toBeGreaterThanOrEqual(10); // 적 10 이상 유지(그래야 "敗北条件時" 분기로 떨어진다)
      // 조조(슬롯0)의 戦前処理 기본 배치가 공교롭게도 (23,16)이다 — COND_UNIT_AT은 그 칸의 "맨 앞 슬롯 유닛"만
      // 보므로(find), 조조를 비켜 두지 않으면 적이 와도 조조가 가려 버린다.
      session.unitOfPerson(0)!.x = 39;
      session.unitOfPerson(0)!.y = 39;
      enemies[0]!.x = 23;
      enemies[0]!.y = 16;
      // flag24는 턴 20이 되기 전에 먼저 서 있어야 한다 — 턴20 트리거가 "off{24,25}"를 본문 맨 앞에서 보고,
      // 같은 평가 패스 안에서 flag24 세터는 그보다 뒤에 있는 트리거라서, 턴과 위치를 동시에 맞추면
      // 턴20 트리거가 먼저 "증원 도착"으로 전투를 끝내 버린다(원작도 "적이 그 칸에 들어온 그 턴에" 서는
      // 플래그라 턴20 이전에 이미 서 있는 게 정상 진행이다). 그래서 두 번에 나눠 평가한다.
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[24]).toBe(true);
      expect(state.flags[25]).not.toBe(true);
      expect(session.result).toBe(BattleResult.Running);

      session.turn = 19; // 화면 표시 20턴(COND_TURN은 turn+1과 비교)
      await checkBattleTriggers(battleTriggers, ctx);

      expect(state.flags[735]).toBe(true); // 거점손실형 종료 — GAME_OVER가 아니라 END_BATTLE/RETURN_TO_GAME
      expect(session.result).toBe(BattleResult.Win); // "패배"가 아니라 "정군산을 버린" 특수 승리 처리(엔진상 결과는 Win)
    });

    it('턴 20인데 적이 깊숙이 들어오지 못했으면(flag24·25 off) 증원 도착으로 735 없이 끝난다', async () => {
      const { state, session, battleTriggers } = await prepareBattle('S_35.EEX');
      const ctx = { state, renderer: new FakeRenderer() };
      session.turn = 19;
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[735]).not.toBe(true);
      expect(state.flags[100]).toBe(true);
      expect(session.result).toBe(BattleResult.Win);
    });
  });

  describe('S_45 최종 결전 — 645(역사 루트 클리어)', () => {
    it('제갈양(35)을 먼저 쓰러뜨리면 전투는 계속되고(flag50), 이어서 손권(76)까지 쓰러뜨리면 645가 선다', async () => {
      // 두 총대장(제갈양·손권) 중 하나만 쓰러뜨리면 그 장수만 퇴장하고 전투가 이어진다(flag50/55로 "누가
      // 먼저 쓰러졌는지" 기록). 둘 다 쓰러져야(순서 무관) "ゲームクリア" 라벨 블록 → 645=1.
      const { state, session, battleTriggers } = await prepareBattle('S_45.EEX');
      const ctx = { state, renderer: new FakeRenderer() };

      session.unitOfPerson(35)!.hp = 0; // 제갈양
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[50]).toBe(true); // "제갈양 먼저 격파" 기록만 — 아직 끝나지 않음
      expect(state.flags[645]).not.toBe(true);
      expect(session.result).toBe(BattleResult.Running);

      session.unitOfPerson(76)!.hp = 0; // 손권
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[645]).toBe(true);
      expect(state.flags[0]).toBe(true);
      expect(state.flags[100]).toBe(true);
      expect(session.result).toBe(BattleResult.Win);
    });

    it('COND_VICTORY(전멸)만으로는 645가 서지 않는다 — 범용 트리거가 on{100} 선행까지 요구한다', async () => {
      // S_24와 같은 패턴: 범용 COND_VICTORY 트리거는 `TEST_FLAGS on{100} off{0}`까지 건다. 100은 두 총대장이
      // 정해진 순서로 모두 쓰러졌을 때만 서므로, 단순 전멸만으로는 이 트리거가 발동하지 않는다.
      const { state, session, battleTriggers } = await prepareBattle('S_45.EEX');
      const ctx = { state, renderer: new FakeRenderer() };
      wipeEnemySide(session);
      expect(session.isVictory()).toBe(true);
      await checkBattleTriggers(battleTriggers, ctx);
      expect(state.flags[645]).not.toBe(true);
      expect(session.result).toBe(BattleResult.Running);
    });
  });
});
