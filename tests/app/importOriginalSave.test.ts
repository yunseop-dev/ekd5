// 원본 EKD5.EXE 세이브(SV*.E5S) 파싱 검증. ekd5-scene-notes.md §11 「세이브 파일」 참고.
// 실제 SV00~09{D,E,S}.E5S 10슬롯을 읽어 "깨지지 않고 파싱되는지" + "flags 디코딩 결과가 FLAG_SET
// 규칙(값은 항상 0 또는 1, 인덱스는 작은 수 몇 개)과 들어맞는지"를 확인한다. 정확한 gold/간웅도/
// scenarioN 등은 이번 RE에서 오프셋을 확정하지 못했으므로 강한 assertion을 걸지 않는다(미확인).
import { describe, expect, it } from 'vitest';
import { NodeGameFiles } from '../../src/data/fs.js';
import {
  applyOriginalImportToGameState,
  E_EXPECTED_SIZE,
  E_FLAG_COUNT,
  importOriginalSaveSlot,
  parseOriginalEFile,
  parseOriginalSHeader,
} from '../../src/app/importOriginalSave.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

describe.skipIf(!hasDataDir)('원본 세이브 파일 파싱(SV*.E5S)', () => {
  if (!hasDataDir) {
    it.skip(skipReason(), () => {});
    return;
  }

  const files = new NodeGameFiles(DATA_DIR);

  it('SV00E.E5S 크기가 분석한 레이아웃(10330B)과 일치한다', async () => {
    const bytes = await files.read('SV00E.E5S');
    expect(bytes.length).toBe(E_EXPECTED_SIZE);
  });

  it('SV00E.E5S flags 디코딩: FLAG_SET 규칙(0/1만, 적은 수)과 맞는다', async () => {
    const bytes = await files.read('SV00E.E5S');
    const result = parseOriginalEFile(bytes);
    expect(result.flags.length).toBe(E_FLAG_COUNT);
    const nonzero = result.flags.flatMap((v, i) => (v ? [i] : []));
    // 실측(아래 10슬롯 전수조사)로는 전부 2~7개 — 수백~수천 개가 켜져 있다면 오프셋이 틀렸다는 뜻.
    expect(nonzero.length).toBeGreaterThan(0);
    expect(nonzero.length).toBeLessThan(50);
    // 데이터 관례(scene-notes §10.5): 0~255 = 장 안 임시 플래그, 256+ = 스토리 플래그. 실제로 섞여 나온다.
    expect(nonzero.some((i) => i < 256)).toBe(true);
  });

  it('10개 세이브 슬롯 전부 깨지지 않고 파싱되고, flags는 항상 소수(≤10%)만 켜진다', async () => {
    for (let i = 0; i < 10; i++) {
      const slot = String(i).padStart(2, '0');
      const [d, e, s] = await Promise.all([
        files.read(`SV${slot}D.E5S`),
        files.read(`SV${slot}E.E5S`),
        files.read(`SV${slot}S.E5S`),
      ]);
      const result = importOriginalSaveSlot(d, e, s);
      const onCount = result.e.flags.filter(Boolean).length;
      expect(onCount).toBeGreaterThan(0);
      expect(onCount).toBeLessThan(E_FLAG_COUNT * 0.1);
      expect(result.e.deploySlotsRaw.length).toBe(115);
      // battleMapIndex는 tag21(전투 맵, scene-notes §3)과 같은 범위(0~57)여야 그럴듯하다[추정].
      expect(result.s.battleMapIndex).toBeGreaterThanOrEqual(0);
      expect(result.s.battleMapIndex).toBeLessThanOrEqual(57);
      // 참고용 로그 — 어떤 시나리오로 보이는지(추정) 사람이 눈으로 확인할 수 있게 남긴다.
      // eslint-disable-next-line no-console
      console.log(
        `SV${slot}: scenarioN(추정)=${result.scenarioNGuess} battleMapIndex=${result.s.battleMapIndex}` +
          ` flags_on=${onCount} 문구=${JSON.stringify(result.s.victoryConditionText)}`,
      );
    }
  });

  it('applyOriginalImportToGameState: flags만 GameState에 반영하고 나머지는 건드리지 않는다', async () => {
    const [d, e, s] = await Promise.all([
      files.read('SV00D.E5S'),
      files.read('SV00E.E5S'),
      files.read('SV00S.E5S'),
    ]);
    const result = importOriginalSaveSlot(d, e, s);
    const state = new GameState();
    const goldBefore = state.gold;
    const kanyuudoBefore = state.kanyuudo;
    applyOriginalImportToGameState(result, state);
    expect(state.flags.slice(0, E_FLAG_COUNT)).toEqual(result.e.flags);
    // 미확인 필드는 그대로(기본값) — 잘못된 값을 넣지 않았는지 확인.
    expect(state.gold).toBe(goldBefore);
    expect(state.kanyuudo).toBe(kanyuudoBefore);
    expect(result.unresolved.gold).toMatch(/미확인|RE 범위 밖/);
  });

  it('SV00S.E5S 머리 부분이 파싱되고(문구 유무는 슬롯마다 다를 수 있음) 예외를 던지지 않는다', async () => {
    const bytes = await files.read('SV00S.E5S');
    const header = parseOriginalSHeader(bytes);
    expect(header.battleMapIndex).toBeGreaterThanOrEqual(0);
    expect(typeof header.headerBytes[0]).toBe('number');
  });
});
