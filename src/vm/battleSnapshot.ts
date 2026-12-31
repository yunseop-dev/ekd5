// 전투 중 저장·복원. 원작은 전투 중에도 그 자리를 그대로 저장한다(영상 366 s 「No. 3: … 사수관 전투 - (제 2턴)」, 저장 문자열
// 0x9311c 「%s - %s - (제%2d턴)」). 여기서는 BattleSession 과 세션에 딸린 상태를 JSON 으로 담고, 불러오면 戦前処理를 건너뛰고
// 아군 페이즈의 조작 대기부터 잇는다(executor.ts runFile/runBattleSection). 저장은 아군 조작 대기에서만 한다(saveContext.ts).
// 원본 SV*.E5S 포맷과는 무관한 재구현 전용 형식이다.
import { BattleSession, type BattlePhase } from '../battle/session.js';
import { GATE_KIND_MIN } from '../battle/types.js';
import type { BattleSetup, BattleUnit, DeployRecord, MapObject } from '../battle/types.js';
import { battleTitleFor } from '../scene/battleTitle.js';
import { TICK_MS } from '../scene/dialogLayout.js';
import type { BattleViewState, SceneRenderer } from '../scene/renderer.js';
import { showTargetArea, targetAreaOf, type TargetArea } from './battleMiscOps.js';
import type { GameState } from './state.js';
import { restoreUnitRefs, snapshotUnitRefs, type UnitRefsSnapshot } from './unitRefs.js';

export interface BattleSnapshot {
  /** 전투를 돌리던 파일의 시나리오 번호. state.scenarioN 은 SET_NEXT_SCENARIO 가 바꿀 수 있어 따로 둔다. */
  fileScenarioN: number;
  mapIndex: number;
  setup: BattleSetup;
  turn: number;
  phase: BattlePhase;
  baseLevel: number;
  /** 저장 순간의 난수 상태(기록용). 불러올 때는 쓰지 않는다 — 원작처럼 새로 뿌린다(restoreBattleSession). */
  rngSeed: number;
  units: BattleUnit[];
  /** 배치 레코드(SORTIE_POS 가 전투 중에 고친 자리 포함, 숨김 유닛이 나올 자리). 옛 세이브에는 없다. */
  deployRecords?: DeployRecord[];
  /** MAP_OBJECT 가 바꾼 지형까지 담은 격자. 지형 데이터 없이 돈 전투면 null. */
  terrain: number[] | null;
  mapObjects: MapObject[];
  targetArea: TargetArea | null;
  unitRefs: UnitRefsSnapshot;
  view: BattleViewState | null;
}

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

export function captureBattle(session: BattleSession, fileScenarioN: number, view: BattleViewState | null): BattleSnapshot {
  return clone({
    fileScenarioN,
    mapIndex: session.mapIndex,
    setup: session.setup,
    turn: session.turn,
    phase: session.phase,
    baseLevel: session.baseLevel,
    rngSeed: session.rng.getSeed(),
    units: session.units,
    deployRecords: session.deployRecords,
    terrain: session.grid ? Array.from(session.grid.terrain) : null,
    mapObjects: session.mapObjects,
    targetArea: targetAreaOf(session),
    unitRefs: snapshotUnitRefs(session),
    view,
  });
}

/** 스냅샷에서 세션을 다시 만든다. 마스터 데이터(state.persons 등)는 미리 읽혀 있어야 한다(gameLoop ensureBattleData). */
export function restoreBattleSession(snapshot: BattleSnapshot, state: GameState): BattleSession {
  const data = clone(snapshot);
  const session = BattleSession.create({
    records: [],
    setup: data.setup,
    mapIndex: data.mapIndex,
    grid: state.battleGrids?.[data.mapIndex] ?? null,
    persons: state.persons,
    classes: state.classes,
    moveTable: state.moveTable,
    items: state.items,
    tactics: state.tactics,
    partyBag: state.itemBag,
  });
  session.units.splice(0, session.units.length, ...data.units);
  if (data.deployRecords) session.deployRecords.splice(0, session.deployRecords.length, ...data.deployRecords);
  session.turn = data.turn;
  session.shownTurn = data.turn;
  session.phase = data.phase;
  (session as { baseLevel: number }).baseLevel = data.baseLevel;
  // 원작은 난수 씨앗(`0x4995dc`)을 저장하지 않고, 전투 모드(3)에 들어올 때마다 — 불러오기 포함 — GetTickCount() % 0x7FFFFFFF 로 새로
  // 뿌린다(`0x42e8b8`~`0x42e8cb` → Rand_Seed `0x482060`). 그래서 같은 세이브에서 같은 조작을 해도 불러올 때마다 결과가 다르다.
  // rngSeed 는 옛 세이브 호환으로 계속 적어 두지만 쓰지 않는다. 테스트 훅(nextBattleSeed)이 있으면 그 값.
  session.rng.setSeed(state.nextBattleSeed ?? (Date.now() % 0x7fffffff));
  if (data.terrain && session.grid) session.grid.terrain.set(data.terrain);
  session.mapObjects.push(...data.mapObjects);
  // 원작은 맵 그림을 저장하지 않고, 맵을 다시 읽은 뒤 표(`0x4be499`)에 남은 오브젝트만 다시 그린다(`0x44e1df` → `0x458dc6`, 종류·2 − 8).
  for (const o of data.mapObjects) if (o.kind >= GATE_KIND_MIN) session.drawGate(o.x, o.y, o.kind * 2 - 8);
  const t = data.targetArea;
  if (t) showTargetArea(session, t.x1, t.y1, t.x2, t.y2, t.persistent ? 0 : 1);
  restoreUnitRefs(session, data.unitRefs);
  return session;
}

/** 불러온 전투를 화면에 올린다(戦前処理의 SCENE_SETUP 모드 3 이 하던 일). */
export async function resumeBattle(
  snapshot: BattleSnapshot,
  state: GameState,
  renderer: SceneRenderer,
  legacyConditions?: (shown: string | undefined) => string | undefined,
): Promise<BattleSession> {
  const session = restoreBattleSession(snapshot, state);
  state.battle = session;
  // 불러올 때도 전투 준비 화면이 나온다(`0x44f0e9`). 맵이 다 그려진 뒤 밝아지고, 저장된 BGM 을 건 다음 5틱.
  const view = snapshot.view;
  try {
    await renderer.battleTitleCard?.(battleTitleFor(session.mapIndex, state.battleNames), true);
    await renderer.beginBattle(session);
    await renderer.sceneSetup(3, [0, 0, 0, 0]);
    if (view) {
      // 0x19 글은 늘 「승리조건」으로 시작한다(모든 S 파일). 아니면 0x1a 의 짧은 글을 담던 옛 저장이다.
      const conditions = view.conditions?.startsWith('승리조건') ? view.conditions : legacyConditions?.(view.conditions);
      renderer.restoreBattleView?.({ ...view, conditions });
    }
    await renderer.fadeIn();
  } finally {
    renderer.battleResumed?.(); // 준비 소리를 멈춘다(`0x44f3fe`)
  }
  if (view && view.bgm >= 0) renderer.playBgm(view.bgm);
  await renderer.wait(5 * TICK_MS);
  return session;
}
