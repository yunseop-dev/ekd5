// 전체 캠페인 헤드리스 테스트(tests/battle/campaign.test.ts)가 쓰는 "선택지 각본". 파일 하나 안에 CHOICE가
// 여러 번 나올 수 있어(R_01/R_25/R_31: 2번, S_28 전제처리: 3지선다) 파일 이름 + "그 파일 안에서 몇 번째
// CHOICE 호출인지"로 키를 만든다 — showChoice는 R/S 파일 본문과 전투 중(S 파일 전중처리) 둘 다에서
// 똑같이 불리므로(cond.ts showChoiceAndStore), 이 한 메커니즘으로 스토리 선택지와 전투 중 선택지를
// 모두 각본대로 고를 수 있다. 표에 없는 파일·회차는 전부 기본값(0번째 줄, 과제 3-a "역사 루트 기본 선택"과
// 같다)으로 떨어진다.
import type { GameLoopHooks } from '../../src/app/gameLoop.js';

/** 파일 이름 → 그 파일 안에서 순서대로 나오는 CHOICE 의 0-based 선택 인덱스 목록. */
export type RouteChoiceTable = Record<string, number[]>;

export class RouteChoiceDriver {
  private currentFile = '';
  private counts = new Map<string, number>();
  private readonly table: RouteChoiceTable;
  constructor(table: RouteChoiceTable) {
    this.table = table;
  }

  /** GameLoopHooks.onScenario 로 넘긴다 — 파일이 바뀔 때마다 그 파일의 호출 횟수를 0으로 되돌린다. */
  onScenario: NonNullable<GameLoopHooks['onScenario']> = (_n, fileName) => {
    this.currentFile = fileName;
    this.counts.set(fileName, 0);
  };

  /** FakeRendererOptions.chooseByText 로 넘긴다. */
  chooseByText = (_lines: string[], _speakerId: number): number | undefined => {
    const idx = this.counts.get(this.currentFile) ?? 0;
    this.counts.set(this.currentFile, idx + 1);
    const answers = this.table[this.currentFile];
    if (!answers || idx >= answers.length) return undefined; // 기본값(0번째 줄)로 위임
    return answers[idx];
  };
}

/**
 * 간웅도(§4.8.2) 변화 44건 중 "가장 크게 깎는" 선택지 각본 — 모두 반영하면 시작값 50에서 0(클램프)까지
 * 떨어진다(=16 미만, R_32 "가상 루트" 분기 확정). 각 항목은 ekd5-analysis.md §4.8.2 표 그대로이고,
 * 실제 CHOICE 본문 텍스트는 python3 eex_decode.py 로 대조했다(이 파일 작업 기록, 캠페인 보고서 참고).
 * R_03 의 선택(idx1="그만둔다")은 간웅도만이 아니라 §4.8.1 #1(S_03 생략)도 같이 겪는다 — 부작용이지
 * 버그는 아니다(둘 다 같은 CHOICE).
 */
export const VIRTUAL_ROUTE_CHOICES: RouteChoiceTable = {
  'R_00.EEX': [1], // "좀 마음에 걸리는군." -10
  'R_01.EEX': [1, 1], // "나에게는 무리다." -5 / "아무렇지도 않다." -5
  'R_03.EEX': [1], // "그만둔다." -5 (S_03 생략 부작용)
  'R_04.EEX': [1], // "아니, 잠깐 기다리게." -2
  'R_10.EEX': [1], // "아니, 그럴 필요는 없다." -5
  'R_12.EEX': [1], // "충의를 모르는 놈이다. 벤다!" -2
  'R_13.EEX': [0], // "요구를 받아들인다." -5
  'R_15.EEX': [1], // "아니, 그럴 필요는 없다." -2
  'R_16.EEX': [1], // "………." -2
  'R_18.EEX': [1], // "그만둔다." -10
  'R_21.EEX': [1], // "그만둔다." -10
  'R_22.EEX': [0], // "참전하게 한다." -2
  'R_23.EEX': [1], // "용서한다." -5
  'R_25.EEX': [1, 0], // "쌓지 않겠다." -5 / "좋소. 허락하겠소." -2
  'R_26.EEX': [1], // "용서할 수 없다. 사형을 명하겠다." -5
  'R_27.EEX': [0], // "사자를 신용하겠소." -2
  'R_31.EEX': [0, 1], // "좀 뜻밖이군." -2 / "마등을 투옥한다." -5
};

/**
 * "곽가 생존 + 적벽 전멸" 각본(과제 3-b). S_24 CHOICE(0x11690-대) idx1="원정을 중단한다"로 목표를
 * "곽가 피신"으로 바꾸고(§4.8.1 #4), S_27 전중 "퇴각한다/공격을 계속한다" 선택이 뜨면(아군+우군<10 AND
 * 적≥10 조건, §4.8.4) idx1="공격을 계속한다"를 골라 전멸승(flag727=1)으로 끝낸다(§4.8.1 #8/#9) — 그래야
 * R_30 이후 탈출전(S_29)을 건너뛰고 "곽가 생존 + 적벽 전멸" 조합(§4.8.1 #12 on{724,727})이 선다.
 * 나머지는 전부 기본값(역사 루트 기본 선택과 동일, 간웅도는 건드리지 않는다).
 */
export const GUOJIA_SURVIVES_CLIFF_WIPE_CHOICES: RouteChoiceTable = {
  'S_24.EEX': [1], // "원정을 중단한다." → 곽가 피신 목표 + 복병 12부대
  'S_27.EEX': [1], // "공격을 계속한다." (뜰 때만 — 안 뜨면 이 답은 그냥 소비되지 않는다)
};
