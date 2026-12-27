// saveAvailability.ts: GameLoopHooks를 감싸 "지금 세이브해도 안전한지"를 추적하는 로직 검증.
// ekd5-scene-notes.md 9.0 "메뉴·툴바" 표 근거: 원작은 게임 모드 ≠ 0(자유 행동) 때만 파일 메뉴(저장 등)가
// 활성화된다. 이 재구현은 자유 행동 대기(onFreeRoam) + 시나리오 파일 경계(onScenario 직후, 첫 명령 전)
// + 정지(onHalt) 상태를 안전 지점으로 본다. 실제 게임 루프 없이 훅을 직접 호출해 전이를 확인한다.
import { describe, expect, it } from 'vitest';
import { createSaveAvailabilityTracker } from '../../src/app/saveAvailability.js';
import { startMenuFlow, type GameLoopHooks } from '../../src/app/gameLoop.js';
import { GameState } from '../../src/vm/state.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

describe('createSaveAvailabilityTracker', () => {
  it('게임이 돌기 전(켠 직후·시작 메뉴)에는 저장할 수 없다', async () => {
    const t = createSaveAvailabilityTracker({});
    expect(t.safe).toBe(false);
    expect(t.reason).toBe('게임 시작 전');
    // 게임 오버 뒤 다시 뜬 시작 메뉴도 마찬가지 — 앞 게임이 남긴 「저장 가능」이 이어지면 안 된다.
    t.hooks.onScenario?.(3, 'S_01.EEX');
    t.hooks.onBattle?.({} as never, null);
    expect(t.safe).toBe(true);
    const renderer = new FakeRenderer({ onStartMenu: () => {
      expect(t.safe).toBe(false);
      expect(t.battle).toBeNull();
      return { kind: 'new' };
    } });
    expect(await startMenuFlow(renderer, new GameState(), t.hooks)).toBe(true);
    t.hooks.onScenario?.(0, 'R_00.EEX');
    expect(t.safe).toBe(true);
  });

  it('onScenario 직후(파일 경계)는 safe=true, 그 다음 onInstr가 오면 false로 바뀐다', () => {
    const t = createSaveAvailabilityTracker({});
    t.hooks.onScenario?.(0, 'R_00.EEX');
    expect(t.safe).toBe(true);
    expect(t.currentFileLabel).toBe('R_00.EEX');
    t.hooks.onInstr?.([0, 0x0a, []]);
    expect(t.safe).toBe(false);
    expect(t.reason).toBe('장면 진행 중');
  });

  it('onFreeRoam(info)이 오면 safe=true, null이 오면(자유 행동 종료) false로 바뀐다', () => {
    const t = createSaveAvailabilityTracker({});
    t.hooks.onScenario?.(2, 'R_01.EEX');
    t.hooks.onInstr?.([10, 0x05, []]); // 장면 진행 중으로 false 전환
    expect(t.safe).toBe(false);
    t.hooks.onFreeRoam?.({ talkTargets: [{ personId: 1, label: null }] });
    expect(t.safe).toBe(true);
    expect(t.reason).toBe('마을 자유 행동 대기 중');
    t.hooks.onFreeRoam?.(null);
    expect(t.safe).toBe(false);
  });

  it('[g5-26 보강] onBattle(session, ...)이 켜져도 저장은 허용된다(원작처럼 전투 중 저장 가능 — scenarioN은 이미 그 S 파일) — 전투가 끝나면(onBattle(null,...)) 안전하지 않음으로 바뀐다(전후처리는 장면 진행 중과 같다)', () => {
    const t = createSaveAvailabilityTracker({});
    t.hooks.onFreeRoam?.({ talkTargets: [] });
    expect(t.safe).toBe(true);
    t.hooks.onBattle?.({} as never, null);
    expect(t.safe).toBe(true);
    expect(t.reason).toBe('전투 중');
    t.hooks.onBattle?.(null, null);
    expect(t.safe).toBe(false);
    expect(t.reason).toBe('장면 진행 중');
  });

  it('[버그 g5-26 회귀] 자유 행동 중 트리거(출진 확정 등)가 돌기 시작하면 onInstr가 와도 더 이상 안전하지 않다', () => {
    // runFreeRoamSection(executor.ts)은 session.sortie()/talkTo() 안에서 selectAndRun으로 트리거 본문을
    // 돌리는 동안에도 onFreeRoam(null)을 바로 부르지 않는다(그 방문 전체가 끝나야 온다) — 그래서 이 구간은
    // onInstr만으로 안전 여부를 판단해야 한다. 예전에는 reason이 '마을 자유 행동 대기 중'이면 onInstr가
    // 와도 safe를 내리지 않아, 출진 확정 트리거(SET_GAME_MODE→…→PLAY_BGM 정지→RETURN_TO_GAME)가 도는
    // 동안 "저장 가능"으로 잘못 남아 있었다(그 사이 저장하면 scenarioN이 아직 다음 S 파일로 안 넘어간
    // 값으로 찍혀, 불러오면 직전 R 파일 맨 처음=장 타이틀부터 다시 시작한다).
    const t = createSaveAvailabilityTracker({});
    t.hooks.onFreeRoam?.({ talkTargets: [{ personId: 0, label: null }] });
    expect(t.safe).toBe(true);
    t.hooks.onInstr?.([0, 0x08, []]); // SET_GAME_MODE(0) — 출진 확정 트리거의 첫 명령
    expect(t.safe).toBe(false);
    expect(t.reason).toBe('장면 진행 중');
  });

  it('[B15] 승리 뒤 저장 묻기(onSavePoint)는 안전 지점이고, 끝나면 다시 내려간다', () => {
    const t = createSaveAvailabilityTracker({});
    t.hooks.onScenario?.(3, 'S_01.EEX');
    t.hooks.onInstr?.([0, 0, []]);
    expect(t.safe).toBe(false);
    t.hooks.onSavePoint?.({ battleTitle: '사수관 전투' });
    expect(t.safe).toBe(true);
    expect(t.savePoint).toEqual({ battleTitle: '사수관 전투' });
    t.hooks.onSavePoint?.(null);
    expect(t.safe).toBe(false);
    expect(t.savePoint).toBeNull();
  });

  it('onHalt는 항상 safe=true(게임이 멈췄으니 되돌릴 상태가 없음)', () => {
    const t = createSaveAvailabilityTracker({});
    t.hooks.onInstr?.([0, 0, []]);
    t.hooks.onScenario?.(0, 'R_00.EEX');
    t.hooks.onInstr?.([0, 0, []]);
    expect(t.safe).toBe(false);
    t.hooks.onHalt?.('테스트 정지');
    expect(t.safe).toBe(true);
    expect(t.reason).toBe('정지됨(테스트 정지)');
  });

  it('원래 훅(inner)도 그대로 호출된다(디버거 패널 갱신이 끊기지 않아야 함)', () => {
    const calls: string[] = [];
    const inner: GameLoopHooks = {
      onScenario: (n, name) => calls.push(`scenario:${n}:${name}`),
      onInstr: () => calls.push('instr'),
      onFreeRoam: (info) => calls.push(`freeroam:${info ? 'on' : 'off'}`),
      onHalt: (r) => calls.push(`halt:${r}`),
    };
    const t = createSaveAvailabilityTracker(inner);
    t.hooks.onScenario?.(4, 'R_02.EEX');
    t.hooks.onInstr?.([0, 0, []]);
    t.hooks.onFreeRoam?.(null);
    t.hooks.onHalt?.('끝');
    expect(calls).toEqual(['scenario:4:R_02.EEX', 'instr', 'freeroam:off', 'halt:끝']);
  });

  it('onChange 구독자가 상태 변화마다 호출된다', () => {
    const t = createSaveAvailabilityTracker({});
    const seen: boolean[] = [];
    t.onChange((s) => seen.push(s.safe));
    t.hooks.onScenario?.(0, 'R_00.EEX'); // safe 유지(true)지만 set()을 거치므로 알림은 온다
    t.hooks.onInstr?.([0, 0, []]); // 시나리오 경계 -> 장면 진행 중(false)
    t.hooks.onFreeRoam?.({ talkTargets: [] }); // false -> true
    t.hooks.onFreeRoam?.(null); // true -> false
    expect(seen).toEqual([true, false, true, false]);
  });
});
