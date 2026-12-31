// 맵 위 큰 글자 위치 계산(순수). 기준은 맵 뷰가 아니라 전투 창 클라이언트(툴바 포함 624×440, GetClientRect `0x48f2f8`)다.
// 양평관 영상 실측(창 928px = 624): 「작전 종료」·「아군 차례」 가운데 y 220, 「보상금」 316, 「승리조건」 윗변 72.
import { describe, expect, it } from 'vitest';
import { MapOverlay, textPosition } from '../../src/scene/mapOverlay.js';
import { BATTLE_CLIENT_H, BATTLE_CLIENT_W } from '../../src/scene/battleView.js';
import { type OverlayText, conditionsPlan } from '../../src/scene/turnBanner.js';
import { victoryPlan } from '../../src/scene/victoryScreen.js';

const client = { x: 0, y: 0, w: BATTLE_CLIENT_W, h: BATTLE_CLIENT_H };

describe('textPosition — 전투 창 클라이언트 기준', () => {
  it('「승리조건」: 왼쪽 4, 클라이언트 위 + 72(툴바 56 아래)', () => {
    const first = conditionsPlan('양평관을 돌파하라!', 30, 624).find((s) => s.kind === 'text');
    expect(first?.kind === 'text' && textPosition(first.item, client, 0)).toEqual({ x: 4, y: 72 });
  });

  it('「작전 종료」 (312, 220) · 「보상금」 (312, 316) · 「전리품」 (312, 124)', () => {
    const at = victoryPlan(4500, ['콩'], false, 624, 440).flatMap((s) => (s.kind === 'text' ? [textPosition(s.item, client, 0)] : []));
    expect(at).toEqual([{ x: 312, y: 220 }, { x: 312, y: 316 }, { x: 312, y: 124 }]);
  });

  it('그림자 오프셋(+2,+1,+0)은 x·y 모두에 더해진다', () => {
    const item: OverlayText = { text: 'x', size: 10, align: 'left', top: 10, colors: [0, 0, 0] };
    expect(textPosition(item, client, 2)).toEqual({ x: 6, y: 12 });
  });

  it('rect 가 기본값(화면 전체, 장 화면·전투 타이틀 카드)일 때도 그대로 동작한다', () => {
    const fullScreen = { x: 0, y: 0, w: 640, h: 440 };
    const item: OverlayText = { text: '제1장', size: 64, align: 'center', top: 0, colors: [0, 0, 0] };
    expect(textPosition(item, fullScreen, 0)).toEqual({ x: 320, y: 220 });
  });
});

describe('MapOverlay 가로줄 걷기', () => {
  it('양끝→가운데로 덮고 아래→위 48px 가로줄로 걷는다. BGM 단계는 훅을 부른다', async () => {
    const seen: string[] = [];
    let overlay: MapOverlay | null = null;
    const bgm: number[] = [];
    const rects = () => {
      const tint = overlay!.layer.children[0]!;
      return tint.children.filter((c) => c.visible).map((c) => `${c.x},${c.y},${c.width}x${c.height}`);
    };
    overlay = new MapOverlay({
      sleep: async () => void seen.push(rects().join(' ')),
      clickSeq: () => 0,
      palette: () => [[0, 0, 0]],
      view: () => ({ x: 0, y: 56, w: 624, h: 384 }),
      client: () => client,
      playBgm: (t) => void bgm.push(t),
    });
    await overlay.play([{ kind: 'tint', color: 0, sweep: 'edges' }, { kind: 'bgm', track: 7 }, { kind: 'restore', sweep: 'btt' }]);
    expect(bgm).toEqual([7]);
    expect(seen[0]).toBe('0,56,48x384 576,56,48x384');
    expect(seen).toHaveLength(7 + 8); // 세로 13줄은 두 줄씩, 가로 8줄은 한 줄씩
    const rows = seen[7]!.split(' ');
    expect(rows).toHaveLength(7); // 맨 아랫줄부터 사라진다
    expect(rows.at(-1)).toBe('0,344,624x48');
    expect(seen.at(-1)).toBe('');
  });
});
