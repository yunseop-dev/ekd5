// 대사창·말풍선·선택지 창의 배치(순수 계산). 그리기는 dialogWindows.ts. 근거는 EKD5.EXE 디스어셈블(objdump) 주소.
//
// 창 그림 공통(`0x4756ff` → `0x4752f2(x, y, w, h, 종류, 0)`):
//  - 종류 0 = 양피지: MARK.E5 +0x18dc0 의 32×48 조각을 창 안에 깔고, 오른쪽·아래에 3px 그림자(팔레트 0x83·0x85·0x87,
//    바깥으로 갈수록 어둡다), 왼쪽·위에 1px 밝은 줄(0x80).
//  - 종류 1 = 회색 무늬(새 문양): MARK.E5 +0x1a8c0 의 48×48 조각(환경설정 「대화 상자의 타이프」가 LOGO.E5[8+타이프]로
//    이 자리를 덮어쓴다 `0x40b3f0`), 그림자 0x18·0x1a·0x1c, 밝은 줄 0x13.
//  - 대사창(`0x42fd9f`)·화자 없는 가운데 창(`0x42fca9`)·자막(`0x431bb3`)은 종류 0, 선택지(`0x4303f5`)는 종류 1.

import { BATTLE_VIEW_H, BATTLE_VIEW_W } from './battleView.js';

/** 1틱 = 50 ms(`0x480fa5`). */
export const TICK_MS = 50;

/** MARK.E5(무압축) 안 창 조각 위치. */
export const MARK_WINDOW = {
  /** 양피지 32×48(종류 0). */
  parchment: 0x18dc0,
  /** 회색 무늬 48×48(종류 1). */
  marble: 0x1a8c0,
  /** 바깥 꼬리 16×16: 아래를 가리킴(위·아래 뒤집으면 위). */
  tailDown: 0x194c0,
  /** 바깥 꼬리 16×16: 왼쪽을 가리킴(좌우 뒤집으면 오른쪽). */
  tailLeft: 0x193c0,
  /** 흰 글상자 안쪽 꼬리 16×16: 왼쪽(얼굴이 왼쪽일 때) / 오른쪽. */
  innerTailLeft: 0x195c0,
  innerTailRight: 0x196c0,
  /** 흰 글상자 둥근 모서리 16×64: 왼쪽 / 오른쪽. */
  cornerLeft: 0x197c0,
  cornerRight: 0x19bc0,
  /** 말하는 인물 머리 위 「....」 24×24(`0x42fd3f`): 꼬리 왼쪽 / 꼬리 오른쪽. */
  talkIconTailLeft: 0x840,
  talkIconTailRight: 0xa80,
} as const;

/** 창 종류별 그림자·밝은 줄 팔레트 번호(`0x4752f2`). */
export function windowEdgeColors(kind: 0 | 1): { shadow: [number, number, number]; light: number } {
  return kind === 0 ? { shadow: [0x83, 0x85, 0x87], light: 0x80 } : { shadow: [0x18, 0x1a, 0x1c], light: 0x13 };
}

/** 글자 색(팔레트 번호): 이름 파랑 0x3a(`0x42fdf4`), 본문 검정 0x1f, 가운데 창 본문 남색 0xac(`0x430182`), 흰 글상자 0x12. */
export const DIALOG_COLORS = { name: 0x3a, body: 0x1f, centerBody: 0xac, panel: 0x12, highlight: 0x3a, picked: 0x28 } as const;

/**
 * 대사창 좌우 전역(마을 `0x496b68`·마지막 화자 `0x4bc29c`, 말풍선 `0x496b64`·`0x4bc298`). side 초기 1, 마지막 화자 초기 0,
 * 다시 초기화하는 곳은 없다(쓰는 곳은 Dialog_Show `0x42fb01`·`0x42f478` 뿐) — 장면·전투를 넘어 이어진다.
 * 화자가 바뀌면 뒤집고(첫 화자도 뒤집힘), 조조(0)는 항상 1. null = 화자 없는 창(원작에선 마지막 화자 0).
 */
export class SpeakerSide {
  private side: 0 | 1 = 1;
  private last: number | null = null;

  next(speakerId: number | null): 0 | 1 {
    if (speakerId !== this.last) this.side = this.side === 1 ? 0 : 1;
    if (speakerId === 0) this.side = 1;
    this.last = speakerId;
    return this.side;
  }
}

/**
 * 마을 대사창 y. actorY = 인물 그림 왼쪽 위의 배경 좌표(worldLayer). 원작은 화면 좌표(위 띠 40px 포함)가 200 보다 크면
 * 위(56), 아니면 아래(버튼판이 있으면 278, 없으면 328).
 */
export function townDialogWindowY(actorY: number, townPanelVisible: boolean): number {
  if (actorY + 40 > 200) return 56;
  return townPanelVisible ? 278 : 328;
}

/**
 * 화면 위 양피지 띠(`0x431a4d`): 높이 48, 폭 = 32px 칸 수. 글자 바이트 수(CP949: 한글 2, ASCII 1)의 절반 올림이 n 일 때
 * n 짝수면 max(n/2+1, 2)칸·글자 x+16, 홀수면 max(n/2+2, 2)칸·글자 x+24. 글자 y+16. 가운데 x 는 마을 320 · 전투 312(뷰 폭/2),
 * y 는 마을 160 · 전투 144(뷰 높이/2 − 48, 툴바를 포함한 창 좌표 — 양평관 영상 3224 s 실측).
 */
export function stripBannerLayout(text: string, battle: boolean): { x: number; y: number; w: number; h: number; textX: number; textY: number } {
  let bytes = 0;
  for (const ch of text) bytes += ch.charCodeAt(0) < 128 ? 1 : 2;
  const n = Math.ceil(bytes / 2);
  const odd = n % 2 === 1;
  const cells = Math.max(Math.floor(n / 2) + (odd ? 2 : 1), 2);
  return { x: (battle ? BATTLE_VIEW_W / 2 : 320) - cells * 16, y: battle ? BATTLE_VIEW_H / 2 - 48 : 160, w: cells * 32, h: 48, textX: odd ? 24 : 16, textY: 16 };
}

/**
 * 화자 있는 대사창(448×96) 안 배치(`0x42fdb4`~`0x42ff70`). side 1 = 얼굴 왼쪽(창 x 16), 0 = 얼굴 오른쪽(창 x 176).
 * 좌표는 창 왼쪽 위 기준.
 */
export function dialogInnerLayout(side: 0 | 1): {
  face: { x: number; y: number };
  name: { x: number; y: number };
  body: { x: number; y: number };
  panel: { x: number; y: number; w: number; h: number };
  cornerLeft: { x: number; y: number };
  cornerRight: { x: number; y: number };
  innerTail: { x: number; y: number; left: boolean };
} {
  const s = side === 1;
  return {
    face: { x: s ? 8 : 0x178, y: 8 },
    name: { x: s ? 0x60 : 0x10, y: 6 },
    body: { x: s ? 0x70 : 0x20, y: 30 },
    panel: { x: s ? 0x70 : 0x20, y: 0x1a, w: 0x130, h: 0x40 },
    cornerLeft: { x: s ? 0x60 : 0x10, y: 0x1a },
    cornerRight: { x: s ? 0x1a0 : 0x150, y: 0x1a },
    innerTail: { x: s ? 0x50 : 0x160, y: 0x3c, left: s },
  };
}

/** 선택지 창(432×96, `0x43037f`) 안 배치: 흰 글상자 x+0x70 폭 0x120, 모서리 x+0x60 / x+0x190, 안쪽 꼬리 x+0x50(늘 왼쪽). */
export const CHOICE_INNER = {
  face: { x: 8, y: 8 },
  panel: { x: 0x70, y: 0x1a, w: 0x120, h: 0x40 },
  cornerLeft: { x: 0x60, y: 0x1a },
  cornerRight: { x: 0x190, y: 0x1a },
  innerTail: { x: 0x50, y: 0x3c },
  /** 줄 글자 x, 첫 줄 y, 줄 간격, 강조 띠 288×18(`0x4307bd`). */
  lineX: 0x70,
  lineY: 30,
  lineStep: 20,
  barW: 0x120,
  barH: 0x12,
} as const;

/** 선택지 한 줄: 번호와 글 사이에 빈칸이 없다(양평관 영상 438 s 실측 — 「1.전부대로 돌입한다.」). */
export function choiceLineText(index: number, line: string): string {
  return `${index + 1}.${line}`;
}

/**
 * 선택지 창 위치(`0x4303a3`): x = 뷰 폭/2 − 216, y = 뷰 높이/2 − 48. 뷰 = 맵(마을·전투) 화면 영역.
 * 영상(95 s R_00, 575 s S_00, 1711 s R_01)에서도 늘 이 자리다 — 화자 위치를 따라가지 않는다.
 */
export function choiceWindowPos(viewW: number, viewH: number): { x: number; y: number } {
  return { x: Math.floor(viewW / 2) - 0xd8, y: Math.floor(viewH / 2) - 0x30 };
}

/**
 * 화자 없는 가운데 창(352×144) 위치(`0x42fc15`~`0x42fc31`): x = 뷰 폭/2 − 0xa8, y = (뷰 높이 − 0x5a)/2 − 0x10.
 * 창 폭의 절반은 176 이지만 원작이 빼는 값은 168 이라 창이 8px 오른쪽에 놓인다.
 */
export function centerDialogPos(viewW: number, viewH: number): { x: number; y: number } {
  return { x: Math.floor(viewW / 2) - 0xa8, y: Math.floor((viewH - 0x5a) / 2) - 0x10 };
}

/** 바깥 꼬리 종류(`0x42f534` 점프 표 0x42fa45): 0 위를 가리킴(창이 유닛 아래), 1 오른쪽, 2 아래(창이 유닛 위), 3 왼쪽. */
export type BalloonTailKind = 0 | 1 | 2 | 3;

export interface BalloonLayout {
  /** 창 왼쪽 위(뷰 기준 px). 크기는 늘 448×96. */
  x: number;
  y: number;
  /** 바깥 꼬리 16×16(뷰 기준). 화자가 맵 위에 없으면 null. */
  tail: { x: number; y: number; kind: BalloonTailKind } | null;
}

/**
 * 전투 말풍선 배치(`0x42efde`, 전투 중 TALK 은 Dialog_Show `0x42fa65` 가 여기로 보낸다).
 * cell = 화자 유닛 칸을 뷰 왼쪽 위 칸 기준으로 센 값(유닛 칸 − 스크롤/48). viewW/viewH = 맵 뷰 px.
 * 화자가 맵 위에 없으면(cell null) 창만 뷰 가운데 근처(cols/2·48 − 224, rows/2·48 − 48)에 둔다.
 */
export function battleBalloonLayout(cell: { x: number; y: number } | null, viewW: number, viewH: number): BalloonLayout {
  const cols = Math.trunc(viewW / 48);
  const rows = Math.trunc(viewH / 48);
  const halfC = Math.trunc(cols / 2);
  const halfR = Math.trunc(rows / 2);
  if (!cell) return { x: halfC * 48 - 0xe0, y: halfR * 48 - 0x30, tail: null };
  const ux = cell.x;
  const uy = cell.y;
  if (ux < 2 || ux >= cols - 2) {
    // 뷰 왼쪽·오른쪽 끝 두 칸: 창을 유닛 옆에 두고 꼬리가 옆을 가리킨다.
    const left = ux < 2;
    const x = left ? (ux + 1) * 48 + 16 : ux * 48 - 0x1d0;
    const tailX = left ? x - 16 : ux * 48 - 16;
    const y = uy < halfR ? uy * 48 + 8 : (uy + 1) * 48 - 0x68;
    return { x, y, tail: { x: tailX, y: uy * 48 + 16, kind: left ? 3 : 1 } };
  }
  let x: number;
  if (ux * 48 < 0xd0) x = (ux - 1) * 48 + 8;
  else if ((ux + 1) * 48 + 0xd0 >= viewW) x = (cols - 1) * 48 - 0x1c8;
  else x = ux * 48 - 0xc0;
  const tailX = ux * 48 + 16;
  if (uy < halfR) {
    // 위쪽 절반: 창은 유닛 아래, 꼬리는 위를 가리킨다.
    const y = (uy + 1) * 48 + 16;
    return { x, y, tail: { x: tailX, y: y - 16, kind: 0 } };
  }
  const y = uy * 48 - 0x70;
  return { x, y, tail: { x: tailX, y: y + 0x60, kind: 2 } };
}

/**
 * 마을 대사 때 말하는 인물 위 「....」 아이콘(`0x42fcb8`~`0x42fd76`). actor = 인물 그림(48×64) 왼쪽 위.
 * 방향(`0x42b139`) 3 이면 x − 16, 아니면 x + 40, y − 16. 그림은 방향 1 이면 꼬리 왼쪽(0x840), 아니면 꼬리 오른쪽(0xa80).
 */
export function talkIconPlacement(actorX: number, actorY: number, dir: number): { x: number; y: number; mark: number } {
  return {
    x: dir === 3 ? actorX - 16 : actorX + 40,
    y: actorY - 16,
    mark: dir === 1 ? MARK_WINDOW.talkIconTailLeft : MARK_WINDOW.talkIconTailRight,
  };
}

/**
 * 클릭 대기 커서(`0x42ecf3`): 커서 표 10/11(`0x4a2790`/`0x4a2794` = 그룹 커서 125/126 = RT_CURSOR 3/4, 흰 마우스 그림)을
 * 6틱(300ms)마다 번갈아 건다(`0x42ede4` xor 1, `0x42edf6` `0x42ea8b(3)` = 2×3틱). 대기가 끝나면 표 12(IDC_ARROW).
 */
export const WAIT_CURSOR = { groups: [125, 126] as const, swapMs: 6 * TICK_MS };
