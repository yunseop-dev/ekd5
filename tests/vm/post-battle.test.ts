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
//       FLAG_SET(1,1) → RETURN_TO_GAME → END. 원작은 GAME_OVER가 1(계속)을 반환해 스크립트를 멈추지
//       않으므로 이 두 줄도 실제로 실행된다(ekd5-scene-notes.md 10.4 [확인]) — BattleDefeatSignal은
//       그 섹션이 끝난 직후(전후처리/다음 섹션 직전)에 던져진다(executor.ts BattleDefeatSignal 주석).
//   section2 "戦後処理" (트리거 1개, 무조건) — PLAY_BGM(정지) → SET_GAME_MODE(0) → FADE_OUT →
//     (S_27/S_28만) IF 파일별 flag ON → SET_NEXT_SCENARIO(...) ELSE → SET_NEXT_SCENARIO(...).
//     이 SET_NEXT_SCENARIO는 IF 블록(깊이>0) 안이라 거기서 파일이 즉시 끝나고(10.0/10.3), 실제 다음
//     파일은 gameLoop이 scenario+1을 적용한 값이다(여기 runFile 단위 테스트는 +1 전 값만 본다).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { section, sections } from '../../src/data/eex.js';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { BattleDefeatSignal, runFile, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from './fakeRenderer.js';

/** onScenario에서 n>=stopAt이 되면 던져 runGameLoop을 멈추는 내부 전용 신호. */
class StopAt {}

/** scenario startN부터 n>=stopAt에 닿을 때까지 돌리고 거쳐 간 (n,fileName) 트레이스를 돌려준다. */
async function traceFrom(startN: number, stopAt: number, renderer = new FakeRenderer()): Promise<{ n: number; name: string }[]> {
  const files = new NodeGameFiles(DATA_DIR);
  const state = new GameState();
  state.scenarioN = startN;
  const trace: { n: number; name: string }[] = [];
  await expect(
    runGameLoop(files, renderer, state, {
      onScenario: (n, name) => {
        trace.push({ n, name });
        if (n >= stopAt) throw new StopAt();
      },
    }),
  ).rejects.toBeInstanceOf(StopAt);
  return trace;
}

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
    // 보상·전리품은 결과 화면(renderer.battleVictory, `0x44d5ff`)으로 넘어간다(D15). 이 테스트는 아이템 표를 읽지 않아
    // 전리품 이름 목록은 비어 있다 — 이름이 넘어가는지는 item-get-reward.test.ts 가 본다.
    expect(renderer.calls.some((c) => c.method === 'battleVictory')).toBe(true);
    expect(state.flags[0]).toBe(true);
    expect(state.flags[606]).toBe(true);
    expect(state.flags[706]).toBe(true); // R_07이 읽는 분기 플래그(ekd5-scene-notes.md 추가 조사)
    expect(state.gameMode).toBe(0); // RETURN_TO_GAME(0x0d)
    // S_06 전후처리(section2)에는 SET_NEXT_SCENARIO가 없다 — 자연 진행(n+1)에 맡긴다.
    expect(state.nextScenarioSet).toBe(false);
  });

  it('S_06 패배: 패배 내레이션이 나오고, GAME_OVER(0x0e) 뒤의 FLAG_SET(1,1)/RETURN_TO_GAME까지 실행된 다음(10.4 [확인]) BattleDefeatSignal로 전후처리/다음 섹션이 버려진다', async () => {
    const state = new GameState();
    state.battleOutcome = 'lose';
    const renderer = new FakeRenderer();
    await expect(runFile(readFile('S_06.EEX'), { state, renderer }, 'S_06.EEX')).rejects.toBeInstanceOf(BattleDefeatSignal);
    expect(renderer.dialogTexts.some((t) => t.includes('패배하고 말았다'))).toBe(true);
    // 원작은 GAME_OVER가 1(계속)을 반환해 스크립트를 멈추지 않는다 — 뒤의 FLAG_SET(1,1)/RETURN_TO_GAME이
    // 실제로 실행된 뒤에야 BattleDefeatSignal이 던져진다(10.4). 이전에는(과제 수정 전) 0x0e에서 즉시
    // throw했기 때문에 flags[1]이 false로 남았었다 — 이제는 true가 맞다.
    expect(state.flags[1]).toBe(true);
    expect(state.gameMode).toBe(0); // RETURN_TO_GAME(0x0d)도 실행됐다
  });

  it('S_27(적벽) 승리: 전후처리가 flag727을 보고 SET_NEXT_SCENARIO(59)를 세운다 — IF 블록(깊이>0) 안이라 파일은 거기서 즉시 끝나고(FileEndSignal), 실제 다음 파일은 gameLoop이 +1을 적용한 60 = R_30이다(10.0/10.3, previously thought 59=S_29 그대로 — runFile만으로는 +1 전 값만 보인다)', async () => {
    const state = new GameState();
    state.battleOutcome = 'win';
    const renderer = new FakeRenderer();
    await runFile(readFile('S_27.EEX'), { state, renderer }, 'S_27.EEX');
    expect(state.flags[727]).toBe(true);
    expect(state.nextScenarioSet).toBe(true);
    expect(state.scenarioN).toBe(59); // op 0x11이 직접 쓰는 값(k). +1은 gameLoop.advanceScenario의 몫.
  });

  it('S_27 전후처리(戦後処理) 자체의 분기 로직: flag727이 꺼져 있으면 57(→gameLoop+1=58=R_29)로, 켜져 있으면 59(→60=R_30)로 — 승리만으로 도달 가능한 쪽은 59뿐이다', async () => {
    // section2만 떼어내 직접 실행 — 승리 본문이 무조건 flag727=1을 세팅하고(위 테스트), 패배는 GAME_OVER로
    // 전후처리 자체에 도달하지 않으므로(BattleDefeatSignal이 runFile 전체를 끊는다), 57(off) 쪽은 이 파일
    // 하나만으로는 도달할 경로가 없다. 그래도 전후처리 IF/ELSE 자체는 양쪽 다 구현돼 있는지 분기 플래그를
    // 직접 조작해 확인한다. SET_NEXT_SCENARIO가 IF 블록(깊이1) 안에 있어 runSection이 FileEndSignal을
    // 던지며 끝난다 — selectAndRun/runFile 경계 밖으로 새는 내부 신호라 여기서는 그냥 잡아서 흘려보낸다.
    const data = readFile('S_27.EEX');
    const offs = sections(data);
    const section2 = section(data, offs[2]!, data.length, true);

    const onState = new GameState();
    onState.flags[727] = true;
    await runSection(section2, { state: onState, renderer: new FakeRenderer() }).catch(() => {});
    expect(onState.scenarioN).toBe(59);

    const offState = new GameState();
    offState.flags[727] = false;
    await runSection(section2, { state: offState, renderer: new FakeRenderer() }).catch(() => {});
    expect(offState.scenarioN).toBe(57); // gameLoop을 거치면 +1=58 → R_29.EEX(S_28이 아니다)
  });

  it('gameLoop으로 S_27(n=55)부터 승리로 이어가면 scenario 60 = R_30.EEX에 도달한다(SET_NEXT_SCENARIO(59)+1, previously thought S_29)', async () => {
    const trace = await traceFrom(55, 60);
    expect(trace).toEqual([
      { n: 55, name: 'S_27.EEX' },
      { n: 60, name: 'R_30.EEX' },
    ]);
  });

  it('S_27 전후처리의 반대 분기(flag727 off, SET_NEXT_SCENARIO(57))를 gameLoop으로 그대로 이어가면 scenario 58 = R_29.EEX다(과제 지시의 "S_28 경로" — 실제 목적지는 S_28이 아니라 R_29)', async () => {
    // 승리만으로는 flag727이 항상 1이 되어 off 분기에 도달하지 않으므로(위 테스트), 상태를 직접 만들어
    // S_27의 section2(전후처리)만 떼어 실행한 뒤 — 나머지는 gameLoop과 같은 +1 규칙을 그대로 쓴다.
    const data = readFile('S_27.EEX');
    const offs = sections(data);
    const section2 = section(data, offs[2]!, data.length, true);
    const state = new GameState();
    state.flags[727] = false;
    await runSection(section2, { state, renderer: new FakeRenderer() }).catch(() => {});
    expect(state.scenarioN).toBe(57);
    expect(state.nextScenarioSet).toBe(true);
    // gameLoop.advanceScenario과 같은 규칙: 이 파일이 scenario를 세웠으니 그대로 +1.
    state.scenarioN += 1;
    expect(state.scenarioN).toBe(58);
    expect(Math.floor(state.scenarioN / 2)).toBe(29); // 짝수 → R_29.EEX (S_28이 아니다)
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
