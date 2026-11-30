// BGM 트랙 점검(과제 g5-16/24): PLAY_BGM(0x24) 인자 → 실제로 거는 트랙 번호, 그리고 실제 R/S 파일을 한 번
// 쭉 돌렸을 때 나오는 트랙 순서(ekd5-scene-notes.md 5절 "BGM 0x24" + 13절 보강). FakeRenderer.playBgm은
// 인자를 그대로 기록만 하므로, 여기 숫자가 다르면 VM 쪽(executor.ts case 0x24, a(0) 인자 추출)의 문제고,
// 숫자가 맞는데도 실제 브라우저에서 "트랙이 안 바뀐다"면 pixiRenderer.ts의 비동기 경쟁 상태(아래 playBgm
// 주석)를 의심해야 한다 — 이번 조사로 실제 원인이 후자였음을 확인했다(whole-story 순서는 다양했다).
import { describe, expect, it } from 'vitest';
import { runGameLoop } from '../../src/app/gameLoop.js';
import { NodeGameFiles, type GameFiles } from '../../src/data/fs.js';
import { userBgmFileCandidates } from '../../src/scene/bgmFolder.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

describe('userBgmFileCandidates(스크립트 트랙 → 사용자 폴더 파일명, bgmFolder.ts)', () => {
  it('스크립트 트랙 n → 오디오 트랙 순번 n+1(ekd5-scene-notes.md 5절: CD 트랙 1=데이터)', () => {
    expect(userBgmFileCandidates(0)).toEqual(['Track01.mp3', 'Track01.ogg', 'track01.mp3', 'track01.ogg']);
    expect(userBgmFileCandidates(15)).toEqual(['Track16.mp3', 'Track16.ogg', 'track16.mp3', 'track16.ogg']);
  });
});

describe.skipIf(!hasDataDir)('PLAY_BGM(0x24) 실제 호출 순서 — 장면별 트랙(과제 g5-16/24)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  /** R_02.EEX 직전에서 멈춘다 — R_00~S_01 범위만 본다(whole-story류와 같은 방식, StopAtR01 패턴). */
  class StopAtR02 implements GameFiles {
    private readonly inner = new NodeGameFiles(DATA_DIR);
    async read(name: string): Promise<Uint8Array> {
      if (name.toUpperCase() === 'R_02.EEX') throw new Error('테스트: R_02 에서 멈춤');
      return this.inner.read(name);
    }
  }

  /** 장면별 playBgm 호출 인자 순서를 돌려준다(onScenario 경계로 자른다). */
  async function bgmByScenario(): Promise<Record<string, number[]>> {
    const state = new GameState();
    const renderer = new FakeRenderer({});
    const boundaries: { name: string; at: number }[] = [];
    try {
      await runGameLoop(new StopAtR02(), renderer, state, {
        onScenario: (_n, name) => boundaries.push({ name, at: renderer.calls.length }),
      });
    } catch {
      // StopAtR02 가 R_02 에서 멈춘다 — 그 앞까지만 본다.
    }
    const out: Record<string, number[]> = {};
    for (let i = 0; i < boundaries.length; i++) {
      const start = boundaries[i]!.at;
      const end = i + 1 < boundaries.length ? boundaries[i + 1]!.at : renderer.calls.length;
      out[boundaries[i]!.name] = renderer.calls
        .slice(start, end)
        .filter((c) => c.method === 'playBgm')
        .map((c) => c.args[0] as number);
    }
    return out;
  }

  // 실측(2026-11-30, EKD5_DATA 실데이터로 재현): R_00(조조 관상)=11, S_00(영천 전투)=6, R_01(패왕 탄생
  // 장 전체: 무비·낙양 궁정·사수관 집결)은 16/11/18/15 사이를 여러 번 오가고, S_01(사수관 전투)은
  // 전쟁 전 회화=1 → 전투 개시=2. 전부 255(정지)로 한 번씩 끊긴다 — "계속 16만 나온다"는 VM 쪽(트랙 번호
  // 계산)의 문제가 아니라는 근거.
  it('R_00~S_01 사이 트랙 번호가 (16 하나로 고정되지 않고) 장면마다 다양하다', async () => {
    const byScenario = await bgmByScenario();
    expect(byScenario['R_00.EEX']).toEqual([11, 255]);
    expect(byScenario['S_00.EEX']).toEqual([6, 255]);
    expect(byScenario['R_01.EEX']).toEqual([255, 16, 255, 16, 255, 11, 255, 11, 255, 16, 18, 255, 16, 255, 15, 255]);
    expect(byScenario['S_01.EEX']).toEqual([1, 2, 255]);

    // 16은 R_01 안에서만 여러 번 반복되는 정상적인 장면 전환(장 타이틀·심각한 대화 등)이지 전역적으로
    // "항상 16"은 아니다 — S_00/S_01 전투 BGM(6/1/2)과 R_00 도입부(11)는 16이 아니다.
    const allNonStop = Object.values(byScenario)
      .flat()
      .filter((t) => t !== 255);
    const distinct = new Set(allNonStop);
    expect(distinct.size).toBeGreaterThan(1);
    expect([...distinct].some((t) => t !== 16)).toBe(true);
  });
});
