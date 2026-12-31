// 환경 설정 「메시지 대기 시간」·「대화창 유지」 → 대기 시간. 원작 `0x42ec06(n)` 은 n×100ms, 누르면 바로 끝난다.
import { describe, expect, it, vi } from 'vitest';
import { BATTLE_PREPARE_SE, BATTLE_TITLE_HOLD_MS, BATTLE_TITLE_MS } from '../../src/scene/battleTitleCard.js';
import { balloonPageWaitMs } from '../../src/scene/duelPlan.js';
import { EQUIP_LEVEL_WINDOW, equipLevelTexts } from '../../src/scene/equipLevelWindow.js';
import { dialogTextAtOnce, dialogWaitMs, narrationWaitMs, stripWaitMs, waitLevel } from '../../src/scene/messageWait.js';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';

const LONG = 0 as const;
const NORMAL = 1 as const;
const SHORT = 2 as const;
const all = [SHORT, NORMAL, LONG];

describe('메시지 대기 시간(짧다 · 보통 · 길다)', () => {
  it('원작 값은 짧다 0 · 보통 1 · 길다 2', () => {
    expect(all.map((messageWait) => waitLevel({ messageWait }))).toEqual([0, 1, 2]);
  });
  it('띠 자막(`0x431c20`): 1 · 2 · 3초', () => {
    expect(all.map((messageWait) => stripWaitMs({ messageWait }))).toEqual([1000, 2000, 3000]);
  });
  it('대화창 유지를 켜면 클릭을 기다린다(null)', () => {
    for (const messageWait of all) {
      expect(dialogWaitMs({ messageWait, keepDialog: true })).toBeNull();
      expect(narrationWaitMs({ messageWait, keepDialog: true })).toBeNull();
    }
  });
  it('끄면 대사 1.5 · 1 · 2초(`0x4302b2`), 내레이션 0.5 · 1 · 2초(`0x434bf9`)', () => {
    expect(all.map((messageWait) => dialogWaitMs({ messageWait, keepDialog: false }))).toEqual([1500, 1000, 2000]);
    expect(all.map((messageWait) => narrationWaitMs({ messageWait, keepDialog: false }))).toEqual([500, 1000, 2000]);
  });
  it('「짧다」만 대사 글을 한 번에 찍는다(`0x42ffac`)', () => {
    expect(all.map((messageWait) => dialogTextAtOnce({ messageWait }))).toEqual([true, false, false]);
  });
  it('일기토 말풍선(`0x445662`): 0.5 · 1.2 · 2초', () => {
    expect([0, 1, 2].map((v) => balloonPageWaitMs(true, v))).toEqual([500, 1200, 2000]);
    expect(balloonPageWaitMs(false, 1)).toBe(0);
  });
  it('전투 준비 화면: SE04, 페이드(1.2초)를 더해 전체 3.75초, 다 밝은 시간은 원작 최소 30틱 이상', () => {
    expect(BATTLE_PREPARE_SE).toBe(4);
    expect(BATTLE_TITLE_HOLD_MS + 1200).toBe(BATTLE_TITLE_MS);
    expect(BATTLE_TITLE_HOLD_MS).toBeGreaterThanOrEqual(1500);
  });
});

describe('장비 레벨 상승 창(`0x4087df`)', () => {
  it('자리 (184, 144), 글 자리는 8px 칸, 이름 0x3a · 새 값 0x2a [영상 s05 500 s]', () => {
    expect([EQUIP_LEVEL_WINDOW.x, EQUIP_LEVEL_WINDOW.y]).toEqual([184, 144]);
    const t = equipLevelTexts({ item: '가죽갑옷', level: 2, person: '조홍', stat: '방어력', before: 10, after: 20 });
    expect(t.map((v) => [v.text, v.x, v.y, v.color])).toEqual([
      ['가죽갑옷', 72, 12, 0x1f],
      ['Lv 2', 152, 12, 0x1f],
      ['조홍', 72, 36, 0x3a],
      ['장비중', 112, 36, 0x1f],
      ['방어력', 48, 68, 0x1f],
      ['+10 ->', 112, 68, 0x1f],
      ['+20', 168, 68, 0x2a],
    ]);
  });
});

describe('대사 넘김(`0x42ecf3`)', () => {
  type Wait = (autoMs: number | null) => Promise<void>;
  const make = () => {
    const r = Object.assign(Object.create(PixiRenderer.prototype) as object, { clickSeq: 0, pointerHeld: false, startWaitCursor: () => () => undefined }) as unknown as { clickSeq: number; pointerHeld: boolean; waitAdvance: Wait };
    return r;
  };
  it('누른 뒤 단추를 뗄 때까지 넘어가지 않는다(`0x42ebc0`)', async () => {
    const r = make();
    const done = vi.fn();
    const p = r.waitAdvance(null).then(done);
    r.pointerHeld = true;
    r.clickSeq = 1;
    await new Promise((f) => setTimeout(f, 60));
    expect(done).not.toHaveBeenCalled();
    r.pointerHeld = false;
    await p;
    expect(done).toHaveBeenCalled();
  });
  it('시간이 정해져 있으면 클릭 없이도 끝난다', async () => {
    await make().waitAdvance(30);
  });
});
