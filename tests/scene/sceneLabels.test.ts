// 마을 띠의 장소 칸(play-bugs44): 엔딩 지도 장면에 앞 장면의 장소 이름이 남던 결함. 원작은 장면 모드 루프 `0x42e7e3` 이 전투가 아닌
// 장면(SCENE_SETUP 0x27)에 들어갈 때마다 장소 칸을 빈 글로 찍는다(`0x42e854` → `0x478a72`). 엔딩만의 규칙이 아니다.
import { describe, expect, it } from 'vitest';
import { PixiRenderer } from '../../src/scene/pixiRenderer.js';

const setup = async (mode: number): Promise<{ left: string; right: string }> => {
  const fake = {
    townLabelLeft: '장 제목', townLabelRight: '장소', mapFaceSlots: new Map(), battleViewSession: {}, mmapEntries: [], pmapEntries: [], pmpaletEntries: [],
    closeGeneralInfo: () => {}, hideHoverTip: () => {}, hideBattleView: () => {}, showBattleView: () => {}, drawBackground: () => {}, logUnimplemented: () => {},
  };
  // 그림 데이터가 없어 배경을 그리는 데서 멈출 수 있다 — 라벨은 그 앞에서 정해진다.
  await PixiRenderer.prototype.sceneSetup.call(fake as unknown as PixiRenderer, mode, [0, 0, 0, 0]).catch(() => {});
  return { left: fake.townLabelLeft, right: fake.townLabelRight };
};

describe('SCENE_SETUP 과 마을 띠 라벨', () => {
  it('궁궐(0)·중국 전도(1)·마을(2)로 들어가면 장소는 비고 장 제목은 남는다', async () => {
    for (const mode of [0, 1, 2]) expect(await setup(mode), `모드 ${mode}`).toEqual({ left: '장 제목', right: '' });
  });

  it('전투(3)로 들어갈 때는 건드리지 않는다', async () => {
    expect(await setup(3)).toEqual({ left: '장 제목', right: '장소' });
  });

  it('장 화면(CHAPTER_SCREEN)은 두 칸을 다 비우고 시작한다(`0x40bd69`·`0x40bd6e`)', async () => {
    const fake = { townLabelLeft: '장 제목', townLabelRight: '장소', openModal: () => {}, initChapterScreen: () => { throw new Error('stop'); } };
    await expect(PixiRenderer.prototype.chapterScreen.call(fake as unknown as PixiRenderer, 1, '')).rejects.toThrow('stop');
    expect([fake.townLabelLeft, fake.townLabelRight]).toEqual(['', '']);
  });
});
