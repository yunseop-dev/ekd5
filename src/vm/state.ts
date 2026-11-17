// VM 실행 상태. ekd5-analysis.md 3.8(간웅도)·4.7(VAR_OP 대상)·scene-notes.md 참고.
import type { Person } from '../data/master.js';

export const NUM_FLAGS = 256;

/** VAR_OP(0x3a)/COND_VAR(0x37) 대상 번호. */
export const VAR_GOLD = 0;
export const VAR_STATE6 = 1; // 상태+6, 의미 [미확인]
export const VAR_KANYUUDO = 2; // 간웅도(간웅도, 0~100)

export interface UnimplementedLogEntry {
  op: number;
  at: number;
  count: number;
}

export interface PersonEquip {
  weaponId: number;
  weaponLevel: number;
  armorId: number;
  armorLevel: number;
  accessoryId: number;
}

/** 조조전 R 장면 VM의 전역 상태. 256 이벤트 플래그, 간웅도, 금, 시나리오 번호 등. */
export class GameState {
  readonly flags: boolean[] = new Array(NUM_FLAGS).fill(false);
  /** CHOICE(0x12)가 저장하는 결과(1부터 시작). 0 = 아직 선택 안 함. */
  choiceResult = 0;
  /** 간웅도(0~100). 시작값은 R_00의 VAR_OP(2, 설정, 50)이 정한다. */
  kanyuudo = 0;
  /** 금(0~999999). */
  gold = 0;
  /** 상태+6(VAR 대상 1). 의미 [미확인]. */
  state6 = 0;
  /** 다음에 로드할 시나리오 번호. SET_NEXT_SCENARIO(0x11)가 바꾼다. */
  scenarioN = 0;
  /** SET_NEXT_SCENARIO(0x11)가 이 파일 실행 중 호출됐는지(파일 시작 전 false로 리셋). gameLoop은
   * 파일이 끝나면 이 값과 무관하게 항상 scenarioN+1을 다음 번호로 쓴다(ekd5-scene-notes.md 10.0 "반환 4"
   * 처리처 [확인]) — 이 플래그는 추적/디버깅용으로만 남아 있다. */
  nextScenarioSet = false;
  /** 디버그 점프(main.ts jumpTo)·미리보기 전용: 다음에 "그대로"(scenarioN+1 증가 없이) 로드할 시나리오
   * 번호. 지금 실행 중인 파일이 자기 스스로 SET_NEXT_SCENARIO를 부르면(nextScenarioSet=true) 그 값이
   * 우선하고 이 값은 버려진다. null = 대기 중인 점프 없음. */
  forceScenarioN: number | null = null;
  /** GAME_OVER(0x0e)가 세우는 표시(10.4 [확인]): 그 트리거 본문이 끝까지 실행된 뒤 runFile이 섹션 루프
   * 에서 이 값을 보고 BattleDefeatSignal을 던진다(전후처리/다음 섹션은 실행되지 않는다). */
  battleOverPending = false;
  /** SET_GAME_MODE(0x08). 0 = 일반 상호작용, 1 = 출진 대화상자 직전 등. */
  gameMode = 0;
  /** FACE_VARIANT_FLAGS(0x20). 상태+0x11, 단일 전역 바이트. gfx.ts faceIndexFor가 읽는다. */
  faceFlags = 0;
  /** 나이 단계(상태+6). CHAPTER_SCREEN(0x67)이 max(장 번호 − 1, 0)으로 쓴다. 조조 얼굴 선택에 쓰인다. */
  ageStage = 0;
  /** JOIN_PARTY(0x3b)로 참가한 장수 ID 집합. */
  readonly partyMembers = new Set<number>();
  /** 게임 오버/엔딩 등을 알리는 플래그(0x0f GAME_END). */
  gameEnded = false;
  /** GAME_END(0x0f)의 엔딩 번호. */
  endingNumber: number | null = null;

  /**
   * 전투 결과(M1 스텁의 승리/패배 선택). S 파일을 실행하기 전에 gameLoop이 채워 넣는다.
   * COND_VICTORY(0x42)/COND_DEFEAT(0x43, cond.ts)가 이 값을 읽는다. null = 전투 밖(R 파일 실행 중).
   */
  battleOutcome: 'win' | 'lose' | null = null;

  /** 말 걸기 상태 플래그([0x4baee8].w & 0x20, `0x41a737 Eex_RunTalkTo`). COND_TALK_TO(0x2d) 평가 중에만 true. */
  talkFlag = false;
  /** EEX 변수 1번(`ctx.var[1]`) — 말 건 대상 인물 ID. talkFlag가 true인 동안만 의미 있음. */
  talkTargetId = -1;
  /** 전역 `[0x4b8c38] g_SortieRequested` — 출진 버튼 확정 시 true, COND_SORTIE_CMD(0x07) 평가 시 소비(지워짐). */
  sortieRequested = false;
  /** 명령 버튼판(0x06 SORTIE_DLG/TOWN_PANEL) 표시 여부. */
  townPanelVisible = false;
  /** SORTIE_DLG(0x06) tag4 — 최대 출진 수(0이면 1). */
  sortieMaxCount = 1;
  /** SORTIE_DLG(0x06) tag56×5 — 강제 출전 장수 ID(0/0xFFFF=빈칸). */
  sortieForced: number[] = [];
  /** SORTIE_DLG(0x06) tag57×5 — 출전 불가 장수 ID(0/0xFFFF=빈칸). */
  sortieExcluded: number[] = [];

  /** PERSON_EQUIP(0x3e) 런타임 장비. 마스터 레코드(weaponId/armorId)는 건드리지 않는다. */
  readonly personEquip = new Map<number, PersonEquip>();

  /** DATA.E5에서 로드한 장수 테이블(이름 조회·디버거 표시용). */
  persons: Person[] = [];
  private personsByName = new Map<string, number>();

  readonly unimplemented = new Map<number, UnimplementedLogEntry>();

  loadPersons(persons: Person[]): void {
    this.persons = persons;
    this.personsByName.clear();
    persons.forEach((p, id) => {
      if (p.name && !this.personsByName.has(p.name)) this.personsByName.set(p.name, id);
    });
  }

  findPersonByName(name: string): number | undefined {
    return this.personsByName.get(name);
  }

  personName(id: number): string {
    return this.persons[id]?.name ?? `#${id}`;
  }

  getVar(target: number): number {
    if (target === VAR_GOLD) return this.gold;
    if (target === VAR_KANYUUDO) return this.kanyuudo;
    return this.state6;
  }

  setVar(target: number, value: number): void {
    if (target === VAR_GOLD) this.gold = Math.max(0, Math.min(999999, value));
    else if (target === VAR_KANYUUDO) this.kanyuudo = Math.max(0, Math.min(100, value));
    else this.state6 = value;
  }

  /** VAR_OP(0x3a): op 0=설정 1=증가 2=감소. */
  applyVarOp(target: number, op: number, value: number): void {
    const cur = this.getVar(target);
    const next = op === 0 ? value : op === 1 ? cur + value : op === 2 ? cur - value : cur;
    this.setVar(target, next);
  }

  /** FACE_VARIANT_FLAGS(0x20, `0x4193de`): v = faceFlags & 0xF0(상위 비트 유지, 하위 4비트 비움);
   * arg==0xFF면 v & 0xEF, 아니면 v | arg(하위 4비트뿐 아니라 arg의 상위 비트도 더해짐 — 지속 비트는 이렇게 켜진다). */
  applyFaceVariantFlags(arg: number): void {
    const v = this.faceFlags & 0xf0;
    this.faceFlags = arg === 0xff ? v & 0xef : v | arg;
  }

  /** CHAPTER_SCREEN(0x67, `0x415f3c`): 나이 단계 = max(장 번호 − 1, 0)(`0x482020`). */
  applyChapterScreen(chapter: number): void {
    this.ageStage = Math.max(chapter - 1, 0);
  }

  /** SORTIE_DLG(0x06): 표시 여부 + 출진 인자 저장(ekd5-scene-notes.md 9.0/9.6). */
  applyTownPanel(visible: boolean, maxCount: number, forced: number[], excluded: number[]): void {
    this.townPanelVisible = visible;
    this.sortieMaxCount = maxCount === 0 ? 1 : maxCount;
    this.sortieForced = forced;
    this.sortieExcluded = excluded;
  }

  /**
   * PERSON_EQUIP(0x3e, `0x41871f`): 무기(id,레벨)/방어구(id,레벨)/보조구(id)를 장수 런타임 상태에 적용.
   * 0(0xFFFF→0) = 그대로 둠, 1 = 해제, 그 밖 = 장착.
   * [미확인/단순화] 원작은 세 칸 모두 "무기 인자"로 해제 여부를 판단하는 버그가 있다고 추정되나(노트 9.0),
   * 재현 비용 대비 효과가 낮고 테스트 대상도 아니라 이 버그는 재현하지 않았다 — 각 슬롯을 독립적으로 처리한다.
   */
  applyPersonEquip(personId: number, weaponId: number, weaponLevel: number, armorId: number, armorLevel: number, accessoryId: number): void {
    const norm = (v: number) => (v === 0xffff ? 0 : v);
    const cur = this.personEquip.get(personId) ?? { weaponId: 0, weaponLevel: 0, armorId: 0, armorLevel: 0, accessoryId: 0 };
    const next: PersonEquip = { ...cur };
    const wv = norm(weaponId);
    if (wv === 1) {
      next.weaponId = 0;
      next.weaponLevel = 0;
    } else if (wv !== 0) {
      next.weaponId = wv;
      next.weaponLevel = norm(weaponLevel);
    }
    const av = norm(armorId);
    if (av === 1) {
      next.armorId = 0;
      next.armorLevel = 0;
    } else if (av !== 0) {
      next.armorId = av;
      next.armorLevel = norm(armorLevel);
    }
    const acv = norm(accessoryId);
    if (acv === 1) next.accessoryId = 0;
    else if (acv !== 0) next.accessoryId = acv;
    this.personEquip.set(personId, next);
  }

  /**
   * FLAG_CLEAR_ALL(0x0a)/PREBATTLE_44(0x44): 원본은 플래그 저장소가 **배열 하나**다 — EEX 컨텍스트
   * `0x49d708`+0x38부터 dword×2048(ekd5-scene-notes.md 10.0/10.5 [확인], get/set `0x41aa0c`/`0x41aa2b`,
   * 범위 검사 없음). 두 핸들러 모두 그중 **0~255만** 0으로 지운다(`0x417ee7` `cmp i, 0x100`로 확인).
   * 256 이상(606/706/707/727/635/735/645/835 …)은 그대로 남는다 — S_06/S_07이 전투 승리 시
   * 706/707을 세팅하고 R_07/R_08이 그 값을 트리거 조건으로 읽는 흐름(Track A 2번)이 FLAG_CLEAR_ALL
   * 뒤에도 살아남아야 하는 이유이기도 하다. `flags` 배열은 2048개를 다 쓰지 않고 실제로 쓰이는 번호
   * (최대 835)까지만 늘어나 있을 뿐, 256개로 범위를 한정하는 것 자체는 재구현의 편의가 아니라 원작과
   * 같은 동작이다.
   */
  clearEventFlags(): void {
    for (let i = 0; i < NUM_FLAGS; i++) this.flags[i] = false;
  }

  logUnimplemented(op: number, at: number): void {
    const key = op;
    const prev = this.unimplemented.get(key);
    if (prev) prev.count += 1;
    else this.unimplemented.set(key, { op, at, count: 1 });
  }
}
