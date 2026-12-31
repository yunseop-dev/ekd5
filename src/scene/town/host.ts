// 마을 대화상자(출진·구입·매각·장비)가 렌더러에게서 빌려 쓰는 것들. pixiRenderer 가 구현한다.
import type { Container, Texture } from 'pixi.js';
import type { RGB } from '../../data/gfx.js';
import type { GameState } from '../../vm/state.js';
import type { DialogSkin } from '../dialogWindows.js';

export interface TownScreenHost {
  /** 대화상자를 올릴 무대(캔버스 640×480 좌표). */
  stage: Container;
  state: GameState;
  /** ItemIcon.dll 아이템 그림: size 16 = 목록용 작은 그림(리소스 100+2i), 32 = 장비 칸용(101+2i). 없으면 ITEM.E5 로 대신. */
  itemIcon(itemId: number, size: 16 | 32): Promise<Texture | null>;
  /** FACE.E5 얼굴(64×80). */
  faceTexture(personId: number): Texture | undefined;
  /** 장수의 전투 유닛 그림(UNIT_MOV 48×48, 아래쪽 정지 자세). */
  unitTexture(personId: number): Promise<Texture | null>;
  /** unitTexture 그림의 화면 팔레트(출진 창의 어둡게·섞기 셈). */
  unitPalette(): readonly RGB[];
  /** 전역 팔레트(PMPALET.E5 0번) 색(0xRRGGBB). */
  paletteColor(index: number): number | null;
  /** 출진 창 그림(U_SELECT.E5): 0 빈 칸·1 채워야 할 칸·2 강제 칸, 3 격자 바탕, 4 출진장수 바탕. 없으면 단색으로 그린다. */
  sortieArt?(index: number): Texture | null;
  /** CMDICON.DLL 16×16 그림(0 공격 칼·1 책략·2 도구 콩·3 대기). 구입·매각 탭 머리 아이콘(이미지 목록 0x49d594, 탭 iImage 0·2). */
  commandIcon?(index: number): Texture | null;
  /** 장수 정보 창(166)을 연다(출진 창의 오른쪽 단추). order = 앞/다음 장수 차례. */
  personInfo?(personId: number, order: number[]): Promise<void>;
  /** 메시지 상자의 금색 새(EKD5.EXE 그룹 아이콘 137). */
  messageIcon?(): Promise<Texture | null>;
  /** 대사창 그림(MARK.E5 조각)과 지금 팔레트 — 상인 말풍선(448×96 대사창)을 같은 그림으로 그릴 때. 없으면 단색으로. */
  dialogArt?(): { skin: DialogSkin; pal: RGB[] } | null;
}
