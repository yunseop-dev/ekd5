// 효과 애니메이션 포맷: MEFF.E5(Ls12, 엔트리 58개) 엔트리 = MCALLnn.E5(무압축 파일 하나)와 같은 구조.
// 근거: EKD5.EXE 로더 `0x401360`(머리 해석), 재생 `0x4021bc`/`0x403374`, 한 단계 그리기 `0x4025df`, 효과음 `0x403548`·`0x4023be`.
//   머리 20B: u8 단계 수 S, u8 그림 수 F, u8 마스크 수 M, u8 팔레트 수 P, u32 단계 시간(ms, /50 = 틱), u32 w, u32 h, u32 효과음 번호(SE_M_xx)
//   단계 S × 20B: u8 그림, u8 팔레트(0xFF 없음), u8 마스크/투명 단계 b2, u8 밝기 단계 b3, u32 그리기 방식(0 일반, 1 마스크),
//                 i32 dx, i32 dy, u8 표시(1 명중 시점 콜백, 2 = 첫 단계 효과음 끔, 3 = 이 단계에서 효과음), 3바이트 쓰레기
//   그림 F × w·h (8bpp, 0 = 투명) → 마스크 M × w·h → 팔레트 P × 768(B,R,G)
// 그리는 위치: 대상 칸 가운데(칸 왼쪽 위 + 24) − (w/2, h/2) + (dx, dy)  (`0x401d04`, `0x403015`).

export interface FxStep {
  frame: number;
  palette: number;
  /** 마스크 번호(방식 1) 또는 투명 단계(방식 0, 0 = 불투명 … 16). */
  b2: number;
  /** 밝기/가산 단계(0~16). */
  b3: number;
  mode: number;
  dx: number;
  dy: number;
  /** 단계 표시 바이트(+0x10). */
  mark: number;
}

export interface FxAnim {
  stepMs: number;
  w: number;
  h: number;
  /** SE_M_xx 번호(효과음 id 100 + 이 값). */
  se: number;
  steps: FxStep[];
  frames: Uint8Array[];
  masks: Uint8Array[];
  palettes: Uint8Array[];
}

/** MEFF 엔트리 또는 MCALL 파일 바이트를 해석한다. 길이가 맞지 않으면 예외. */
export function parseFxAnim(d: Uint8Array): FxAnim {
  if (d.length < 20) throw new Error(`효과 데이터가 너무 짧음: ${d.length}B`);
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const ns = d[0]!;
  const nf = d[1]!;
  const nm = d[2]!;
  const np = d[3]!;
  const stepMs = dv.getUint32(4, true);
  const w = dv.getUint32(8, true);
  const h = dv.getUint32(12, true);
  const se = dv.getUint32(16, true);
  const need = 20 + ns * 20 + (nf + nm) * w * h + np * 768;
  if (d.length < need) throw new Error(`효과 데이터 크기 불일치: ${d.length}B < ${need}B`);
  const steps: FxStep[] = [];
  for (let i = 0; i < ns; i++) {
    const o = 20 + i * 20;
    steps.push({
      frame: d[o]!,
      palette: d[o + 1]!,
      b2: d[o + 2]!,
      b3: d[o + 3]!,
      mode: dv.getUint32(o + 4, true),
      dx: dv.getInt32(o + 8, true),
      dy: dv.getInt32(o + 12, true),
      mark: d[o + 16]!,
    });
  }
  let o = 20 + ns * 20;
  const frames: Uint8Array[] = [];
  for (let i = 0; i < nf; i++, o += w * h) frames.push(d.subarray(o, o + w * h));
  const masks: Uint8Array[] = [];
  for (let i = 0; i < nm; i++, o += w * h) masks.push(d.subarray(o, o + w * h));
  const palettes: Uint8Array[] = [];
  for (let i = 0; i < np; i++, o += 768) palettes.push(d.subarray(o, o + 768));
  return { stepMs, w, h, se, steps, frames, masks, palettes };
}

/** 단계 i 에서 효과음(SE_M_se)을 울리는가(`0x403548`): 첫 단계는 표시 2 가 아니면 울리고, 표시 3 인 단계는 언제나 울린다. */
export function fxSoundAt(anim: FxAnim, i: number): boolean {
  const st = anim.steps[i];
  if (!st) return false;
  if (i === 0 && st.mark !== 2) return true;
  return st.mark === 3;
}

/** 단계 시간(ms). 원작은 ms/50 틱(최소 1틱). */
export function fxStepMs(anim: FxAnim): number {
  return Math.max(1, Math.floor(anim.stepMs / 50)) * 50;
}

/**
 * 한 단계의 그리기 방식 근사(`0x43230a`/`0x432678` 16단계 색 공간 혼합을 Pixi 혼합 모드로 옮긴 것) [추정]:
 * - 방식 1(마스크): 불투명도 = b3/16(MCALL 이 b3 을 1→16 으로 올리며 나타난다).
 * - 방식 0, b2 = 0: 불투명 그대로.
 * - 방식 0, b3 = 0: 일반 혼합, 불투명도 = 1 − b2/16.
 * - 방식 0, b3 > 0: 밝은 점은 덮고 어두운 점은 배경에 더하는 혼합 → 'screen', 불투명도 ≈ b3/16(최소 0.3).
 */
export function fxStepBlend(st: FxStep): { alpha: number; blend: 'normal' | 'screen' } {
  if (st.mode !== 0) return { alpha: Math.min(1, Math.max(0, st.b3 / 16)), blend: 'normal' };
  if (st.b2 === 0) return { alpha: 1, blend: 'normal' };
  if (st.b3 === 0) return { alpha: Math.max(0, 1 - st.b2 / 16), blend: 'normal' };
  return { alpha: Math.min(1, Math.max(0.3, st.b3 / 16)), blend: 'screen' };
}
