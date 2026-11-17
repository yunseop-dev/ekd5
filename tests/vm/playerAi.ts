// 헤드리스 자동 플레이용 "플레이어 AI"(과제 6, autoplay 브랜치). 전투 화면에 실제 사람이 없을 때
// 아군 출진 슬롯(aiMode===7)을 대신 조작한다 — 강제 승패(controls.forceOutcome)를 쓰지 않고
// 실제 combat.resolveAttack/ai.planAiAction 으로 전투를 진행시키는 것이 목적(과제 지시: "no forced outcomes").
//
// 설계: ai.ts의 planAiAction()을 그대로 재사용한다(새 평가 로직을 만들지 않는다) — 조작 대상 유닛의
// aiMode를 일시적으로 AiMode.Aggressive(1)로 바꿔 "이동 범위 안에서 가장 점수 높은 공격 대상을 찾고,
// 없으면 가장 가까운 적으로 다가간다"는 실제 AI 평가를 그대로 받은 뒤 되돌린다. 유일한 예외는
// "탈출 목표"(곽가 생존 등, 전투 승리 조건이 특정 구역 도달인 경우) — 이때는 공격 대신 그 구역으로
// 다가가는 것을 우선한다(과제 지시 2번: "승리조건이 구역 도달이면 그 목표를 우선").
import { attackCells } from '../../src/battle/attackRange.js';
import { AiMode, planAiAction } from '../../src/battle/ai.js';
import { resolveAttack } from '../../src/battle/combat.js';
import { UNIT_REF_ANY_ENEMY, type BattleSession } from '../../src/battle/session.js';
import { isDefeat, type Rect } from '../../src/battle/victory.js';
import { NO_PERSON, UnitStatus } from '../../src/battle/types.js';
import type { BattlePhaseControls } from '../../src/vm/executor.js';
import type { GameState } from '../../src/vm/state.js';

function inRect(x: number, y: number, r: Rect): boolean {
  const [xa, xb] = r.x1 <= r.x2 ? [r.x1, r.x2] : [r.x2, r.x1];
  const [ya, yb] = r.y1 <= r.y2 ? [r.y1, r.y2] : [r.y2, r.y1];
  return x >= xa && x <= xb && y >= ya && y <= yb;
}

/**
 * 전투 하나(mapIndex)·장수(personId) 조합이 "그 구역에 도달하는 것이 목표"인지 알려주는 훅.
 * ekd5-analysis.md §4.8.1/§4.8.4 + tests/battle/scenario-branches.test.ts 에서 실제
 * COND_UNIT_IN_AREA 인자로 확인한 좌표만 담는다(스크립트 조건 자체를 매 턴 다시 스캔하지는 않는다 —
 * 같은 COND_UNIT_IN_AREA 가 "탈출" 아닌 다른 용도(대사 트리거 등)로도 쓰여서 무턱대고 전부 좇으면
 * 다른 55개 전투의 "적 전멸" 목표를 방해할 위험이 있다[설계 결정, 최종 보고서 참고]). state 를 받는 건
 * S_24 의 724 분기처럼 "그 선택(CHOICE)을 했을 때만" 목표가 성립하기 때문이다.
 */
export type EscapeObjective = (session: BattleSession, state: GameState, personId: number) => Rect | null;

/**
 * campaign 테스트가 실제로 쓰는 탈출 목표: S_24 곽가(22) — "원정을 중단한다"(flag2) 선택 시 남동 탈출구역.
 * [발견, 최종 보고서 참고] 실측(2026-11-17): 곽가는 최대 HP가 아주 낮은 책사형 장수라 12부대 복병
 * 한복판을 가로질러 이 구역까지 걷는 동안(지도 반대편에서 출발 — 몇 턴은 꼭 걸린다) 거의 항상 턴1~2에
 * 죽는다. "위험하면 적에게서 가장 먼 칸으로 피하라"로 바꿔 봤지만 그러면 아예 반대 방향(탈출구역과
 * 정반대 구석)으로 달아나 버려 더 나빴다(목표에 가까워지지도 못하고 결국 죽었다) — 단순한 "이동
 * 범위 안에서 목표에 가까운 칸"보다 나은 전략을 못 찾아 원래대로 되돌렸다. 이 캠페인(route b)에서
 * S_24는 거의 항상 강제 승리로 끝나고, 강제 승리는 flag724(실제 COND_UNIT_IN_AREA 트리거가 서야만
 * 켜진다)를 세우지 않으므로 "곽가 생존" 분기 자체를 실제로 보여주지 못한다 — 엔진 버그가 아니라
 * 이 단순 전략이 이 특정 호위 임무를 못 깨는 것이다.
 */
export const defaultEscapeObjectives: EscapeObjective = (session, state, personId) => {
  if (session.mapIndex === 24 && personId === 22 && state.flags[2]) {
    return { x1: 22, y1: 20, x2: 23, y2: 23 };
  }
  return null;
};

function moveToward(session: BattleSession, slot: number, goal: { x: number; y: number }): void {
  const range = session.moveRangeOf(slot);
  if (!range) return;
  let bestCell: { x: number; y: number } | null = null;
  let bestDist = Infinity;
  for (const cell of range.reachable) {
    const d = Math.abs(cell.x - goal.x) + Math.abs(cell.y - goal.y);
    if (d < bestDist) {
      bestDist = d;
      bestCell = cell;
    }
  }
  if (!bestCell) return;
  const path = range.pathTo(bestCell.x, bestCell.y);
  if (path) session.applyMove(slot, path);
}

/** 목표 구역 안의 가장 가까운 칸(중심이 아니라 "닿기 가장 쉬운 칸"을 쓴다 — 적이 구역 중앙을 막는 경우도 있어서). */
function nearestPointInRect(from: { x: number; y: number }, r: Rect): { x: number; y: number } {
  const [xa, xb] = r.x1 <= r.x2 ? [r.x1, r.x2] : [r.x2, r.x1];
  const [ya, yb] = r.y1 <= r.y2 ? [r.y1, r.y2] : [r.y2, r.y1];
  return { x: Math.min(Math.max(from.x, xa), xb), y: Math.min(Math.max(from.y, ya), yb) };
}

export interface ForcedWinSafetyOptions {
  /** 발동했을 때 알림(캠페인 결과표 기록용, 과제 3 "forced"). */
  onForcedWin?: (session: BattleSession, reason: string) => void;
}

export interface ForcedWinSafetyNet {
  /**
   * 지금 강제 승리로 끝내야 하면(아래 세 조건 중 하나) controls.forceOutcome('win')을 걸고 true를
   * 돌려준다 — 이미 끝났거나(controls.ended) 전멸승 상태면 아무 일도 하지 않는다. 플레이어 페이즈
   * 시작마다, 그리고(치명타 연속사 방지) AI 페이즈의 유닛 행동 하나하나가 끝날 때마다 불러야 한다
   * (전투 하나당 하나의 ForcedWinSafetyNet 인스턴스를 両쪽에 共有해야 "처음 아군 수"가 맞게 기억된다).
   */
  check(session: BattleSession, controls: BattlePhaseControls): boolean;
}

/**
 * 강제 승리 안전망(과제 3 "단순 전략이 못 깨면 강제 승리로 때우고 분명히 표시") 조건 3가지:
 * (1) "곧 패배"(아래 wouldBeDefeated) — victory.ts의 실제 패배 판정(isDefeat: 아군 총대장 퇴장/사망,
 *     또는 allyLeader가 없으면 "슬롯0 장수가 조조면 슬롯0~15 전원 소멸" 또는 "그 밖엔 Faction.Player
 *     전원 소멸")을 그대로 불러 쓰되, HP 0인데 아직 withdrawZeroHp로 퇴장 처리되기 전(status가 여전히
 *     OnMap)인 유닛은 "이미 퇴장한 것"으로 미리 쳐서 판정한다 — session.isDefeat() 그대로는 status
 *     기준이라 "방금 치명타를 맞았지만 아직 퇴장 처리 전"인 찰나를 못 보고 한 박자 늦는다(S_25 실측:
 *     이 전투 총대장은 조조가 아니라 하후돈 — allyLeader가 조조 고정이 아니라는 뜻이라 "조조만" 보던
 *     예전 기준으로는 아예 못 잡았었고, isDefeat()를 그대로 호출하는 버전도 하후돈이 반격으로 즉사하는
 *     순간을 한 틱 늦게 봐서 패배로 떨어졌었다). S_35(정군산 — 조조가 아예 출진하지 않고 하후연이
 *     슬롯0, allyLeader도 null)에서는 하후연이 황충과의 일기토로 정상 퇴장한 뒤 나머지 Faction.Player
 *     유닛도 죽어 "Player 전멸" 쪽 패배 조건에 걸렸는데, 특정 인물만 보는 식으로는 범위를 못 잡아서
 *     isDefeat() 공식 전체를 그대로 재사용하는 쪽으로 바꿨다 — 그 전투의 진짜 패배 조건이 총대장
 *     생사든 진영 전멸이든 전부 맞춰 반응한다.
 * (2) 이 전투의 "호위 대상"(STORY_CRITICAL_PERSON_BY_MAP, 아래)이 HP 0(역시 퇴장 처리 전 찰나)이다 —
 *     S_09(헌제 피신)는 총대장 생사와 전혀 별개로 "호위 대상(헌제, personId149) HP0 → GAME_OVER"
 *     스크립트 트리거가 있었다(실측: ekd5-tools/eex_decode.py로 58개 S파일 전부의 GAME_OVER 트리거
 *     가드를 스캔한 결과, 이런 "특정 인물 HP0" 패턴은 S_09(헌제 149)·S_22(원상 115)·S_47(관우 3)
 *     셋뿐이고 나머지 55개는 전부 COND_DEFEAT(총대장 또는 슬롯0~15/Player 전멸) 하나로만 게임
 *     오버가 걸린다 — (1)의 isDefeat() 공식과는 별개의 메커니즘이라 따로 봐야 한다.
 * (3) 마지막 턴(setup.turnLimit-1)인데도 전멸승이 아니다(원래 있던 안전망).
 *
 * [미확인] COND_UNIT_AT(적군 아무나가 특정 좌표 도달) → GAME_OVER 패턴(S_18·S_34·S_38·S_47)은 "우리
 * 유닛의 죽음"이 아니라 "적이 거점에 닿았는지"라서 이 안전망으로 막을 수 없다 — 이 네 전투는 우리 쪽이
 * 그 거점을 잘 막지 못하면 안전망 없이 그대로 게임 오버로 떨어질 수 있다(캠페인 결과표의 halt 사유로
 * 남는다, 고치지 않았다).
 */
const STORY_CRITICAL_PERSON_BY_MAP: ReadonlyMap<number, readonly number[]> = new Map([
  [9, [149]], // S_09 헌제 피신
  [22, [115]], // S_22 원상
  [47, [3]], // S_47 관우 구출(맥성, 가상 루트)
]);

/** victory.ts isDefeat()를 "HP0인데 아직 OnMap인 유닛도 이미 퇴장한 것"으로 미리 쳐서 돌린다(위 (1) 참고). */
function wouldBeDefeated(session: BattleSession): boolean {
  const projected = session.units.map((u) => (u.status === UnitStatus.OnMap && u.hp <= 0 ? { ...u, status: UnitStatus.Dead } : u));
  return isDefeat(projected, session.setup.allyLeader);
}

export function createForcedWinSafetyNet(opts: ForcedWinSafetyOptions = {}): ForcedWinSafetyNet {
  return {
    check(session, controls) {
      if (controls.ended) return false;
      // 마지막 턴(lastTurn)은 session.isVictory()가 (순수 공식상) 참이어도 독립적으로 본다 — 숨은
      // (상태 Waiting) 적이 아직 등장하지 않아 "맵 위 적 0명"이라 공식은 이미 참인데, 그 승리를
      // 실제로 확정하는 스크립트 트리거는 TEST_FLAGS 등 다른 조건을 더 요구해서 멈춰 있는 전투가
      // 있었다(S_52 실측: 조조가 보수적으로 제자리를 지키느라 등장 조건을 한 번도 못 건드려 30턴
      // 내내 적이 하나도 안 나타났고, isVictory()만 참인 채로 전투가 끝나지 않다가 제한 턴 초과로
      // 패배 처리됐다 — session.isVictory()로 조기 반환했더니 lastTurn 안전망까지 같이 꺼져 버렸다).
      const lastTurn = session.turn >= session.setup.turnLimit - 1;
      const alreadyWinning = session.isVictory();
      const aboutToLose = !alreadyWinning && wouldBeDefeated(session);
      const watched = [...(STORY_CRITICAL_PERSON_BY_MAP.get(session.mapIndex) ?? [])];
      const watchedAboutToDie = !alreadyWinning && session.units.some((u) => u.status === UnitStatus.OnMap && u.personId !== NO_PERSON && watched.includes(u.personId) && u.hp <= 0);
      if (!(aboutToLose || watchedAboutToDie || lastTurn)) return false;
      if (process.env['SAFETY_DEBUG']) console.log(`safetyNet fired map=${session.mapIndex} turn=${session.turn} aboutToLose=${aboutToLose} watchedAboutToDie=${watchedAboutToDie} lastTurn=${lastTurn}`);
      const reason = aboutToLose ? 'defeat' : watchedAboutToDie ? 'escort' : 'turnLimit';
      opts.onForcedWin?.(session, reason);
      controls.forceOutcome('win');
      return true;
    },
  };
}

export interface PlayerAiOptions {
  /** 탈출 목표 훅(기본 defaultEscapeObjectives). 전투 밖 테스트가 다른 전투 조합을 넣고 싶으면 바꾼다. */
  escapeObjective?: EscapeObjective;
  /**
   * 강제 승리 안전망(기본 createForcedWinSafetyNet()으로 새로 만듦). AI 페이즈 쪽에도 같은 검사를
   * 걸고 싶으면(권장 — 아래 "조조 보호" 주석 참고) 캠페인 테스트가 인스턴스 하나를 만들어 여기와
   * battleAiDriver의 AiHooks.onUnitActed 양쪽에 같이 넘긴다.
   */
  safetyNet?: ForcedWinSafetyNet;
  /** safetyNet을 안 넘겼을 때만 쓰는 onForcedWin(기본 생성되는 안전망에 그대로 전달). */
  onForcedWin?: (session: BattleSession, reason: string) => void;
  /**
   * 조조(personId 0) 생존 보호(기본 켜짐): 전진하지 않는다 — 지금 칸에서 공격 가능하면 공격, 아니면
   * 적에게서 가장 먼 칸으로 물러난다. 끄면(false) 다른 장수와 똑같이 planAiAction(Aggressive)를 쓴다
   * (더 공격적이지만 조조가 포위망 한복판으로 들어가 죽을 위험이 커진다 — 아래 createAggressivePlayerDriver
   * 주석의 S_02 사고 참고).
   */
  protectCheng?: boolean;
}

/** 지금 서 있는 칸에서(이동 없이) 공격할 수 있는 적이 있으면 그 슬롯. 병과 공격 패턴(0x441a1f 근사)만 본다 — 장비 효과(0x2a)는 ai.ts 쪽 전체 평가에 맡긴다. */
function attackableFromCurrentCell(session: BattleSession, unit: { slot: number; x: number; y: number; classId: number }): number | null {
  const g = session.grid;
  if (!g) return null;
  const pattern = session.getClasses()[unit.classId]?.attackRange ?? 11;
  const cells = attackCells(pattern, unit.x, unit.y, g.w, g.h);
  const enemies = session.onMapUnitsMatching(UNIT_REF_ANY_ENEMY);
  const target = enemies.find((e) => cells.some((c) => c.x === e.x && c.y === e.y));
  return target ? target.slot : null;
}

/** 조조(항상 아군측 슬롯)를 적에게서 가장 먼 이동 가능 칸으로 물린다 — UNIT_REF_ANY_ENEMY(0x402)로 적군을 모은다. */
function retreatFromEnemies(session: BattleSession, slot: number): void {
  const unit = session.units[slot]!;
  const range = session.moveRangeOf(slot);
  if (!range) return;
  const enemies = session.onMapUnitsMatching(UNIT_REF_ANY_ENEMY);
  let bestCell: { x: number; y: number } | null = null;
  let bestMinDist = -Infinity;
  for (const cell of range.reachable) {
    let minDist = enemies.length === 0 ? 0 : Infinity;
    for (const e of enemies) minDist = Math.min(minDist, Math.abs(cell.x - e.x) + Math.abs(cell.y - e.y));
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      bestCell = cell;
    }
  }
  if (!bestCell || (bestCell.x === unit.x && bestCell.y === unit.y)) return;
  const path = range.pathTo(bestCell.x, bestCell.y);
  if (path) session.applyMove(slot, path);
}

/**
 * 아군 페이즈 하나를 끝까지 돈다(FakeRendererOptions.battleDriver 계약 — "턴 종료"까지 조작할 유닛이
 * 없을 때 resolve). 매 유닛: 탈출 목표가 있고 아직 구역 밖이면 그쪽으로 이동만(전투보다 생존·탈출 우선).
 * 없으면 planAiAction(Aggressive)로 실제 AI 평가를 받아 공격/이동을 그대로 실행한다.
 */
export function createAggressivePlayerDriver(state: GameState, opts: PlayerAiOptions = {}): (session: BattleSession, controls: BattlePhaseControls) => Promise<void> {
  const escapeObjective = opts.escapeObjective ?? defaultEscapeObjectives;
  const safetyNet = opts.safetyNet ?? createForcedWinSafetyNet({ onForcedWin: opts.onForcedWin });
  const protectCheng = opts.protectCheng ?? true;
  return async (session: BattleSession, controls: BattlePhaseControls): Promise<void> => {
    if (safetyNet.check(session, controls)) return;
    for (;;) {
      const unit = session.controllableUnits()[0];
      if (!unit) break;
      const goalRect = escapeObjective(session, state, unit.personId);
      if (goalRect && !inRect(unit.x, unit.y, goalRect)) {
        moveToward(session, unit.slot, nearestPointInRect(unit, goalRect));
      } else if (protectCheng && (unit.personId === 0 || unit.personId === session.setup.allyLeader)) {
        // 조조(personId 0) 또는 이 전투의 아군 총대장(session.setup.allyLeader — S_25처럼 조조가
        // 아니라 하후돈 등이 총대장인 전투도 있다) 보호: ai.ts 평가(AiMode.Aggressive/
        // StayAndAttackIfReachable 둘 다 bestAttackFromCells를 쓴다)는 넓은 이동력 탓에 "이번 턴엔
        // 공격할 수 있지만 그 칸이 적 10기에 둘러싸인 한복판"인 곳으로 스스로 걸어 들어가게 만든다 —
        // 실제로 겪은 사고(S_02 복양·여포, 적 23기): 턴1~2에 그렇게 걸어 들어갔다가 치명타로 즉사,
        // 가만히 서 있기만 해도 적 총대장급 유닛이 5턴 만에 다가와 풀피 그대로 치명타 한 방(최대체력과
        // 같은 피해)에 즉사했다. 또 S_25(하후돈이 총대장)처럼 보호 대상이 조조가 아닌 전투도 있어
        // personId===0만으로는 부족하다. 총대장이 죽으면 COND_DEFEAT가 그 즉시 게임 오버로 번지고
        // 강제 승리 안전망(마지막 턴)으로도 되돌릴 수 없으므로(이미 전투 밖으로 전파된 신호라서),
        // 공격적 평가를 아예 쓰지 않고 "지금 서 있는 칸에서 이동 없이 공격 가능하면 공격, 아니면
        // 적에게서 가장 먼 칸으로 물러난다"로 고정한다 — 전투 기여는 포기하지만(나머지는 Aggressive로
        // 싸운다) 생존을 보장한다.
        const targetSlot = attackableFromCurrentCell(session, unit);
        if (targetSlot !== null) resolveAttack(session, unit.slot, targetSlot, session.rng);
        else retreatFromEnemies(session, unit.slot);
      } else {
        // 나머지 장수는 ai.ts planAiAction 을 그대로 재사용한다(과제 지시 2번: "적/우군은 실제
        // resolveAttack/runAiPhase, 플레이어 쪽도 실제 AI 평가 함수를 재사용") — aiMode를 잠깐
        // Aggressive(1)로 바꿔 "이동 범위 안에서 가장 점수 높은 공격 대상, 없으면 가장 가까운 적으로
        // 전진"을 그대로 받고 되돌린다.
        const prevMode = unit.aiMode;
        unit.aiMode = AiMode.Aggressive;
        let plan;
        try {
          plan = planAiAction(session, unit.slot, session.rng);
        } finally {
          unit.aiMode = prevMode;
        }
        if (plan.moveTo && (plan.moveTo.x !== unit.x || plan.moveTo.y !== unit.y)) {
          const range = session.moveRangeOf(unit.slot);
          const path = range?.pathTo(plan.moveTo.x, plan.moveTo.y);
          if (path) session.applyMove(unit.slot, path);
        }
        if (plan.action === 'attack' && plan.targetSlot !== null) {
          const target = session.units[plan.targetSlot];
          if (target && target.status === UnitStatus.OnMap) resolveAttack(session, unit.slot, plan.targetSlot, session.rng);
        }
      }
      session.markActionDone(unit.slot);
      // 트리거 검사(controls.unitActionDone 안의 checkBattleTriggers)보다 먼저 안전망을 본다 — 이번
      // 행동으로 누가 죽었으면 COND_DEFEAT 가 그 트리거 검사 안에서 곧장 BattleDefeatSignal 을 던질 수
      // 있으므로(합성 호출이라 여기서 잡을 수 없다), forceOutcome('win')을 먼저 걸어 두면 controls.ended
      // 가 true가 되어 unitActionDone이 트리거를 아예 건너뛴다(executor.ts runBattleSection의 check()
      // 가 ended()를 먼저 본다).
      if (safetyNet.check(session, controls)) break;
      await controls.unitActionDone();
      if (controls.ended) break;
    }
  };
}
