// saveAvailability.ts: GameLoopHooks를 감싸 "지금 세이브해도 안전한지"를 추적하는 로직 검증.
// ekd5-scene-notes.md 9.0 "메뉴·툴바" 표 근거: 원작은 게임 모드 ≠ 0(자유 행동) 때만 파일 메뉴(저장 등)가
// 활성화된다. 이 재구현은 자유 행동 대기(onFreeRoam) + 시나리오 파일 경계(onScenario 직후, 첫 명령 전)
// + 정지(onHalt) 상태를 안전 지점으로 본다. 실제 게임 루프 없이 훅을 직접 호출해 전이를 확인한다.
import { describe, expect, it } from 'vitest';
import { createSaveAvailabilityTracker } from '../../src/app/saveAvailability.js';
import type { GameLoopHooks } from '../../src/app/gameLoop.js';

describe('createSaveAvailabilityTracker', () => {
  it('시작 시 safe=true(아직 아무 파일도 안 돈 상태)', () => {
    const t = createSaveAvailabilityTracker({});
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

  it('onBattle(session, ...)이 켜지면 전투 중이라 false — 전투 끝(onBattle(null,...))으로는 safe를 복구하지 않는다(다음 onScenario/onFreeRoam을 기다림)', () => {
    const t = createSaveAvailabilityTracker({});
    t.hooks.onFreeRoam?.({ talkTargets: [] });
    expect(t.safe).toBe(true);
    t.hooks.onBattle?.({} as never, null);
    expect(t.safe).toBe(false);
    expect(t.reason).toBe('전투 중');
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
