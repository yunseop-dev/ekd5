// 개발 서버 전용: vite.config.ts의 미들웨어가 EKD5_DATA 폴더를 /__ekd5/<파일명>으로 서빙한다.
// Playwright로 폴더 업로드가 어려울 때 ?dataUrl=/__ekd5/ 쿼리로 이 구현을 쓴다(개발 서버 전용, 빌드엔 없음).
import type { GameFiles } from '../data/fs.js';

export class DevServerGameFiles implements GameFiles {
  private readonly baseUrl: string;
  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  async read(name: string): Promise<Uint8Array> {
    const res = await fetch(`${this.baseUrl}${encodeURIComponent(name)}`);
    if (!res.ok) throw new Error(`파일을 찾을 수 없음: ${name} (${res.status})`);
    return new Uint8Array(await res.arrayBuffer());
  }
}
