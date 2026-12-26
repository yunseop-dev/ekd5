// PERSON_MOVE(0x32) 대상 고르기. EKD5.EXE 핸들러 `0x4156d3` [확인]:
//   인자 = (선택 tag64, 장수 tag2, 슬롯 tag4(i32), x tag4, y tag4, 방향 tag43). 선택 0xFFFF → 0(`0x4157b2`).
//   - 전투 중(`0x40bd02`):
//       선택 1 이고 슬롯 < 15(`0x4157e4`~`0x4157ed`): 전투 유닛 `0x4bd3c8`[슬롯] 상태(+0xc)가 2(맵 위)일 때만
//         배치 레코드 `0x49d708`+0x2044+슬롯·64 의 +0(장수 ID)을 대상으로 쓴다(`0x41580a`~`0x415826`).
//         맵 위가 아니면(대기·퇴각·사망·빈 슬롯) 대상 없음.
//       선택 0: 장수 인자를 그대로 쓴다(`0x41582b`~`0x415840`).
//       그 밖(선택 1 인데 슬롯 ≥ 15, 선택 2 이상): 대상 없음.
//       대상이 있으면 `0x45b467`(장수, x, y, 방향) — 장수 ID 로 상태 ≠ 0 인 첫 유닛을 찾아(`0x458059`) 옮긴다.
//       대상이 없으면 아무것도 하지 않고 0 을 돌려준다(`0x415873`).
//   - 전투 밖: 선택·슬롯을 보지 않고 장수 인자로 `0x42b829`(장수|0x1000, x, y, 방향)(`0x415877`~`0x415892`).
// S 파일의 선택 1 = "출진 슬롯 i 의 유닛"(S_07 선택지 2 「성 밖에 부대 반을 남긴다」: 조조 + 슬롯 1·4·6·8 이 성 안으로).
// 같은 "선택 1 = 맵 위 출진 슬롯" 규칙을 0x4d(vm/battleFx.ts)·0x4c(vm/unitPresence.ts)·0x55(vm/battleMiscOps.ts)도 쓴다.
import type { BattleSession } from '../battle/session.js';
import { NO_PERSON, SORTIE_SLOT_END, UnitStatus } from '../battle/types.js';

export const PERSON_SEL_PERSON = 0;
export const PERSON_SEL_SORTIE_SLOT = 1;

/** 전투 중 PERSON_MOVE 대상 장수 ID. 대상이 없으면 null(원작은 그 명령을 건너뛴다). */
export function resolvePersonMoveTarget(s: BattleSession, selector: number, person: number, slot: number): number | null {
  const sel = selector === 0xffff ? PERSON_SEL_PERSON : selector;
  let target = NO_PERSON;
  if (sel === PERSON_SEL_SORTIE_SLOT && slot >= 0 && slot < SORTIE_SLOT_END) {
    const u = s.units[slot];
    if (u && u.status === UnitStatus.OnMap) target = u.personId;
  } else if (sel === PERSON_SEL_PERSON) {
    target = person;
  }
  return target === NO_PERSON ? null : target;
}
