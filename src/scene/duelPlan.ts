// 일기토 화면의 순수 계산(Pixi 의존 없음): 화면 배치, 장수 그림(UNIT_MOV/SPC/ATK 프레임)·위치·효과음·시간을 프레임 목록으로 푼다.
// 근거: EKD5.EXE 일기토 객체 `0x4be3f8` — 배치 `0x44b778`, 자세 16가지 `0x44a6a4`(표 `0x44a834`), 공방 `0x44a514`(0x65)·
// `0x44a5fb`(0x66), 등장 `0x44b600`, 결과 `0x44b25a`. ekd5-battle-notes-map.md 「8. 일기토 op」.
//
// 좌표는 캔버스(640×480) 기준. 장수 그림은 원본 2배(48 → 96, 공격 64 → 128). 1틱 = 50 ms.
// 원작은 한 편의 "현재 그림 버퍼"를 들고 있다가 다른 쪽이 움직일 때 그 버퍼를 다시 그린다(`0x445c6d`). 여기서는 프레임마다
// 두 장수의 모습을 통째로 적는다(DuelFrame.f).
import type { DuelSide } from '../battle/duel.js';
import { familyOf, isMountedFamily } from '../battle/family.js';

export const DUEL_TICK = 50;

/** 일기토 틀(`0x44b778`): x = 뷰 폭/2 − 312, y = 뷰 높이/2 − 136, 624×384 — 맵 창(624×384, 위 56)과 꼭 겹친다. */
export const DUEL_BOX = { x0: 0, y0: 56, x1: 624, y1: 440 } as const;
/** 장수 그림 윗변 y(+0x80 = 틀 가운데 − 48). 96px 그림이 틀 세로 가운데에 온다. */
export const DUEL_FIGHTER_Y = DUEL_BOX.y0 + (DUEL_BOX.y1 - DUEL_BOX.y0) / 2 - 48;
/** 장수 그림 시작 x(+0x24/+0x50 = 틀 가운데 − 144 / + 48). 사이 96px. */
export const DUEL_FIGHTER_X: readonly [number, number] = [DUEL_BOX.x0 + 312 - 144, DUEL_BOX.x0 + 312 + 48];
/** 얼굴 64×80 위치(+0x14/+0x40): 왼쪽 = 틀 + (24, 24), 오른쪽 = 틀 오른쪽 아래 − (88, 104). */
export const DUEL_FACE: readonly [{ x: number; y: number }, { x: number; y: number }] = [
  { x: DUEL_BOX.x0 + 24, y: DUEL_BOX.y0 + 24 },
  { x: DUEL_BOX.x1 - 88, y: DUEL_BOX.y1 - 104 },
];
/** 말풍선 왼쪽 위(+0x1c/+0x48): 왼쪽 = 얼굴 + (96, 8), 오른쪽 = 얼굴 + (−352, 8). 크기 320×64, 꼬리는 얼굴 쪽 16×16. */
export const DUEL_BALLOON: readonly [{ x: number; y: number }, { x: number; y: number }] = [
  { x: DUEL_FACE[0].x + 96, y: DUEL_FACE[0].y + 8 },
  { x: DUEL_FACE[1].x - 352, y: DUEL_FACE[1].y + 8 },
];
export const DUEL_BALLOON_W = 320;
export const DUEL_BALLOON_H = 64;
/** 말풍선 한 페이지 줄 수(`0x44532f`: 3줄, 줄 간격 20px, 글자 시작 x + 16, y + 5). */
export const DUEL_BALLOON_LINES = 3;

export type DuelImgFile = 'mov' | 'spc' | 'atk';

/** 장수 그림 한 장. flip = 좌우 반전(원작 옆모습은 왼쪽을 본다). */
export interface DuelImg {
  file: DuelImgFile;
  frame: number;
  flip: boolean;
}

/** 한 편 장수의 지속 상태(+0x0e 방향, +0x20 x, 지금 그림, 회색 여부). */
export interface DuelFighter {
  /** 1 = 오른쪽을 봄, 3 = 왼쪽을 봄(`0x44bb1f`: 왼쪽 편 1, 오른쪽 편 3). */
  facing: 1 | 3;
  x: number;
  img: DuelImg | null;
  grey: boolean;
}

/** 프레임 안 한 장수 모습. dx = 저장 위치는 그대로 두고 이번 프레임만 밀려 그려짐. flash = 하얗게(0~15, 4비트 색 성분에 더함). */
export interface DuelFighterSnap {
  x: number;
  img: DuelImg | null;
  flash: number;
  grey: boolean;
}

export interface DuelFrame {
  f: [DuelFighterSnap, DuelFighterSnap];
  /** 이 프레임을 그리기 직전에 울릴 효과음(SE%02d). */
  se?: number[];
  /** 이 프레임을 보여 주는 시간. */
  ms: number;
}

export interface DuelStage {
  f: [DuelFighter, DuelFighter];
  /** 장수 병과(이동 효과음·궁병 판정용). */
  classIds: [number, number];
}

export function initialStage(classIds: [number, number]): DuelStage {
  return {
    f: [
      { facing: 1, x: DUEL_FIGHTER_X[0], img: null, grey: false },
      { facing: 3, x: DUEL_FIGHTER_X[1], img: null, grey: false },
    ],
    classIds,
  };
}

/** 그림 크기(그릴 때 x−16, y−16 으로 당김: 공격 128px). */
export function imgSize(img: DuelImg): number {
  return img.file === 'atk' ? 128 : 96;
}

/**
 * 실제로 그리는 왼쪽 x(`0x445d9d`): 공격 그림은 −16, 그 뒤 틀 안으로 묶는다(x < x0 → x0, x + 크기 ≥ x1 → x1 − 크기 − 1).
 * 저장된 x 는 바꾸지 않는다.
 */
export function drawX(x: number, img: DuelImg): number {
  const size = imgSize(img);
  let v = img.file === 'atk' ? x - 16 : x;
  if (v < DUEL_BOX.x0) v = DUEL_BOX.x0;
  if (v + size >= DUEL_BOX.x1) v = DUEL_BOX.x1 - size - 1;
  return v;
}

const other = (side: DuelSide): DuelSide => (side === 0 ? 1 : 0);
/** 바라보는 쪽 부호(+1 오른쪽, −1 왼쪽). */
const dirOf = (f: DuelFighter): 1 | -1 => (f.facing === 1 ? 1 : -1);
/** 옆모습(MOV 4·5·8, SPC 2, ATK 8~11)은 왼쪽을 보므로 오른쪽을 볼 때 반전한다(`0x441e95` 캐시 반전·`0x421403`). */
const sideFlip = (f: DuelFighter): boolean => f.facing === 1;

const mov = (frame: number, f: DuelFighter): DuelImg => ({ file: 'mov', frame, flip: frame === 4 || frame === 5 || frame === 8 ? sideFlip(f) : false });
const spc = (frame: number, f: DuelFighter): DuelImg => ({ file: 'spc', frame, flip: frame === 2 ? sideFlip(f) : false });
const atk = (frame: number, f: DuelFighter): DuelImg => ({ file: 'atk', frame, flip: frame >= 8 ? sideFlip(f) : false });

/**
 * 이동 효과음(`0x441634` → `0x4414fb`, 지형 없음 = 병과 계열 표 `0x44161d`): 군주·기병·궁기병·기마책사·서량기병 SE24,
 * 포차·물자대·식량대 SE25, 선인 없음, 그 밖 SE23.
 */
export function marchSe(classId: number): number | null {
  const fam = familyOf(classId);
  if (fam === 0 || fam === 3 || fam === 4 || fam === 11 || fam === 13) return 24;
  if (fam === 5 || fam === 21 || fam === 22) return 25;
  if (fam === 20) return null;
  return 23;
}

/** 지형 효과음(`0x4414fb` 의 앞 갈래, 표 `0x4415f1`): 옮겨 간 칸이 2 → SE27, 7 → SE26, 9·13 → SE29, 10 → SE28. */
const TERRAIN_WALK_SE: Readonly<Record<number, number>> = { 2: 27, 7: 26, 9: 29, 10: 28, 13: 29 };

/** 전투 걷기 한 칸의 효과음(`0x44473b` → `0x4414fb(계열, 옮겨 간 칸의 지형)`): 지형 소리가 있으면 그것, 없으면 병과 계열 소리. */
export function walkSe(classId: number, terrain: number | null): number | null {
  return (terrain !== null ? TERRAIN_WALK_SE[terrain] : undefined) ?? marchSe(classId);
}

/**
 * 한 칸(48px)을 몇 틱에 걷는지. 한 틱(`0x4036a0(1)`)에 나아가는 픽셀 = 이동 속도 설정(0 빠름·1 보통·2 느림)별로
 * 기마 계열(`0x4420cf`) 48·24·12, 그 밖 48·12·6(`0x4444f1`~`0x444540`). 그래서 보통 속도에서는 기마가 두 배 빠르다.
 */
export function walkTicks(classId: number, speed: 0 | 1 | 2): number {
  return isMountedFamily(familyOf(classId)) ? [1, 2, 4][speed]! : [1, 4, 8][speed]!;
}

/** 궁병 계열(궁병·궁기병, `0x442203`): 공방 앞 자세가 빠르다(1틱씩, SE37). */
export function isArcherClass(classId: number): boolean {
  const fam = familyOf(classId);
  return fam === 2 || fam === 4;
}

class FrameWriter {
  readonly frames: DuelFrame[] = [];
  readonly st: DuelStage;
  constructor(st: DuelStage) {
    this.st = st;
  }
  /** 지금 상태를 한 프레임으로. over = 이번 프레임만 덮어쓸 값. */
  push(ms: number, se?: (number | null)[], over: Partial<Record<DuelSide, Partial<DuelFighterSnap>>> = {}): void {
    const snap = (side: DuelSide): DuelFighterSnap => {
      const f = this.st.f[side];
      return { x: f.x, img: f.img, flash: 0, grey: f.grey, ...over[side] };
    };
    const ses = (se ?? []).filter((v): v is number => v !== null);
    this.frames.push({ f: [snap(0), snap(1)], ms, ...(ses.length ? { se: ses } : {}) });
  }
}

/** 마지막 프레임은 다음 명령까지 남는다는 뜻으로 시간을 0 으로 둔다(대기 없이 다음 명령으로). */
function finish(w: FrameWriter): DuelFrame[] {
  // 하얗게 빛나는 장면이나 이번 프레임만 밀려 그린 장면으로 끝나면 지금 상태 그대로 한 장을 더 둔다(남는 모습은 저장된 그림).
  const tail = w.frames[w.frames.length - 1];
  if (tail && tail.f.some((s, i) => s.flash > 0 || s.x !== w.st.f[i]!.x || s.img !== w.st.f[i]!.img)) w.push(0);
  const last = w.frames[w.frames.length - 1];
  if (last) last.ms = 0;
  return w.frames;
}

const T = DUEL_TICK;

/**
 * 0x64 DUEL_ACT(편, 자세) — `0x44a6a4` 표 16칸. 원작 그대로인 칸과 시간:
 *  0 옆모습 정지(MOV 8) SE08 · 1 뒤돌기(방향 반대로, MOV 8) SE06 · 2 앞으로 달리기 24px × 4(MOV 4,4,5,5 1틱씩, 걸음마다 이동음)
 *  3 앞으로 걷기 8px × 4(이동음 1번) · 4 뒤로 물러나기 8px × 4(SE06) · 5 만세(SPC 4) SE08 · 6 막기(SPC 2) SE08
 *  7 맞음(SPC 3) SE08 · 8 무기 듦(ATK 8) SE08 · 9 휘두름(ATK 8~11 1틱씩, SE07) · 10 휘두름 두 번(2틱씩, 매번 SE07)
 *  11 쓰러짐(MOV 9) SE08 · 12 헐떡임(MOV 9↔10 8틱씩 6장) SE08 · 13 사라짐 · 14·15 S_54 전용 긴 연출(아래 [추정])
 * 그 밖의 번호는 아무것도 하지 않는다. 마지막 그림은 다음 명령까지 남는다.
 */
export function planAct(st: DuelStage, side: DuelSide, act: number): DuelFrame[] {
  const f = st.f[side];
  const w = new FrameWriter(st);
  const set = (img: DuelImg | null) => {
    f.img = img;
  };
  switch (act) {
    case 0:
      set(mov(8, f));
      w.push(0, [8]);
      break;
    case 1:
      f.facing = f.facing === 1 ? 3 : 1;
      set(mov(8, f));
      w.push(0, [6]);
      break;
    case 2:
    case 3: {
      const step = act === 2 ? 24 : 8;
      const se = marchSe(st.classIds[side]);
      for (let i = 0; i < 4; i++) {
        f.x += step * dirOf(f);
        set(mov(4 + (i >> 1), f));
        w.push(T, act === 2 || i === 0 ? [se] : undefined);
      }
      break;
    }
    case 4:
      for (let i = 0; i < 4; i++) {
        f.x -= 8 * dirOf(f);
        set(mov(4 + (i >> 1), f));
        w.push(T, i === 0 ? [6] : undefined);
      }
      break;
    case 5:
      set(spc(4, f));
      w.push(0, [8]);
      break;
    case 6:
      set(spc(2, f));
      w.push(0, [8]);
      break;
    case 7:
      set(spc(3, f));
      w.push(0, [8]);
      break;
    case 8:
      set(atk(8, f));
      w.push(0, [8]);
      break;
    case 9:
      for (let i = 0; i < 4; i++) {
        set(atk(8 + i, f));
        w.push(T, i === 0 ? [7] : undefined);
      }
      break;
    case 10:
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < 4; i++) {
          set(atk(8 + i, f));
          w.push(2 * T, i === 0 ? [7] : undefined);
        }
      }
      break;
    case 11:
      set(mov(9, f));
      w.push(0, [8]);
      break;
    case 12:
      for (let i = 0; i < 6; i++) {
        set(mov(9 + (i & 1), f));
        w.push(8 * T, i === 0 ? [8] : undefined);
      }
      break;
    case 13:
      set(null);
      w.push(0);
      break;
    case 14: {
      // [추정] `0x44706a`(S_54 장비 등 한 번): BGM 21 → SPC 앞·옆·뒤·옆 제자리 돌기 16장(2틱) → 40틱 → 8px × 8 물러남 → 20틱 →
      // 8px × 8 나아감 → 40틱 → 공격 그림으로 4px × 20 돌진 → 40틱. 걸음 수·대기는 디스어셈블 값, 프레임 고르기는 단순화.
      const spin: [number, boolean][] = [
        [0, false],
        [2, true],
        [1, false],
        [2, false],
      ];
      for (let i = 0; i < 16; i++) {
        const [fr, fl] = spin[i % 4]!;
        set({ file: 'spc', frame: fr, flip: fl });
        w.push(2 * T);
      }
      w.push(40 * T);
      for (let i = 0; i < 8; i++) {
        f.x -= 8 * dirOf(f);
        set(mov(4 + ((i >> 1) & 1), f));
        w.push(2 * T);
      }
      w.push(20 * T);
      for (let i = 0; i < 8; i++) {
        f.x += 8 * dirOf(f);
        set(mov(4 + ((i >> 1) & 1), f));
        w.push(2 * T);
      }
      w.push(40 * T);
      for (let i = 0; i < 20; i++) {
        f.x += 4 * dirOf(f);
        set(atk(8 + (i & 3), f));
        w.push(2 * T, i === 0 ? [7] : undefined);
      }
      w.push(40 * T);
      break;
    }
    case 15: {
      // [추정] `0x447ac3`(S_54 한 번): BGM 20 → 옆모습 걷기 4장 20틱씩 → 6장씩 두 번 8틱/10틱 간격으로 깜빡이며 바뀜.
      // 정확한 그림 순서는 미확인 — 걷기·정지 그림을 번갈아 보이는 것으로 둔다.
      for (let i = 0; i < 4; i++) {
        set(mov(4 + (i & 1), f));
        w.push(20 * T);
      }
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < 6; i++) {
          set(i % 3 === 0 ? mov(8, f) : mov(4 + (i & 1), f));
          w.push((i === 0 || i === 3 ? 8 : 1) * T);
        }
        w.push(10 * T);
      }
      break;
    }
    default:
      return [];
  }
  return finish(w);
}

/** 0x65·0x66 공방 앞 자세(`0x447f94`): 무기 듦(ATK 8) → 치켜듦(ATK 9). 궁병은 1틱씩(첫 장 SE37), charge 면 장마다 SE33 + 12틱 동안 하얗게 빛남. */
function windup(st: DuelStage, side: DuelSide, w: FrameWriter, charge: boolean): void {
  const f = st.f[side];
  const archer = isArcherClass(st.classIds[side]);
  for (let i = 0; i < 2; i++) {
    f.img = atk(8 + i, f);
    if (archer) {
      w.push(T, i === 0 ? [37] : undefined);
    } else if (charge) {
      for (let k = 0; k < 12; k++) w.push(T, k === 0 ? [33] : undefined, { [side]: { flash: k } });
    } else {
      w.push((i === 0 ? 2 : 8) * T);
    }
  }
}

/**
 * 0x65(family 2)·0x66(family 3) 공방. side = 공격하는 편, k = 종류, s = 0x65 에서는 기 모으기(앞 자세가 빛남), 0x66 의 k 0 에서는
 * 막기(1) / 맞기(0). 공통: 공격자는 ATK 10·11(1틱씩) 뒤 ATK 11 로 남는다. d = 공격자가 오른쪽을 보면 +32, 왼쪽이면 −32.
 *  0x65 k0 맞음: 상대 SPC 3, 0·1번째 프레임에 SE36 + 상대가 d 만큼 밀려 그려지고 하얗게(12)
 *  0x65 k1 막음: 상대 SPC 2(공격자를 봄), 0·1번째 프레임에 SE31 + d 만큼 밀려 그려짐
 *  0x65 k2 막고 밀림: 상대 SPC 2, 0·1번째 SE31 + 하얗게, 상대 x += d, d, d/2, d/2(합 96px)
 *  0x65 k3 날아감: 상대가 걷기 그림(MOV 4 → 5)으로 40, 40, 16px(합 96px) 밀림, 0·1번째 SE07
 *  0x65 k4 베고 지나감: 상대를 공격자와 같은 쪽으로 돌려 세우고(MOV 8), 0·1번째 SE07, 마지막 프레임에 공격자가 ±192px 건너편으로
 *  0x66 k0 밀어붙임: 첫 프레임에 둘 다 d 만큼 나아감, 0·1번째 SE31(막기)/SE36(맞기) + 상대 하얗게
 *  0x66 k1 연속 공격 [추정: 8프레임 두 번 치기로 단순화], 0x66 k2 마주 달려 부딪힘 [추정: 순서 단순화]
 */
export function planClash(st: DuelStage, side: DuelSide, family: 2 | 3, k: number, s: number): DuelFrame[] {
  const me = st.f[side];
  const os = other(side);
  const op = st.f[os];
  const w = new FrameWriter(st);
  const d = 32 * dirOf(me);
  // 상대 반응 그림: 막기 = 옆모습 SPC 2(공격자를 봄 = 공격자와 반대 방향), 맞기 = SPC 3.
  const guardImg = (): DuelImg => ({ file: 'spc', frame: 2, flip: me.facing !== 1 });
  const hitImg = (): DuelImg => ({ file: 'spc', frame: 3, flip: false });
  const strike = (onStep: (i: number) => void): void => {
    for (let i = 0; i < 6; i++) {
      me.img = atk(i < 2 ? 10 + i : 11, me);
      onStep(i);
    }
  };
  if (family === 2) {
    const charge = s !== 0;
    switch (k) {
      case 0:
      case 1: {
        op.img = k === 1 ? guardImg() : hitImg();
        windup(st, side, w, charge);
        strike((i) => {
          if (i < 2) w.push(T, [k === 1 ? 31 : 36], { [os]: { x: op.x + d, flash: k === 1 ? 0 : 12 } });
          else w.push(T);
        });
        break;
      }
      case 2: {
        op.img = guardImg();
        windup(st, side, w, charge);
        strike((i) => {
          if (i === 1 || i === 2) op.x += d;
          else if (i === 3 || i === 4) op.x += d / 2;
          if (i < 2) w.push(T, [31], { [os]: { flash: 12 } });
          else w.push(T);
        });
        break;
      }
      case 3: {
        windup(st, side, w, charge);
        strike((i) => {
          if (i < 2) {
            op.x += 40 * dirOf(me);
            op.img = mov(4, op);
            w.push(T, [7], { [os]: { x: op.x + 16 * dirOf(me) } });
          } else {
            if (i === 2) op.x += 16 * dirOf(me);
            op.img = mov(i === 2 ? 4 : 5, op);
            w.push(T);
          }
        });
        break;
      }
      case 4: {
        const before = op.img;
        op.facing = me.facing;
        windup(st, side, w, charge);
        strike((i) => {
          if (i < 2) w.push(T, [7], { [os]: { img: before } });
          else if (i < 5) w.push(T, undefined, { [os]: { img: before } });
          else {
            me.x += 192 * dirOf(me);
            op.img = mov(8, op);
            w.push(T);
          }
        });
        break;
      }
      default:
        return [];
    }
    return finish(w);
  }
  // family 3
  const guard = s !== 0;
  switch (k) {
    case 0: {
      op.img = guard ? guardImg() : hitImg();
      windup(st, side, w, false);
      strike((i) => {
        if (i === 0) {
          me.x += d;
          op.x += d;
        }
        if (i < 2) w.push(T, [guard ? 31 : 36], { [os]: { flash: 12 } });
        else w.push(T);
      });
      break;
    }
    case 1: {
      // [추정] `0x44973e`: 8프레임 동안 두 번 친다(4번째·8번째에 SE + 상대 하얗게), 첫 타에 둘 다 d, 둘째 타에 2d 나아감.
      op.img = guard ? guardImg() : hitImg();
      for (let r = 0; r < 2; r++) {
        for (let i = 0; i < 4; i++) {
          me.img = atk(8 + i, me);
          if (i === 0) {
            me.x += d * (r + 1);
            op.x += d * (r + 1);
          }
          if (i === 3) w.push(T, [guard ? 31 : 36], { [os]: { flash: 12 } });
          else w.push(T);
        }
      }
      break;
    }
    case 2: {
      // [추정] `0x44a184`: 둘이 걷기 그림으로 마주 달려(공격자 24px, 상대 48px 씩) 만나는 프레임에 SE31 + 둘 다 하얗게 → 20틱.
      op.facing = me.facing === 1 ? 3 : 1;
      for (let i = 0; i < 4; i++) {
        me.x += 24 * dirOf(me);
        op.x += 48 * dirOf(op);
        me.img = mov(4 + (i & 1), me);
        op.img = mov(4 + (i & 1), op);
        w.push(T);
      }
      me.img = atk(10, me);
      op.img = atk(10, op);
      for (let i = 0; i < 4; i++) w.push(T, i === 0 ? [31] : undefined, { 0: { flash: 12 - i * 3 }, 1: { flash: 12 - i * 3 } });
      me.img = atk(11, me);
      op.img = atk(11, op);
      w.push(20 * T);
      break;
    }
    default:
      return [];
  }
  return finish(w);
}

/** 0x60 등장(`0x44b600`): 옆모습 정지(MOV 8)가 하얀색(15)에서 1틱마다 1씩 원래 색으로(16장) → 5틱. */
export function planAppear(st: DuelStage, side: DuelSide): DuelFrame[] {
  const f = st.f[side];
  f.img = mov(8, f);
  const w = new FrameWriter(st);
  for (let lv = 15; lv >= 0; lv--) w.push(T, undefined, { [side]: { flash: lv } });
  w.push(5 * T);
  return w.frames;
}

/** 0x62 결과(`0x44b25a`): 20틱 → 진 쪽 장수 그림·얼굴을 회색으로 → 20틱. */
export function planResult(st: DuelStage, winner: DuelSide): DuelFrame[] {
  const w = new FrameWriter(st);
  w.push(20 * T);
  st.f[other(winner)].grey = true;
  w.push(20 * T);
  return w.frames;
}

/** 말풍선 글을 3줄씩 페이지로 나눈다(`0x44532f`). 빈 줄도 한 줄로 센다. */
export function balloonPages(text: string): string[][] {
  const lines = text.replace(/\n+$/, '').split('\n');
  const pages: string[][] = [];
  for (let i = 0; i < lines.length; i += DUEL_BALLOON_LINES) pages.push(lines.slice(i, i + DUEL_BALLOON_LINES));
  return pages;
}

/** 자동 넘김 대기(메시지 대기 짧다 0/보통 1/길다 2 → 0.5/1.2/2초, `0x445662` 의 `0x42ec06(5/12/20)`). 자동이 아니면 기다리지 않는다(값 3). */
export function balloonPageWaitMs(auto: boolean, speed = 1): number {
  if (!auto) return 0;
  return ([5, 12, 20][speed] ?? 12) * 100;
}
