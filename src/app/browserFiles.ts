// 브라우저에서 드래그&드롭 / <input webkitdirectory>로 받은 파일들을 GameFiles로 노출한다.
// 대소문자 구분 없이 찾는다(원본 파일명은 대문자). 메모리에만 들고 있고 업로드하지 않는다.
import type { GameFiles } from '../data/fs.js';

export class BrowserGameFiles implements GameFiles {
  private readonly index = new Map<string, File>();

  constructor(files: Iterable<File>) {
    for (const f of files) {
      // webkitdirectory는 "폴더명/파일명" 형태의 상대경로를 준다. 파일명만 키로 쓴다.
      const base = (f.webkitRelativePath || f.name).split('/').pop()!;
      this.index.set(base.toLowerCase(), f);
    }
  }

  get fileCount(): number {
    return this.index.size;
  }

  has(name: string): boolean {
    return this.index.has(name.toLowerCase());
  }

  async read(name: string): Promise<Uint8Array> {
    const f = this.index.get(name.toLowerCase());
    if (!f) throw new Error(`파일을 찾을 수 없음: ${name}`);
    const buf = await f.arrayBuffer();
    return new Uint8Array(buf);
  }
}
