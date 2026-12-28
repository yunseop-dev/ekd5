// 엔딩 스태프롤(GAME_END 0x0f `0x417cc6` → `0x42ded0` → `0x433840`)의 순수 계획: 글자 자리·순서·시간. 그리기는 endingView.ts.
// 원작 순서 [확인: 디스어셈블 + 영상 PCkON4qZ3Mo 425~628 s, tCAupdqKExs 끝]. 엔딩 번호 n 은 공용 기록(n ≤ 2)에만 쓰이고 연출은 셋이 같다.
//   효과음·BGM 정지(`0x476878`·`0x47683f`) → 화면 지움(`0x420c3f`) → 동영상 2번 END.AVI(`0x421dd1`, 원본 폴더에 없음)
//   → BGM 내부 16(`0x476824(0x10)`) → 검은 화면에 LOGO.E5[4](팔레트 LOGO_P[0]) + 제목 → 페이드 인 → 20틱 → 「- STAFF -」 → 120틱(6 s)
//   → 26쪽 반복: 10틱 → 직책·이름(IMSG.E5 800~) → 왼쪽에 장수 한 명의 전적(0x434125)
//   → 10틱 → 페이드 아웃 → 검은 화면에 총괄 프로듀서(`0x433eee`) → 10틱 → 페이드 인 → 140틱 → 페이드 아웃 → 10틱
//   → LOGO.E5[6](팔레트 LOGO_P[1]) 페이드 인 → 100틱 → 200 × 2틱(클릭하면 바로 끝, `0x42ec06(200)`) → BGM 정지
//   → `0x42dcf0(0)`: 페이드 아웃(`0x42dd1f`) → 프로그램 종료(`0x42ddb2` exit(0)). 타이틀로 돌아가지 않는다.
// 도중의 대기는 모두 `0x4036a0` + `0x42eaa0`(틱만 봄)라 클릭·키로 넘길 수 없다 — 넘길 수 있는 것은 마지막 대기 하나다.

import { TICK_MS } from './dialogLayout.js';

export const ENDING_BGM = 14; // 내부 16 = 스크립트 값 + 2
export const STAFF_PICTURE = { entry: 4, palette: 0 } as const;
export const CLOSING_PICTURE = { entry: 6, palette: 1 } as const;

/** 대기(ms). 이름은 쓰이는 자리. */
export const ENDING_WAIT = {
  title: 0x14 * TICK_MS,
  staff: 0x78 * TICK_MS,
  beforePage: 0x0a * TICK_MS,
  afterName: 0x14 * TICK_MS,
  record: 0x50 * TICK_MS,
  beforeProducer: 0x0a * TICK_MS,
  producerDark: 0x0a * TICK_MS,
  producer: 0x8c * TICK_MS,
  closing: 0x64 * TICK_MS,
  /** `0x42ec06(0xc8)`: 200번 × `0x42ea8b(1)`(2틱). 클릭하면 바로 끝난다. */
  closingClick: 0xc8 * 2 * TICK_MS,
} as const;

/** 굴림체 Bold 큰 글자(`0x420f64`, 폭 h/2) 한 줄. shadows = [밀림, 팔레트 번호] 먼저 찍는 순서, 본 글자는 0x12. */
export interface BigText {
  text: string;
  x: number;
  y: number;
  h: number;
  shadows: readonly (readonly [number, number])[];
}
export const BIG_TEXT_COLOR = 0x12;

/** `0x434683`: 제목(cp949 문자열 `0x496c30`)과 부제(`0x496c40`). */
export const STAFF_TITLE: BigText = { text: '三國志曹操傳', x: 0x80, y: 0x64, h: 0x40, shadows: [[1, 0x15]] };
export const STAFF_SUBTITLE: BigText = { text: '- STAFF -', x: 0xb0, y: 0xdc, h: 0x40, shadows: [[3, 0xac], [2, 0x3a], [1, 0x35]] };

const CREDIT_SHADOWS = [[1, 0x18], [0, 0x15]] as const;

/** `0x433eee`: 마지막 총괄 프로듀서 두 줄(EXE 문자열 `0x496b84`·`0x496b98`). */
export const PRODUCER_TEXTS: readonly BigText[] = [
  { text: 'GENERAL PRODUCER', x: 0x40, y: 0xa0, h: 0x20, shadows: CREDIT_SHADOWS },
  { text: 'EIJI FUKUZAWA', x: 0x80, y: 0xd0, h: 0x40, shadows: CREDIT_SHADOWS },
];

/** 스태프 명단이 시작하는 IMSG.E5 번호와 쪽 수. */
export const STAFF_IMSG = 800;
export const STAFF_PAGES = 26;

/** IMSG[800…]을 `;` 마다 한 쪽으로 자른다. `//` 줄은 주석이다(`0x433ad9`). */
export function staffPages(imsg: readonly string[]): string[][] {
  const pages: string[][] = [];
  let page: string[] = [];
  for (let i = STAFF_IMSG; i < imsg.length && pages.length < STAFF_PAGES; i++) {
    const s = imsg[i]!;
    if (s.startsWith(';')) {
      pages.push(page);
      page = [];
    } else if (!s.startsWith('//')) page.push(s);
  }
  return pages;
}

/**
 * 한 쪽의 글자 자리(`0x433a56`). `%` 로 시작하는 줄 = 직책(32px, x 208), 나머지 = 이름(64px, x 240).
 * 세로는 그림(640×400, y 40) 가운데에 맞춘다: 전체 높이 = 이름 64 + 직책 32 + 이름 앞 간격 16 + 둘째 직책 앞 간격 32
 * (둘째 직책이 `% ` 로 시작하면 — 앞 직책의 이어지는 줄 — 간격이 없다).
 */
export function layoutStaffPage(lines: readonly string[]): BigText[] {
  const isRole = (s: string): boolean => s.startsWith('%');
  const gapBefore = (s: string, i: number): number => {
    if (isRole(s)) return lines.slice(0, i).some(isRole) && s[1] !== ' ' ? 32 : 0;
    return i > 0 ? 16 : 0;
  };
  const total = lines.reduce((n, s, i) => n + gapBefore(s, i) + (isRole(s) ? 32 : 64), 0);
  let y = 200 - (total >> 1) + 40;
  return lines.map((s, i) => {
    y += gapBefore(s, i);
    const role = isRole(s);
    const h = role ? 32 : 64;
    const t: BigText = { text: role ? s.slice(1) : s, x: role ? 0xd0 : 0xf0, y, h, shadows: CREDIT_SHADOWS };
    y += h;
    return t;
  });
}

/** 쪽마다 나오는 장수(`0x434844`): 1~25 를 출진수(+0x27) 많은 순(같으면 번호 순), 26번째는 조조(0). */
export function endingPersonOrder(sorties: (personId: number) => number): number[] {
  const ids = Array.from({ length: 25 }, (_, i) => i + 1);
  return [...ids.sort((a, b) => sorties(b) - sorties(a) || a - b), 0];
}

/** 끝까지 동료가 되지 않은 3번 장수는 정체를 숨긴다(`0x4341bb`): 얼굴은 색 0x1f 로 채우고 이름·병과는 `????`. */
const SECRET_PERSON = 3;
export const SECRET_FACE_COLOR = 0x1f;
export type FaceLook = 'normal' | 'grey' | 'secret';

export interface SmallText {
  text: string;
  x: number;
  y: number;
  /** 글자 테두리(색 0x3a) — 「- … -」 머리글만. */
  outline: boolean;
}
export const SMALL_OUTLINE_COLOR = 0x3a;

export interface EndingPerson {
  id: number;
  name: string;
  joined: boolean;
  sorties: number;
  retreats: number;
  level: number;
  className: string;
}

/** 왼쪽 전적 칸(`0x434125`). name 은 얼굴이 멈춘 뒤 먼저, records 는 20틱 뒤 한꺼번에 찍는다. */
export function endingPersonCard(p: EndingPerson): { look: FaceLook; name: SmallText; records: SmallText[] } {
  const secret = !p.joined && p.id === SECRET_PERSON;
  const u2 = (n: number): string => String(n).padStart(2, ' ');
  const name = secret ? '????' : p.name;
  // 이름은 반각 8칸 안에서 가운데(`0x434305` (8 − 길이) / 2 + 2칸). 한글은 두 칸.
  const cells = [...name].reduce((n, ch) => n + (ch.charCodeAt(0) < 0x80 ? 1 : 2), 0);
  const line = (text: string, y: number, outline = false): SmallText => ({ text, x: 16, y, outline });
  return {
    look: p.joined ? 'normal' : secret ? 'secret' : 'grey',
    name: { text: name, x: (2 + (Math.max(0, 8 - cells) >> 1)) * 8, y: 0xb0, outline: false },
    records: [
      line('- 최종 전적 -', 216, true),
      line(secret ? '출진수 --  퇴각수 --' : `출진수 ${u2(p.sorties)}  퇴각수 ${u2(p.retreats)}`, 248),
      line('- 최종 Lv -', 288, true),
      line(secret ? 'Lv --' : `Lv ${u2(p.level)}`, 320),
      line('- 최종 부대 속성 -', 360, true),
      line(secret ? '????' : p.className, 392),
    ],
  };
}

/** 얼굴(64×80)이 왼쪽 밖에서 들어오는 자리: x −72 → 16, 1틱에 8px(`0x4341eb`~`0x43425c`). */
export const FACE_Y = 0x50;
export const FACE_SLIDE_X: readonly number[] = Array.from({ length: 12 }, (_, i) => -72 + 8 * i);
/** 얼굴이 배경으로 녹아드는 단계 수(1틱씩, `0x43230a` 혼합 i/16). */
export const FACE_DISSOLVE_STEPS = 16;
