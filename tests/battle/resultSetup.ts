// 결과 창·책략 테스트 공용 전투(실제 DATA.E5)와, 결과 창을 순서대로 적는 가짜 렌더러.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { computeCombatStats } from '../../src/battle/combatStats.js';
import type { BattleSession } from '../../src/battle/session.js';
import { type BattleUnit, emptyDeployRecord, Faction } from '../../src/battle/types.js';
import { parseMaster } from '../../src/data/master.js';
import type { ResultGains } from '../../src/scene/renderer.js';
import { execBattleOp, finalizeBattle } from '../../src/vm/battleOps.js';
import { GameState } from '../../src/vm/state.js';
import { DATA_DIR } from '../helpers.js';
import { FakeRenderer } from '../vm/fakeRenderer.js';

export interface Setup {
  state: GameState;
  session: BattleSession;
  sou: BattleUnit;
  mate: BattleUnit;
  ally: BattleUnit;
  foe: BattleUnit;
  foe2: BattleUnit;
}

/** 조조(0)·하후돈(1) = 플레이어 부대, 유비(157) = 우군, 적 둘. 평지 10×10. */
export function setup(): Setup {
  const bytes = readFileSync(join(DATA_DIR, 'DATA.E5'));
  const master = parseMaster(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const state = new GameState();
  state.loadPersons(master.persons);
  state.loadItems(master.items);
  state.loadBattleData(master.classes, master.moveTable, null);
  state.loadTactics(master.tactics);
  state.battleGrids = [{ w: 10, h: 10, terrain: new Uint8Array(100) }];
  state.sortieList = [0, 1];
  state.sortieListBuilt = true;
  execBattleOp(0x44, [], state);
  const rec = state.battleDeploy!.records;
  Object.assign(rec[0]!, { x: 5, y: 5 });
  Object.assign(rec[1]!, { x: 1, y: 5 });
  Object.assign(rec[15]!, { ...emptyDeployRecord(), personId: 157, faction: Faction.Ally, x: 8, y: 8 });
  Object.assign(rec[35]!, { ...emptyDeployRecord(), personId: 474, faction: Faction.Enemy, x: 6, y: 5, relLevel: 0 });
  Object.assign(rec[36]!, { ...emptyDeployRecord(), personId: 475, faction: Faction.Enemy, x: 9, y: 0, relLevel: 0 });
  const session = finalizeBattle(state, 0)!;
  const at = (id: number): BattleUnit => session.unitOfPerson(id)!;
  const r = { state, session, sou: at(0), mate: at(1), ally: at(157), foe: at(474), foe2: at(475) };
  session.itemBag.clear();
  for (const u of [r.sou, r.mate, r.ally, r.foe, r.foe2]) {
    u.equip.accessoryId = null;
    u.maxHp = 200;
    u.hp = 200;
  }
  return r;
}

export const itemOfEffect = (s: BattleSession, code: number): number => s.getItems().findIndex((it) => it?.type === code);
export const equipmentOf = (s: BattleSession, u: BattleUnit) => computeCombatStats(u, s.getClasses(), s.getItems()).equipment;

/** 결과 창을 유닛의 그 순간 화면 값과 함께 기록한다. */
export class LogRenderer extends FakeRenderer {
  readonly seq: string[] = [];
  private readonly s: BattleSession;
  constructor(s: BattleSession) {
    super();
    this.s = s;
  }
  async battleResultPopup(slot: number, dHp: number, dMp: number, g: ResultGains): Promise<void> {
    if (!dHp && !dMp && !g.exp && !g.weaponExp && !g.armorExp) return;
    const u = this.s.units[slot]!;
    this.seq.push(`popup@${slot} hp${u.hp}(${dHp}) Lv${u.level}`);
  }
  override async showMessage(text: string): Promise<void> {
    this.seq.push(`msg:${text}`);
  }
  override playSe(id: number): void {
    this.seq.push(`se${id}`);
  }
  override async battleEffect(id: number): Promise<void> {
    this.seq.push(`meff${id}`);
  }
}
export const nameOf = (id: number): string => `p${id}`;
