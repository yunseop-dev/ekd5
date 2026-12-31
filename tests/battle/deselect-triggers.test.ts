// 행동 없이 유닛을 놓아도(이동할 칸 고르기 취소·행동 메뉴 취소·적·우군 살펴보기 끝) 트리거를 한 번 본다: `0x43fef3` 뒤 `0x4504b7` →
// `0x45d5f7` → `0x44e658`. HP 0 퇴장과 둘째 검사는 건너뛴다(`0x45063a`). 화면은 띄우지 않고 PixiRenderer 의 메서드를 가짜 this 로 부른다.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Container, Graphics } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BattleSession } from '../../src/battle/session.js';
import { Ailment, UnitStatus } from '../../src/battle/types.js';
import { loadHexzmap } from '../../src/data/battleMap.js';
import { section, sections, type Trigger } from '../../src/data/eex.js';
import { parseMaster } from '../../src/data/master.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import { type BattlePhaseControls, runBattleSection, runSection } from '../../src/vm/executor.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';
import { setup, type Setup } from './resultSetup.js';

type Any = Record<string, any>;
const proto = PixiRenderer.prototype as unknown as Any;
const FLAG = 200;

/** HP 가 50 미만이면 도는 트리거. once 면 플래그를 세워 다시 돌지 않는다. */
const hpTrigger = (person: number, body: Trigger['body']): Trigger => ({
  at: 0,
  label: 'hp',
  conds: [
    [0, 0x36, [[2, person], [35, 7], [4, 50], [36, 1]]],
    [0, 0x05, [[53, 0], [53, 1], FLAG]],
  ],
  body: [...body, [0, 0x0b, [[4, FLAG], [39, 1]]]],
});

/** 입력 처리에 필요한 것만 채운 가짜 화면. */
function scene(): Any {
  const r = Object.create(proto) as Any;
  Object.assign(r, {
    battlePhaseToken: 0,
    battleViewVisible: true,
    battleRangeGfx: new Graphics(),
    battleConfirm: new Container(),
    battleMenu: new Container(),
    battleBanner: new Container(),
    battleClock: { reset: () => undefined },
    battleFx: { clearOverride: () => undefined },
    battleInfoPanelSlot: null,
  });
  r.battleConfirm.visible = r.battleMenu.visible = false;
  for (const k of ['resetBattleVisuals', 'updateBattleHud', 'renderUnitInfoPanel', 'showUnitInfoAndRange', 'hideUnitInfoPanel', 'paintBattleRange', 'openBattleMenu', 'closeBattleMenu', 'openBattleConfirm', 'closeBattleConfirm', 'playSe']) r[k] = vi.fn();
  r.battleScrollTo = r.showStripBanner = async () => undefined;
  return r;
}

/** 아군 차례를 실제 페이즈 루프로 돌리며 steps 를 하고 턴을 끝낸다. 전투는 아군 차례 하나로 끝낸다. */
async function play(b: Pick<Setup, 'state' | 'session'>, triggers: Trigger[], steps: (r: Any, fired: () => number) => Promise<void>): Promise<{ r: Any; fired: number; fake: FakeRenderer }> {
  const r = scene();
  let fired = 0;
  const fake = new FakeRenderer({
    battleDriver: async (s: BattleSession, controls: BattlePhaseControls) => {
      fired = 0; // 차례 시작 검사는 세지 않는다
      const phase = proto.runBattlePlayerPhase.call(r, s, controls) as Promise<void>;
      await idle(r);
      await steps(r, () => fired);
      if (r.bp) r.bp.endRequested = true;
      await vi.advanceTimersByTimeAsync(50);
      await phase;
      if (!controls.ended) controls.forceOutcome('win');
    },
  });
  await runBattleSection(triggers, { state: b.state, renderer: fake, debug: { onTrigger: () => void (fired += 1) } }, b.session);
  return { r, fired, fake };
}

/** 페이즈 루프가 요청을 처리하고 다시 입력을 받을 때까지(또는 차례가 끝날 때까지). */
async function idle(r: Any): Promise<void> {
  for (let i = 0; i < 100; i++) {
    if (!r.bp || r.bp.mode === 'idle') return;
    await vi.advanceTimersByTimeAsync(50);
  }
  throw new Error(`입력이 풀리지 않음: ${r.bp.mode}`);
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe.skipIf(!hasDataDir)('행동 없이 유닛을 놓으면 트리거를 한 번 본다', () => {
  const select = (r: Any, u: { x: number; y: number }): void => void proto.trySelectBattleUnit.call(r, u.x, u.y);

  it('선택 해제: 참인 트리거가 한 번 돌고, 처리하는 동안 입력이 막혔다가 풀린다', async () => {
    const b = setup();
    const { fired } = await play(b, [hpTrigger(b.mate.personId, [])], async (r, n) => {
      b.mate.hp = 40;
      select(r, b.sou);
      expect(r.bp.mode).toBe('selected');
      expect(n()).toBe(0);
      r.battleCancel();
      expect(r.bp).toMatchObject({ mode: 'busy', slot: null });
      await idle(r);
      expect(n()).toBe(1);
      select(r, b.sou);
      r.battleCancel();
      await idle(r);
      expect(n()).toBe(1); // 플래그가 막는다
    });
    expect(fired).toBe(1);
    expect(b.sou.actionDone).toBe(false);
  });

  it('막는 플래그가 없는 트리거도 해제 한 번에 한 번만 돈다(행동 끝은 두 번 본다)', async () => {
    const b = setup();
    const always: Trigger = { at: 0, label: 'always', conds: [], body: [] };
    await play(b, [always], async (r, n) => {
      select(r, b.sou);
      r.battleCancel();
      await idle(r);
      expect(n()).toBe(1);
      select(r, b.sou);
      r.onBattleMenuWait();
      await idle(r);
      expect(n()).toBe(3);
    });
  });

  it('거짓이면 돌지 않는다', async () => {
    const b = setup();
    const { fired } = await play(b, [hpTrigger(b.mate.personId, [])], async (r) => {
      select(r, b.sou);
      r.battleCancel();
      await idle(r);
    });
    expect(fired).toBe(0);
  });

  it('HP 0 유닛은 퇴장하지 않고 행동 끝 표시도 그대로다', async () => {
    const b = setup();
    await play(b, [], async (r) => {
      b.foe.hp = 0;
      select(r, b.sou);
      r.battleCancel();
      await idle(r);
      expect(b.foe.status).toBe(UnitStatus.OnMap);
      expect([b.sou.actionDone, b.sou.moveDone, b.mate.actionDone]).toEqual([false, false, false]);
      expect(r.openBattleConfirm).not.toHaveBeenCalled(); // 남은 유닛 세기(`0x450677`~)도 건너뛴다
    });
  });

  it('조작할 수 없는 유닛(적·우군·행동 끝난 아군)을 살펴보고 닫아도 한 번 본다', async () => {
    for (const who of ['foe', 'ally', 'mate'] as const) {
      const b = setup();
      const { fired } = await play(b, [hpTrigger(b.sou.personId, [])], async (r, n) => {
        b.sou.hp = 40;
        if (who === 'mate') b.mate.actionDone = true;
        select(r, b[who]);
        expect(r.bp.mode).toBe('inspect');
        if (who === 'foe') r.battleCancel(); // 오른쪽 단추
        else void r.finishInspect(true); // 왼쪽 단추 = 띠 문구 뒤
        expect(n()).toBe(0);
        await vi.advanceTimersByTimeAsync(0);
        await idle(r);
      });
      expect(fired, who).toBe(1);
    }
  });

  it('행동 메뉴 취소: 옮긴 뒤든 제자리든 자리·방향을 되돌리고 선택이 풀리며 트리거를 한 번 본다(`0x4402d9`~`0x440364`)', async () => {
    for (const moved of [true, false]) {
      const b = setup();
      const { fired } = await play(b, [hpTrigger(b.mate.personId, [])], async (r, n) => {
        const before = { x: b.sou.x, y: b.sou.y, dir: b.sou.dir, moveDone: false, actionDone: false };
        select(r, b.sou);
        r.bp.origin = { x: b.sou.x, y: b.sou.y, dir: b.sou.dir, moveDone: b.sou.moveDone };
        if (moved) Object.assign(b.sou, { x: b.sou.x - 1, dir: 3, moveDone: true });
        r.bp.mode = 'menu';
        b.mate.hp = 40;
        r.battleCancel();
        expect(b.sou).toMatchObject(before);
        expect(r.bp).toMatchObject({ mode: 'busy', slot: null, range: null, origin: null });
        await idle(r);
        expect(n()).toBe(1);
        expect(r.bp).toMatchObject({ mode: 'idle', slot: null });
        select(r, b.sou); // 같은 유닛을 다시 고를 수 있다
        expect(r.bp).toMatchObject({ mode: 'selected', slot: b.sou.slot });
      });
      expect(fired, String(moved)).toBe(1);
    }
  });

  it('유닛이 대기한 바로 다음 빈 칸 오른쪽 단추가 첫 번에 턴 종료를 묻는다(`0x4504bc`·`0x4505ac`)', async () => {
    const b = setup();
    await play(b, [], async (r) => {
      Object.assign(r, { popupLock: true, battleInfoPanel: new Container(), battleScroll: { x: 0, y: 0 }, modalDepth: 0, closeTerrain: null, generalInfo: { visible: false, active: false, contains: () => false, setActive: () => undefined } });
      delete r.renderUnitInfoPanel; // 정보 창 상태는 진짜 메서드로
      delete r.hideUnitInfoPanel;
      select(r, b.sou);
      expect(r.battleInfoPanelSlot).toBe(b.sou.slot);
      r.onBattleMenuWait();
      await idle(r);
      expect(r.battleInfoPanelSlot).toBeNull();
      r.canvasToStage = () => ({ x: 100, y: 100 });
      r.battleViewSession = { unitAt: () => null };
      r.battleGrid = () => ({ w: 20, h: 20 });
      r.openBattleConfirm.mockClear();
      proto.handleBattlePointerDown.call(r, { button: 2 });
      expect(r.openBattleConfirm).toHaveBeenCalledTimes(1);
    });
  });

  it('턴 종료 단추는 보지 않는다', async () => {
    const b = setup();
    const { fired } = await play(b, [hpTrigger(b.mate.personId, [])], async (r) => {
      b.mate.hp = 40;
      r.onBattleTurnEnd();
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(fired).toBe(0);
  });

  it('본문이 전투를 끝내면 아군 차례가 끝난다', async () => {
    const b = setup();
    const { r, fake } = await play(b, [hpTrigger(b.mate.personId, [[0, 0x49, []]])], async (r) => {
      b.mate.hp = 40;
      select(r, b.sou);
      r.battleCancel();
      await vi.advanceTimersByTimeAsync(100);
      expect(r.bp).toBeNull();
    });
    expect(r.bp).toBeNull();
    expect(fake.calls.filter((c) => c.method === 'runBattleAiPhase')).toHaveLength(0);
    expect(fake.calls.filter((c) => c.method === 'endBattle')).toHaveLength(1);
  });

  it('S_10: 차례 시작 독으로 전위 HP 가 100 아래로 내려가면, 아무 유닛이나 골랐다 놓을 때 이벤트가 나온다', async () => {
    const bytes = (name: string): Uint8Array => new Uint8Array(readFileSync(join(DATA_DIR, name)));
    const state = new GameState();
    const master = parseMaster(bytes('DATA.E5'));
    state.loadPersons(master.persons);
    state.loadItems(master.items);
    state.loadBattleData(master.classes, master.moveTable, loadHexzmap(bytes('HEXZMAP.E5')));
    state.loadTactics(master.tactics);
    state.sortieList = [0, 16];
    state.sortieListBuilt = true;
    const data = bytes('S_10.EEX');
    const offs = sections(data);
    await runSection(section(data, offs[0]!, offs[1]!, true), { state, renderer: new FakeRenderer() });
    const session = state.battle!;
    session.turn = 1;
    const jeon = session.unitOfPerson(16)!;
    jeon.status = UnitStatus.OnMap;
    Object.assign(jeon, { maxHp: 105, hp: 105, ailments: Ailment.Poison, aptitudes: [0, 0, 0, 0, 0] });
    jeon.equip.accessoryId = null;
    const EVENT = 12; // 두 번째 트리거가 세우는 플래그
    await play({ state, session }, section(data, offs[1]!, offs[2]!, true), async (r) => {
      expect(jeon.hp).toBeLessThan(100);
      expect(jeon.hp).toBeGreaterThanOrEqual(50);
      expect(state.flags[EVENT]).not.toBe(true);
      select(r, session.unitOfPerson(0)!);
      expect(r.bp.mode).toBe('selected');
      r.battleCancel();
      await idle(r);
      expect(state.flags[EVENT]).toBe(true);
    });
  });
});
