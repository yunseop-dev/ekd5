// faces 브랜치 회귀 테스트: "대사 창에서 장수들 얼굴이 안나옴"(사용자 리포트).
//
// 원인(pixiRenderer.ts): PixiRenderer.curPalette 는 원래 drawBackground(SCENE_SETUP mode 0/2,
// 마을·중국 배경)가 처음 불릴 때까지 빈 배열([])이었다. SCENE_SETUP mode 3(전투 맵)은 curPalette를
// 건드리지 않는다. 평소 진행(R_00부터 시작)은 전투 전에 항상 마을/중국 배경을 한 번 거치므로 늘 값이
// 있었지만, save-audio 병합이 추가한 "이어하기"로 전투 시나리오 파일 경계(S_xx 가 막 시작하는 안전
// 지점)에서 바로 재개하면 새 PixiRenderer 인스턴스는 그 전에 배경을 그린 적이 없어 curPalette가 계속
// []로 남는다. faceTexture()는 curPalette가 비어 있으면 DEFAULT_PAL(`new Array(256).fill([0,0,0])`,
// 전부 검정)로 폴백해, 대사창 얼굴이 색이 아예 없는 새까만 사각형으로 나온다 — 조조뿐 아니라 어떤
// 장수든 똑같이 겪는다("장수들 얼굴이 안나옴", 복수).
//
// 재현(Chrome, 실제 "이어하기" 흐름 — 디버그 훅 아님): 새 게임 → R_00 대사를 진행해 S_00(영천 전투)
// 시나리오 경계에서 세이브 → 페이지 새로고침 → "이어하기"로 그 슬롯을 불러오면 S_00 전투 안 TALK의
// 얼굴 칸이 새까맣게 나온다(스크린샷: /Users/bez/development/rea-test/ekd5-out/m2-screens/faces/).
//
// 고친 방법: preload()에서 PMPALET.E5 0번 팔레트로 curPalette를 바로 채운다(989행 "pmpaletEntries 없으면
// DEFAULT_PAL" 폴백과 같은 패턴 — 어느 맵 팔레트든 얼굴·유닛이 쓰는 저위 인덱스 색은 같다,
// ekd5-analysis.md 3.9). PixiJS Application은 node/vitest에서 그대로 인스턴스화하기 어려워
// (hoverTip.test.ts와 같은 이유) PixiRenderer 전체 대신, 버그가 실제로 걸려 있던 순수 변환
// (data/gfx.ts의 palette·decodeFace·toRGBA, 실제 데이터 파일)만 떼어 검증한다.
import { describe, expect, it } from 'vitest';
import { decodeFace, faceIndexFor, palette, toRGBA, type RGB } from '../../src/data/gfx.js';
import { NodeGameFiles } from '../../src/data/fs.js';
import { DATA_DIR, hasDataDir, skipReason } from '../helpers.js';

/** pixiRenderer.ts의 DEFAULT_PAL(비공개)과 같은 모양 — curPalette가 끝내 채워지지 않았을 때의 폴백. */
const ALL_BLACK_PAL: RGB[] = new Array(256).fill([0, 0, 0]) as RGB[];

function isAllBlack(rgba: Uint8ClampedArray): boolean {
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i] !== 0 || rgba[i + 1] !== 0 || rgba[i + 2] !== 0) return false;
  }
  return true;
}

describe.skipIf(!hasDataDir)('얼굴 텍스처 팔레트(curPalette 초기화 회귀)', () => {
  it(skipReason() || 'PMPALET.E5 0번으로 채우면 조조(얼굴 0) 텍스처가 검정 일색이 아니다', async () => {
    const files = new NodeGameFiles(DATA_DIR);
    const pmpaletE5 = await files.read('PMPALET.E5');
    const faceE5 = await files.read('FACE.E5');

    const faceIdx = faceIndexFor(0, 0, 0, 0); // 조조(pid 0) 기본 표정 — M1 보정(c1645a7) 이후 항상 0.
    expect(faceIdx).toBe(0);
    const indexed = decodeFace(faceE5, faceIdx);

    // 버그 재현: curPalette가 끝내 안 채워진 채(DEFAULT_PAL) 그리면 — 실제로 "얼굴이 안나옴"의 정체.
    const blackRgba = toRGBA(indexed, ALL_BLACK_PAL);
    expect(isAllBlack(blackRgba)).toBe(true);

    // 고친 뒤: preload()가 PMPALET.E5 0번으로 curPalette를 미리 채운 것과 같은 상황.
    const realPal = palette(pmpaletE5, 0);
    const realRgba = toRGBA(indexed, realPal);
    expect(isAllBlack(realRgba)).toBe(false);
  });

  it(skipReason() || 'PMPALET.E5 0번 팔레트 자체가 검정 일색이 아니다(폴백이 유효한 색 소스인지)', async () => {
    const files = new NodeGameFiles(DATA_DIR);
    const pmpaletE5 = await files.read('PMPALET.E5');
    const realPal = palette(pmpaletE5, 0);
    const nonBlackCount = realPal.filter(([r, g, b]) => r !== 0 || g !== 0 || b !== 0).length;
    expect(nonBlackCount).toBeGreaterThan(10);
  });
});
