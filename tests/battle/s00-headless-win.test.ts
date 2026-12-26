// 마일스톤 5: S_00(영천 전투)을 조작된 시퀀스로 이겨 다음 R 파일로 이야기가 이어지는지(헤드리스).
// 승패를 미리 정하지 않는다 — battleDriver 가 첫 아군 페이즈에 장보(146)·장량(147)의 HP 를 0 으로 만들고 행동 끝을 알리면,
// 戦中処理 트리거(HP 0 → UNIT_WITHDRAW + flag50/51 → "張梁・張宝死亡時チェック" → END_BATTLE·flag 0/100/600·RETURN_TO_GAME)가
// 실제 전투 모델 위에서 차례로 돌고, 戦後処理 뒤 runGameLoop 이 n=2(R_01)로 넘어가야 한다.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { UnitStatus } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

/** R_01 부터는 읽지 못하게 막아 루프를 거기서 멈춘다(도달 여부만 본다). */
class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

describe.skipIf(!hasDataDir)('S_00 헤드리스 승리 → R_01 진행', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('장보·장량 HP 0 → 사망 퇴장 → 승리 확정 → 戦後処理 → scenarioN 2(R_01)', async () => {
    const state = new GameState();
    state.scenarioN = 1; // S_00
    const turnsSeen: number[] = [];
    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        turnsSeen.push(session.turn);
        if (session.turn !== 0) return;
        for (const id of [146, 147]) session.unitOfPerson(id)!.hp = 0;
        await controls.unitActionDone();
      },
    });
    const trace: string[] = [];
    const outcomes: string[] = [];
    const halts: string[] = [];
    let battleUnitsAtEnd: { id: number; status: number }[] = [];
    await runGameLoop(new StopAtR01(), renderer, state, {
      onScenario: (_n, name) => trace.push(name),
      onHalt: (r) => halts.push(r),
      onBattleEnd: (o) => {
        outcomes.push(o);
        battleUnitsAtEnd = [146, 147].map((id) => ({ id, status: state.battle!.unitOfPerson(id)!.status }));
      },
    });

    expect(outcomes).toEqual(['win']);
    expect(battleUnitsAtEnd).toEqual([
      // 원작 퇴장은 방식과 상관없이 상태 3(`0x4439d1` push 3 → `0x4452c0`).
      { id: 146, status: UnitStatus.Retreated },
      { id: 147, status: UnitStatus.Retreated },
    ]);
    expect(turnsSeen).toEqual([0]); // 첫 턴 안에서 끝났다(우군 페이즈 시작 트리거 검사에서 승리 확정)
    expect(state.flags[600]).toBe(true); // 승리 본문 FLAG_SET 600(스토리 플래그)
    expect(state.flags[100]).toBe(true);
    expect(renderer.calls.some((c) => c.method === 'showBattleResultOverlay')).toBe(false); // 승패를 묻지 않았다
    expect(trace).toEqual(['S_00.EEX', 'R_01.EEX']);
    expect(state.scenarioN).toBe(2);
    expect(halts).toEqual(['R_01.EEX을 찾을 수 없음']);
    expect(state.battle).toBeNull(); // gameLoop 이 S 파일 뒤에 비운다
    expect(state.battleOutcome).toBeNull();
  });
});
