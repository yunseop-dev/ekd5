// 방향 표(battle/facing.ts) 표 검사 + S_00 오프닝(官軍アニメ)에서 공격 연출이 실제 대상 쪽을 향하는지(헤드리스, 실제 데이터).
// 근거: 옆모습 그림은 MOV/SPC/ATK 모두 왼쪽을 본다(ekd5-out/battle-re/facing/ PNG), 방향 값은 어디서나 0 위·1 오른쪽·2 아래·3 왼쪽.
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { atkFrame, facingToward, movDoneFrame, movPair, movWalkFrame, sideFlip, spcFacingFrame } from '../../src/battle/facing.js';
import { type Direction, scriptDirToRuntime, UnitStatus } from '../../src/battle/types.js';
import { type GameFiles, NodeGameFiles } from '../../src/data/fs.js';
import { unitAnimPlan } from '../../src/scene/unitAnim.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

const DIRS: Direction[] = [0, 1, 2, 3];

describe('방향 표(battle/facing.ts)', () => {
  // [방향, MOV 걷기 0/1, MOV 정지, SPC 막기, ATK 첫 장] — flip 은 r 접미사.
  const f = (x: { frame: number; flip: boolean }) => `${x.frame}${x.flip ? 'r' : ''}`;
  it.each([
    [0, '위', ['2', '3'], '7', '1', ['4', '5', '6', '7']],
    [1, '오른쪽', ['4r', '5r'], '8r', '2r', ['8r', '9r', '10r', '11r']],
    [2, '아래', ['0', '1'], '6', '0', ['0', '1', '2', '3']],
    [3, '왼쪽', ['4', '5'], '8', '2', ['8', '9', '10', '11']],
  ] as const)('방향 %i(%s)', (d, _name, walk, done, spc, atk) => {
    const dir = d as Direction;
    expect([0, 1].map((a) => f(movWalkFrame(dir, a)))).toEqual(walk);
    expect(f(movDoneFrame(dir))).toBe(done);
    expect(f(spcFacingFrame(dir))).toBe(spc);
    expect([0, 1, 2, 3].map((i) => f(atkFrame(dir, i)))).toEqual(atk);
  });

  it('반전은 오른쪽만, 쌍 표 0x4406d2 = [1, 2, 0, 2]', () => {
    expect(DIRS.map(sideFlip)).toEqual([false, true, false, false]);
    expect(DIRS.map(movPair)).toEqual([1, 2, 0, 2]);
  });

  it('스크립트 방향(태그 43) → 런타임은 항등(0x44bca7 → 0x44bc68)', () => {
    expect([0, 1, 2, 3].map(scriptDirToRuntime)).toEqual([0, 1, 2, 3]);
  });

  it('UNIT_ANIM 공격·막기 그림은 표와 같다', () => {
    for (const dir of DIRS) {
      expect(unitAnimPlan(5, dir)!.frames[0]).toMatchObject(atkFrame(dir, 0));
      expect(unitAnimPlan(6, dir)!.frames.map((x) => ({ frame: x.frame, flip: x.flip }))).toEqual([0, 1, 2, 3].map((i) => atkFrame(dir, i)));
      expect(unitAnimPlan(2, dir)!.frames[0]).toMatchObject(spcFacingFrame(dir));
    }
  });
});

class StopAtR01 implements GameFiles {
  private readonly inner = new NodeGameFiles(DATA_DIR);
  async read(name: string): Promise<Uint8Array> {
    if (name.toUpperCase() === 'R_01.EEX') throw new Error('테스트: R_01 에서 멈춤');
    return this.inner.read(name);
  }
}

interface AnimShot {
  person: number;
  anim: number;
  x: number;
  y: number;
  dir: Direction;
}

/** battleUnitAnim 이 불릴 때 그 유닛의 위치·방향을 남긴다. */
class AnimSpy extends FakeRenderer {
  shots: AnimShot[] = [];
  state: GameState | null = null;
  override async battleUnitAnim(slot: number, anim: number): Promise<void> {
    const u = this.state?.battle?.units[slot];
    if (u && u.status === UnitStatus.OnMap) this.shots.push({ person: u.personId, anim, x: u.x, y: u.y, dir: u.dir });
    await super.battleUnitAnim(slot, anim);
  }
}

describe.skipIf(!hasDataDir)('S_00 오프닝 공격 방향(헤드리스)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  it('황건적1 "받아랏" 은 오른쪽 궁병2 를, 황건적4 "이랴앗" 은 아래 책사1 을, 보병1 은 위를 친다', async () => {
    const state = new GameState();
    state.scenarioN = 1;
    let stopped = false;
    const r = new AnimSpy({
      battleDriver: async (session, controls) => {
        if (stopped || session.turn < 1) return; // 2턴(턴 1) 보병1 트리거까지 본다
        stopped = true;
        for (const id of [146, 147]) session.unitOfPerson(id)!.hp = 0;
        await controls.unitActionDone();
      },
    });
    r.state = state;
    await runGameLoop(new StopAtR01(), r, state, {});
    // 공격(연출 6) 바로 뒤에 맞는(연출 3) 유닛이 대상이다. 공격자 방향 = 대상 쪽, 공격 그림도 그 쪽.
    const strikes: { atk: AnimShot; hit: AnimShot }[] = [];
    r.shots.forEach((s, i) => {
      if (s.anim !== 6) return;
      const hit = r.shots.slice(i + 1, i + 4).find((h) => h.anim === 3);
      if (hit) strikes.push({ atk: s, hit });
    });
    expect(strikes.length).toBeGreaterThanOrEqual(2);
    for (const { atk, hit } of strikes) expect(atk.dir).toBe(facingToward(atk.x, atk.y, hit.x, hit.y));

    const s1 = strikes.find((v) => v.atk.person === 474)!;
    expect([s1.atk.x, s1.atk.y, s1.hit.person, s1.hit.x, s1.hit.y]).toEqual([6, 16, 235, 7, 16]);
    expect(s1.atk.dir).toBe(1);
    // 오른쪽 = ATK 옆 묶음 8~11 을 반전(옆 그림 원본은 왼쪽을 본다).
    expect(unitAnimPlan(6, s1.atk.dir)!.frames.map((x) => [x.frame, x.flip])).toEqual([[8, true], [9, true], [10, true], [11, true]]);

    const s4 = strikes.find((v) => v.atk.person === 477)!;
    expect([s4.atk.x, s4.atk.y, s4.hit.person, s4.hit.x, s4.hit.y]).toEqual([12, 15, 334, 12, 16]);
    expect(s4.atk.dir).toBe(2);
    expect(unitAnimPlan(6, 2)!.frames.map((x) => x.frame)).toEqual([0, 1, 2, 3]);

    // 2턴 보병1: UNIT_FACE 방향 0(위) → 연출 6 은 위 묶음 4~7.
    const up = r.shots.find((v) => v.person === 210 && v.anim === 6)!;
    expect(up.dir).toBe(0);
  });
});
