// 유닛 팝업 내용·배치(vid-hud D21/D23/D24/D29). 영상 547s(조조 아군)·497s(장보 적군)·277s(공격 미리보기)·761s(경험치).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseImsg } from '../../src/data/imsg.js';
import { personBiography } from '../../src/scene/unitInfoView.js';
import { DATA_DIR, hasDataDir } from '../helpers.js';
import { NAME_EDGES, barLength, popupContent, popupLayout, resultExpValues, resultFrames } from '../../src/scene/battleUi/unitPopup.js';
import { popupFrameLines } from '../../src/scene/battleUi/unitPopupView.js';
import { battleRecordText, generalInfoData, partyInfoData, statusText } from '../../src/scene/battleUi/generalInfo.js';
import { tacticEffectName } from '../../src/scene/battleUi/menus.js';
import { GameState } from '../../src/vm/state.js';
import { textWidth, wrapByWidth } from '../../src/scene/town/winKit.js';
import { session00 } from './hudFixture.js';

describe('팝업 바탕 테두리(`0x455bf7`)', () => {
  it('오른쪽·아래 안쪽부터 0x1d·0x1e·0x1f 세 줄, 왼쪽·위 0x18 한 줄', () => {
    const [w, h] = [20, 10];
    const px = new Map<string, number>();
    for (const [x, y, lw, lh, c] of popupFrameLines(w, h)) for (let j = y; j < y + lh; j++) for (let i = x; i < x + lw; i++) px.set(`${i},${j}`, c);
    expect([17, 18, 19].map((x) => px.get(`${x},5`))).toEqual([0x1d, 0x1e, 0x1f]);
    expect([7, 8, 9].map((y) => px.get(`5,${y}`))).toEqual([0x1d, 0x1e, 0x1f]);
    expect([px.get('5,0'), px.get('0,5'), px.get('5,5')]).toEqual([0x18, 0x18, undefined]);
  });
});

describe('popupContent', () => {
  it('아군: 이름 테두리 0x2a, 「군웅 Lv 1」, 아래 줄 「Exp n」 + 「평지 100%」', () => {
    const s = session00();
    const c = popupContent(s, s.units[0]!, '조조');
    expect(c.kind).toBe('info');
    expect([c.nameInk, c.nameEdge]).toEqual([0x12, NAME_EDGES.player]);
    expect(c.headline).toBe('군웅 Lv 1');
    expect(c.footLeft).toBe('Exp 0');
    expect(c.footRight).toBe('평지 100%');
    expect([c.hp, c.maxHp]).toEqual([s.units[0]!.hp, s.units[0]!.maxHp]);
  });
  it('이름의 숫자는 지우고 보인다(`0x445260` → `0x407b47`): 「나무인형12」가 레벨 칸(x 80)과 겹치지 않는다', () => {
    const s = session00();
    const c = popupContent(s, s.units[35]!, '나무인형12');
    expect(c.name).toBe('나무인형');
    expect(8 + textWidth(c.name)).toBeLessThanOrEqual(80);
  });
  it('적군: 아래 줄 왼쪽은 편 이름(영상 497s 「적군 요새 120%」)', () => {
    const s = session00();
    const c = popupContent(s, s.units[35]!, '황건적');
    expect(c.footLeft).toBe('적군');
    expect(c.nameEdge).toBe(NAME_EDGES.enemy);
    expect(c.headline).toBe('황건적 Lv 1');
  });
  it('공격 미리보기: 종류 attack', () => {
    const s = session00();
    const pv = { damage: 27, hitRate: 90, hpAfter: 63 };
    const c = popupContent(s, s.units[35]!, '황건적', { preview: pv, attacker: s.units[0]! });
    expect(c.kind).toBe('attack');
  });
  it('경험치 팝업: 「Lv 1 군웅」 순서(영상 761s 「Lv 3 군웅」)', () => {
    const s = session00();
    const c = popupContent(s, s.units[0]!, '조조', { exp: { exp: 6, weapon: 2, armor: 0 } });
    expect(c.kind).toBe('exp');
    expect(c.headline).toBe('Lv 1 군웅');
  });
});

describe('결과 창 경험치 숫자(`0x452016`)', () => {
  const u = { level: 24, exp: 97, equip: { weaponId: 1, weaponLevel: 1, weaponExp: 99, armorId: 42, armorLevel: 3, armorExp: 255, accessoryId: null } } as never;
  it('얻은 양은 100 까지만 차오르고, 무기·방어구는 얻은 양이 아니라 지금 경험치를 센다. 최대면 0xff(MAX), 없으면 비움', () => {
    const g = { exp: 12, weaponExp: 3, armorExp: 4 };
    expect(resultExpValues(u, g, 4, null)).toEqual({ exp: 100, weapon: 99, armor: 0xff });
    expect(resultExpValues(u, g, 0, 0)).toEqual({ exp: 100, weapon: 100, armor: 0xff });
    const v = { level: 24, exp: 10, equip: { weaponId: null, weaponExp: 0, armorId: 42, armorExp: 20 } } as never;
    expect([4, 3, 2, 1, 0].map((i) => resultExpValues(v, g, i, null).exp)).toEqual([10, 13, 16, 19, 22]);
    expect([3, 2, 1, 0].map((i) => resultExpValues(v, g, 0, i))).toEqual([21, 22, 23, 24].map((armor) => ({ exp: 22, weapon: null, armor })));
  });
});

describe('팝업 줄 배치(`0x44261e`·`0x452016`·`0x452964`)', () => {
  const at = (l: ReturnType<typeof popupLayout>) => l.texts.map((t) => [t.text, t.x, t.y, t.color, ...(t.edge === undefined ? [] : [t.edge])]);
  const s = session00();
  const sou = { ...s.units[0]!, level: 3, exp: 6, hp: 106, maxHp: 117, mp: 33, maxMp: 33 };
  it('막대 길이는 백분율을 먼저 버린다(`0x4530fc`)', () => {
    expect([barLength(106, 117), barLength(117, 117), barLength(1, 200), barLength(5, 0)]).toEqual([115, 128, 0, 0]);
  });
  it('정보 창 4×2칸', () => {
    const l = popupLayout(popupContent(s, sou, '조조'));
    expect(at(l)).toEqual([
      ['조조', 8, 4, 0x12, 0x2a],
      ['군웅 Lv 3', 80, 4, 0x12],
      [' 106 / 117', 72, 24, 0x12, 0x1f],
      ['  33 /  33', 72, 48, 0x12, 0x1f],
      ['Exp', 16, 75, 0x12],
      ['  6', 56, 75, 0x12],
      ['평지', 96, 75, 0x53],
      [' 100%', 128, 75, 0x12],
    ]);
    expect(l.icons).toEqual([{ name: 'heart', x: 16, y: 24 }, { name: 'feather', x: 16, y: 48 }]);
    expect(l.bars).toEqual([{ x: 48, y: 32, segs: [{ tile: 'hp', len: 115 }] }, { x: 48, y: 56, segs: [{ tile: 'mp', len: 128 }] }]);
  });
  it('행동을 마친 아군은 이름이 회색 0x18', () => {
    expect(popupContent(s, { ...sou, actionDone: true }, '조조').nameInk).toBe(0x18);
    expect(popupContent(s, { ...s.units[35]!, actionDone: true }, '황건적').nameInk).toBe(0x12);
  });
  it('공격 미리보기 줄: 손해 0x24 · 명중 0x43, 잃을 만큼은 MARK 0x00 무늬(영상 949s 「손해 24 명중 81%」)', () => {
    const l = popupLayout(popupContent(s, sou, '조조', { preview: { damage: 24, hitRate: 81, hpAfter: 82 } }));
    expect(at(l).slice(-4)).toEqual([['손해', 16, 75, 0x24], [' 24', 56, 75, 0x12], ['명중', 104, 75, 0x43], [' 81%', 144, 75, 0x12]]);
    expect(l.bars[0]!.segs).toEqual([{ tile: 'harm', len: 115 }, { tile: 'hp', len: 89 }]);
  });
  it('회복 미리보기: 값은 이름 끝 + 한 칸, 늘어날 만큼은 MARK 0x100 무늬', () => {
    const l = popupLayout(popupContent(s, sou, '조조', { preview: { damage: 0, hitRate: 100, hpAfter: 117, foot: { left: 'HP회복', leftColor: 0x35, value: '11', right: '효과', rate: '100%' } } }));
    expect(at(l).slice(-4)).toEqual([['HP회복', 16, 75, 0x35], [' 11', 72, 75, 0x12], ['효과', 104, 75, 0x43], ['100%', 144, 75, 0x12]]);
    expect(l.bars[0]!.segs).toEqual([{ tile: 'heal', len: 128 }, { tile: 'hp', len: 115 }]);
  });
  it('적 결과 창은 「장보 Lv 5 도사」 순서에 아래 줄이 없고, 아군 결과 창은 경험치 세 줄이 붙는다', () => {
    const foe = popupLayout(popupContent(s, { ...s.units[35]!, level: 5 }, '황건적', { kind: 'result' }));
    expect(at(foe).map((t) => t.slice(0, 3))).toEqual([['황건적', 8, 8], ['Lv 5', 80, 8], ['황건적', 120, 8], [expect.any(String), 72, 40], [expect.any(String), 72, 64]]);
    const me = popupLayout(popupContent(s, sou, '조조', { exp: { exp: 0xff, weapon: 2, armor: null } }));
    expect(at(me).slice(-2)).toEqual([['    MAX   ', 72, 88, 0x12, 0x1f], ['  2', 48, 120, 0x12]]);
    expect(me.bars[2]).toEqual({ x: 48, y: 96, segs: [{ tile: 'exp', len: 128 }] });
  });
});

describe('결과 창 시간표(`0x452613`~`0x452946`·`0x452d74`~`0x452e79`)', () => {
  const run = (...a: Parameters<typeof resultFrames>) => resultFrames(...a).map((f) => [f.hpStep, f.equipStep, f.ticks]);
  it('우군·적: 옛 값 1틱 → 다섯 단계 → 8틱(범위 공격 4틱)', () => {
    expect(run(false, { bars: true, equip: false }, true)).toEqual([[null, null, 1], [4, null, 1], [3, null, 1], [2, null, 1], [1, null, 1], [0, null, 8]]);
    expect(run(false, { bars: true, equip: true }, false).at(-1)).toEqual([0, null, 4]);
  });
  it('아군: 다섯 단계 뒤 4틱, 장비 네 단계. 바뀌지 않은 묶음은 건너뛴다', () => {
    const all = run(true, { bars: true, equip: true }, true);
    expect(all.map((f) => f[2])).toEqual([1, 1, 1, 1, 1, 5, 1, 1, 1, 8]);
    expect(run(true, { bars: false, equip: true }, true)).toEqual([[null, null, 1], [null, 3, 1], [null, 2, 1], [null, 1, 1], [null, 0, 8]]);
    expect(run(true, { bars: true, equip: false }, true).at(-1)).toEqual([0, null, 12]);
  });
});

describe('장수 정보(대화상자 166) 데이터', () => {
  it('조조: 【아군】·군웅·Exp·상태 「정상」·장비 효과 줄', () => {
    const s = session00();
    const state = new GameState();
    state.loadItems(s.getItems() as never);
    const d = generalInfoData(s.units[0]!, s, state);
    expect(d.belong).toBe('【아군】');
    expect(d.className).toBe('군웅');
    expect(d.exp).toBe(0);
    expect(d.status).toBe('정상');
    expect(d.equip[0]!.name).toBe('단검');
    expect(d.equip[0]!.effects[0]).toBe('공격력 +10');
    expect(d.equip[1]!.effects[0]).toBe('방어력 +10');
    expect(d.weaponAttr).toBe('검');
  });
  it('적군도 Exp n/100 을 그리고, 소지금 칸은 조조(장수 0)만(영상 1787s, 0x47ab78)', () => {
    const s = session00();
    const d = generalInfoData(s.units[35]!, s, new GameState());
    expect(d.exp).toBe(s.units[35]!.exp);
    expect(d.gold).toBeNull();
    expect(generalInfoData(s.units[0]!, s, new GameState()).gold).toBe(0);
    expect(d.belong).toBe('【적군】');
  });
  it('장수열전 전적 줄(`0x47a716`~`0x47a760`): 동료만, 숫자는 %2d', () => {
    const s = session00();
    const state = new GameState();
    state.partyMembers.add(0);
    state.battleRecords.set(0, { sorties: 7, retreats: 12 });
    state.battleRecords.set(s.units[35]!.personId, { sorties: 3, retreats: 1 });
    expect(generalInfoData(s.units[0]!, s, state).battleRecord).toBe('출진수  7  퇴각수 12');
    expect(generalInfoData(s.units[35]!, s, state).battleRecord).toBe('');
    expect(partyInfoData(state, 0).battleRecord).toBe('출진수  7  퇴각수 12');
    state.battleRecords.set(0, { sorties: 255, retreats: 0 });
    expect(battleRecordText(state, 0)).toBe('출진수 255  퇴각수  0');
  });
  it.skipIf(!hasDataDir)('열전 글은 모두 칸(83 DLU, 12px 열 줄) 안에 들어가 전적 줄과 겹치지 않는다', () => {
    const imsg = parseImsg(new Uint8Array(readFileSync(`${DATA_DIR}/IMSG.E5`)));
    const rows = Array.from({ length: 199 }, (_, id) => wrapByWidth(personBiography(imsg, id) ?? '', 139).length);
    expect(Math.max(...rows)).toBeLessThanOrEqual(10);
    expect(Math.max(...rows)).toBeGreaterThan(5);
  });
  it('상태 글자: 상태이상 이름, 없으면 「정상」', () => {
    expect(statusText(0)).toBe('정상');
    expect(statusText(0x08)).toContain('혼란');
  });
  it('열전 줄바꿈은 칸 폭(px)을 넘지 않는다(D22 잘림 고침)', () => {
    const text = '자는 맹덕. 문무에 뛰어난 기재로 우수한 지략과 선견성으로';
    const lines = wrapByWidth(text, 133);
    expect(lines.length).toBeGreaterThan(1);
    for (const l of lines) expect(textWidth(l)).toBeLessThanOrEqual(133);
    expect(lines.join('').replace(/ /g, '')).toBe(text.replace(/ /g, ''));
  });
  it('책략 효과 이름: 효과 종류 3 = 「공격 (바람)」(영상 753.5s 선풍)', () => {
    expect(tacticEffectName(3)).toBe('공격 (바람)');
    expect(tacticEffectName(19)).toBe('HP회복');
  });
});
