// phase 2b 6번 요구사항: S_00(영천 전투)를 "강제 승리"가 아니라 실제 combat.ts/battleActions.ts 로 이긴다.
// 드라이버는 조조(id0)로 가장 가까운 적(장보146·장량147)을 향해 이동 범위 안에서 공격 가능한 칸을 고르면
// 공격하고, 아니면 다가간다("단순한 플레이어 전략"). AI 페이즈(우군·적군 둘 다)는 battleActions.runAiPhase
// 로 실제로 돌린다 — 우군(관군) NPC 가 실제로 적을 공격해 HP 가 깎인다(탐색 스크립트로 확인:
// S_00 2턴 아군 페이즈 시작 트리거가 맵 위 적 전원을 혼란(8)시키므로 물리 명중은 항상 100%라 안정적이다).
// 전투가 자연스럽게 끝나면(강제 아님) 다음 R 파일(R_01)로 이어지고, 장수(≤25, 조조=0) 경험치가
// state.personProgress 에 남는다(executor.ts persistBattleProgress).
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { runAiPhase } from '../../src/battle/battleActions.js';
import { attackCells } from '../../src/battle/attackRange.js';
import { resolveAttack } from '../../src/battle/combat.js';
import type { BattleSession } from '../../src/battle/session.js';
import { UnitStatus } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import type { BattlePhaseControls } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

/** R_01 부터는 읽지 못하게 막아 루프를 거기서 멈춘다(도달 여부만 본다) — s00-headless-win.test.ts 와 같은 방식. */
class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

const ENEMY_LEADER_IDS = [146, 147]; // 장보·장량(BATTLE_CONDITIONS "1. 장보와 장량의 사망").

/** "단순한 플레이어 전략": 조조로 가장 가까운 목표를 향해 다가가고, 공격 범위 안에 들면 공격한다. */
async function driveChengAttack(session: BattleSession, controls: BattlePhaseControls): Promise<void> {
  const cheng = session.unitOfPerson(0);
  if (!cheng || cheng.status !== UnitStatus.OnMap || cheng.aiMode !== 7) return; // 아직 등장 전(戦前処理 연출 중).
  const targets = ENEMY_LEADER_IDS.map((id) => session.unitOfPerson(id)).filter((u) => u && u.status === UnitStatus.OnMap) as NonNullable<ReturnType<typeof session.unitOfPerson>>[];
  if (targets.length === 0) {
    session.markActionDone(cheng.slot);
    await controls.unitActionDone();
    return;
  }
  const range = session.moveRangeOf(cheng.slot);
  const g = session.grid;
  if (!range || !g) return;
  let bestCell: { x: number; y: number } | null = null;
  let bestTarget: NonNullable<ReturnType<typeof session.unitOfPerson>> | null = null;
  for (const cell of range.reachable) {
    const cells = attackCells(0, cell.x, cell.y, g.w, g.h); // 조조(군주계) 공격 패턴 0 = 상하좌우 1칸.
    for (const t of targets) {
      if (cells.some((c) => c.x === t.x && c.y === t.y)) {
        bestCell = cell;
        bestTarget = t;
        break;
      }
    }
    if (bestTarget) break;
  }
  if (bestCell && bestTarget) {
    const path = range.pathTo(bestCell.x, bestCell.y);
    if (path) session.applyMove(cheng.slot, path);
    resolveAttack(session, cheng.slot, bestTarget.slot, session.rng);
  } else {
    let goal: { x: number; y: number } | null = null;
    let bestDist = Infinity;
    for (const cell of range.reachable) {
      for (const t of targets) {
        const d = Math.abs(cell.x - t.x) + Math.abs(cell.y - t.y);
        if (d < bestDist) {
          bestDist = d;
          goal = cell;
        }
      }
    }
    if (goal) {
      const path = range.pathTo(goal.x, goal.y);
      if (path) session.applyMove(cheng.slot, path);
    }
  }
  session.markActionDone(cheng.slot);
  await controls.unitActionDone();
}

describe.skipIf(!hasDataDir)('S_00 실전투(강제 승리 아님) → R_01 진행', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('조조의 실제 공격 + 실제 AI(우군·적군)만으로 제한 턴(20) 안에 이기고, 경험치가 영속화되며, 다음 장면(R_01)으로 이어진다', async () => {
    const state = new GameState();
    state.scenarioN = 1; // S_00
    // 명시적 시드(state.ts nextBattleSeed) — 기본값(Date.now() 기반)은 실행마다 달라져 공격 명중/피해가
    // 바뀌고, 드물게(8번에 1번 안팎, 혼란 상태라 명중은 항상 100%지만 필살/피해 분산은 그대로 남는다)
    // 20턴 안에 못 끝나거나 조조가 한 번도 공격하지 못하는 조합이 나왔다(플레이키 원인). 시드를 고정해
    // 이 테스트 하나는 결정적으로 돈다 — 프로덕션 기본값(비결정적)은 그대로 둔다(아래 20회 반복 주석 참고).
    state.nextBattleSeed = 0xc0ffee;
    const turnsSeen: number[] = [];
    const strikesLogged: { hit: boolean; damage: number }[] = [];
    const renderer = new FakeRenderer({
      battleDriver: async (session, controls) => {
        turnsSeen.push(session.turn);
        await driveChengAttack(session, controls);
      },
      battleAiDriver: async (session, kind, controls) => {
        await runAiPhase(session, kind, {
          onAttack: (r) => {
            for (const strike of r.strikes) strikesLogged.push({ hit: strike.hit, damage: strike.damage });
          },
          onUnitActed: async () => {
            await controls.unitActionDone();
          },
        });
      },
    });
    const outcomes: string[] = [];
    let leadersAtEnd: { id: number; status: number }[] = [];
    await runGameLoop(new StopAtR01(), renderer, state, {
      onBattleEnd: (o) => {
        outcomes.push(o);
        leadersAtEnd = ENEMY_LEADER_IDS.map((id) => ({ id, status: state.battle!.unitOfPerson(id)!.status }));
      },
    });

    // 강제 승리(forceOutcome/showBattleResultOverlay)를 전혀 쓰지 않았다 — 실제 전투 모델이 승리를 냈다.
    expect(renderer.calls.some((c) => c.method === 'showBattleResultOverlay')).toBe(false);
    expect(outcomes).toEqual(['win']);
    // 장보·장량이 실제로 죽거나(전투 중 HP0) 퇴각했다(COND_VICTORY 성립 경로).
    for (const l of leadersAtEnd) expect([UnitStatus.Dead, UnitStatus.Retreated]).toContain(l.status);
    // 제한 턴(20) 안에 끝났고, 최소 한 턴은 조조가 직접 조작됐다.
    expect(turnsSeen.length).toBeGreaterThan(0);
    expect(Math.max(...turnsSeen)).toBeLessThan(20);
    // 실제 공격이 최소 한 번 이상 일어났고(AI 쪽), 명중/피해 수치가 난수·공식에서 나온 실제 값이다(0 또는
    // 음수가 아님 — 강제로 HP 를 꽂아 넣은 게 아니라 resolveAttack 이 계산했다는 간접 증거).
    expect(strikesLogged.length).toBeGreaterThan(0);
    expect(strikesLogged.some((s) => s.hit && s.damage > 0)).toBe(true);
    // 이야기가 R_01 로 이어졌다(s00-headless-win.test.ts 와 같은 흐름).
    expect(state.scenarioN).toBe(2);
    // 경험치 영속화(phase 2b): 조조(id0, ≤25)가 실제로 공격했으므로 경험치가 남아야 한다.
    const chengProgress = state.personProgress.get(0);
    expect(chengProgress).toBeDefined();
    expect(chengProgress!.level >= 1 && chengProgress!.exp >= 0).toBe(true);
    expect(chengProgress!.level > 1 || chengProgress!.exp > 0).toBe(true); // 전혀 성장이 없지는 않았다.
    // 적(personId>25)은 경험치 영속화 대상이 아니다(formula-notes 0.6 가드).
    expect(state.personProgress.has(146)).toBe(false);
  }, 20000);
});
