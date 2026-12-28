// 전투 연출 화면(Pixi): 맵 오브젝트(불), 상태 아이콘, UNIT_ANIM 프레임 덮어쓰기, MEFF/MCALL 효과 재생, 강조 테두리.
// PixiRenderer 의 전투 화면이 이 객체 하나를 들고 매 프레임 sync* 를 부르고, 연출 메서드는 그대로 위임한다.
// 근거·순서: unitAnim.ts(프레임 표), data/meff.ts(효과 포맷), ekd5-battle-notes-map.md 「전투 연출 op」.
import { BufferImageSource, Container, type Filter, Graphics, Sprite, Texture } from 'pixi.js';
import type { BattleSession } from '../battle/session.js';
import { type Direction, UnitStatus } from '../battle/types.js';
import type { GameFiles } from '../data/fs.js';
import { type RGB, toRGBA } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import { colorCube, encodeFxStep, fxIsPlainCopy, palette4 } from '../data/fxBlend.js';
import { type FxAnim, fxSoundAt, fxStepMs, parseFxAnim } from '../data/meff.js';
import { CELL_PX } from './battleView.js';
import { createFxBlendFilter, cubeTexture } from './fxBlendFilter.js';
import { type UnitAnimFrame, mapObjectMarkOffset, statusIcon, unitAnimPlan } from './unitAnim.js';

/** UNIT_ANIM 이 지금 덮어쓰고 있는 유닛 모습. 칸 왼쪽 위 기준 오프셋(64×64 공격 그림은 −8). */
export interface UnitOverride {
  texture: Texture;
  size: number;
  flip: boolean;
  dx: number;
  dy: number;
  /** 덮어쓸 때의 유닛 방향·상태이상·HP. 바뀌면(op 0x4f·0x4d 가 `0x441e2a` 로 유닛을 다시 그린다) 덮어쓰기를 지운다. */
  key: string;
  /** 행동을 마친 유닛이면 어둡게 그린다(책략 명중 자세 `0x42459c` 만). */
  dim?: boolean;
}

export interface BattleFxHooks {
  sleep(ms: number): Promise<void>;
  playSe(id: number, mode: number): void;
  log(msg: string): void;
  /** 지금까지의 클릭 횟수(PixiRenderer clickSeq). MEFF 재생 중 클릭 건너뛰기에 쓴다(`0x4021bc` 가 매 스텝 입력을 본다). */
  clickSeq(): number;
}

function makeTexture(indexed: Uint8Array, pal: RGB[], w: number, h: number): Texture {
  const rgba = toRGBA(indexed, pal, 0);
  const source = new BufferImageSource({ resource: new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), width: w, height: h, scaleMode: 'nearest' });
  return new Texture({ source });
}

/** fxBlend.ts 가 부호화한 그림. 네 바이트가 색이 아니라 값이라 알파를 곱하지 않고 올린다. */
function makeEncodedTexture(bytes: Uint8Array, w: number, h: number): Texture {
  return new Texture({ source: new BufferImageSource({ resource: bytes, width: w, height: h, scaleMode: 'nearest', alphaMode: 'premultiplied-alpha' }) });
}

export class BattleFxView {
  /** 지형 그림 바로 위(범위 칸·유닛 아래): 맵 오브젝트. */
  readonly objectLayer = new Container();
  /** 유닛 위: 상태 아이콘·강조·효과. */
  readonly overlayLayer = new Container();
  private readonly iconLayer = new Container();
  private readonly fxLayer = new Container();
  private readonly highlightGfx = new Graphics();
  private pal: RGB[] = [];
  private pal4: Uint8Array = new Uint8Array(768);
  /** 효과 혼합 셰이더(지금 팔레트의 색 큐브를 문다). 섞는 단계를 처음 그릴 때 만든다. */
  private blendFilter: { filter: Filter; cube: Texture } | null = null;
  private mark: Uint8Array | null = null;
  private spc: Uint8Array[] | null = null;
  private atk: Uint8Array[] | null = null;
  private meff: Uint8Array[] | null = null;
  private loading: Promise<void> | null = null;
  private readonly tex = new Map<string, Texture>();
  private readonly objSprites = new Map<string, Sprite>();
  private readonly iconSprites = new Map<number, Sprite>();
  private readonly overrides = new Map<number, UnitOverride>();
  private highlightSlot: number | null = null;
  private readonly animating = new Set<number>();
  private summon: { n: number; anim: FxAnim } | null = null;

  private readonly files: GameFiles;
  private readonly hooks: BattleFxHooks;

  constructor(files: GameFiles, hooks: BattleFxHooks) {
    this.files = files;
    this.hooks = hooks;
    this.overlayLayer.addChild(this.iconLayer, this.highlightGfx, this.fxLayer);
  }

  /** 전투 시작: 팔레트를 바꾸고 화면 상태를 비운다(그림 파일은 처음 한 번만 읽는다). */
  async begin(pal: RGB[]): Promise<void> {
    this.pal = pal;
    this.pal4 = palette4(pal);
    this.blendFilter?.filter.destroy();
    this.blendFilter?.cube.destroy(true);
    this.blendFilter = null;
    this.reset();
    for (const t of this.tex.values()) t.destroy(true);
    this.tex.clear();
    await this.ensureLoaded();
  }

  /** 화면 상태(오브젝트 그림·아이콘·덮어쓰기·강조)를 비운다. 모델은 건드리지 않는다. */
  reset(): void {
    for (const s of this.objSprites.values()) s.destroy();
    this.objSprites.clear();
    for (const s of this.iconSprites.values()) s.destroy();
    this.iconSprites.clear();
    this.overrides.clear();
    this.highlightSlot = null;
    this.highlightGfx.clear();
    this.fxLayer.removeChildren().forEach((c) => c.destroy());
  }

  private ensureLoaded(): Promise<void> {
    if (!this.loading) {
      this.loading = (async () => {
        const tryLoad = async <T>(name: string, f: (b: Uint8Array) => T): Promise<T | null> => {
          try {
            return f(await this.files.read(name));
          } catch (err) {
            this.hooks.log(`${name} 읽기 실패: ${String(err)}`);
            return null;
          }
        };
        this.mark = await tryLoad('MARK.E5', (b) => b);
        this.spc = await tryLoad('UNIT_SPC.E5', load);
        this.atk = await tryLoad('UNIT_ATK.E5', load);
        this.meff = await tryLoad('MEFF.E5', load);
      })();
    }
    return this.loading;
  }

  private cached(key: string, make: () => Texture): Texture {
    let t = this.tex.get(key);
    if (!t) {
      t = make();
      this.tex.set(key, t);
    }
    return t;
  }

  private markTexture(offset: number, size: number): Texture | null {
    const m = this.mark;
    if (!m || offset + size * size > m.length) return null;
    return this.cached(`mark:${offset}:${size}`, () => makeTexture(m.subarray(offset, offset + size * size), this.pal, size, size));
  }

  private unitTexture(file: 'spc' | 'atk', setIdx: number, frame: number): Texture | null {
    const entries = file === 'spc' ? this.spc : this.atk;
    const size = file === 'spc' ? CELL_PX : 64;
    const set = entries?.[setIdx];
    if (!set || set.length < (frame + 1) * size * size) return null;
    return this.cached(`${file}:${setIdx}:${frame}`, () => makeTexture(set.subarray(frame * size * size, (frame + 1) * size * size), this.pal, size, size));
  }

  /** UNIT_SPC / UNIT_ATK 프레임 텍스처(등장·퇴장·필살 준비 그림 unitPresenceView.ts 용). 못 읽었으면 null. */
  spcTexture(setIdx: number, frame: number): Texture | null {
    return this.unitTexture('spc', setIdx, frame);
  }

  atkTexture(setIdx: number, frame: number): Texture | null {
    return this.unitTexture('atk', setIdx, frame);
  }

  /** 덮어쓴 모습을 (dx, dy) 만큼 옮긴다(공격 반응: 맞은 대상이 공격자 반대쪽으로 밀림 `0x4040e5`). */
  nudgeOverride(slot: number, dx: number, dy: number): void {
    const o = this.overrides.get(slot);
    if (o) this.overrides.set(slot, { ...o, dx: o.dx + dx, dy: o.dy + dy });
  }

  // ---- 매 프레임 ----

  /** 맵 오브젝트(불 4프레임 등)를 session.mapObjects 와 맞춘다. tick = 전투 틱. */
  syncMapObjects(session: BattleSession | null, tick: number): void {
    const seen = new Set<string>();
    for (const o of session?.mapObjects ?? []) {
      const key = `${o.x},${o.y}`;
      seen.add(key);
      const off = mapObjectMarkOffset(o.kind, tick);
      const t = off === null ? null : this.markTexture(off, CELL_PX);
      let s = this.objSprites.get(key);
      if (!s) {
        s = new Sprite();
        this.objectLayer.addChild(s);
        this.objSprites.set(key, s);
      }
      s.texture = t ?? Texture.EMPTY;
      s.position.set(o.x * CELL_PX, o.y * CELL_PX);
    }
    for (const [key, s] of this.objSprites) {
      if (seen.has(key)) continue;
      s.destroy();
      this.objSprites.delete(key);
    }
  }

  /** 유닛 하나의 상태 아이콘(혼란·부동·금책). visible=false 면 숨긴다. (px, py) = 유닛을 그리는 칸 왼쪽 위(맵 좌표). */
  syncUnitIcon(slot: number, ailments: number, px: number, py: number, tick: number, visible: boolean): void {
    const ic = visible ? statusIcon(ailments, tick) : null;
    let s = this.iconSprites.get(slot);
    if (!ic) {
      if (s) s.visible = false;
      return;
    }
    if (!s) {
      s = new Sprite();
      this.iconLayer.addChild(s);
      this.iconSprites.set(slot, s);
    }
    s.texture = this.markTexture(ic.offset, 16) ?? Texture.EMPTY;
    s.visible = true;
    s.position.set(px + ic.x, py);
  }

  /** 강조 테두리(0x5c)를 따라 그린다. */
  syncHighlight(session: BattleSession | null, tick: number): void {
    this.highlightGfx.clear();
    const u = this.highlightSlot === null ? null : session?.units[this.highlightSlot];
    if (!u || u.status !== UnitStatus.OnMap) return;
    // 추정: 원작 `0x455a20` 의 강조 모양은 미확인 — 노란 테두리로 대신한다.
    void tick;
    this.highlightGfx.rect(u.x * CELL_PX + 1, u.y * CELL_PX + 1, CELL_PX - 2, CELL_PX - 2).stroke({ color: 0xffe040, width: 3 });
  }

  /** 지금 덮어쓰고 있는 모습. unitKey 가 덮어쓸 때와 다르면(유닛이 다시 그려졌으면) 지우고 null. */
  override(slot: number, unitKey: string): UnitOverride | null {
    const o = this.overrides.get(slot);
    if (!o) return null;
    if (o.key !== unitKey && !this.animating.has(slot)) {
      this.overrides.delete(slot);
      return null;
    }
    return o;
  }

  /**
   * UNIT_ANIM(0x50) 덮어쓰기를 바로 지운다(공격/반격/책략이 끝났을 때, 행동이 끝났을 때 안전망으로 부른다).
   * 재생 중(animating)이면 그 자리에서 지우지 않는다 — 다음 프레임에서 override() 가 key 불일치로 지운다.
   */
  clearOverride(slot: number): void {
    if (this.animating.has(slot)) return;
    this.overrides.delete(slot);
  }

  setHighlight(slot: number | null): void {
    this.highlightSlot = slot;
  }

  // ---- 연출 ----

  /**
   * UNIT_ANIM 재생. movFrame 은 PixiRenderer 의 UNIT_MOV 텍스처 함수(이미 캐시가 있다). 끝나면 restore 인 연출은
   * 덮어쓰기를 지우고, 아니면 마지막 장면을 남긴다.
   */
  async playUnitAnim(slot: number, setIdx: number, dir: Direction, anim: number, unitKey: string, movFrame: (set: number, frame: number) => Texture): Promise<void> {
    await this.ensureLoaded();
    const plan = unitAnimPlan(anim, dir);
    if (!plan) return;
    if (plan.frames.length === 0) {
      this.overrides.delete(slot);
      return;
    }
    await this.playFrames(slot, setIdx, plan.frames, unitKey, movFrame);
    if (plan.restore) this.overrides.delete(slot);
  }

  /** 그림을 차례로 보인다. 마지막 그림은 남는다(지우기는 clearOverride). */
  async playFrames(slot: number, setIdx: number, frames: readonly UnitAnimFrame[], unitKey: string, movFrame: (set: number, frame: number) => Texture): Promise<void> {
    await this.ensureLoaded();
    this.animating.add(slot);
    try {
      for (const f of frames) {
        if (f.se !== undefined) this.hooks.playSe(f.se, 1);
        this.overrides.set(slot, { ...this.frameOverride(f, setIdx, movFrame), key: unitKey });
        if (f.ms > 0) await this.hooks.sleep(f.ms);
      }
    } finally {
      this.animating.delete(slot);
    }
  }

  private frameOverride(f: UnitAnimFrame, setIdx: number, movFrame: (set: number, frame: number) => Texture): Omit<UnitOverride, 'key'> {
    if (f.file === 'mov') return { texture: movFrame(setIdx, f.frame), size: CELL_PX, flip: f.flip, dx: 0, dy: f.dy ?? 0 };
    const t = this.unitTexture(f.file, setIdx, f.frame) ?? Texture.EMPTY;
    const size = f.file === 'atk' ? 64 : CELL_PX;
    const off = f.file === 'atk' ? -8 : 0;
    return { texture: t, size, flip: f.flip, dx: off, dy: off + (f.dy ?? 0) };
  }

  /** MEFF.E5[id] 를 칸 (x, y) 가운데에 재생. */
  async playMeff(id: number, x: number, y: number): Promise<void> {
    await this.playMeffIn(this.fxLayer, id, x * CELL_PX + CELL_PX / 2, y * CELL_PX + CELL_PX / 2);
  }

  /** MEFF.E5[id] 를 layer 의 (cx, cy) 가운데에 재생(날씨 창 연출 `0x401d04(1, (108, 25))` 도 이 길로 온다). */
  async playMeffIn(layer: Container, id: number, cx: number, cy: number): Promise<void> {
    await this.ensureLoaded();
    const e = this.meff?.[id];
    if (!e) {
      this.hooks.log(`MEFF.E5[${id}] 없음`);
      return;
    }
    let anim: FxAnim;
    try {
      anim = parseFxAnim(e);
    } catch (err) {
      this.hooks.log(`MEFF.E5[${id}] 해석 실패: ${String(err)}`);
      return;
    }
    await this.playFx(layer, anim, `meff${id}`, cx, cy, true);
  }

  /** MCALL{n}.E5 를 읽어 둔다(같은 번호면 다시 읽지 않는다). */
  async loadSummon(n: number): Promise<void> {
    if (this.summon?.n === n) return;
    const name = `MCALL${String(n).padStart(2, '0')}.E5`;
    try {
      const anim = parseFxAnim(await this.files.read(name));
      for (const [k, t] of this.tex) {
        if (k.startsWith('mcall:')) {
          t.destroy(true);
          this.tex.delete(k);
        }
      }
      this.summon = { n, anim };
    } catch (err) {
      this.hooks.log(`${name} 읽기 실패: ${String(err)}`);
    }
  }

  async playSummon(x: number, y: number): Promise<void> {
    if (!this.summon) {
      this.hooks.log('소환 연출(0x6b 109): 읽어 둔 MCALL 이 없음');
      return;
    }
    await this.playFx(this.fxLayer, this.summon.anim, `mcall:${this.summon.n}`, x * CELL_PX + CELL_PX / 2, y * CELL_PX + CELL_PX / 2, false);
  }

  private fxFilter(): Filter {
    if (!this.blendFilter) {
      const cube = cubeTexture(colorCube(this.pal4), this.pal);
      this.blendFilter = { filter: createFxBlendFilter(cube), cube };
    }
    return this.blendFilter.filter;
  }

  /**
   * 효과 재생 공통(`0x4021bc`/`0x403374`): 단계마다 그림·위치·혼합을 바꾸고 단계 시간만큼 기다린다.
   * skippable(MEFF 만, 소환 MCALL 은 아님 — `0x403374` 는 입력을 보지 않는다): 재생이 시작된 뒤 클릭이 한 번이라도
   * 있으면(`0x4021bc` 가 매 스텝 `0x42eb2b` 로 입력을 본다) 그 뒤 남은 스텝은 대기 없이 돈다(스텝 자체는 그대로 돈다).
   */
  private async playFx(layer: Container, anim: FxAnim, key: string, centerX: number, centerY: number, skippable: boolean): Promise<void> {
    const sprite = new Sprite();
    layer.addChild(sprite);
    const cx = centerX - Math.floor(anim.w / 2);
    const cy = centerY - Math.floor(anim.h / 2);
    const ms = fxStepMs(anim);
    const startSeq = skippable ? this.hooks.clickSeq() : null;
    try {
      for (let i = 0; i < anim.steps.length; i++) {
        const st = anim.steps[i]!;
        if (fxSoundAt(anim, i) && anim.se < 37) this.hooks.playSe(100 + anim.se, 1);
        const frame = anim.frames[st.frame];
        if (frame) {
          if (fxIsPlainCopy(anim, st)) {
            sprite.texture = this.cached(`${key}:${st.frame}`, () => makeTexture(frame, this.pal, anim.w, anim.h));
            sprite.filters = [];
          } else {
            sprite.texture = this.cached(`${key}:${st.frame}:${st.palette}:${st.mode}:${st.b2}:${st.b3}`, () =>
              makeEncodedTexture(encodeFxStep(anim, st, this.pal4), anim.w, anim.h),
            );
            sprite.filters = [this.fxFilter()];
          }
          sprite.visible = true;
          sprite.position.set(cx + st.dx, cy + st.dy);
        } else {
          sprite.visible = false;
        }
        if (startSeq === null || this.hooks.clickSeq() === startSeq) await this.hooks.sleep(ms);
      }
    } finally {
      sprite.destroy();
    }
  }

  // ---- 책략 연출(src/vm/tacticFx.ts, PixiRenderer.battleTacticStep) ----

  /**
   * UNIT_ANIM 연출 anim 의 첫 장면을 효과음 없이 덮어쓴다. 책략 시전자 자세(ATK 첫 장 = 연출 5)와 명중 콜백 `0x42459c` 의 대상 반응
   * (맞음 3 · 만세 1 · 막기 2, 효과음 없음)에 쓴다. 되돌리기는 clearOverride.
   */
  async showPose(slot: number, setIdx: number, dir: Direction, anim: number, unitKey: string, movFrame: (set: number, frame: number) => Texture, dim = false): Promise<void> {
    await this.ensureLoaded();
    const f = unitAnimPlan(anim, dir)?.frames[0];
    if (!f) return;
    this.overrides.set(slot, { ...this.frameOverride(f, setIdx, movFrame), key: unitKey, dim });
  }

  /** MEFF.E5[id] 의 표시 1 단계(명중 콜백)가 보이기 시작하는 시각(ms, 재생 시작 기준). 그런 단계가 없거나 못 읽으면 null. */
  async meffHitDelayMs(id: number): Promise<number | null> {
    await this.ensureLoaded();
    const e = this.meff?.[id];
    if (!e) return null;
    try {
      const anim = parseFxAnim(e);
      const i = anim.steps.findIndex((st) => st.mark === 1);
      return i < 0 ? null : i * fxStepMs(anim);
    } catch {
      return null;
    }
  }
}
