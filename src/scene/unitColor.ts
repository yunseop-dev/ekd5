// 맵 위 유닛 그림의 상태 색(EKD5.EXE `0x440c8f` — 대기 모습을 찍는 함수). 색 하나하나를 4비트 성분으로 낮춰 더하고 뺀 뒤 팔레트에서 가장
// 가까운 색으로 되돌린다. 지형 가림·나룻배(`0x45335c`)와 상태 아이콘은 그 뒤에 그리므로 물들지 않는다.
//  - 행동 끝(`0x440cd9`~`0x440d1b`): +0xd 의 비트 2·4 가 모두 켜지고 HP > 0 이면 `0x432a30(그림, 48, 48, 4)` = 세 성분에서 4 씩 뺀다(0 에서 멈춤).
//  - 독: 틱 & 3 ≥ 2 인 동안 `0x432aee(…, 4, 8, 4)` = 빨강·파랑 −6, 초록 +2. 행동 끝 색 위에 겹친다.
//  - 걷는 중(`0x444170`)·연출 그림(`0x45976f`)·공격 그림(`0x404849`)은 원래 색이다. 책략 명중 자세(`0x42459c`)만 행동 끝이면 어둡다.
import { BufferImageSource, Texture } from 'pixi.js';
import type { RGB } from '../data/gfx.js';
import type { BattleUnit } from '../battle/types.js';

/** 팔레트 한 색의 4비트 성분. 순서는 팔레트 파일(파랑, 빨강, 초록) — 지배 성분의 동점 처리가 이 순서를 따른다. */
type Nibbles = readonly [number, number, number];

const nibbles = (c: RGB): Nibbles => [c[2] >> 4, c[0] >> 4, c[1] >> 4];

/** 가장 큰 성분의 번호(동점이면 앞, 모두 0 이면 0). */
function dominant(c: Nibbles): number {
  let at = 0;
  for (let i = 1; i < 3; i++) if (c[i]! > c[at]!) at = i;
  return at;
}

/**
 * 4비트 색 → 팔레트 번호(`0x4320c0`): 10~245 를 차례로 보며 지배 성분이 같고, 성분 차의 최댓값과 합이 둘 다 지금까지의 값 이하이면 바꾼다
 * (동점이면 뒤 번호). 후보가 없으면 0(투명).
 */
export function nearestColor(target: Nibbles, palette: readonly RGB[]): number {
  const want = dominant(target);
  let best = 0;
  let bestMax = 0xffff;
  let bestSum = 0xffff;
  for (let i = 10; i <= 245; i++) {
    const c = nibbles(palette[i]!);
    if (dominant(c) !== want) continue;
    const d = [0, 1, 2].map((k) => Math.abs(target[k]! - c[k]!));
    const max = Math.max(...d);
    const sum = d[0]! + d[1]! + d[2]!;
    if (max > bestMax || sum > bestSum) continue;
    best = i;
    bestMax = max;
    bestSum = sum;
  }
  return best;
}

const sub = (v: number, n: number): number => Math.max(0, v - n);

/** 행동 끝 색(`0x432a30(…, 4)`). */
export const dimNibbles = (c: Nibbles): Nibbles => [sub(c[0], 4), sub(c[1], 4), sub(c[2], 4)];
/** 독 색(`0x432aee(…, 4, 8, 4)`): 인자 v > 7 이면 +(2v − 14), 0 < v ≤ 7 이면 −(7 − v)·2. */
export const poisonNibbles = (c: Nibbles): Nibbles => [sub(c[0], 6), sub(c[1], 6), Math.min(15, c[2] + 2)];

export interface UnitTone {
  dim: boolean;
  poison: boolean;
}

/** 행동을 마쳐 어둡게 그리는가(`0x440cd9`: `0x428160(6)` = 두 비트 모두, 그리고 HP > 0). */
export function unitDimmed(u: Pick<BattleUnit, 'actionDone' | 'moveDone' | 'hp'>): boolean {
  return u.actionDone && u.moveDone && u.hp > 0;
}

/** 팔레트 색 하나를 바꾼 색. null = 투명. */
export function toneColor(c: RGB, tone: UnitTone, palette: readonly RGB[]): RGB | null {
  let out = c;
  for (const f of [tone.dim ? dimNibbles : null, tone.poison ? poisonNibbles : null]) {
    if (!f) continue;
    const i = nearestColor(f(nibbles(out)), palette);
    if (i === 0) return null;
    out = palette[i]!;
  }
  return out;
}

/** 색을 바꾼 유닛 그림의 텍스처 캐시. 원본 텍스처는 BufferImageSource(RGBA) 한 장짜리다. */
export class UnitColor {
  private readonly textures = new Map<Texture, Map<string, Texture>>();
  private readonly colors = new Map<string, RGB | null>();
  private readonly palette: () => readonly RGB[];

  constructor(palette: () => readonly RGB[]) {
    this.palette = palette;
  }

  /** 팔레트가 바뀌는 때(전투 시작)에 부른다. */
  clear(): void {
    for (const m of this.textures.values()) for (const t of m.values()) t.destroy(true);
    this.textures.clear();
    this.colors.clear();
  }

  apply(tex: Texture, tone: UnitTone): Texture {
    const rgba = tex.source.resource as Uint8Array | undefined;
    if ((!tone.dim && !tone.poison) || !rgba) return tex;
    const key = `${tone.dim ? 'd' : ''}${tone.poison ? 'p' : ''}`;
    let per = this.textures.get(tex);
    if (!per) this.textures.set(tex, (per = new Map()));
    let t = per.get(key);
    if (!t) {
      const { width, height } = tex.source;
      t = new Texture({ source: new BufferImageSource({ resource: this.toneRgba(rgba, tone, key), width, height, scaleMode: 'nearest' }) });
      per.set(key, t);
    }
    return t;
  }

  private toneRgba(rgba: Uint8Array, tone: UnitTone, key: string): Uint8Array {
    const out = new Uint8Array(rgba);
    for (let i = 0; i + 3 < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      const k = `${key}:${out[i]},${out[i + 1]},${out[i + 2]}`;
      let c = this.colors.get(k);
      if (c === undefined) this.colors.set(k, (c = toneColor([out[i]!, out[i + 1]!, out[i + 2]!], tone, this.palette())));
      if (c) out.set(c, i);
      else out[i + 3] = 0;
    }
    return out;
  }
}
