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
    expect([0, 1, 2, 3].map((s) => unitWalkFrame(2, s).frame)).toEqual([0, 0, 1, 1]);
    expect(unitWalkFrame(1, 2)).toEqual({ frame: 5, flip: true });
  });
});

describe('battleView 좌표·스크롤', () => {
  it('스크롤은 맵 안으로 묶이고 작은 맵은 0', () => {
    expect(clampScroll(-10, 9999, 20, 20)).toEqual({ x: 0, y: 960 - 400 });
    expect(clampScroll(50, 50, 10, 8)).toEqual({ x: 0, y: 0 });
    expect(scrollToCenter(10, 10, 20, 20)).toEqual({ x: 10 * 48 + 24 - 320, y: 10 * 48 + 24 - 200 });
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
  it('PMPALET[0] 위에 SPALET 을 덮고 B,R,G → R,G,B', () => {
    const base = new Uint8Array(768).fill(7);
    const spal = new Uint8Array(738);
    spal.set([30, 10, 20]); // 0번 = B30 R10 G20
    const pal = battlePalette(base, spal);
    expect(pal[0]).toEqual([10, 20, 30]);
    expect(pal[245]).toEqual([0, 0, 0]);
    expect(pal[246]).toEqual([7, 7, 7]); // 246색 파일이면 나머지는 기본 팔레트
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
