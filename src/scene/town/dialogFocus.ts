// 대화상자 안의 키보드 초점(Win32 대화상자 관리자). 원작 창은 DialogBoxParam 모달이라 키 처리를 Windows 가 한다:
// Tab·Shift+Tab = 다음·앞 탭 정지(WS_TABSTOP) 컨트롤로 돌아가며, 화살표 = 같은 묶음(WS_GROUP 이 여는 구간) 안의 다음·앞 컨트롤로(라디오는 옮기며
// 고른다), Enter = 초점 단추(초점이 단추가 아니면 기본 단추), Space = 초점 단추. 목록·탭·콤보·편집칸은 화살표를 스스로 쓴다(DLGC_WANTARROWS).
// 처음 초점은 첫 탭 정지 컨트롤. 초점 점선은 Windows 처럼 키보드를 한 번 쓴 뒤에 보인다.
import { Container, Graphics } from 'pixi.js';

export interface FocusControl {
  /** 다시 그려도 같은 컨트롤을 알아보는 이름(창 안에서 하나뿐). */
  id: string;
  view: Container;
  w: number;
  h: number;
  /** 탭 정지인가(기본 true). false 면 화살표나 마우스로만 초점을 받는다. */
  tab?: boolean;
  /** 화살표로 오가는 묶음 번호. 없으면 혼자다. */
  group?: number;
  enabled?(): boolean;
  /** 누름 단추: Enter·Space 로 실행. */
  press?(): void;
  /** 체크 상자·라디오: Space 로 바꾼다. 라디오는 화살표로 옮겨 올 때도 부른다. */
  toggle?(): void;
  radio?: boolean;
  /** 컨트롤이 직접 쓰는 키(목록·탭·콤보·편집칸의 화살표 등). 썼으면 true. */
  key?(key: string): boolean;
  /** 초점을 잃을 때(목록은 고른 줄을 푼다, NM_KILLFOCUS). */
  blur?(): void;
  /** 점선을 컨트롤 전체가 아니라 이 부분에 그린다(탭 = 고른 탭 머리). null 이면 그리지 않는다(목록은 고른 줄 띠가 대신한다). */
  mark?(): { view: Container; w: number; h: number } | null;
}

const ARROWS: Record<string, 1 | -1> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

export class DialogFocus {
  private id: string | null;
  private cue = false;
  private ring = new Graphics();
  private readonly controls: () => FocusControl[];
  private readonly opts: { initial?: string; def?: string };

  /**
   * controls = 리소스에 적힌 차례의 컨트롤들(보이는 것만). 창을 다시 그릴 수 있어 부를 때마다 새로 묻는다.
   * def = 초점이 단추가 아닐 때 Enter 가 누르는 기본 단추(BS_DEFPUSHBUTTON)의 id.
   */
  constructor(controls: () => FocusControl[], opts: { initial?: string; def?: string } = {}) {
    this.controls = controls;
    this.opts = opts;
    this.id = opts.initial ?? null;
  }

  current(list: FocusControl[] = this.controls()): FocusControl | null {
    return list.find((c) => c.id === this.id) ?? this.step(list, -1, 1);
  }

  private usable(c: FocusControl): boolean {
    return c.enabled?.() ?? true;
  }

  private step(list: FocusControl[], from: number, dir: 1 | -1): FocusControl | null {
    for (let i = 1; i <= list.length; i++) {
      const c = list[(((from + dir * i) % list.length) + list.length) % list.length]!;
      if (c.tab !== false && this.usable(c)) return c;
    }
    return null;
  }

  private stepGroup(list: FocusControl[], cur: FocusControl, dir: 1 | -1): FocusControl {
    if (cur.group === undefined) return cur;
    const group = list.filter((c) => c.group === cur.group && this.usable(c));
    const at = group.indexOf(cur);
    return group[(at + dir + group.length) % group.length] ?? cur;
  }

  /** 초점을 옮긴다(마우스로 누른 컨트롤, SetFocus). */
  focus(id: string): void {
    const cur = this.current();
    if (cur && cur.id !== id) cur.blur?.();
    this.id = id;
    this.refresh();
  }

  /** 누른 것이 어느 컨트롤 안이면 그 컨트롤이 초점을 받는다. */
  focusAt(target: Container | null): void {
    const list = this.controls();
    for (let t: Container | null = target; t; t = t.parent) {
      const hit = list.find((c) => c.view === t);
      if (hit) {
        if (this.usable(hit)) this.focus(hit.id);
        return;
      }
    }
  }

  /** 컨트롤을 다시 그린 뒤 점선을 옮긴다. */
  refresh(): void {
    // 컨트롤을 다시 만들며 점선까지 함께 없앴을 수 있다.
    if (this.ring.destroyed) this.ring = new Graphics();
    this.ring.eventMode = 'none';
    this.ring.removeFromParent();
    const c = this.cue ? this.current() : null;
    if (!c || c.view.destroyed) return;
    const at = c.mark ? c.mark() : c;
    if (!at) return;
    const inset = c.press ? 4 : c.mark ? 3 : 1;
    this.ring.clear();
    const dot = (x: number, y: number): void => {
      if ((x + y) % 2 === 0) this.ring.rect(x, y, 1, 1);
    };
    for (let x = inset; x < at.w - inset; x++) {
      dot(x, inset);
      dot(x, at.h - 1 - inset);
    }
    for (let y = inset + 1; y < at.h - 1 - inset; y++) {
      dot(inset, y);
      dot(at.w - 1 - inset, y);
    }
    this.ring.fill(0x000000);
    if (c.press) this.ring.rect(0, 0, at.w, at.h).stroke({ color: 0x000000, width: 1, alignment: 1 });
    at.view.addChild(this.ring);
  }

  /** 키 하나. 대화상자가 쓰는 키였으면 true(Esc 는 창이 맡는다). repeat = 누르고 있어 되풀이된 키(단추는 다시 누르지 않는다). */
  key(key: string, shift = false, repeat = false): boolean {
    const list = this.controls();
    const cur = this.current(list);
    if (!cur) return key === 'Tab' || key === 'Enter' || key === ' ' || key in ARROWS;
    if (key === 'Tab') {
      this.cue = true;
      const next = this.step(list, list.indexOf(cur), shift ? -1 : 1);
      if (next) this.focus(next.id);
      return true;
    }
    if (cur.key?.(key)) {
      this.cue = true;
      this.refresh();
      return true;
    }
    const dir = ARROWS[key];
    if (dir) {
      this.cue = true;
      const next = this.stepGroup(list, cur, dir);
      this.focus(next.id);
      if (next.radio && next !== cur) next.toggle?.();
      return true;
    }
    if (key === ' ') {
      if (!repeat && this.usable(cur)) (cur.press ?? cur.toggle)?.();
      return true;
    }
    if (key === 'Enter') {
      const target = cur.press ? cur : list.find((c) => c.id === this.opts.def);
      if (!repeat && target && this.usable(target)) target.press?.();
      return true;
    }
    return false;
  }
}
