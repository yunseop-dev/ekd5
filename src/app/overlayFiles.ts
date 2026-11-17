// 에디터가 고친 파일을 원본 위에 덮어씌워 보여주는 GameFiles 구현. "미리보기(플레이어)"와
// "수정된 파일 내려받기" 둘 다 이걸 통해 — 실제 파일 시스템은 건드리지 않고 메모리에만 둔다.
import type { GameFiles } from '../data/fs.js';

export class OverlayGameFiles implements GameFiles {
  private readonly base: GameFiles;
  private readonly overlay: Map<string, Uint8Array>;

  constructor(base: GameFiles, overlay: Map<string, Uint8Array>) {
    this.base = base;
    this.overlay = overlay;
  }

  async read(name: string): Promise<Uint8Array> {
    const hit = this.overlay.get(name.toLowerCase());
    if (hit) return hit;
    return this.base.read(name);
  }
}
