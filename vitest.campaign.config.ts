// 전체 캠페인 헤드리스 자동 플레이 테스트 전용 설정(과제 6, autoplay 브랜치). 기본 `npx vitest run`/
// `npm test`는 vitest.config.ts를 쓰고 tests/campaign/**를 제외한다(58개 전투를 실제로 도는 테스트라
// 느리다) — 이 설정은 `npm run test:campaign`에서만 쓴다.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/campaign/**/*.test.ts'],
    testTimeout: 600_000,
    hookTimeout: 600_000,
  },
});
