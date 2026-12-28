// 유닛 등장·퇴장·아이템 획득·필살 준비 그림(Pixi). renderer.ts UnitFxStep 하나를 원작 프레임·틱대로 그린다(map 노트 11절).
// PixiRenderer 는 이 객체의 layer 를 유닛 층 바로 위에 두고, 매 프레임 hides(slot) 가 참인 유닛의 평소 그림을 숨긴다.
// 효과음·화면 맞춤·사이 대기는 VM(src/vm/unitPresence.ts·itemGetFx.ts·attackFx.ts)이 부른다.
import { BufferImageSource, Container, Rectangle, Sprite, Texture } from 'pixi.js';
import type { BattleSession } from '../battle/session.js';
import { UnitStatus } from '../battle/types.js';
import { type RGB, toRGBA } from '../data/gfx.js';
import { load } from '../data/ls12.js';
import { VANISH_LEVELS, dissolve, whiten } from './dissolve.js';
import type { UnitFxStep } from './renderer.js';
import { CELL_PX } from './battleView.js';

const TICK = 50;
/** 도구 사용 아이콘 그림의 sprites 키(사용자 칸 = 키 + 슬롯, 대상 칸 = 키 + 200 + 슬롯). 아이템 획득 아이콘(1000 + 슬롯)과 겹치지 않게. */
const ITEM_USE_ICON_KEY = 2000;
/** 필살 준비에서 밝힌 그림 여섯 장을 보이는 틱 수. */
export const CRIT_TICKS: readonly number[] = [1, 1, 1, 1, 1, 8];

function indexedToTexture(indexed: Uint8Array, pal: RGB[], w: number, h: number): Texture {
  const rgba = toRGBA(indexed, pal, 0);
  const resource = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  return new Texture({ source: new BufferImageSource({ resource, width: w, height: h, scaleMode: 'nearest' }) });
}

/** 덮어 그릴 그림 한 장(반전 포함). size = 한 변(px, 48 또는 64). */
export interface FxFrame {
  texture: Texture;
  flip: boolean;
  size: number;
}

export interface UnitPresenceHooks {
  sleep(ms: number): Promise<void>;
  session(): BattleSession | null;
  /** 유닛의 지금 평소 모습(UNIT_MOV). */
  still(slot: number): FxFrame | null;
  /** 유닛 세트의 UNIT_MOV / UNIT_SPC 프레임(48×48). */
  mov(slot: number, frame: number): FxFrame | null;
  /** classId 를 주면 그 병과의 세트(인수 변신의 옛·새 병과 그림). */
  spc(slot: number, frame: number, classId?: number): FxFrame | null;
  /** 필살 준비 그림(UNIT_ATK 64×64, 방향 반영). */
  critWindup(slot: number): FxFrame | null;
  /** 칸이 화면 밖이면 옮긴다(`0x456ef0`). */
  reveal(x: number, y: number): Promise<void>;
  /** 지형에 가린 그림(unitCover.ts, `0x45335c`). flip = 뒤집어 그린다. */
  cover(slot: number, texture: Texture, flip: boolean): Texture;
  /** 유닛 위에 덧그릴 나룻배(대하 위에서만). */
  boat(slot: number): FxFrame | null;
  palette(): RGB[];
  readFile(name: string): Promise<Uint8Array>;
  log(msg: string): void;
}

/** 단계 i 의 밝히기 양 i/2 + 1(`0x443fa5`·`0x404e01`·`0x41fe13`). 원작은 같은 버퍼를 고쳐 쓰므로 앞 결과에 거듭 더한다. */
export function whitenLevels(count: number): number[] {
  return Array.from({ length: count }, (_, i) => (i >> 1) + 1);
}

/** 인수 변신 뒤 16틱의 더하기 양((16 − i) >> 1, `0x41ff1a` — 매 틱 원본 그림에서 다시). */
export function classUpNewLevels(): number[] {
  return Array.from({ length: 16 }, (_, i) => (16 - i) >> 1);
}

/** 텍스처의 위쪽 h 줄만(원작 `0x45335c(x, y, 48, h, …)` 가 버퍼 앞에서부터 w·h 바이트를 복사한다). */
function topRows(t: Texture, h: number): Texture {
  const f = t.frame;
  return new Texture({ source: t.source, frame: new Rectangle(f.x, f.y, f.width, Math.max(1, Math.min(f.height, h))) });
}

export class UnitPresenceView {
  readonly layer = new Container();
  private readonly hidden = new Set<number>();
  private readonly sprites = new Map<number, Sprite>();
  private readonly boats = new Map<number, Sprite>();
  private readonly cropped: Texture[] = [];
  /** 밝히기 연출이 만든 텍스처(그림을 치운 뒤 지운다). */
  private readonly whitened: Texture[] = [];
  private itemIcons: Uint8Array[] | null = null;
  private itemLoading: Promise<void> | null = null;
  private readonly itemTex = new Map<number, Texture>();
  private readonly hooks: UnitPresenceHooks;

  constructor(hooks: UnitPresenceHooks) {
    this.hooks = hooks;
  }

  /** 이 유닛의 평소 그림을 숨겨야 하는가. 퇴장 연출 뒤 숨김은 모델이 맵 위가 아니게 되면 저절로 풀린다. */
  hides(slot: number, onMap: boolean): boolean {
    if (!this.hidden.has(slot)) return false;
    if (!onMap && !this.sprites.has(slot)) {
      this.hidden.delete(slot);
      return false;
    }
    return true;
  }

  /** 전투가 바뀌거나 화면을 다시 만들 때. */
  reset(): void {
    this.hidden.clear();
    for (const s of this.sprites.values()) s.destroy();
    this.sprites.clear();
    for (const s of this.boats.values()) s.destroy();
    this.boats.clear();
    for (const t of this.cropped) t.destroy();
    this.cropped.length = 0;
  }

  /** 팔레트가 바뀌었다(전투 시작). 아이템 아이콘 텍스처를 다시 만든다. */
  setPalette(): void {
    for (const t of this.itemTex.values()) t.destroy(true);
    this.itemTex.clear();
  }

  async play(step: UnitFxStep): Promise<void> {
    switch (step.kind) {
      case 'reveal':
        await this.hooks.reveal(step.x, step.y);
        return;
      case 'withdrawBlink':
        return this.withdrawBlink(step.slot);
      case 'withdrawTurn':
        return this.withdrawTurn(step.slot);
      case 'withdrawSink':
        return this.withdrawSink(step.slot);
      case 'withdrawFadeBlink':
        return this.withdrawFadeBlink(step.slot);
      case 'withdrawFadeAway':
        return this.withdrawFadeAway(step.slot);
      case 'appearRise':
        return this.appearRise(step.slot);
      case 'itemIcon':
        return this.itemIcon(step.slot, step.itemId);
      case 'critWindup':
        return this.critWindup(step.slot);
      case 'classUpOld':
        return this.classUpFade(step.slot, step.classId, whitenLevels(16), true);
      case 'classUpNew':
        return this.classUpFade(step.slot, step.classId, classUpNewLevels(), false);
      case 'itemUseFront':
        return this.itemUseFront(step.userSlot, step.itemId);
      case 'itemUseRaise':
        return this.itemUseRaise(step.userSlot, step.targetSlot, step.itemId);
      case 'itemUseEnd':
        this.undraw(ITEM_USE_ICON_KEY + step.userSlot);
        this.undraw(ITEM_USE_ICON_KEY + 200 + step.targetSlot);
        this.undraw(step.userSlot);
        this.hidden.delete(step.userSlot);
        return;
      case 'classUpEnd':
        this.undraw(step.slot);
        this.flushWhitened();
        this.hidden.delete(step.slot);
        return;
    }
  }

  private cell(slot: number): { x: number; y: number } | null {
    const u = this.hooks.session()?.units[slot];
    if (!u || u.status !== UnitStatus.OnMap) return null;
    return { x: u.x * CELL_PX, y: u.y * CELL_PX };
  }

  /** slot 의 효과 그림을 (px, py)(칸 왼쪽 위 기준, 맵 좌표)에 둔다. texture 가 null 이면 숨긴다. */
  private draw(slot: number, frame: FxFrame | null, px: number, py: number, texture?: Texture): Sprite {
    let s = this.sprites.get(slot);
    if (!s) {
      s = new Sprite();
      this.layer.addChild(s);
      this.sprites.set(slot, s);
    }
    if (!frame) {
      s.visible = false;
      return s;
    }
    s.texture = texture ?? frame.texture;
    s.visible = true;
    s.scale.x = frame.flip ? -1 : 1;
    s.position.set(px + (frame.flip ? frame.size : 0), py);
    return s;
  }

  /**
   * 유닛 slot 의 그림을 지형에 가려 그리고 대하 위면 나룻배를 덧그린다(`0x45335c`). rows = 위쪽 몇 줄만 찍는지. 배는 그림 가운데에 맞춘다
   * (y + (h − 48)/2 — 가라앉는 퇴각·솟는 등장에서는 배도 함께 움직인다).
   */
  private drawUnit(slot: number, frame: FxFrame | null, px: number, py: number, rows: number | null = null): Sprite {
    const tex = frame ? this.hooks.cover(slot, frame.texture, frame.flip) : undefined;
    const s = this.draw(slot, frame, px, py, tex && rows !== null ? this.crop(tex, rows) : tex);
    const b = frame ? this.hooks.boat(slot) : null;
    let bs = this.boats.get(slot);
    if (!b || !frame) {
      if (bs) bs.visible = false;
      return s;
    }
    if (!bs) this.boats.set(slot, (bs = this.layer.addChild(new Sprite())));
    bs.texture = b.texture;
    bs.visible = true;
    bs.scale.x = b.flip ? -1 : 1;
    bs.position.set(px + ((frame.size - CELL_PX) >> 1) + (b.flip ? CELL_PX : 0), py + (((rows ?? frame.size) - CELL_PX) >> 1));
    return s;
  }

  private undraw(slot: number): void {
    this.boats.get(slot)?.destroy();
    this.boats.delete(slot);
    const s = this.sprites.get(slot);
    if (!s) return;
    s.destroy();
    this.sprites.delete(slot);
  }

  private crop(t: Texture, h: number): Texture {
    const c = topRows(t, h);
    this.cropped.push(c);
    return c;
  }

  private flushWhitened(): void {
    for (const t of this.whitened) t.destroy(true);
    this.whitened.length = 0;
  }

  private flushCropped(): void {
    for (const t of this.cropped) t.destroy();
    this.cropped.length = 0;
  }

  /** `0x443b0b(0)`: (지움 3틱 · 그림 3틱) × 2 → 지운 채로. */
  private async withdrawBlink(slot: number): Promise<void> {
    for (let i = 0; i < 2; i++) {
      this.hidden.add(slot);
      await this.hooks.sleep(3 * TICK);
      this.hidden.delete(slot);
      await this.hooks.sleep(3 * TICK);
    }
    this.hidden.add(slot);
  }

  /** `0x443b0b(1)` 앞: 앞모습 정지(UNIT_MOV 6, 캐시 +0x3600)를 4틱. */
  private async withdrawTurn(slot: number): Promise<void> {
    const c = this.cell(slot);
    if (!c) return;
    this.hidden.add(slot);
    this.drawUnit(slot, this.hooks.mov(slot, 6), c.x, c.y);
    await this.hooks.sleep(4 * TICK);
  }

  /** `0x443b0b(1)` 뒤: UNIT_SPC 0 의 위쪽 48 − 4i 줄(i = 0..11) 1틱씩 → 지운 채로. */
  private async withdrawSink(slot: number): Promise<void> {
    const c = this.cell(slot);
    if (!c) return;
    this.hidden.add(slot);
    const f = this.hooks.spc(slot, 0);
    for (let i = 0; i < 12; i++) {
      if (f) this.drawUnit(slot, f, c.x, c.y, CELL_PX - 4 * i);
      await this.hooks.sleep(TICK);
    }
    this.undraw(slot);
    this.flushCropped();
  }

  /** `0x443b0b(2)` 앞: 지친 모습(UNIT_MOV 9) 깜빡 — (지움·그림 5 − 2k 틱) × (2k + 2), k = 1, 2. */
  private async withdrawFadeBlink(slot: number): Promise<void> {
    const c = this.cell(slot);
    if (!c) return;
    this.hidden.add(slot);
    const s = this.drawUnit(slot, this.hooks.mov(slot, 9), c.x, c.y);
    const boat = this.boats.get(slot);
    for (let k = 1; k < 3; k++) {
      for (let j = 0; j < 2 * k + 2; j++) {
        s.visible = false;
        if (boat) boat.visible = false;
        await this.hooks.sleep((5 - 2 * k) * TICK);
        s.visible = true;
        if (boat) boat.visible = true;
        await this.hooks.sleep((5 - 2 * k) * TICK);
      }
    }
  }

  /** `0x443b0b(2)` 뒤: 16틱 점점 하얗게(`0x432970(i/2 + 1)` 누적) → 16틱 배경으로 사라짐(`0x43230a` 혼합 i/16). */
  private async withdrawFadeAway(slot: number): Promise<void> {
    const c = this.cell(slot);
    if (!c) return;
    this.hidden.add(slot);
    const s = this.sprites.get(slot) ?? this.drawUnit(slot, this.hooks.mov(slot, 9), c.x, c.y);
    s.visible = true;
    const pal = this.hooks.palette();
    const tick = (): Promise<void> => this.hooks.sleep(TICK);
    this.whitened.push(...(await whiten(s, pal, whitenLevels(16), true, tick)));
    await dissolve(s, pal, VANISH_LEVELS, tick);
    this.undraw(slot);
    this.flushWhitened();
  }

  /** 인형 등장(`0x459223`~`0x4592f6`): 유닛 그림의 위쪽 4i 줄을 칸 아래쪽에(i = 1..12) 1틱씩 = 땅에서 솟음. */
  private async appearRise(slot: number): Promise<void> {
    const c = this.cell(slot);
    if (!c) return;
    this.hidden.add(slot);
    const f = this.hooks.still(slot);
    for (let i = 1; i <= 12; i++) {
      const h = 4 * i;
      if (f) this.drawUnit(slot, f, c.x, c.y + CELL_PX - h, h);
      await this.hooks.sleep(TICK);
    }
    this.undraw(slot);
    this.flushCropped();
    this.hidden.delete(slot);
  }

  /** ITEM.E5(Ls12 104칸, 32×32 8bpp)를 한 번 읽는다. */
  private ensureItems(): Promise<void> {
    if (!this.itemLoading) {
      this.itemLoading = (async () => {
        try {
          this.itemIcons = load(await this.hooks.readFile('ITEM.E5'));
        } catch (err) {
          this.hooks.log(`ITEM.E5 읽기 실패: ${String(err)}`);
        }
      })();
    }
    return this.itemLoading;
  }

  private itemTexture(itemId: number): Texture | null {
    const e = this.itemIcons?.[itemId];
    if (!e || e.length < 32 * 32) return null;
    let t = this.itemTex.get(itemId);
    if (!t) {
      t = indexedToTexture(e.subarray(0, 32 * 32), this.hooks.palette(), 32, 32);
      this.itemTex.set(itemId, t);
    }
    return t;
  }

  /** `0x45bb40`~`0x45bbef`: 아이콘을 칸 (+8, +7 − i)에 i = 0..7 1틱씩, 그 뒤 5틱. 끝나면 지운다(다음 다시 그리기). */
  private async itemIcon(slot: number, itemId: number): Promise<void> {
    await this.ensureItems();
    const c = this.cell(slot);
    const t = this.itemTexture(itemId);
    const key = 1000 + slot;
    if (c && t) {
      const frame: FxFrame = { texture: t, flip: false, size: 32 };
      for (let i = 0; i < 8; i++) {
        this.draw(key, frame, c.x + 8, c.y + 7 - i);
        await this.hooks.sleep(TICK);
      }
    } else {
      await this.hooks.sleep(8 * TICK);
    }
    await this.hooks.sleep(5 * TICK);
    this.undraw(key);
  }

  /** 도구 사용 `0x41ecb2` 앞부분(`0x41ee4d`~`0x41ef04`): 사용자 앞모습 정지(UNIT_MOV 6) + 아이콘 칸 (+8, +16) → 5틱. */
  private async itemUseFront(userSlot: number, itemId: number): Promise<void> {
    await this.ensureItems();
    const c = this.cell(userSlot);
    const t = this.itemTexture(itemId);
    if (c) {
      this.hidden.add(userSlot);
      this.drawUnit(userSlot, this.hooks.mov(userSlot, 6), c.x, c.y);
      if (t) this.draw(ITEM_USE_ICON_KEY + userSlot, { texture: t, flip: false, size: 32 }, c.x + 8, c.y + 16);
    }
    await this.hooks.sleep(5 * TICK);
  }

  /**
   * 도구 사용 `0x41ecb2` 뒷부분: 사용자 SPC 4(만세) + 아이콘 (+8, +0) 10틱(`0x41ef17`~`0x41efb7`) → 만세만(`0x41efbc`~`0x41f017`) →
   * 대상 칸 (+8, +0) 에 i = 0..15 마다 대상 평소 모습(`0x441e2a`) 위로 아이콘을 배경과 i/16 섞어(`0x43230a`) 1틱(`0x41f093`~`0x41f191`).
   */
  private async itemUseRaise(userSlot: number, targetSlot: number, itemId: number): Promise<void> {
    await this.ensureItems();
    const c = this.cell(userSlot);
    const t = this.itemTexture(itemId);
    const frame: FxFrame | null = t ? { texture: t, flip: false, size: 32 } : null;
    const userKey = ITEM_USE_ICON_KEY + userSlot;
    if (c) {
      this.hidden.add(userSlot);
      this.drawUnit(userSlot, this.hooks.spc(userSlot, 4), c.x, c.y);
      if (frame) this.draw(userKey, frame, c.x + 8, c.y);
    }
    await this.hooks.sleep(10 * TICK);
    this.undraw(userKey);
    const tc = this.cell(targetSlot);
    if (tc && targetSlot === userSlot) {
      // 대상을 평소 모습으로 다시 그리므로(`0x441e2a`) 자기 자신에게 쓰면 만세 모습이 지워진다.
      this.undraw(userSlot);
      this.hidden.delete(userSlot);
    }
    const targetKey = ITEM_USE_ICON_KEY + 200 + targetSlot;
    const tick = (): Promise<void> => this.hooks.sleep(TICK);
    if (tc && frame) await dissolve(this.draw(targetKey, frame, tc.x + 8, tc.y), this.hooks.palette(), VANISH_LEVELS, tick);
    else for (let i = 0; i < VANISH_LEVELS.length; i++) await tick();
    this.undraw(targetKey);
  }

  /**
   * 인수 변신 한 단계(`0x41fa2b`): 칸 배경을 다시 그리고(`0x403a59`) SPC 4(만세, UNIT_SPC +0x2400)를 levels[i] 만큼 밝혀
   * 유닛 칸에 그린 뒤 1틱(`0x4036a0(1)` + `0x42eaa0`). 마지막 그림은 다음 단계·classUpEnd 까지 남는다.
   */
  private async classUpFade(slot: number, classId: number, levels: readonly number[], cumulative: boolean): Promise<void> {
    const c = this.cell(slot);
    const f = this.hooks.spc(slot, 4, classId);
    if (!c || !f) {
      await this.hooks.sleep(levels.length * TICK);
      return;
    }
    this.hidden.add(slot);
    const s = this.drawUnit(slot, f, c.x, c.y);
    this.whitened.push(...(await whiten(s, this.hooks.palette(), levels, cumulative, () => this.hooks.sleep(TICK))));
  }

  /**
   * 필살 준비(`0x404c91`): 준비 그림(64×64, 칸 −8)을 그대로 1틱 → 6번 밝히며(`0x432970(i/2 + 1)` 거듭, `0x404de0`~`0x404e5d`) 5번째까지
   * 1틱씩, 마지막 흰 그림은 `0x404ea6` 의 8틱 동안 남는다.
   */
  private async critWindup(slot: number): Promise<void> {
    const c = this.cell(slot);
    const f = this.hooks.critWindup(slot);
    if (!c || !f) {
      await this.hooks.sleep(CRIT_TICKS.reduce((n, t) => n + t, 1) * TICK);
      return;
    }
    this.hidden.add(slot);
    const s = this.drawUnit(slot, f, c.x - 8, c.y - 8);
    await this.hooks.sleep(TICK);
    this.whitened.push(...(await whiten(s, this.hooks.palette(), whitenLevels(CRIT_TICKS.length), true, (i) => this.hooks.sleep(CRIT_TICKS[i]! * TICK))));
    this.undraw(slot);
    this.flushWhitened();
    this.hidden.delete(slot);
  }
}
