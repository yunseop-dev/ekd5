// 장수 정보 창(166)의 책략 목록 정렬(`0x466df3`·`0x46737d`, 채울 때 `0x4679c3`).
import { Container, Text, type FederatedPointerEvent } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type GeneralInfoData, GeneralInfoWindow } from '../../src/scene/battleUi/generalInfo.js';
import { rememberGeneralInfoTab } from '../../src/scene/battleUi/generalInfoModel.js';
import { setDialogSound } from '../../src/scene/town/winKit.js';

let now = 1000;
let se: number[] = [];
beforeEach(() => {
  se = [];
  setDialogSound((n) => se.push(n));
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(Text.prototype, 'width', 'get').mockReturnValue(40);
});
afterEach(() => {
  setDialogSound(() => undefined);
  vi.restoreAllMocks();
});

const all = (c: Container): Container[] => [c, ...c.children.flatMap((k) => all(k as Container))];
const press = (c: Container, b = 0): void => {
  now += 1000;
  const e = { button: b, global: { x: 0, y: 0 }, stopPropagation: () => undefined } as unknown as FederatedPointerEvent;
  for (const t of b === 2 ? ['rightdown', 'pointerdown', 'pointerup', 'pointertap'] : ['pointerdown', 'pointerup', 'pointertap']) c.emit(t as 'pointerdown', e);
};
const byText = (root: Container, text: string): Container =>
  all(root)
    .filter((c) => (c.listenerCount('pointertap') || c.listenerCount('pointerup') || c.listenerCount('pointerdown')) && c.children.some((t) => t instanceof Text && t.text === text))
    .at(-1)!;
/** 목록 머리 칸: 제목 글자 바로 앞에 놓인 판. */
const head = (root: Container, title: string): Container => {
  const t = all(root).filter((c) => c instanceof Text && c.text === title).at(-1)!;
  return t.parent!.children[t.parent!.children.indexOf(t) - 1] as Container;
};
const take = (): number[] => se.splice(0);

describe('장수 정보의 책략 목록', () => {
  const TACTICS = [
    { id: 0, name: '가', effect: '화', effectType: 5, mp: 9 },
    { id: 1, name: '나', effect: '수', effectType: 2, mp: 4 },
    { id: 2, name: '다', effect: '풍', effectType: 5, mp: 4 },
    { id: 3, name: '라', effect: '지', effectType: 1, mp: 6 },
  ];
  const data = (slot: number): GeneralInfoData =>
    ({
      slot, personId: slot, name: `장수${slot}`, belong: '', gold: null, className: '', level: 1, exp: 0, hp: 1, maxHp: 1, mp: 1, maxMp: 1, status: '정상', ailments: 0, buffs: [3, 3, 3, 3, 3, 3],
      base: { atk: 1, spi: 1, def: 1, agi: 1, mor: 1, move: 1 }, stats: { atk: 1, spi: 1, def: 1, agi: 1, mor: 1, move: 1 }, equip: [], tactics: TACTICS, biography: null, battleRecord: '', aptitudes: [0, 0, 0, 0, 0],
      attackPattern: 0, weaponAttr: '', armorAttr: '', grades: [], classDescription: null,
    }) as GeneralInfoData;
  const open = () => {
    const stage = new Container();
    const tacticInfo = vi.fn(async () => undefined);
    rememberGeneralInfoTab(4);
    new GeneralInfoWindow().show({ host: { stage, faceTexture: () => undefined, unitTexture: () => null, itemIcon: async () => null, tacticInfo }, dataOf: data, order: [1, 2] }, 1);
    /** 화면의 줄 순서(책략 이름). */
    const names = (): string => all(stage).flatMap((c) => (c instanceof Text && TACTICS.some((t) => t.name === c.text) ? [{ n: c.text, y: c.getGlobalPosition().y }] : [])).sort((a, b) => a.y - b.y).map((t) => t.n).join('');
    return { stage, names, tacticInfo };
  };

  it('머리마다 SE00 과 정렬: 이름은 거꾸로부터, 다른 열은 작은 값부터, 같은 값은 앞 순서대로', () => {
    const { stage, names } = open();
    const got: string[] = [names()];
    for (const title of ['책략명', '책략명', 'MP', 'MP', '효과']) {
      press(head(stage, title));
      expect(take()).toEqual([0]);
      got.push(names());
    }
    // MP: 4(나·다)·6(라)·9(가) → 거꾸로 → 효과 종류 1(라)·2(나)·5(가·다: 앞 순서)
    expect(got).toEqual(['가나다라', '라다나가', '가나다라', '나다라가', '가라나다', '라나가다']);
    press(head(stage, 'MP'), 2);
    expect([take(), names()]).toEqual([[], '라나가다']);
  });

  it('탭을 오가도 정렬이 남고(같은 머리를 다시 누르면 거꾸로), 다음 장수로 넘기면 책략명 순으로 돌아간다', () => {
    const { stage, names } = open();
    press(head(stage, '효과'));
    expect(names()).toBe('라나가다');
    press(byText(stage, '능력'));
    press(byText(stage, '책략'));
    expect(names()).toBe('라나가다');
    press(head(stage, '효과'));
    expect(names().endsWith('나라')).toBe(true);
    press(byText(stage, '다음 장수로'));
    expect(names()).toBe('가나다라');
    press(head(stage, '책략명'));
    expect(names()).toBe('라다나가');
  });

  it('정렬한 뒤에도 누른 줄의 책략 정보를 연다', () => {
    const { stage, tacticInfo } = open();
    press(head(stage, 'MP'));
    const body = all(stage).find((c) => c.label === 'list-body')!;
    vi.spyOn(body, 'toLocal').mockReturnValue({ x: 5, y: 5 } as never);
    press(body);
    expect(tacticInfo.mock.calls).toEqual([[1]]);
  });
});
