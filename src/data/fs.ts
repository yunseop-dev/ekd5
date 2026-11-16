// 게임 데이터 파일 접근 추상화. 원본 파일명은 모두 대문자(`DATA.E5`, `R_00.EEX`)지만
// 대소문자를 가리지 않고 찾는다.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

export interface GameFiles {
  read(name: string): Promise<Uint8Array>;
}

/** 테스트용 Node 구현. EKD5_DATA 환경변수가 있으면 그 디렉터리, 없으면 원작 데이터 폴더. */
export class NodeGameFiles implements GameFiles {
  readonly dir: string;
  private index: Map<string, string> | null = null;

  constructor(dir: string = process.env['EKD5_DATA'] ?? '/Users/bez/development/rea-test/ekd5') {
    this.dir = dir;
  }

  private async getIndex(): Promise<Map<string, string>> {
    if (!this.index) {
      const names = await readdir(this.dir);
      this.index = new Map(names.map((n) => [n.toLowerCase(), n]));
    }
    return this.index;
  }

  async read(name: string): Promise<Uint8Array> {
    const index = await this.getIndex();
    const real = index.get(name.toLowerCase());
    if (!real) throw new Error(`파일을 찾을 수 없음: ${name} (디렉터리: ${this.dir})`);
    const buf = await readFile(join(this.dir, real));
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
}
