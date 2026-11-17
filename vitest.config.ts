import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // tests/campaign/** (58개 전투 전체 자동 플레이, 과제 6)은 느려서 기본 빠른 스위트에서 뺀다 —
    // vitest.campaign.config.ts + `npm run test:campaign`으로 따로 돈다.
    exclude: ['**/node_modules/**', 'tests/campaign/**'],
    testTimeout: 30_000,
  },
});
