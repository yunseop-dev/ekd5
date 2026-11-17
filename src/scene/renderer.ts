// VM이 기대하는 장면 렌더러 인터페이스. 실제 구현은 PixiRenderer(src/scene/pixiRenderer.ts),
// 테스트용 구현은 tests/vm/fakeRenderer.ts.

export interface SceneRenderer {
  /** SCENE_SETUP(0x27): mode 0=CG 1=중국전도 2=마을 3=전투(로그만). vals = [tag12, tag26, tag28, tag21] 원본값(0xFFFF 포함). */
  sceneSetup(mode: number, vals: [number, number, number, number]): Promise<void> | void;

  /** 화자 있는 대사창(TALK 0x14 블록 하나). speakerId가 undefined면 이름을 못 찾은 경우. */
  showDialog(speakerId: number | undefined, speakerName: string, body: string): Promise<void>;
  /** 화자 없는 가운데 대사창(NARRATION_FULL 0x16). */
  showCenterDialog(body: string): Promise<void>;
  /** 하단 띠 내레이션(NARRATION 0x2c). */
  narrationBand(text: string, continuation: boolean, linebreak: boolean, wait: boolean): Promise<void>;
  /** 하단 띠를 지운다. 원본은 띠를 화면에 직접 그리고 SCENE_SETUP(장면 다시 그리기) 때 사라진다(ekd5-scene-notes.md 3.3.1). */
  clearNarration(): void;
  /** 장소 자막(0x17). */
  placeCaption(text: string): Promise<void>;
  /** 장 제목(0x18, CHAPTER_TITLE) — 장면별 소제목("조조 거병" 등). */
  chapterTitle(text: string): Promise<void>;
  /** 장 전환 화면(0x67, CHAPTER_SCREEN) — "제N장" + 부제. chapterTitle과는 별개 연출. 클릭 또는 약 3초 뒤 닫힌다. */
  chapterScreen(chapter: number, subtitle: string): Promise<void>;
  /** 시간 경과 자막(0x69). */
  timeCaption(text: string): Promise<void>;
  /** CHOICE(0x12): 줄 목록, 화자 ID. 선택된 0-based 인덱스를 돌려준다. */
  showChoice(lines: string[], speakerId: number): Promise<number>;
  /** 간단한 안내 메시지(참가/아이템 획득/레벨업). */
  showMessage(text: string): Promise<void>;

  wait(ms: number): Promise<void>;
  fadeIn(): Promise<void>;
  fadeOut(): Promise<void>;

  placePerson(personId: number, x: number, y: number, dir: number, pose: number): void;
  /** PERSON_MOVE: 블로킹 아님(양보) — 호출만 하고 기다리지 않는다. */
  movePerson(personId: number, x: number, y: number, dir: number): void;
  personDir(personId: number, dir: number, pose?: number): void;
  personPose(personId: number, pose: number): void;
  setPersonGfx(personId: number, gfxByte: number): void;
  clearActors(): void;

  playBgm(track: number): void;
  playSe(id: number, mode: number): void;

  /** 미구현 opcode 로그(디버거 패널용). name은 NAME 테이블 값. */
  logUnimplemented(op: number, name: string, at: number): void;

  /** S 파일(전투) 진입: 승리/패배 오버레이. */
  showBattleResultOverlay(): Promise<'win' | 'lose'>;
  showGameOver(): void;
}
