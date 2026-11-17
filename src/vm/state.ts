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
  /** RETURN_TO_GAME(0x0d) 등으로 SET_NEXT_SCENARIO 가 호출됐는지. 호출 전으로 리셋해서 추적한다. */
  nextScenarioSet = false;
  /** SET_GAME_MODE(0x08). 0 = 일반 상호작용, 1 = 출진 대화상자 직전 등. */
  gameMode = 0;
  /** FACE_VARIANT_FLAGS(0x20). 상태+0x11, 단일 전역 바이트. gfx.ts faceIndexFor가 읽는다. */
  faceFlags = 0;
  /** 나이 단계(상태+6). CHAPTER_SCREEN(0x67)이 max(장 번호 − 1, 0)으로 쓴다. 조조 얼굴 선택에 쓰인다. */
  ageStage = 0;
  /** JOIN_PARTY(0x3b)로 참가한 장수 ID 집합. */
  readonly partyMembers = new Set<number>();
  /** 게임 오버/엔딩 등을 알리는 플래그(0x0f GAME_END?). */
  gameEnded = false;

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

  logUnimplemented(op: number, at: number): void {
    const key = op;
    const prev = this.unimplemented.get(key);
    if (prev) prev.count += 1;
    else this.unimplemented.set(key, { op, at, count: 1 });
  }
}
