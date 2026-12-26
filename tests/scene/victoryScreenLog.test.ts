// 개발 전용 결과 화면 기록(debugOverlay().victories)이 다음 마을·전투까지 남지 않게.
import { describe, expect, it } from 'vitest';
import { VictoryScreenLog } from '../../src/scene/victoryScreen.js';

describe('VictoryScreenLog', () => {
  it('기록 → 복사본 → 비우기', () => {
    const log = new VictoryScreenLog();
    const loot = ['금화관포'];
    log.push({ gold: 2200, loot, final: false, mapView: true });
    loot.push('바깥에서 바꿈');
    const snap = log.snapshot();
    expect(snap).toEqual([{ gold: 2200, loot: ['금화관포'], final: false, mapView: true }]);
    snap[0]!.loot.push('x');
    expect(log.snapshot()[0]!.loot).toEqual(['금화관포']);
    log.clear();
    expect(log.snapshot()).toEqual([]);
  });
});
