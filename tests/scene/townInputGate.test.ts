// R_06 결함(마을 버튼판 먹통) 안전망: 출진·구입·메뉴 창이 어떻게 끝나든 버튼판 입력과 모달 카운터가 되돌아온다.
import { describe, expect, it } from 'vitest';
import { withTownInputBlocked } from '../../src/scene/town/townInputGate.js';

function fixture() {
  const panel: { eventMode?: string } = { eventMode: 'passive' };
  let depth = 0;
  const modal = { open: () => void (depth += 1), close: () => void (depth = Math.max(0, depth - 1)) };
  return { panel, modal, depth: () => depth };
}

describe('withTownInputBlocked', () => {
  it('실행 중에는 막고, 정상으로 끝나면(출진 완료) 버튼판을 연다', async () => {
    const f = fixture();
    const r = await withTownInputBlocked(f.panel, f.modal, async () => {
      expect(f.panel.eventMode).toBe('none');
      expect(f.depth()).toBe(1);
      return true;
    });
    expect(r).toBe(true);
    expect(f.panel.eventMode).toBe('static');
    expect(f.depth()).toBe(0);
  });

  it('조기 반환(출진 취소)도 되돌린다', async () => {
    const f = fixture();
    const r = await withTownInputBlocked(f.panel, f.modal, async () => false);
    expect(r).toBe(false);
    expect(f.panel.eventMode).toBe('static');
    expect(f.depth()).toBe(0);
  });

  it('예외(전투 중 패배 신호 등)가 나도 되돌리고 예외는 그대로 올린다', async () => {
    const f = fixture();
    await expect(withTownInputBlocked(f.panel, f.modal, async () => {
      throw new Error('boom');
    })).rejects.toThrow('boom');
    expect(f.panel.eventMode).toBe('static');
    expect(f.depth()).toBe(0);
  });

  it('겹쳐 열어도(구입 창 안에서 메뉴 창) 카운터가 0 으로 돌아온다', async () => {
    const f = fixture();
    await withTownInputBlocked(f.panel, f.modal, async () => {
      await withTownInputBlocked(f.panel, f.modal, async () => {
        expect(f.depth()).toBe(2);
      });
      expect(f.depth()).toBe(1);
    });
    expect(f.depth()).toBe(0);
    expect(f.panel.eventMode).toBe('static');
  });
});
