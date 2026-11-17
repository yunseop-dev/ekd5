import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** 개발 서버 전용: EKD5_DATA 폴더를 /__ekd5/<파일명>으로 서빙한다(대소문자 무시). 빌드에는 포함되지 않는다.
 * Playwright 등으로 폴더 업로드가 어려울 때 ?dataUrl=/__ekd5/ 로 로더가 이 경로를 읽는다. */
function ekd5DevDataMiddleware(): Plugin {
  const dir = process.env['EKD5_DATA'];
  return {
    name: 'ekd5-dev-data',
    apply: 'serve',
    configureServer(server) {
      if (!dir) return;
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/__ekd5/')) return next();
        try {
          const want = decodeURIComponent(req.url.slice('/__ekd5/'.length)).toLowerCase();
          const names = await readdir(dir);
          const real = names.find((n) => n.toLowerCase() === want);
          if (!real) {
            res.statusCode = 404;
            res.end('not found');
            return;
          }
          const data = await readFile(join(dir, real));
          res.setHeader('content-type', 'application/octet-stream');
          res.end(data);
        } catch (err) {
          res.statusCode = 500;
          res.end(String(err));
        }
      });
    },
  };
}

export default defineConfig({
  plugins: [ekd5DevDataMiddleware()],
});
