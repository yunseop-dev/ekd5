// 전투 중 대사 op: TALK(0x14) 블록의 전투 경로, TALK_TO(0x15), TUTORIAL(0x10). 근거: ekd5-battle-notes-map.md 10절.
//
// - 전투 중(`0x40bd02` = 게임 모드 3) TALK 블록 하나는 `0x45b63d(본문, 화자)` 로 간다: 화자 장수의 유닛이 맵 위(+0x0 상태 2)에
//   있으면 그 칸을 화면 가운데로 옮긴(`0x45701f`) 뒤 대사창(`0x42fa65` → 전투용 `0x42efde`)을 띄운다. [확인]
// - TALK_TO(0x15, `0x415d10`): 인자 (장수 A tag2, 장수 B tag2, 본문 tag5). 전투가 아니면 아무것도 안 한다. B 가 0xFFFF 여도
//   안 한다. `0x45b757`: A 의 유닛이 맵 위에 있으면 A, 아니면 B 의 유닛이 맵 위에 있으면 B 를 화자로 그 칸을 화면 가운데로
//   옮기고 대사창. 둘 다 없으면 화자 B 로 대사창만. 본문에는 "&이름" 머리가 없다(화자는 인자로 정한다). [확인]
// - TUTORIAL(0x10, `0x417d1d` → `0x4354f9`): 인자 없음. 허자장(장수 157)이 조조에게 전투 기본을 가르치는 대화. 대사는 스크립트가
//   아니라 EXE 문자열(`0x496c90`~`0x498740`)에 들어 있고, 흐름은 아래 runTutorial 이 원작 순서 그대로 옮긴 것이다. [확인]
import { MAX_LEVEL, levelUp } from '../battle/exp.js';
import { itemCategory } from '../battle/items.js';
import { scriptMoveUnit } from '../battle/scriptMove.js';
import { UnitStatus } from '../battle/types.js';
import type { Arg } from '../data/eex.js';
import type { SceneRenderer, TutorialDemo } from '../scene/renderer.js';
import { UNIT_REF_ANY } from '../battle/session.js';
import { execBattleFxOp } from './battleFx.js';
import { splitTalkBlocks } from './dialog.js';
import { presentLevelUps } from './levelUpFx.js';
import { storeItem } from './storeItem.js';
import { treasureIds } from './systemRecord.js';
import { resolveUnitRef } from './unitRefs.js';
import type { GameState } from './state.js';

const NONE = 0xffff;
/** 허자장(許子將). 튜토리얼 화자이자 S_00 TALK_TO 화자. */
export const PERSON_KYOSHISHOU = 157;
const PERSON_SOUSOU = 0;
const PERSON_RYUUBI = 32;
/** 커서 한 칸 이동 뒤 대기 `0x4036a0(4)` + `0x42eaa0` = 4틱. */
const CURSOR_STEP_MS = 200;
const TICK_MS = 50;

/** 화자 장수의 유닛이 전투 맵 위에 있으면 그 유닛. */
function onMapUnit(state: GameState, personId: number) {
  const u = state.battle?.unitOfPerson(personId);
  return u && u.status === UnitStatus.OnMap ? u : null;
}

/**
 * 대사 한 블록(`0x45b63d`). 전투 중이고 화자가 있으면 슬롯 0~114 에서 그 장수의 **첫** 유닛을 찾아, 그 유닛이 맵 위(상태 2)일 때만
 * 그 칸을 화면 가운데로 옮기고 대사창을 띄운다. 유닛이 없거나(출진하지 않은 장수) 맵 위가 아니면(숨음·퇴각·사망) 그 블록은 **건너뛴다**
 * (`0x45b69e`~`0x45b6b8` → `0x45b751`, 대사창 `0x42fa65` 를 부르지 않음). 화자 없는 블록(0xFFFF)이나 전투가 아니면 그냥 대사창.
 * 예전에는 전투 중에도 화자가 없는 블록을 그대로 띄워, S_19 매복 대사에 출진하지 않은 이전·우금이 말했다.
 */
export async function battleTalk(state: GameState, r: SceneRenderer, speakerId: number | undefined, name: string, body: string): Promise<void> {
  if (state.battle && speakerId !== undefined) {
    const u = state.battle.units.find((v) => v.personId === speakerId);
    if (!u || u.status !== UnitStatus.OnMap) return;
    await r.battleScrollTo(u.x, u.y);
  }
  await r.showDialog(speakerId, name, body);
}

/**
 * TALK(0x14, `0x415a60`) 한 번. 블록마다 화자를 정한다:
 * - 「&이름」: 이름으로 찾은 장수(`0x421470`).
 * - 전투 중 「&」 바로 뒤가 줄바꿈: 조건이 맞춘 유닛의 장수(`0x45800b`, 없으면 화자 없음).
 * - 전투 중 「&」 뒤가 숫자(최대 2자리): 그 슬롯의 유닛(`0x4820b0`). 그 유닛이 맵 위가 아니면 **TALK 전체를 그만둔다**(`0x415bd7`, 반환 1).
 * 그다음 battleTalk(화자가 맵에 없으면 그 블록만 건너뜀).
 */
export async function execTalk(state: GameState, r: SceneRenderer, raw: string): Promise<void> {
  const blocks = splitTalkBlocks(raw);
  for (let i = 0; i < blocks.length; i++) {
    const blk = blocks[i]!;
    const amp = i > 0 || raw.startsWith('&');
    let id = state.findPersonByName(blk.speakerName);
    let name = blk.speakerName;
    const session = state.battle;
    if (session && amp && blk.speakerName === '') {
      id = resolveUnitRef(session, UNIT_REF_ANY) ?? undefined;
      name = id === undefined ? '' : state.personName(id);
    } else if (session && amp && /^[0-9]/.test(blk.speakerName)) {
      const digits = /^[0-9]{1,2}/.exec(blk.speakerName)![0];
      const u = session.units[Number(digits)];
      if (!u || u.status !== UnitStatus.OnMap) return;
      id = u.personId;
      name = state.personName(id);
    }
    await battleTalk(state, r, id, name, blk.body);
  }
}

/** TALK_TO(0x15) `0x415d10` → `0x45b757`. */
export async function execTalkTo(state: GameState, r: SceneRenderer, a: number, b: number, body: string): Promise<void> {
  if (!state.battle || b === NONE) return;
  const speaker = onMapUnit(state, a) ? a : b;
  const u = onMapUnit(state, speaker);
  if (u) await r.battleScrollTo(u.x, u.y); // 둘 다 맵에 없어도 화자 B 로 대사창은 띄운다(TALK 의 `0x45b63d` 와 다르다)
  await r.showDialog(speaker, state.personName(speaker), body);
}

// ---- TUTORIAL(0x10) ----

const tag = (t: number, v: number): Arg => [t, v];

/** 허자장/조조의 방향 바꾸기 = UNIT_FACE(0x4f) 핸들러가 부르는 `0x459408` 을 그대로 부른다. */
async function face(state: GameState, r: SceneRenderer, person: number, target: number, dir: number): Promise<void> {
  // 튜토리얼은 (장수, 대상, 방향, 0, 1, 1) 로 부른다: 등돌림 0, 화면맞춤 1, 대기 1.
  await execBattleFxOp(0x4f, [tag(2, person), tag(2, target), tag(43, dir), tag(38, 0), tag(38, 1), tag(38, 1)], state, r);
}

/** 몸짓 = UNIT_ANIM(0x50) 핸들러가 부르는 `0x45976f(장수, 연출, 1, 1)`. */
async function anim(state: GameState, r: SceneRenderer, person: number, n: number): Promise<void> {
  await execBattleFxOp(0x50, [tag(2, person), tag(70, n), tag(38, 1), tag(38, 1)], state, r);
}

/**
 * 튜토리얼 한 번(`0x4354f9`). 선택은 renderer.showChoice(0 = 첫 항목). 시연(흰 테두리·정보창·이동 범위·행동 메뉴·지형 정보)은
 * renderer.battleTutorial 로 넘긴다(선택 구현 — 없으면 대사·몸짓만 나온다).
 *
 * 게임을 깬 적이 있으면(공용 기록의 본 엔딩 수 `0x4bd388`) 시작 대사가 다르고 끝에 레벨을 올려 주며(`0x43699f`), 보물도감을 다 채웠으면
 * (`0x4bd380`) 모든 보물을 준다(`0x436ed3`).
 */
export async function runTutorial(state: GameState, r: SceneRenderer): Promise<void> {
  const session = state.battle;
  if (!session) return;
  const s = session;
  const kyo = s.unitOfPerson(PERSON_KYOSHISHOU);
  const sou = s.unitOfPerson(PERSON_SOUSOU);
  const ryu = s.unitOfPerson(PERSON_RYUUBI);
  const demo = async (step: TutorialDemo): Promise<void> => {
    await r.battleTutorial?.(step);
  };
  const say = (person: number, text: string): Promise<void> => battleTalk(state, r, person, state.personName(person), text);
  const kSay = (text: string): Promise<void> => say(PERSON_KYOSHISHOU, text);
  const choose = (...lines: string[]): Promise<number> => r.showChoice(lines, PERSON_SOUSOU, false);
  const { clears } = state.record;
  const kFace = (dir: number): Promise<void> => face(state, r, PERSON_KYOSHISHOU, NONE, dir);
  const kAnim = (n: number): Promise<void> => anim(state, r, PERSON_KYOSHISHOU, n);
  /** 걷기(`0x45b467` = 전투 중 PERSON_MOVE, battle/scriptMove.ts). 원작은 다 걸을 때까지 돌아오지 않는다(`0x43ca46`). */
  const walk = async (person: number, x: number, y: number): Promise<void> => {
    const moved = scriptMoveUnit(s, person, x, y, null);
    if (!moved || moved.path.length < 2) return;
    if (r.battleScriptWalk) await r.battleScriptWalk(moved.slot, moved.path);
    else {
      r.movePerson(person, x, y, NONE);
      await r.waitForActorsIdle();
    }
  };
  // 흰 테두리 위치(`0x4bd390`/`0x4bd391`). 처음엔 허자장 칸(`0x437124`).
  const cur = { x: kyo?.x ?? 0, y: kyo?.y ?? 0 };
  const drawCursor = (): Promise<void> => demo({ kind: 'cursor', x: cur.x, y: cur.y });
  const eraseCursor = (): Promise<void> => demo({ kind: 'cursorOff' });
  /** 테두리를 한 칸씩 옮긴다(지우기 → 이동 → 그리기 → 4틱) n 번. */
  const slide = async (dx: number, dy: number, n: number): Promise<void> => {
    for (let i = 0; i < n; i++) {
      await eraseCursor();
      cur.x += dx;
      cur.y += dy;
      await drawCursor();
      await r.wait(CURSOR_STEP_MS);
    }
  };
  const se = (id: number): void => r.playSe(id, 1);

  // ---- 시작 `0x4355a4` ----
  await kSay('드디어 시작이군요.\n조조님.');
  await face(state, r, PERSON_SOUSOU, PERSON_KYOSHISHOU, 0xff);
  await say(PERSON_SOUSOU, '오오, 아까 만난 관상가 노인장.\n왜 이런 전장까지 오셨소?');
  if (clears === 0) {
    await kSay('아니, 이것이 조조님의\n첫출진이라고 나중에 들었기에\n뒤를 쫓아왔지요.');
    await kSay('전장에서 기본적으로 유의해야 할 점\n등을 가르쳐 드릴 수 있었으면 해서요.\n어떻습니까? 조조님?');
  } else {
    // `0x43561d`
    await kSay('아니, 조조님에게 있어서는\n이것이 첫출진이라고…….');
    await kSay('아니, 실례했습니다.\n아무래도 첫출진이 아닌 것 같군요.');
    await kSay('일단 여쭙겠습니다.\n전장에서의 기본적인 유의점\n등을 가르쳐 드릴까요?');
  }
  if ((await choose('그건 고맙소.', '그럴 필요는 없소.')) !== 0) {
    await say(PERSON_SOUSOU, '아니, 그 마음은 고맙지만\n나도 조금은 병법을 배운 몸.\n가르침을 받을 필요는 없소.');
    await kSay('그렇군요. 역시 조조님.\n아니, 노인의 쓸데없는\n참견이라고 생각해 주십시오.');
  } else {
    await say(PERSON_SOUSOU, '그건 고맙군.\n꼭 가르쳐 주셨으면 하오.');
    const more = async (): Promise<boolean> => {
      await kSay('다음 설명을 들으시겠습니까?');
      return (await choose('꼭 부탁한다.', '아니, 이제 됐다.')) === 0;
    };
    await part1();
    if ((await more()) && (await part2(), await more()) && (await part3(), await more())) await part4();
    // 마무리 `0x4356b2`.
    await say(PERSON_SOUSOU, '음, 도움이 되었소.\n고맙소, 노인장.');
    await kSay('아니, 지식이라고 해 봐야 고작 이 정도.\n앞으로는 조조님 스스로 전투 속에서\n배워 가십시오.');
  }
  if (clears > 0) await levelGift();
  if (state.record.treasuresComplete(state.items)) await treasureGift();
  await kSay('그럼 저는 떠나겠습니다.\n흐흐흐.');

  // ---- 거절했을 때의 금(`0x436af3`·`0x436c98`·`0x436e6a`·`0x4370cf`) ----
  async function goldInstead(gold: number): Promise<void> {
    await say(PERSON_SOUSOU, '아니, 마음은 고맙지만\n현재의 상태로 충분하다고 생각하오.');
    await kSay('그렇습니까…….\n그러면 이것만이라도\n받아 주십시오.');
    se(0x0a);
    state.gold = Math.min(999999, state.gold + gold);
    await r.showMessage(`금 ${gold}을 손에 넣었다!`, { strip: true });
  }

  /** 허자장의 술법: 몸짓 5 → SE 0x27 → n틱 → 몸짓 0. */
  async function castSpell(ticks: number): Promise<void> {
    await kAnim(5);
    se(0x27);
    await r.wait(ticks * TICK_MS);
    await kAnim(0);
  }

  // ---- 게임을 깬 적이 있을 때: 조조의 레벨 올려 주기 `0x43699f` ----
  async function levelGift(): Promise<void> {
    let up: number;
    if (clears < 3) {
      if (clears === 1) await kSay('그런데 요즘\n희한한 요술을 배워서 말입니다.');
      else await kSay('그런데\n전번에 배운 희한한 요술이\n다소 강력해졌습니다.');
      await kAnim(1);
      await kSay(`조조님의 Lv을 ${clears} 올릴 수\n있게 되었습니다.`);
      await kAnim(0);
      await kSay('조조님, 어떻습니까?\nLv을 올려 보시겠습니까?');
      up = (await choose('그건 고맙소.', '그럴 필요는 없소.')) === 0 ? clears : 0;
    } else {
      await kSay('그런데\n전번에 배운 희한한 요술이\n한층 더 강력해졌습니다.');
      await kAnim(1);
      await kSay('올릴 Lv을 조절할 수\n있게 되었습니다.');
      await kAnim(0);
      await kSay('조조님, 어떻습니까?\nLv을 얼마 올려보시겠습니까?');
      up = [6, 3][await choose('6정도 올려 주오.', '3정도 올려 주오.', '그럴 필요는 없소.')] ?? 0;
    }
    if (up > 0) {
      await say(PERSON_SOUSOU, '그건 고맙군.\n꼭 부탁하고 싶소.');
      await kSay('그럼 시작하겠습니다.\n얏!');
      await castSpell(10);
      if (sou) {
        // LevelUp(n, 표시 1)은 몇 레벨을 올리든 띠와 책략 습득이 마지막 레벨 한 번뿐이다(`0x407758`).
        levelUp(sou, up);
        if (sou.level >= MAX_LEVEL) sou.exp = 0xff;
        s.refreshMaxHpMp(sou);
        await presentLevelUps(r, s, PERSON_SOUSOU, state.personName(PERSON_SOUSOU), sou.classId, sou.level - 1, sou.level);
        sou.hp = sou.maxHp;
        sou.mp = sou.maxMp;
      }
      await anim(state, r, PERSON_SOUSOU, 0);
    } else await goldInstead([2000, 4000, 10000][clears - 1]!);
    await kSay('조조님이 앞으로 어떤 인생을\n걸어 갈 것인지\n매우 기대하고 있습니다.');
  }

  // ---- 보물도감을 다 채웠을 때: 모든 보물 `0x436ed3` ----
  async function treasureGift(): Promise<void> {
    await kFace(0);
    await kSay('그건 그렇고\n보물도감을 완성시키다니\n놀랐습니다.');
    await kFace(2);
    await kSay('이제 보물도감의\n진정한 힘을 보여 드릴\n때가 왔습니다!');
    await kAnim(2);
    await kSay('보물도감의 진정한 힘,\n그것은 보물도감이 완성되었을 때…….');
    await kAnim(1);
    await kSay('그 소유자는 모든 보물을\n손에 넣을 수 있는 것입니다!');
    await kAnim(0);
    await kSay('조조님, 어떻습니까?\n보물을 받으시겠습니까?');
    if ((await choose('기꺼이 받겠소.', '그런 건 필요없소.')) !== 0) return goldInstead(30000);
    await say(PERSON_SOUSOU, '음, 기꺼이 받겠소.');
    await kSay('알았습니다.\n지금이야말로 해방할 때!\n잠에서 깨어나라, 보물도감!');
    await castSpell(20);
    // 이미 가진 것도 가리지 않고 하나씩 더 준다. 무기·방어구는 레벨 3(`0x437090`).
    for (const id of treasureIds(state.items)) await storeItem(state, r, id, itemCategory(state.items[id]!.type) < 2 ? 3 : 1);
    se(0x0e);
    await r.showMessage('모든 보물을 손에 넣었다!', { strip: true });
  }

  // ---- 1. 기본 설명 `0x4356dc` ----
  async function part1(): Promise<void> {
    await kSay('그럼 설명해 드리겠습니다.');
    await kSay('우선 기본적인 설명을 하겠습니다.');
    cur.x += 1;
    await drawCursor();
    await kFace(1);
    await kSay('이 흰 테두리를 보십시오.\n전투 중에는 이 테두리를 써서\n여러 가지 조작을 할 수 있습니다.');
    await kFace(2);
    await kSay('움직이는 방법은 간단합니다.\n마우스를 움직이면 같이\n움직입니다.');
    await kSay('이 테두리를 이렇게 움직이면…….');
    await slide(0, 1, 6);
    if (sou) await demo({ kind: 'unitInfo', slot: sou.slot });
    await kSay('조조님에게 맞추면 조조님의\n간단한 정보가 표시됩니다.');
    await kAnim(1);
    await kSay('전투 중, 이 정보 윈도우는\n아주 중요한 역할을\n할 것입니다.');
    await kAnim(2);
    await kSay('공격이나 책략을 행사할 때에\n예상되는 손해나 명중률을\n표시해 줍니다.');
    await kAnim(0);
    await kSay('이를테면 이 상태에서\n오른 쪽을 클릭하면\n더 상세한 정보가 표시됩니다.');
    await demo({ kind: 'infoClose' });
    await eraseCursor();
    await kSay('기본 설명은 이상입니다.');
  }

  // ---- 2. 우군과 적군 `0x435994` ----
  async function part2(): Promise<void> {
    await kSay('이어서 우군과 적군의 설명입니다.');
    await drawCursor();
    if (kyo) await walk(PERSON_KYOSHISHOU, kyo.x + 1, kyo.y);
    await kFace(3);
    await kSay('이번에는 옆에 있는 자에게\n테두리를 맞춰 봅시다.');
    await r.wait(CURSOR_STEP_MS);
    await slide(-1, 0, 1);
    if (ryu) await demo({ kind: 'unitInfo', slot: ryu.slot });
    await kSay('옆에 있는 자의 정보가 표시됐습니다.\n이 분은 유비님이군요.');
    await kFace(2);
    await kSay('여기서 중요한 점은 정보의 왼쪽에\n있는 우군이란 표시입니다.');
    await kSay('조조님의 편을 드는 부대이지만\n조작할 수 없다,\n그것이 우군입니다.');
    await kAnim(2);
    await kSay('앞으로도 많은 분들이\n우군으로 참가해\n주시리라고 생각합니다.');
    await kAnim(0);
    await kSay('서로 협력하여 싸울 수\n있도록 해야 합니다.');
    await kAnim(5);
    await kSay('이를테면 조조님의 적군 부대는\n이 부분에 적군이라고 표시됩니다.\n주의하십시오.');
    await kFace(3);
    await kSay('그리고 아까의 유비님에게\n테두리를 맞춘 상태에서\n이번에는 왼쪽을 클릭하면…….');
    se(0);
    if (ryu) await demo({ kind: 'moveRange', slot: ryu.slot, own: false });
    await demo({ kind: 'infoClose' });
    await kFace(2);
    await kSay('이렇게 표시됩니다.\n녹색이 되어 있는 부분이\n유비님의 이동 범위를…….');
    await kAnim(6);
    await kSay('빨간색 테두리가 공격 범위를\n표시하고 있습니다.');
    await kAnim(0);
    await kSay('적군도 같은 식으로 표시되므로\n이동 범위나 공격 범위를 확인하고\n싶을 때에 활용해 주십시오.');
    await kSay('이 상태는\n오른쪽이나 왼쪽을 클릭하면\n취소할 수 있습니다.');
    se(2);
    await demo({ kind: 'rangeClear' });
    await kAnim(1);
    await kSay('또 부대의 소속 종류는\n그 부대의 기본색으로\n판별할 수 있습니다.');
    await kAnim(2);
    await kSay('아군은 빨간색, 우군은 주황색,\n적군은 청색을 기본색으로 하고 있지만\n예외도 있으니 조심하십시오.');
    await eraseCursor();
    await kAnim(0);
    await kSay('적군과 우군에 관한 설명은 이상입니다.');
  }

  // ---- 3. 부대 조작 `0x435d68` ----
  async function part3(): Promise<void> {
    if (kyo) await walk(PERSON_KYOSHISHOU, kyo.x - 1, kyo.y);
    await kFace(2);
    await kSay('다음은 부대 조작에 관한 설명입니다.\n조작할 수 있는 것은 아군,\n즉 이 경우에는 조조님이군요.');
    await drawCursor();
    await r.wait(CURSOR_STEP_MS);
    await slide(1, 0, 1);
    await kFace(1);
    await kSay('같은 식으로 테두리를 맞추어\n왼쪽을 클릭하면…….');
    se(0);
    if (sou) await demo({ kind: 'moveRange', slot: sou.slot, own: true });
    await demo({ kind: 'infoClose' });
    await kSay('이렇게 표시됩니다.');
    await kFace(2);
    await kSay('조금 전과는 달리 이동 범위가\n청색으로 표시되어 있는 것을\n눈치채셨습니까?');
    await kAnim(1);
    await kSay('친히 조작할 수 있는 부대만이\n이동 범위가 청색으로 표시됩니다.\n기억해 두십시오.');
    await kAnim(0);
    await kSay('그럼, 이동하는 방법입니다만\n이 상태로 테두리를 움직여서…….');
    await slide(0, -1, 6);
    await kSay('움직이고 싶은 곳에서\n왼쪽을 클릭하면…….');
    await demo({ kind: 'rangeClear' });
    const home = sou ? { x: sou.x, y: sou.y, dir: sou.dir } : null;
    if (sou) await walk(PERSON_SOUSOU, cur.x, cur.y);
    await kFace(1);
    await kSay('이렇게 이동할 수 있습니다.\n이 상태에서\n오른 쪽을 클릭하면…….');
    se(1);
    // 이동 취소(`0x437260`): 조조를 원래 칸·방향으로 바로 되돌린다.
    if (sou && home) {
      sou.x = home.x;
      sou.y = home.y;
      s.setDir(sou.slot, home.dir);
    }
    await kFace(2);
    await kSay('이동을 해제할 수 있습니다.\n이동 장소를 잘못 눌렀을 경우에\n편리합니다.');
    await eraseCursor();
    if (home) {
      cur.x = home.x;
      cur.y = home.y;
    }
    await kSay('그런데 이동 이외의\n행동에 관해서입니다만…….');
    await drawCursor();
    await kSay('우선 한번 더 왼쪽을 클릭해서\n조금 전의 상태로 되돌리겠습니다.');
    se(0);
    if (sou) await demo({ kind: 'moveRange', slot: sou.slot, own: true });
    await kSay('이 상태에서 또다시 왼쪽을 클릭하면\n다음 행동을 선택하기 위한\n윈도우가 표시됩니다.');
    await kAnim(1);
    await kSay('실제로 표시되니까\n단추를 눌러 보십시오.');
    se(0);
    await demo({ kind: 'rangeClear' });
    await eraseCursor();
    // 행동 메뉴(`0x45dba0` → `0x46069a`): 실제 메뉴를 띄우고 플레이어가 아무 단추나 누를 때까지 기다린다(결과는 버린다).
    await demo({ kind: 'actionMenu', x: cur.x, y: cur.y });
    await drawCursor();
    await kAnim(0);
    await kSay('이렇게 해서\n부대의 행동을 선택합니다.');
    await kAnim(2);
    await kSay('아까 말씀 드리는 것을 잊었습니다만\n이 선택 윈도우는 이동 후에도\n자동적으로 표시됩니다.');
    await kAnim(1);
    await kSay('오른쪽 클릭으로 해제할 수도 있다는 것, \n선택 불가능한 경우에는 연한 색깔로\n표시되는 것도 잊지 마십시오.');
    await eraseCursor();
    await kAnim(0);
    await kSay('부대 조작에 관한 설명은\n이상입니다.');
  }

  // ---- 4. 지형 `0x43633f` ----
  async function part4(): Promise<void> {
    await drawCursor();
    await kAnim(0);
    await kSay('마지막으로\n지형에 관한 설명을 하겠습니다.');
    await kFace(1);
    await kFace(2);
    await kFace(3);
    await kSay('전장에는 여러 가지 지형이 있습니다.');
    await kFace(2);
    await kSay('이동이 불가능한 지형이나\n요새, 마을 등,\n부대를 회복시킬 수 있는 지형…….');
    await kAnim(1);
    await kSay('그 중에는 병영이나 보물고 등,\n도구를 손에 넣을 수 있는 지형도\n있습니다.');
    await kAnim(0);
    await kSay('또 책략 중에는\n특정한 지형이 아니면\n쓸 수 없는 것이 있습니다.');
    await kSay('실제로 해 봅시다.');
    await slide(0, -1, 2);
    await slide(1, 0, 1);
    await kFace(1);
    await kSay('조사하고 싶은 지형에 테두리를 맞춰\n왼쪽을 클릭하면…….');
    se(0);
    await eraseCursor();
    await demo({ kind: 'terrainInfo', x: cur.x, y: cur.y });
    await drawCursor();
    await kFace(2);
    await kSay('그 지형의 정보가 표시됩니다.\n이동이 불가능하거나 회복 가능한 지형인\n경우, 그것도 아울러 표시됩니다.');
    await kAnim(5);
    await kSay('4가지 아이콘에 주목해 주십시오.\n이것은 그 지형에서 쓸 수 있는\n책략의 계통을 표시하고 있습니다.');
    await kAnim(0);
    await kSay('왼쪽에서 순서대로\n불계, 물계, 땅계, 바람계\n책략으로 되어 있습니다.');
    await kAnim(2);
    await kSay('연한 색깔로 표시되어 있는 아이콘은\n그 지형에서는 쓸 수 없다는\n것을 뜻합니다.');
    await kAnim(0);
    // 원작 문자열(`0x497cf4`)은 S_00 에서 테두리가 멈추는 칸을 전제로 고정돼 있다.
    await kSay('결국 이 지형의 경우,\n불계와 바람계 책략을 쓸 수\n있다는 말이로군요.');
    await kAnim(1);
    await kSay('한편 회복계나 방해계 책략은\n지형의 제한을 받지 않으니까\n기억해 두십시오.');
    await kAnim(0);
    await kSay('오른쪽이나 왼쪽을 클릭하면\n이 정보를 닫을 수\n있습니다.');
    se(1);
    await demo({ kind: 'infoClose' });
    if (kyo) await walk(PERSON_KYOSHISHOU, kyo.x + 1, kyo.y);
    await kFace(2);
    await kSay('또 부대 속성에 따라서\n잘하는 지형과 서투른 지형이\n있습니다.');
    await kFace(3);
    await kSay('다시 한번 유비님의 정보를\n봅시다.');
    await slide(-1, 0, 2);
    await slide(0, 1, 2);
    if (ryu) await demo({ kind: 'unitInfo', slot: ryu.slot });
    await kFace(2);
    await kSay('오른쪽 밑에 평지 100%로\n표시되어 있는 것이\n보입니까?');
    await kAnim(5);
    await kSay('이것은 유비님의 부대가 현재\n평지에 있고 능력을 100% 발휘할\n수 있다는 것을 뜻합니다.');
    await kAnim(0);
    await kSay('지형 일람을 보시면\n지형과 부대 속성의 관계를\n더 쉽게 파악할 수 있으리라 생각됩니다.');
    await demo({ kind: 'infoClose' });
    await eraseCursor();
    await kSay('이상으로 모든 설명이 끝났습니다.');
    await kFace(0);
    await kSay('끝까지 들어 주신 답례로\n도움이 될 만한 것을\n하나 가르쳐 드리겠습니다.');
    await kFace(2);
    await kSay('앞으로 전투 중에\n여러 선택을 해야 할 때가\n있으리라고 생각합니다.');
    await kAnim(2);
    await kSay('그때\n자신이 놓여 있는 상황이\n매우 가혹하다고 생각하시면…….');
    await kAnim(1);
    await kSay('가장 위의 항목을 선택해 주십시오.\n많은 경우, 쉽게 사태가 해결됩니다.');
    await kAnim(0);
    await kSay('물론 예외도 있고\n조조님의 인생이라\n결단을 내리는 자는 조조님입니다.');
  }
}

