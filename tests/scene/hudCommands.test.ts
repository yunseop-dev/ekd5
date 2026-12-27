// 원작 창 틀 명령 표·켜짐 규칙(vid-hud D16/D17/D19). 근거: RT_MENU APPMENU·TBBUTTON 표(파일 0x96c88)·영상.
import { describe, expect, it } from 'vitest';
import { APP_MENU, Cmd, commandEnabled, gaugeSplit, menuTitleEnabled, toolbarLayout, toolbarSlots, turnBarWidth, turnLabelText, type UiModeInput } from '../../src/scene/hud/commands.js';

const EVENT: UiModeInput = { battle: false, playerInput: false, freeRoam: false, modal: false };
const FREE: UiModeInput = { battle: false, playerInput: false, freeRoam: true, modal: false };
const BATTLE_EVENT: UiModeInput = { battle: true, playerInput: false, freeRoam: false, modal: false };
const BATTLE_INPUT: UiModeInput = { battle: true, playerInput: true, freeRoam: false, modal: false };

describe('툴바 단추 수와 순서', () => {
  it('마을·드라마 8개, 전투 12개(영상 73s·267s)', () => {
    expect(toolbarLayout(false)).toHaveLength(8);
    expect(toolbarLayout(true)).toHaveLength(12);
  });
  it('TBBUTTON 순서: 게임 종료·저장·불러오기·환경 설정 | 장수·아이템·지형·보물 | 턴 종료·승리 조건·전장 지도·미실행 부대', () => {
    expect(toolbarLayout(true).map((b) => b.cmd)).toEqual([
      Cmd.Quit, Cmd.Save, Cmd.Load, Cmd.Settings,
      Cmd.Generals, Cmd.Items, Cmd.Terrain, Cmd.Treasure,
      Cmd.TurnEnd, Cmd.Victory, Cmd.Minimap, Cmd.FindIdle,
    ]);
    expect(toolbarLayout(true).map((b) => b.image)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  });
  it('구분자는 8px 틈(4번째·8번째 단추 뒤)', () => {
    const l = toolbarLayout(true);
    expect(l[1]!.x - l[0]!.x).toBe(31);
    expect(l[4]!.x - l[3]!.x).toBe(31 + 8);
    expect(l[8]!.x - l[7]!.x).toBe(31 + 8);
    expect(toolbarSlots(false).filter((s) => s.cmd === null)).toHaveLength(2);
  });
  it('전투 단추는 마을보다 낮다(비트맵 302 = 24×24, 106 = 24×28)', () => {
    expect(toolbarLayout(true)[0]!.h).toBeLessThan(toolbarLayout(false)[0]!.h);
  });
});

describe('켜짐 규칙(scene-notes 9.0, 영상)', () => {
  it('연출 중에는 게임 종료·버전 정보만', () => {
    for (const b of toolbarLayout(false)) expect(commandEnabled(b.cmd, EVENT)).toBe(b.cmd === Cmd.Quit);
    for (const b of toolbarLayout(true)) expect(commandEnabled(b.cmd, BATTLE_EVENT)).toBe(b.cmd === Cmd.Quit);
    expect(commandEnabled(Cmd.Version, EVENT)).toBe(true);
  });
  it('마을 자유 행동: 파일·기능·정보는 켜지고 전투 전용 4개는 회색', () => {
    expect(commandEnabled(Cmd.Save, FREE)).toBe(true);
    expect(commandEnabled(Cmd.Items, FREE)).toBe(true);
    for (const c of [Cmd.TurnEnd, Cmd.Victory, Cmd.Minimap, Cmd.FindIdle]) expect(commandEnabled(c, FREE)).toBe(false);
  });
  it('아군 입력 대기: 12개 모두 켜짐', () => {
    for (const b of toolbarLayout(true)) expect(commandEnabled(b.cmd, BATTLE_INPUT)).toBe(true);
  });
  it('모달(대화상자·메뉴 창)이 떠 있으면 게임 종료만', () => {
    const m = { ...BATTLE_INPUT, modal: true };
    for (const b of toolbarLayout(true)) expect(commandEnabled(b.cmd, m)).toBe(b.cmd === Cmd.Quit);
  });
  it('메뉴 제목: 연출 중 회색, 입력 대기 중 검정(영상 267s / 711s)', () => {
    for (const m of APP_MENU) {
      expect(menuTitleEnabled(m, BATTLE_EVENT)).toBe(false);
      expect(menuTitleEnabled(m, BATTLE_INPUT)).toBe(true);
    }
  });
  it('APPMENU 글자 그대로', () => {
    expect(APP_MENU.map((m) => m.title)).toEqual(['파일', '기능', '정보']);
    expect(APP_MENU[2]!.items.filter((i) => i.cmd !== null).map((i) => i.label)).toEqual(['장수 일람', '소유 아이템 일람', '지형 정보 일람', '보물 도감', '승리 조건', '전장 지도', '버전 정보']);
  });
});

describe('띠 글자·게이지', () => {
  it('「턴 수%3d/%2d」', () => {
    expect(turnLabelText(1, 20)).toBe('턴 수  1/20');
    expect(turnLabelText(12, 30)).toBe('턴 수 12/30');
  });
  it('턴 라벨 빨간 칸 = MulDiv(turn, 128, limit)(0x47850d) — 동탁 추격전 영상 545 s 1/20, 1855 s 13/20', () => {
    expect(turnBarWidth(1, 20)).toBe(6);
    expect(turnBarWidth(13, 20)).toBe(83);
    expect(turnBarWidth(10, 20)).toBe(64);
    expect(turnBarWidth(1, 30)).toBe(4);
    expect(turnBarWidth(20, 20)).toBe(126); // 라벨 안쪽 폭에서 자른다
    expect(turnBarWidth(5, 0)).toBe(0); // 제한 턴 없음
  });
  it('간웅도 게이지: 빨강 = 간웅도 × 2px(영상 73s 50 → 1227s 60)', () => {
    expect(gaugeSplit(50)).toEqual({ red: 100, blue: 100 });
    expect(gaugeSplit(60)).toEqual({ red: 120, blue: 80 });
    expect(gaugeSplit(150)).toEqual({ red: 200, blue: 0 });
    expect(gaugeSplit(-3)).toEqual({ red: 0, blue: 200 });
  });

  it('툴바 말풍선 글자는 메뉴 글자와 다르다(문자열 표)', () => {
    const tips = Object.fromEntries(toolbarLayout(true).map((b) => [b.cmd, b.tip]));
    expect([tips[Cmd.Items], tips[Cmd.Treasure], tips[Cmd.Victory]]).toEqual(['소지 아이템 일람', '보물도감', '승리조건']);
  });
});
