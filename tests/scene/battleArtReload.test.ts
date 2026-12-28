// 전투를 다시 불러올 때(팔레트 교체) BattleArt 가 옛 텍스처의 source 를 destroy 하지 않는다 — Pixi 의 묶음 캐시가 물고 있으면 경고가 난다.
import { BindGroup } from 'pixi.js';
import { describe, expect, it, vi } from 'vitest';
import type { GameFiles } from '../../src/data/fs.js';
import type { RGB } from '../../src/data/gfx.js';
import { BattleArt } from '../../src/scene/battleUi/battleArt.js';

const files = { read: async () => new Uint8Array(0x20000) } as unknown as GameFiles;
const pal = (v: number): RGB[] => Array.from({ length: 256 }, () => [v, v, v] as RGB);

describe('BattleArt.load', () => {
  it('묶음에 남은 채 팔레트를 바꿔도 경고가 없고 새 텍스처를 만든다', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
      const art = new BattleArt(files);
      await art.load(pal(1));
      const old = art.checker(0x28)!;
      const source = old.source;
      const group = new BindGroup({ a: source, b: source.style });
      await art.load(pal(2));
      expect(warn).not.toHaveBeenCalled();
      expect(old.destroyed).toBe(true);
      expect(source.destroyed).toBe(false);
      expect(group.getResource('a')).toBe(source);
      expect(art.checker(0x28)).not.toBe(old);
    } finally {
      warn.mockRestore();
    }
  });
});
