// Milestone 1: 장면(드라마 파트) 플레이어. 시작 화면 -> 데이터 로드 -> VM 실행 -> 디버거.
import { Application } from 'pixi.js';
import './app/style.css';
import { mountDebugPanel } from './app/debugPanel.js';
import { runGameLoop } from './app/gameLoop.js';
import { mountStartScreen } from './app/startScreen.js';
import { PixiRenderer } from './scene/pixiRenderer.js';
import { GameState } from './vm/state.js';

async function main(): Promise<void> {
  const app = document.getElementById('app');
  if (!app) throw new Error('#app 요소를 찾을 수 없음');

  const { files, scenarioN } = await mountStartScreen(app);

  app.innerHTML = '';
  const gameWrap = document.createElement('div');
  gameWrap.id = 'ekd5-game';
  const canvasHost = document.createElement('div');
  canvasHost.id = 'ekd5-canvas-host';
  const debugHost = document.createElement('div');
  gameWrap.appendChild(canvasHost);
  gameWrap.appendChild(debugHost);
  app.appendChild(gameWrap);

  const pixiApp = new Application();
  await pixiApp.init({ width: 640, height: 480, backgroundColor: 0x000000, antialias: false });
  canvasHost.appendChild(pixiApp.canvas as HTMLCanvasElement);
  (pixiApp.canvas as HTMLCanvasElement).style.width = '960px';
  (pixiApp.canvas as HTMLCanvasElement).style.height = '720px';

  const state = new GameState();
  state.scenarioN = scenarioN;
  const renderer = new PixiRenderer(pixiApp, files, state);
  await renderer.preload();

  const panel = mountDebugPanel(debugHost, state);
  renderer.onUnimplemented = (op, name, at) => {
    const ul = debugHost.querySelector('#dbg-unimpl');
    if (ul) {
      const li = document.createElement('li');
      li.textContent = `0x${op.toString(16)} ${name} @${at}`;
      ul.appendChild(li);
      while (ul.children.length > 50) ul.removeChild(ul.firstChild!);
    }
  };

  let running = false;
  async function startLoop(): Promise<void> {
    if (running) return;
    running = true;
    await runGameLoop(files, renderer, state, panel.hooks);
    running = false;
  }
  panel.onJump((n) => {
    state.scenarioN = n;
    // 실행 중인 파일이 있으면 그 파일이 끝날 때까지 기다렸다가 이 번호로 이어간다(강제 중단은 하지 않음).
    // 단, 그 파일이 스스로 SET_NEXT_SCENARIO를 호출하면 그 값이 우선한다.
    state.nextScenarioSet = true;
    void startLoop();
  });
  void startLoop();
}

void main();
