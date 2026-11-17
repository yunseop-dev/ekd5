// 전투 연출의 순수 계산(Pixi 의존 없음): UNIT_ANIM(0x50) 프레임 순서, 상태이상 아이콘, 맵 오브젝트(불) 프레임, 칸 단위 화면 맞춤.
// 근거: EKD5.EXE `0x45976f`(op 0x50 본체, 연출 13가지), `0x440c8f`(유닛 그리기 — 상태 아이콘·독 색), `0x454724`(맵 오브젝트),
// `0x45701f`(칸을 화면 가운데로). 시간 단위: 1틱 = 50 ms(`0x4036a0(n)` = n틱 대기).
import type { Direction } from '../battle/types.js';
import { CELL_PX, BATTLE_VIEW_H, BATTLE_VIEW_W } from './battleView.js';

/** 연출 한 장면: 어느 파일의 몇 번 프레임을 얼마 동안. */
export interface UnitAnimFrame {
  /** UNIT_SPC(48×48 × 5), UNIT_MOV(48×48 × 11), UNIT_ATK(64×64 × 12). */
  file: 'spc' | 'mov' | 'atk';
  frame: number;
  flip: boolean;
  /** 이 장면을 보여 주는 시간(ms). 0 = 마지막 장면(다음 UNIT_ANIM 이 올 때까지 남는다). */
  ms: number;
  /** 칸 기준 y 오프셋(px). 0x50 연출 10 의 "깡충". */
  dy?: number;
  /** 이 장면을 보이기 직전에 울릴 효과음(SE%02d). */
  se?: number;
}

export interface UnitAnimPlan {
  frames: UnitAnimFrame[];
  /** 끝나면 평소 모습으로 되돌리는가(연출 0·7·10). false 면 마지막 장면이 남는다. */
  restore: boolean;
}

const TICK = 50;

/** UNIT_SPC 방향 프레임(`0x45976f` 연출 2): 위 1, 오른쪽 2(반전), 아래 0, 왼쪽 2. */
function spcDir(dir: Direction): { frame: number; flip: boolean } {
  return dir === 0 ? { frame: 1, flip: false } : dir === 2 ? { frame: 0, flip: false } : { frame: 2, flip: dir === 1 };
}

/** UNIT_ATK 방향 묶음 첫 프레임: 아래 0~3, 위 4~7, 옆(왼쪽) 8~11, 오른쪽은 옆을 반전. */
function atkBase(dir: Direction): { base: number; flip: boolean } {
  return dir === 0 ? { base: 4, flip: false } : dir === 2 ? { base: 0, flip: false } : { base: 8, flip: dir === 1 };
}

/**
 * UNIT_ANIM(0x50) 연출 번호 → 프레임 순서. 원작 표(`0x45b10d`, 13칸):
 *  0 평소 모습으로 되돌림 · 1 SPC 4(만세) · 2 SPC 방향(막기) · 3 SPC 3(맞음) · 4 MOV 9(지침) · 5 ATK 방향 첫 장(무기 듦)
 *  6 ATK 방향 4장 1틱씩(휘두름, SE07) · 7 ATK 4장 2틱씩 × 2회(SE07 매회) 뒤 되돌림
 *  8 두리번: 옆(오른쪽) 걷기 4장 → 옆(왼쪽) 4장 → 위 4장 → 아래 4장, 2틱씩(SE06 두 번) · 9 MOV 9↔10 8틱씩 6장(헐떡임)
 *  10 SPC 3 → 2틱 뒤 4px 위로 3틱 → 되돌림(깜짝) · 11 제자리 돌기(앞·왼옆·뒤·오른옆) 9장 2틱씩 뒤 SPC 4
 *  12 제자리 돌기 5장 2틱씩(마지막 = 앞모습 정지)
 * 1~5·9·10 은 SE08 을 한 번 울린다. 그 밖의 번호는 아무것도 그리지 않는다.
 */
export function unitAnimPlan(anim: number, dir: Direction): UnitAnimPlan | null {
  const sd = spcDir(dir);
  const ab = atkBase(dir);
  switch (anim) {
    case 0:
      return { frames: [], restore: true };
    case 1:
      return { frames: [{ file: 'spc', frame: 4, flip: false, ms: 0, se: 8 }], restore: false };
    case 2:
      return { frames: [{ file: 'spc', frame: sd.frame, flip: sd.flip, ms: 0, se: 8 }], restore: false };
    case 3:
      return { frames: [{ file: 'spc', frame: 3, flip: false, ms: 0, se: 8 }], restore: false };
    case 4:
      return { frames: [{ file: 'mov', frame: 9, flip: false, ms: 0, se: 8 }], restore: false };
    case 5:
      return { frames: [{ file: 'atk', frame: ab.base, flip: ab.flip, ms: 0, se: 8 }], restore: false };
    case 6: {
      const frames: UnitAnimFrame[] = [0, 1, 2, 3].map((i) => ({ file: 'atk', frame: ab.base + i, flip: ab.flip, ms: TICK }));
      frames[0]!.se = 7;
      frames[3]!.ms = 0;
      return { frames, restore: false };
    }
    case 7: {
      const frames: UnitAnimFrame[] = [];
      for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) frames.push({ file: 'atk', frame: ab.base + i, flip: ab.flip, ms: 2 * TICK, se: i === 0 ? 7 : undefined });
      return { frames, restore: true };
    }
    case 8: {
      // 첫 묶음: 버퍼 앞 = 옆 걷기 4·5 반전(오른쪽), 뒤 = 4·5(왼쪽). 둘째 묶음: 앞 = 위 2·3, 뒤 = 아래 0·1. i 0~3 앞, 4~7 뒤.
      const frames: UnitAnimFrame[] = [];
      const half = (a: [number, boolean], b: [number, boolean], se: number): void => {
        for (let i = 0; i < 8; i++) {
          const [base, flip] = i < 4 ? a : b;
          frames.push({ file: 'mov', frame: base + (i & 1), flip, ms: 2 * TICK, se: i === 0 ? se : undefined });
        }
      };
      half([4, true], [4, false], 6);
      half([2, false], [0, false], 6);
      frames[frames.length - 1]!.ms = 0;
      return { frames, restore: false };
    }
    case 9: {
      const frames: UnitAnimFrame[] = [];
      for (let i = 0; i < 6; i++) frames.push({ file: 'mov', frame: 9 + (i & 1), flip: false, ms: 8 * TICK, se: i === 0 ? 8 : undefined });
      frames[5]!.ms = 0;
      return { frames, restore: false };
    }
    case 10:
      return {
        frames: [
          { file: 'spc', frame: 3, flip: false, ms: 2 * TICK, se: 8 },
          { file: 'spc', frame: 3, flip: false, ms: 3 * TICK, dy: -4 },
        ],
        restore: true,
      };
    case 11:
    case 12: {
      const spin: [number, boolean][] = [
        [6, false],
        [8, false],
        [7, false],
        [8, true],
      ];
      const n = anim === 11 ? 9 : 5;
      const frames: UnitAnimFrame[] = [];
      for (let i = 0; i < n; i++) frames.push({ file: 'mov', frame: spin[i % 4]![0], flip: spin[i % 4]![1], ms: 2 * TICK });
      if (anim === 11) frames.push({ file: 'spc', frame: 4, flip: false, ms: 0 });
      else frames[frames.length - 1]!.ms = 0;
      return { frames, restore: false };
    }
    default:
      return null;
  }
}

/** 연출 앞뒤 8틱 대기를 건너뛰는 번호(`0x45976f`: 0 과 11). */
export function unitAnimSkipsWaits(anim: number): boolean {
  return anim === 0 || anim === 11;
}

/** MARK.E5(무압축, 그대로 버퍼 `0x4b92c8` 에 읽힌다) 안 그림 위치. 48×48 = 0x900B, 16×16 = 0x100B. */
export const MARK_OFFSETS = {
  /** 맵 오브젝트 종류 0(불): 4프레임(전투 틱 & 3). */
  fire: 0x8bc0,
  /** 종류 1·2: 2프레임(틱 & 1), 종류 3: 1장. */
  obj1: 0xafc0,
  obj2: 0x1b2e0,
  obj3: 0x1ec0,
  /** 상태 아이콘 16×16: 혼란 "?", 금책, 부동. */
  iconConfusion: 0x19fc0,
  iconSilence: 0x1a0c0,
  iconImmobile: 0x1a1c0,
} as const;

/** 맵 오브젝트 종류 → 이번 틱에 그릴 MARK 48×48 그림 위치(`0x454724`). 알 수 없는 종류면 null. */
export function mapObjectMarkOffset(kind: number, tick: number): number | null {
  switch (kind) {
    case 0:
      return MARK_OFFSETS.fire + (tick & 3) * 0x900;
    case 1:
      return MARK_OFFSETS.obj1 + (tick & 1) * 0x900;
    case 2:
      return MARK_OFFSETS.obj2 + (tick & 1) * 0x900;
    case 3:
      return MARK_OFFSETS.obj3;
    default:
      return null;
  }
}

/**
 * 맵 위 상태 아이콘(`0x440c8f`): 칸 위쪽 줄(y = 칸 맨 위)에 16×16. 하나뿐이면 x = 4 + (틱&1)·24 로 좌우를 오가고,
 * 둘 이상이면 홀수 틱에 앞의 것을 x 4, 짝수 틱에 뒤의 것을 x 28 에 그린다. 조합 순서는 원작 분기 그대로:
 * 혼란+부동(+금책) → 혼란/부동, 혼란+금책 → 혼란/금책, 부동+금책 → 부동/금책. 독(0x10)은 아이콘이 없고 색으로 표시한다.
 */
export function statusIcon(ailments: number, tick: number): { offset: number; x: number } | null {
  const c = (ailments & 8) !== 0;
  const s = (ailments & 4) !== 0;
  const i = (ailments & 2) !== 0;
  const odd = (tick & 1) !== 0;
  const pair = (a: number, b: number) => (odd ? { offset: a, x: 4 } : { offset: b, x: 28 });
  if (c && i) return pair(MARK_OFFSETS.iconConfusion, MARK_OFFSETS.iconImmobile);
  if (c && s) return pair(MARK_OFFSETS.iconConfusion, MARK_OFFSETS.iconSilence);
  if (i && s) return pair(MARK_OFFSETS.iconImmobile, MARK_OFFSETS.iconSilence);
  const single = c ? MARK_OFFSETS.iconConfusion : i ? MARK_OFFSETS.iconImmobile : s ? MARK_OFFSETS.iconSilence : null;
  return single === null ? null : { offset: single, x: 4 + (tick & 1) * 24 };
}

/** 독 색 깜빡임(`0x440c8f` → `0x432aee`(4, 8, 4)): 틱 & 3 ≥ 2 인 동안 초록 쪽으로 물들인다. */
export function poisonTintOn(ailments: number, tick: number): boolean {
  return (ailments & 0x10) !== 0 && (tick & 3) >= 2;
}

/**
 * 칸 (x, y)를 화면 가운데로(`0x45701f`): 칸 단위로 왼쪽 위 = (x − 보이는 칸 수/2, y − …/2)를 맵 안으로 묶는다.
 * 보이는 칸 수 = 640/48 → 13, 400/48 → 8.
 */
export function scrollToCellCentered(x: number, y: number, gridW: number, gridH: number): { x: number; y: number } {
  const vw = Math.floor(BATTLE_VIEW_W / CELL_PX);
  const vh = Math.floor(BATTLE_VIEW_H / CELL_PX);
  let cx = Math.max(x - Math.floor(vw / 2), 0);
  let cy = Math.max(y - Math.floor(vh / 2), 0);
  if (cx + vw > gridW) cx = Math.max(gridW - vw, 0);
  if (cy + vh > gridH) cy = Math.max(gridH - vh, 0);
  // 원작 뷰는 13칸(624px)만 칸으로 맞추고 나머지 16px 은 그냥 다음 칸이 보인다. 맵 끝에서 넘치지 않게 px 로 한 번 더 묶는다.
  const maxX = Math.max(0, gridW * CELL_PX - BATTLE_VIEW_W);
  const maxY = Math.max(0, gridH * CELL_PX - BATTLE_VIEW_H);
  return { x: Math.min(cx * CELL_PX, maxX), y: Math.min(cy * CELL_PX, maxY) };
}
