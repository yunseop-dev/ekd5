// BattleFxView 순수 로직: UNIT_ANIM 덮어쓰기 지우기(결함 3)·MEFF 클릭 건너뛰기(결함 7). Pixi 그림 자체는 보지 않는다.
import { Texture } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import type { GameFiles } from '../../src/data/fs.js';
import { parseFxAnim as parseEntry } from '../../src/data/meff.js';
import { BattleFxView, type BattleFxHooks } from '../../src/scene/battleFxView.js';

/** files.read 가 전부 실패하는 가짜 GameFiles — ensureLoaded 는 끝까지 돌지만(로그만 남기고) 데이터는 비어 있다. */
function failingFiles(): GameFiles {
  return { read: () => Promise.reject(new Error('no data in test')) } as unknown as GameFiles;
}

function makeHooks(overrides: Partial<BattleFxHooks> = {}): BattleFxHooks {
  return {
    sleep: async () => {},
    playSe: () => {},
    log: () => {},
    clickSeq: () => 0,
    ...overrides,
  };
}

const FAKE_TEX = {} as Texture;
const FAKE_PAL: [number, number, number][] = Array.from({ length: 256 }, () => [0, 0, 0]);

/** 효과 애니메이션 원시 바이트(meff.ts 포맷): 머리 20B + 단계 S×20B + 그림 1장(w×h), 마스크·팔레트 없음. */
function buildFxEntry(steps: number, stepMs = 100, w = 2, h = 2): Uint8Array {
  const headerAndSteps = 20 + steps * 20;
  const buf = new Uint8Array(headerAndSteps + w * h);
  const dv = new DataView(buf.buffer);
  buf[0] = steps; // 단계 수
  buf[1] = 1; // 그림 수
  buf[2] = 0; // 마스크 수
  buf[3] = 0; // 팔레트 수
  dv.setUint32(4, stepMs, true);
  dv.setUint32(8, w, true);
  dv.setUint32(12, h, true);
  dv.setUint32(16, 0, true); // 효과음 없음
  for (let i = 0; i < steps; i++) {
    const o = 20 + i * 20;
    buf[o] = 0; // frame
    buf[o + 1] = 0xff; // palette = 없음
    // b2·b3·mode·dx·dy·mark 는 전부 0 으로 둬도 된다(그리기 결과는 이 테스트의 관심사가 아니다).
  }
  return buf;
}

describe('UNIT_ANIM 덮어쓰기 지우기(결함 3)', () => {
  it('재생이 끝나면(연출 3, restore:false) 덮어쓰기가 남는다 — clearOverride 로 지운다', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.playUnitAnim(0, 0, 2, 3, 'k1', () => FAKE_TEX);
    expect(view.override(0, 'k1')).not.toBeNull();
    view.clearOverride(0);
    expect(view.override(0, 'k1')).toBeNull();
  });

  it('연출 0(되돌림)은 재생 뒤 저절로 지워진다 — clearOverride 는 이미 없는 걸 지워도 안전(멱등)', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.playUnitAnim(0, 0, 2, 3, 'k1', () => FAKE_TEX);
    expect(view.override(0, 'k1')).not.toBeNull();
    await view.playUnitAnim(0, 0, 2, 0, 'k1', () => FAKE_TEX);
    expect(view.override(0, 'k1')).toBeNull();
    expect(() => view.clearOverride(0)).not.toThrow();
  });

  it('key 가 다르면(유닛이 다시 그려졌으면) override() 가 스스로 지운다 — clearOverride 없이도', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.playUnitAnim(0, 0, 2, 3, 'k1', () => FAKE_TEX);
    expect(view.override(0, 'k1')).not.toBeNull();
    expect(view.override(0, 'k2')).toBeNull(); // 다음 호출에선 이미 지워진 뒤라 또 null
    expect(view.override(0, 'k1')).toBeNull();
  });

  it('재생 중(animating)에는 clearOverride 가 지우지 않는다 — 모션이 끊기지 않게', () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    // 재생 중 상태를 내부 필드로 흉내 낸다(실제 재생 중 타이밍 경합 없이 가드 하나만 확인).
    (view as unknown as { animating: Set<number> }).animating.add(0);
    (view as unknown as { overrides: Map<number, unknown> }).overrides.set(0, { texture: FAKE_TEX, size: 48, flip: false, dx: 0, dy: 0, key: 'k1' });
    view.clearOverride(0);
    expect(view.override(0, 'k1')).not.toBeNull(); // 아직 재생 중이라 안 지워짐
    (view as unknown as { animating: Set<number> }).animating.delete(0);
    view.clearOverride(0);
    expect(view.override(0, 'k1')).toBeNull();
  });

  it('슬롯마다 따로 지운다(공격자만 지워도 대상은 남는다)', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.playUnitAnim(0, 0, 2, 3, 'atk-key', () => FAKE_TEX);
    await view.playUnitAnim(1, 0, 2, 3, 'tgt-key', () => FAKE_TEX);
    view.clearOverride(0);
    expect(view.override(0, 'atk-key')).toBeNull();
    expect(view.override(1, 'tgt-key')).not.toBeNull();
    view.clearOverride(1);
    expect(view.override(1, 'tgt-key')).toBeNull();
  });
});

describe('MEFF 클릭 건너뛰기(결함 7)', () => {
  it('클릭이 없으면 단계마다 한 번씩 기다린다(스텝 수만큼 sleep)', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.begin(FAKE_PAL);
    (view as unknown as { meff: Uint8Array[] }).meff = [buildFxEntry(4)];
    const sleepCalls: number[] = [];
    const hooks = makeHooks({ sleep: async (ms) => void sleepCalls.push(ms), clickSeq: () => 0 });
    (view as unknown as { hooks: BattleFxHooks }).hooks = hooks;
    await view.playMeff(0, 1, 1);
    expect(sleepCalls.length).toBe(4);
  });

  it('재생 중 클릭이 한 번 있으면 그 뒤 남은 단계는 기다리지 않는다(`0x4021bc` 입력 폴링과 같다)', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.begin(FAKE_PAL);
    (view as unknown as { meff: Uint8Array[] }).meff = [buildFxEntry(5)];
    let clickSeq = 0;
    const sleepCalls: number[] = [];
    const hooks = makeHooks({
      clickSeq: () => clickSeq,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        if (sleepCalls.length === 1) clickSeq += 1; // 첫 단계 대기 중에 클릭 1번
      },
    });
    (view as unknown as { hooks: BattleFxHooks }).hooks = hooks;
    await view.playMeff(0, 1, 1);
    // 첫 단계만 기다리고(클릭이 그 안에서 일어났으므로), 나머지 4단계는 대기 없이 돈다.
    expect(sleepCalls.length).toBe(1);
  });

  it('소환(MCALL, playSummon)은 클릭으로 건너뛸 수 없다 — 끝까지 단계마다 기다린다', async () => {
    const view = new BattleFxView(failingFiles(), makeHooks());
    await view.begin(FAKE_PAL);
    let clickSeq = 0;
    const sleepCalls: number[] = [];
    const hooks = makeHooks({
      clickSeq: () => clickSeq,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clickSeq += 1; // 단계마다 클릭한 척해도
      },
    });
    (view as unknown as { hooks: BattleFxHooks }).hooks = hooks;
    (view as unknown as { summon: { n: number; anim: unknown } | null }).summon = { n: 5, anim: parseEntry(buildFxEntry(3)) };
    await view.playSummon(1, 1);
    expect(sleepCalls.length).toBe(3); // 전부 기다렸다 — 건너뛰지 않음
  });
});
