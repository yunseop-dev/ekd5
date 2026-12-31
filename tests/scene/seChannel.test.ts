// 효과음 채널(`0x47699d`): 하나만 울리고, 새 소리는 끊기·같은 소리 유지·조용할 때만 가운데 하나, 반복 중에는 모두 무시.
import { Container } from 'pixi.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';
import { SeChannel, type SeAudio, seFile } from '../../src/scene/seChannel.js';
import { merchantConfirmBox, merchantQuantityBox } from '../../src/scene/town/shopWidgets.js';
import { dispatchDialogKey, playDialogSound, setDialogSound, setDialogWait } from '../../src/scene/town/winKit.js';

class FakeAudio implements SeAudio {
  loop = false;
  currentTime = 0;
  paused = true;
  ended = false;
  readonly name: string;
  readonly log: string[];
  constructor(name: string, log: string[]) {
    this.name = name;
    this.log = log;
  }
  async play(): Promise<void> {
    this.paused = false;
    this.ended = false;
    this.log.push(`play ${this.name}${this.loop ? ' loop' : ''}`);
  }
  pause(): void {
    if (!this.paused) this.log.push(`stop ${this.name}`);
    this.paused = true;
  }
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(opts: { missing?: string } = {}) {
  const log: string[] = [];
  const cache = new Map<string, FakeAudio>();
  const st = { on: true };
  const load = vi.fn(async (file: string): Promise<FakeAudio | null> => {
    if (file === opts.missing) return null;
    if (!cache.has(file)) cache.set(file, new FakeAudio(file.replace('.WAV', ''), log));
    return cache.get(file)!;
  });
  const ch = new SeChannel(load, () => st.on);
  const play = async (id: number, mode: Parameters<SeChannel['play']>[1]): Promise<string[]> => {
    ch.play(id, mode);
    await flush();
    return log.splice(0);
  };
  const end = (file: string): void => {
    const a = cache.get(`${file}.WAV`)!;
    a.ended = true;
    a.paused = true;
  };
  return { ch, play, end, log, st, load };
}

describe('효과음 채널', () => {
  it('파일 이름: 0~42, 100~136, 200~208 만 있다', () => {
    expect([0, 42, 43, 99, 100, 136, 137, 200, 208, 209].map(seFile)).toEqual(['SE00.WAV', 'SE42.WAV', null, null, 'SE_M_00.WAV', 'SE_M_36.WAV', null, 'SE_E_00.WAV', 'SE_E_08.WAV', null]);
  });

  it('창이 숨으면 되풀이하는 소리만 끊고, 돌아오면 다시 건다(`0x476944`·`0x476962`). 그사이 새 소리는 계속 무시', async () => {
    const s = setup();
    await s.play(4, 0);
    s.ch.suspend();
    expect(s.log.splice(0)).toEqual(['stop SE04']);
    expect(await s.play(0, 1)).toEqual([]);
    s.ch.resume();
    expect(s.log.splice(0)).toEqual(['play SE04 loop']);
    s.ch.stop();
    s.ch.suspend();
    s.log.length = 0;
    expect(await s.play(4, 0)).toEqual([]); // 숨은 동안 건 되풀이는 돌아온 뒤 울린다
    s.ch.resume();
    expect(s.log.splice(0)).toEqual(['play SE04 loop']);
    s.ch.stop();
    s.log.length = 0;
    expect(await s.play(0, 1)).toEqual(['play SE00']);
  });

  it('1: 앞 소리를 끊고 낸다(같은 소리도 처음부터)', async () => {
    const s = setup();
    expect(await s.play(0, 1)).toEqual(['play SE00']);
    expect(await s.play(9, 1)).toEqual(['stop SE00', 'play SE09']);
    expect(await s.play(9, 1)).toEqual(['stop SE09', 'play SE09']);
    expect(await s.play(50, 1)).toEqual([]); // 없는 번호는 울리는 소리를 건드리지 않는다
  });

  it("'idle': 무엇이든 울리는 중이면 무시, 끝났으면 낸다", async () => {
    const s = setup();
    await s.play(15, 1);
    expect(await s.play(0, 'idle')).toEqual([]);
    s.end('SE15');
    expect(await s.play(0, 'idle')).toEqual(['play SE00']);
  });

  it("'keep': 같은 소리면 그대로, 다른 소리면 끊는다", async () => {
    const s = setup();
    await s.play(23, 'keep');
    expect(await s.play(23, 'keep')).toEqual([]);
    expect(await s.play(24, 'keep')).toEqual(['stop SE23', 'play SE24']);
    s.end('SE24');
    expect(await s.play(24, 'keep')).toEqual(['play SE24']);
  });

  it('0: 반복하는 동안 다른 소리는 무시하고, 255 로 멈춘 뒤에 다시 난다. 반복을 다시 걸면 바뀐다', async () => {
    const s = setup();
    await s.play(6, 1);
    expect(await s.play(202, 0)).toEqual(['stop SE06', 'play SE_E_02 loop']);
    for (const mode of [1, 'idle', 'keep'] as const) expect(await s.play(0, mode)).toEqual([]);
    expect(await s.play(205, 0)).toEqual(['stop SE_E_02', 'play SE_E_05 loop']);
    expect(await s.play(205, 255)).toEqual(['stop SE_E_05']);
    expect(await s.play(0, 1)).toEqual(['play SE00']);
  });

  it('파일이 없어 반복을 못 걸었으면 다음 소리는 난다', async () => {
    const s = setup({ missing: 'SE_E_02.WAV' });
    await s.play(202, 0);
    expect(await s.play(0, 1)).toEqual(['play SE00']);
  });

  it('파일을 읽는 사이에 온 소리: 마지막 것만 울리고, 읽는 중에는 울리는 중으로 친다', async () => {
    const s = setup();
    s.ch.play(0, 1);
    s.ch.play(5, 1);
    s.ch.play(1, 'idle');
    await flush();
    expect(s.log.splice(0)).toEqual(['play SE05']);
    s.ch.play(9, 1);
    s.ch.stop();
    await flush();
    expect(s.log).toEqual(['stop SE05']);
  });

  it('효과음을 끄면 새 소리를 내지 않는다', async () => {
    const s = setup();
    s.st.on = false;
    expect([await s.play(0, 1), await s.play(202, 0), s.load.mock.calls]).toEqual([[], [], []]);
    s.st.on = true;
    expect(await s.play(0, 1)).toEqual(['play SE00']);
  });

  it('렌더러의 playSe 는 BGM 을 건드리지 않는다', async () => {
    const s = setup();
    const bgm = { pause: vi.fn(), play: vi.fn() };
    const r = Object.assign(Object.create(PixiRenderer.prototype), { seChannel: s.ch, bgmTrack: bgm, bgmTrackNo: 3 });
    for (const [id, mode] of [[0, 1], [202, 0], [202, 255]] as const) r.playSe(id, mode);
    await flush();
    expect([bgm.pause.mock.calls, bgm.play.mock.calls, r.bgmTrackNo]).toEqual([[], [], 3]);
  });
});

describe('창을 닫는 단추: 2틱 뒤에 앞 소리를 끊고 울린다', () => {
  afterEach(() => {
    setDialogSound(() => undefined);
    setDialogWait((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    vi.restoreAllMocks();
  });
  const run = () => {
    const got: unknown[] = [];
    let go = (): void => undefined;
    setDialogSound((se, mode) => got.push([se, mode]));
    setDialogWait((ms) => {
      got.push(`wait ${ms}`);
      return new Promise((resolve) => (go = resolve));
    });
    return { got, go: () => go() };
  };

  it('확인 상자(346): 기다리는 동안 창이 떠 있고 다시 눌러도 한 번뿐이다', async () => {
    const { got, go } = run();
    const stage = new Container();
    const done = vi.fn();
    void merchantConfirmBox(stage, 0, 0, '구입', 9).then(done);
    dispatchDialogKey('Enter');
    dispatchDialogKey('Enter');
    dispatchDialogKey('Escape');
    await flush();
    const root = stage.children[0]!;
    expect([got, stage.children.length, root.interactiveChildren, done.mock.calls]).toEqual([['wait 100'], 1, false, []]);
    go();
    await flush();
    expect([got, stage.children.length, done.mock.calls]).toEqual([['wait 100', [9, 1]], 0, [[true]]]);
  });

  it('수치 입력(320): 매각만 기다리고, 구입과 취소는 바로 닫힌다', async () => {
    for (const [closing, key, want] of [[10, 'Enter', ['wait 100']], [null, 'Enter', []], [10, 'Escape', []]] as const) {
      const { got, go } = run();
      const stage = new Container();
      const done = vi.fn();
      void merchantQuantityBox(stage, 0, 0, '', 1, 5, '', () => undefined, closing).then(done);
      dispatchDialogKey(key);
      await flush();
      expect(got).toEqual(want);
      go();
      await flush();
      expect(done.mock.calls).toEqual([[key === 'Escape' ? null : 1]]);
    }
  });

  it('보통 단추 소리는 앞 소리를 끊지 않는다', () => {
    const { got } = run();
    playDialogSound(0);
    playDialogSound(15, 1);
    expect(got).toEqual([[0, 'idle'], [15, 1]]);
  });
});
