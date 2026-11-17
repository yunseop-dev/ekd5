// 테스트용 SceneRenderer: 모든 연출을 즉시 완료하고 호출을 기록한다.
import type { SceneRenderer } from '../../src/scene/renderer.js';

export interface FakeRendererOptions {
  /** showChoice가 호출될 때마다 순서대로 돌려줄 0-based 선택 인덱스. */
  choiceAnswers?: number[];
}

export class FakeRenderer implements SceneRenderer {
  readonly calls: { method: string; args: unknown[] }[] = [];
  readonly dialogTexts: string[] = [];
  readonly unimplementedOps: { op: number; name: string; at: number }[] = [];
  private choiceAnswers: number[];
  private choiceIdx = 0;

  constructor(opts: FakeRendererOptions = {}) {
    this.choiceAnswers = opts.choiceAnswers ?? [];
  }

  private log(method: string, args: unknown[]): void {
    this.calls.push({ method, args });
  }

  sceneSetup(mode: number, vals: [number, number, number, number]): void {
    this.log('sceneSetup', [mode, vals]);
  }
  async showDialog(speakerId: number | undefined, speakerName: string, body: string): Promise<void> {
    this.log('showDialog', [speakerId, speakerName, body]);
    this.dialogTexts.push(body);
  }
  async showCenterDialog(body: string): Promise<void> {
    this.log('showCenterDialog', [body]);
    this.dialogTexts.push(body);
  }
  async narrationBand(text: string, continuation: boolean, linebreak: boolean, wait: boolean): Promise<void> {
    this.log('narrationBand', [text, continuation, linebreak, wait]);
    this.dialogTexts.push(text);
  }
  clearNarration(): void {
    this.log('clearNarration', []);
  }
  async placeCaption(text: string): Promise<void> {
    this.log('placeCaption', [text]);
  }
  async chapterTitle(text: string): Promise<void> {
    this.log('chapterTitle', [text]);
  }
  async chapterScreen(chapter: number, subtitle: string): Promise<void> {
    this.log('chapterScreen', [chapter, subtitle]);
  }
  async timeCaption(text: string): Promise<void> {
    this.log('timeCaption', [text]);
  }
  async showChoice(lines: string[], speakerId: number): Promise<number> {
    this.log('showChoice', [lines, speakerId]);
    const idx = this.choiceAnswers[this.choiceIdx] ?? 0;
    this.choiceIdx += 1;
    return idx;
  }
  async showMessage(text: string): Promise<void> {
    this.log('showMessage', [text]);
  }
  async wait(ms: number): Promise<void> {
    this.log('wait', [ms]);
  }
  async fadeIn(): Promise<void> {
    this.log('fadeIn', []);
  }
  async fadeOut(): Promise<void> {
    this.log('fadeOut', []);
  }
  placePerson(personId: number, x: number, y: number, dir: number, pose: number): void {
    this.log('placePerson', [personId, x, y, dir, pose]);
  }
  movePerson(personId: number, x: number, y: number, dir: number): void {
    this.log('movePerson', [personId, x, y, dir]);
  }
  personDir(personId: number, dir: number, pose?: number): void {
    this.log('personDir', [personId, dir, pose]);
  }
  personPose(personId: number, pose: number): void {
    this.log('personPose', [personId, pose]);
  }
  setPersonGfx(personId: number, gfxByte: number): void {
    this.log('setPersonGfx', [personId, gfxByte]);
  }
  clearActors(): void {
    this.log('clearActors', []);
  }
  playBgm(track: number): void {
    this.log('playBgm', [track]);
  }
  playSe(id: number, mode: number): void {
    this.log('playSe', [id, mode]);
  }
  logUnimplemented(op: number, name: string, at: number): void {
    this.unimplementedOps.push({ op, name, at });
  }
  async showBattleResultOverlay(): Promise<'win' | 'lose'> {
    this.log('showBattleResultOverlay', []);
    return 'win';
  }
  showGameOver(): void {
    this.log('showGameOver', []);
  }
}
