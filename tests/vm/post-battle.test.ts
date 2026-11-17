// Track A 2번: S 파일(전투) 승리/패배 시 실제 스크립트를 돌려 이야기 효과(COND_VICTORY/COND_DEFEAT
// 본문 + 戦後処理)가 반영되는지 검증한다. 근거: S_06.EEX/S_07.EEX/S_27.EEX 실제 덤프
// (`python3 ekd5-tools/eex_decode.py S_06.EEX` 등, 2026-11-17 조사).
//
// [확인] S 파일 구조(공통 패턴, S_06/S_07/S_27/S_28/S_45 교차 확인):
//   section0 "戦前処理" (트리거 1개, 무조건) — ENEMY_UNITS/UNIT_TABLE80/SORTIE_POS/UNIT_EQUIP 같은
//     전투 세팅 + 전투 전 대화(TALK) + BATTLE_CONDITIONS + SET_GAME_MODE(1).
//   section1 "戦中処理" (트리거 다수) — 턴/유닛 조건(COND_TURN/COND_UNIT_STATE/COND_ADJACENT 등, 전부
//     evalCond 미구현 → 항상 거짓)과 마지막 두 트리거: COND_VICTORY(0x42)·COND_DEFEAT(0x43).
//     승리 본문: UNITS_AFTER_BATTLE? → TALK("좋다, 적을 전멸시켰다!...") → BATTLE_REWARD? →
//       END_BATTLE? → FLAG_SET(0,1) FLAG_SET(파일별 606/607/627,1) FLAG_SET(파일별 706/707/727,1) →
//       RETURN_TO_GAME → END.
//     패배 본문: NARRATION_FULL("조조는 …에게 패하고 말았다.") → END_BATTLE? → GAME_OVER?(0x0e) →
//       FLAG_SET(1,1) → RETURN_TO_GAME → END. GAME_OVER 뒤 두 줄은 과제 지시("대부분의 전투에서
//       패배 = 게임 오버")에 따라 BattleDefeatSignal로 실행을 즉시 끊어서 실행되지 않는다 — 원작이
//       정말 거기서 끊는지는 정적 분석만으로 확정하지 못했다[미확인](executor.ts BattleDefeatSignal 주석).
//   section2 "戦後処理" (트리거 1개, 무조건) — PLAY_BGM(정지) → SET_GAME_MODE(0) → FADE_OUT →
//     (S_27/S_28만) IF 파일별 flag ON → SET_NEXT_SCENARIO(...) ELSE → SET_NEXT_SCENARIO(...).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { BattleDefeatSignal, runFile, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

function readFile(name: string): Uint8Array {
  const buf = readFileSync(`${DATA_DIR}/${name}`);
  return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
}

describe.skipIf(!hasDataDir)('S 파일 전후처리(戦後処理) — Track A 2번', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('S_06 승리: 승리 대사 + 전리품 메시지가 나오고, 플래그 0/606/706이 켜지고, RETURN_TO_GAME까지만 진행된다', async () => {
    const state = new GameState();
    state.battleOutcome = 'win';
    const renderer = new FakeRenderer();
    await runFile(readFile('S_06.EEX'), { state, renderer }, 'S_06.EEX');
    expect(renderer.dialogTexts.some((t) => t.includes('적을 전멸시켰다'))).toBe(true);
    expect(renderer.calls.some((c) => c.method === 'showMessage' && String(c.args[0]).includes('전리품'))).toBe(true);
    expect(state.flags[0]).toBe(true);
    expect(state.flags[606]).toBe(true);
    expect(state.flags[706]).toBe(true); // R_07이 읽는 분기 플래그(ekd5-scene-notes.md 추가 조사)
    expect(state.gameMode).toBe(0); // RETURN_TO_GAME(0x0d)
    // S_06 전후처리(section2)에는 SET_NEXT_SCENARIO가 없다 — 자연 진행(n+1)에 맡긴다.
    expect(state.nextScenarioSet).toBe(false);
  });

  it('S_06 패배: 패배 내레이션이 나오고 GAME_OVER(0x0e)에서 BattleDefeatSignal로 즉시 중단된다(플래그1/RETURN_TO_GAME은 실행되지 않음)', async () => {
    const state = new GameState();
    state.battleOutcome = 'lose';
    const renderer = new FakeRenderer();
    await expect(runFile(readFile('S_06.EEX'), { state, renderer }, 'S_06.EEX')).rejects.toBeInstanceOf(BattleDefeatSignal);
    expect(renderer.dialogTexts.some((t) => t.includes('패배하고 말았다'))).toBe(true);
    expect(state.flags[1]).toBe(false); // GAME_OVER 뒤 FLAG_SET(1,1)은 실행되지 않는다
  });

  it('S_27(적벽) 승리: 전후처리가 flag727을 보고 SET_NEXT_SCENARIO(59)=S_29로 분기한다', async () => {
    const state = new GameState();
    state.battleOutcome = 'win';
    const renderer = new FakeRenderer();
    await runFile(readFile('S_27.EEX'), { state, renderer }, 'S_27.EEX');
    expect(state.flags[727]).toBe(true);
    expect(state.nextScenarioSet).toBe(true);
    expect(state.scenarioN).toBe(59); // floor(59/2)=29 → S_29.EEX
  });

  it('S_27 전후처리(戦後処理) 자체의 분기 로직: flag727이 꺼져 있으면 57(S_28)로, 켜져 있으면 59(S_29)로 — 승리만으로 도달 가능한 쪽은 59뿐이다', async () => {
    // section2만 떼어내 직접 실행 — "if my description of which branch is wrong" 검증: 승리 본문이
    // 무조건 flag727=1을 세팅하고(위 테스트), 패배는 GAME_OVER로 전후처리 자체에 도달하지 않으므로
    // (BattleDefeatSignal이 runFile 전체를 끊는다), 57(S_28) 쪽은 이 파일 하나만으로는 도달할 경로가 없다.
    // 그래도 전후처리 IF/ELSE 자체는 양쪽 다 구현돼 있는지 분기 플래그를 직접 조작해 확인한다.
    const data = readFile('S_27.EEX');
    const offs = sections(data);
    const section2 = section(data, offs[2]!, data.length, true);

    const onState = new GameState();
    onState.flags[727] = true;
    await runSection(section2, { state: onState, renderer: new FakeRenderer() });
    expect(onState.scenarioN).toBe(59);

    const offState = new GameState();
    offState.flags[727] = false;
    await runSection(section2, { state: offState, renderer: new FakeRenderer() });
    expect(offState.scenarioN).toBe(57); // floor(57/2)=28 → S_28.EEX — 승리 경로로는 도달하지 않는 분기지만 코드는 맞다
  });

  it('S_27 패배: BattleDefeatSignal로 중단되어 전후처리(S_28/S_29 분기)에 도달하지 않는다', async () => {
    const state = new GameState();
    state.battleOutcome = 'lose';
    const renderer = new FakeRenderer();
    await expect(runFile(readFile('S_27.EEX'), { state, renderer }, 'S_27.EEX')).rejects.toBeInstanceOf(BattleDefeatSignal);
    expect(state.nextScenarioSet).toBe(false); // 戦後処理(SET_NEXT_SCENARIO)까지 가지 못했다
  });

  it('R_07 선두 가드: flag706이 꺼져 있으면(기본값) SET_NEXT_SCENARIO가 발동하지 않고, 켜져 있으면 17(S_08)로 분기한다', async () => {
    const off = new GameState();
    await runFile(readFile('R_07.EEX'), { state: off, renderer: new FakeRenderer() }, 'R_07.EEX');
    expect(off.nextScenarioSet).toBe(false);

    const on = new GameState();
    on.flags[706] = true;
    await runFile(readFile('R_07.EEX'), { state: on, renderer: new FakeRenderer() }, 'R_07.EEX');
    expect(on.nextScenarioSet).toBe(true);
    expect(on.scenarioN).toBe(17); // floor(17/2)=8 → S_08.EEX(S_07을 건너뜀)
  });

  it('FLAG_CLEAR_ALL(0x0a)은 256개 범위만 지운다 — R_07이 자기 FLAG_CLEAR_ALL로 S_06이 세팅한 flag706을 지워버리지 않는다', async () => {
    // 이 테스트가 없으면 "S_06 승리 → flag706=1 → R_07 진입" 흐름이 R_07 본문 첫 줄
    // FLAG_CLEAR_ALL에서 바로 지워져 조용히 깨진다(state.ts clearEventFlags 주석 참고).
    const state = new GameState();
    state.battleOutcome = 'win';
    const renderer = new FakeRenderer();
    await runFile(readFile('S_06.EEX'), { state, renderer }, 'S_06.EEX'); // flag706=1
    expect(state.flags[706]).toBe(true);
    state.battleOutcome = null;
    await runFile(readFile('R_07.EEX'), { state, renderer }, 'R_07.EEX'); // 첫 줄이 FLAG_CLEAR_ALL
    expect(state.flags[706]).toBe(true); // 256 미만 플래그만 지워져야 하므로 살아있어야 한다
    expect(state.nextScenarioSet).toBe(true);
    expect(state.scenarioN).toBe(17);
  });
});
