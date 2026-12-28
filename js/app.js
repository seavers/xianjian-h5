// 启动游戏：下载资源、解析数据表、接好画布，然后进入标题页或指定存档，并开始主循环。
// 只在 startGame 被调用时才启动；由页面入口（play.js、dashboard/studio.js）决定怎么启动。
import { loadGameTables } from './data/gameTables.js';
import { setRolePos } from './engine/actor.js';
import { clock } from './engine/clock.js';
import { scriptCodes, setRoleGroup, setRoleTile } from './engine/command.js';
import { services } from './engine/context.js';
import { setHeld } from './engine/probe.js';
import { Script } from './engine/script.js';
import { state } from './engine/state.js';
import { loadArchive } from './esc/archive.js';
import { ESC } from './esc/esc.js';
import { ready } from './resources/loader.js';
import { setMusicPaused } from './resources/music.js';
import { update as updateGameScreen } from './ui/draw.js';
import './ui/input.js';
import { sleep, timing } from './utils/timer.js';

export let lastMainLoopTime = -1; // 上一帧的计算耗时（毫秒）

let markReady;
export const gameReady = new Promise((resolve) => { markReady = resolve; }); // 数据就绪、已进入标题页或存档之后完成

const LAYERS = { main: 'canvas', back: 'back', talk: 'talk', startup: 'startup', fade: 'fade', battle: 'battle' };

// saveSlot：直接载入该存档，跳过标题页；onReady：数据就绪、画面开始之前调用，供页面初始化自己的面板
export function startGame({ saveSlot = null, onReady = () => {} } = {}) {
  ready(() => {
    document.getElementById('info').style.display = 'none';

    Script.init(scriptCodes, services);
    initContexts();
    loadGameTables();

    onReady();

    if (saveSlot === null) ESC.onStartup();
    else enterSavedGame(saveSlot);
    markReady();

    // 资源就绪及初始化完毕后，正式开启主循环
    setTimeout(executeMainLoop, 1);
  });
}

// 游戏被别的内容整个盖住时，停在原处，音乐也停下；放开后接着来
export function setGameHeld(isHeld) {
  setHeld(isHeld);
  setMusicPaused(isHeld);
}

// 接好各层画布，并关闭图像平滑，保证像素画清晰锐利
function initContexts() {
  for (const [layer, canvasId] of Object.entries(LAYERS)) {
    const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById(canvasId));
    state.contexts[layer] = canvas.getContext('2d');
    state.contexts[layer].imageSmoothingEnabled = false;
    canvas.addEventListener('contextrestored', () => restoreLayer(layer));
  }
}

// 画布被浏览器清空（见 imageCache.js）又恢复之后：设置要重设，场景要整个重画。菜单与战斗自己会定时重画
function restoreLayer(layer) {
  state.contexts[layer].imageSmoothingEnabled = false;
  if (state.currentMode === 'game') updateGameScreen(true);
}

function enterSavedGame(slotId) {
  state.currentMode = 'game';
  state.isPaused = true; // 挂起主循环，防止读档完成前主逻辑提前步进

  setRoleTile(0, 0x2, 0); // 李逍遥动作形象
  setRoleGroup(1);        // 队伍配置

  loadArchive(slotId, () => {
    // 设定主角坐标并重新计算视口位置，再恢复主循环
    setRolePos(state.mx, state.my, state.mhalf);
    updateGameScreen(true);
    state.isPaused = false;
    console.log(`[Debug] 成功从 localStorage/服务器 载入存档 ID: ${slotId}，进入场景: ${state.sceneId}`);
  });
}

// 主循环，每 clock.tick 毫秒执行一次
async function executeMainLoop() {
  try {
    while (true) {
      const start = Date.now();
      await Script.mainLoop();
      lastMainLoopTime = Date.now() - start;
      await sleep(Math.max(1, clock.tick - lastMainLoopTime * timing.speed));
    }
  } catch (e) {
    alert('游戏异常: ' + e.message);
    throw e;
  }
}
