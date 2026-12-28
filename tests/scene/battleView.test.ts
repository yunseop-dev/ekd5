import { describe, expect, it } from 'vitest';
import { UnitStatus } from '../../src/battle/types.js';
import {
  phaseStartFocusCell,
  BATTLE_VIEW_Y,
  battlePalette,
  cellToStage,
  cellVisible,
  clampScroll,
  dirPair,
  edgeCursorGroup,
  edgeScrollDir,
  edgeScrollStep,
  lPath,
  phaseBanner,
  scrollToCenter,
  stageToCell,
  turnCounterText,
  unitStillFrame,
  unitWalkFrame,
} from '../../src/scene/battleView.js';

const unit = (over: Partial<{ dir: 0 | 1 | 2 | 3; hp: number; maxHp: number; actionDone: boolean; moveDone: boolean }> = {}) => ({
  dir: 2 as 0 | 1 | 2 | 3,
  hp: 100,
  maxHp: 100,
  actionDone: false,
  moveDone: false,
  ...over,
});

describe('battleView 스프라이트 프레임(map 노트 0.8)', () => {
  it('방향 → 쌍: 위 1, 오른쪽 2, 아래 0, 왼쪽 2', () => {
    expect([0, 1, 2, 3].map((d) => dirPair(d as 0 | 1 | 2 | 3))).toEqual([1, 2, 0, 2]);
  });
  it('대기 애니메이션은 쌍·2 + 틱&1, 오른쪽만 반전', () => {
    expect(unitStillFrame(unit({ dir: 2 }), 0)).toEqual({ frame: 0, flip: false });
    expect(unitStillFrame(unit({ dir: 2 }), 1)).toEqual({ frame: 1, flip: false });
    expect(unitStillFrame(unit({ dir: 0 }), 3)).toEqual({ frame: 3, flip: false });
    expect(unitStillFrame(unit({ dir: 1 }), 0)).toEqual({ frame: 4, flip: true });
    expect(unitStillFrame(unit({ dir: 3 }), 1)).toEqual({ frame: 5, flip: false });
  });
  it('행동/이동 끝 = 6 + 쌍(오른쪽은 8 반전 — 0x441e95 가 +0x4800 도 뒤집는다), 기진 = 9', () => {
    expect(unitStillFrame(unit({ dir: 0, actionDone: true }), 1)).toEqual({ frame: 7, flip: false });
    expect(unitStillFrame(unit({ dir: 1, moveDone: true }), 1)).toEqual({ frame: 8, flip: true });
    expect(unitStillFrame(unit({ dir: 3, actionDone: true }), 1)).toEqual({ frame: 8, flip: false });
    expect(unitStillFrame(unit({ dir: 2, actionDone: true }), 0)).toEqual({ frame: 6, flip: false });
    expect(unitStillFrame(unit({ hp: 19, maxHp: 100 }), 0)).toEqual({ frame: 9, flip: false });
    expect(unitStillFrame(unit({ hp: 20, maxHp: 100 }), 0).frame).toBe(0);
  });
  it('걷기 프레임은 두 걸음마다 바뀐다', () => {
    expect([0, 1].map((s) => unitWalkFrame(2, s).frame)).toEqual([0, 1]);
    expect(unitWalkFrame(1, 1)).toEqual({ frame: 5, flip: true });
  });
});

describe('가장자리 스크롤(0x4566e9)', () => {
  const mid = { x: 4 * 48, y: 3 * 48 };
  const dir = (x: number, y: number, scroll = mid) => edgeScrollDir({ x, y }, scroll, 20, 20);
  it('뷰 안쪽 한 칸(48px)에서만, 모서리는 대각', () => {
    expect(dir(47, 250)).toEqual({ dx: -1, dy: 0 });
    expect(dir(48, 250)).toEqual({ dx: 0, dy: 0 });
    expect(dir(576, 250)).toEqual({ dx: 1, dy: 0 });
    expect(dir(300, 103)).toEqual({ dx: 0, dy: -1 });
    expect(dir(623, 439)).toEqual({ dx: 1, dy: 1 });
    expect(dir(624, 250)).toEqual({ dx: 0, dy: 0 }); // 맵 창(624×384) 밖
    expect(dir(300, 30)).toEqual({ dx: 0, dy: 0 }); // 툴바
  });
  it('더 갈 자리가 없는 쪽은 0', () => {
    expect(dir(0, 60, { x: 0, y: 0 })).toEqual({ dx: 0, dy: 0 });
    expect(dir(623, 439, { x: 7 * 48, y: 12 * 48 })).toEqual({ dx: 0, dy: 0 });
  });
  it('한 걸음 = 한 칸, 단추를 누르면 8칸(맵 끝에서 멈춤)', () => {
    expect(edgeScrollStep({ dx: 1, dy: -1 }, mid, 20, 20, false)).toEqual({ x: 5 * 48, y: 2 * 48 });
    expect(edgeScrollStep({ dx: 1, dy: 0 }, { x: 0, y: 0 }, 40, 20, true)).toEqual({ x: 8 * 48, y: 0 });
    expect(edgeScrollStep({ dx: 1, dy: 0 }, mid, 20, 20, true)).toEqual({ x: 7 * 48, y: 3 * 48 });
  });
  it('방향 화살표 커서', () => {
    expect(edgeCursorGroup({ dx: 0, dy: 0 })).toBeNull();
    expect(new Set([-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => edgeCursorGroup({ dx, dy })))).size).toBe(9);
  });
});

describe('battleView 좌표·스크롤', () => {
  it('스크롤은 맵 안으로 묶이고 작은 맵은 0', () => {
    // 상한 = 왼쪽 위 칸 (W − 13, H − 8)(`0x45701f`) — 끝까지 밀면 오른쪽·아래 16 px 여백.
    expect(clampScroll(-10, 9999, 20, 20)).toEqual({ x: 0, y: (20 - 8) * 48 });
    expect(clampScroll(9999, 0, 20, 20)).toEqual({ x: (20 - 13) * 48, y: 0 });
    expect(clampScroll(50, 50, 10, 8)).toEqual({ x: 0, y: 0 });
    // 가운데 맞춤: 왼쪽 위 칸 (x − 6, y − 4), 칸 단위.
    expect(scrollToCenter(10, 10, 20, 20)).toEqual({ x: 4 * 48, y: 6 * 48 });
    expect(scrollToCenter(19, 19, 20, 20)).toEqual({ x: 7 * 48, y: 12 * 48 });
    expect(scrollToCenter(2, 1, 20, 20)).toEqual({ x: 0, y: 0 });
  });
  it('화면 ↔ 칸 변환은 맵 뷰 (0,56) 기준', () => {
    const scroll = { x: 96, y: 48 };
    expect(stageToCell(10, BATTLE_VIEW_Y + 10, scroll, 20, 20)).toEqual({ x: 2, y: 1 });
    expect(stageToCell(10, 10, scroll, 20, 20)).toBeNull();
    expect(stageToCell(10, 470, scroll, 20, 20)).toBeNull();
    expect(cellToStage(2, 1, scroll)).toEqual({ x: 0, y: BATTLE_VIEW_Y });
    expect(cellVisible(2, 1, scroll)).toBe(true);
    expect(cellVisible(2, 1, scroll, 1)).toBe(false);
  });
  it('스크립트 이동 경로는 가로 먼저', () => {
    expect(lPath(1, 1, 3, 0)).toEqual([
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 3, y: 0 },
    ]);
  });
});

describe('battleView 배너·턴 표시(map 노트 3.1·3.2)', () => {
  it('턴 수는 1부터', () => expect(turnCounterText(0, 20)).toBe('턴 수 1/20'));
  it('아군 배너: 제n턴, 마지막 턴이면 마지막 차례. 우군은 배너 없음', () => {
    expect(phaseBanner('player', 0, 20)).toEqual({ title: '아군 차례', sub: '제1턴' });
    expect(phaseBanner('player', 19, 20)).toEqual({ title: '아군 차례', sub: '마지막 차례' });
    expect(phaseBanner('enemy', 3, 20)).toEqual({ title: '적군 차례', sub: '' });
    expect(phaseBanner('ally', 3, 20)).toBeNull();
  });
});

describe('battlePalette', () => {
  it('PMPALET[0] 위에 SPALET 을 덮고 B,R,G → R,G,B, 성분은 16단계', () => {
    const base = new Uint8Array(768).fill(0x77);
    const spal = new Uint8Array(738);
    spal.set([0x3e, 0x1f, 0xff]); // 0번 = B3e R1f Gff
    const pal = battlePalette(base, spal);
    expect(pal[0]).toEqual([0x10, 0xf0, 0x30]);
    expect(pal[245]).toEqual([0, 0, 0]);
    expect(pal[246]).toEqual([0x70, 0x70, 0x70]); // 246색 파일이면 나머지는 기본 팔레트
  });
});

describe('아군 차례 시작 화면 맞춤(0x450130 → 0x44e3e2(…, 1) → 0x45701f)', () => {
  const u = (slot: number, x: number, y: number, status: number = UnitStatus.OnMap) => ({ slot, x, y, status: status as typeof UnitStatus.OnMap });
  it('슬롯 0~14 중 맵 위 첫 유닛', () => {
    expect(phaseStartFocusCell([u(0, 3, 4, UnitStatus.Retreated), u(2, 9, 20), u(16, 1, 1), u(35, 6, 8)])).toEqual({ x: 9, y: 20 });
  });
  it('아군 출진 슬롯이 비면 우군(15~34), 그것도 없으면 적군(35~)', () => {
    expect(phaseStartFocusCell([u(40, 6, 8), u(20, 2, 3)])).toEqual({ x: 2, y: 3 });
    expect(phaseStartFocusCell([u(40, 6, 8)])).toEqual({ x: 6, y: 8 });
  });
  it('하나도 없으면 (0, 0)', () => {
    expect(phaseStartFocusCell([])).toEqual({ x: 0, y: 0 });
  });
});
