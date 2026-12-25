// studio.html 的入口：游戏加调试面板
import { startGame } from '../js/app.js';
import * as Battle from '../js/battle/battle.js';
import { setRolePos } from '../js/engine/actor.js';
import { state } from '../js/engine/state.js';
import { file_caches } from '../js/resources/loader.js';
import { caches } from '../js/resources/pal.js';
import { update, updateCount } from '../js/ui/draw.js';
import { initStage, setStageScale } from '../js/ui/stage.js';
import { initDashboardRuntime } from './dashboardRuntime.js';
import { initDebugActions } from './debugActions.js';
import { initMapModal } from './mapModal.js';
import { initSceneTools } from './sceneTools.js';
import { initScriptLogPanel } from './scriptLogPanel.js';
import { initStepDebugger } from './stepDebugger.js';

// 面板仍有一部分经全局变量读取游戏，改用 js/debug 的 game 接口后即可删除
function exposeGlobals() {
  Object.assign(window, {
    state,
    setRolePos,
    Battle,
    updateGameScreen: update,
    updateCount,
    file_caches,
    pal_caches: caches,
    // NPC 打标与筛选，由面板上的复选框修改，ui/draw.js 读取
    SHOW_NPC_ID_ON_SCREEN: false,
    ONLY_HUMAN_NPC: false,
    ONLY_VISIBLE_NPC: true,
    ONLY_HAS_TRIG_NPC: false
  });
}

function initPanels() {
  exposeGlobals();
  initSceneTools();
  initDebugActions();
  initMapModal();
  const { getInstructionDetail } = initStepDebugger();
  initDashboardRuntime({ scriptLogApi: initScriptLogPanel({ getInstructionDetail }) });
}

const SCALES = [2, 3, 4];

function setScale(scale) {
  setStageScale(scale);
  document.getElementById('viewport-control-bar').style.width = `${state.WIDTH * scale}px`;
  document.querySelectorAll('[data-scale]').forEach((button) => {
    button.classList.toggle('active', button.getAttribute('data-scale') === String(scale));
  });
  SCALES.forEach((s) => document.body.classList.toggle(`game-viewport-${s}x`, s === scale));
}

function initScaleButtons() {
  document.querySelectorAll('[data-scale]').forEach((button) => {
    button.addEventListener('click', () => setScale(Number(button.getAttribute('data-scale'))));
  });
  setScale(window.innerWidth < 1400 ? 2 : 3);
}

// 拖动左边缘调整面板宽度
function initResizeHandle() {
  let isResizing = false;
  const setResizing = (value) => {
    isResizing = value;
    document.body.style.cursor = value ? 'col-resize' : '';
    document.body.style.userSelect = value ? 'none' : '';
  };

  document.getElementById('resize-handle').addEventListener('mousedown', () => setResizing(true));
  document.addEventListener('mouseup', () => { if (isResizing) setResizing(false); });
  document.addEventListener('mousemove', (e) => {
    if (!isResizing) return;
    const width = window.innerWidth - e.clientX;
    if (width >= 600 && width <= 1400) document.body.style.gridTemplateColumns = `1fr ${width}px`;
  });
}

// studio.html?debug=2 直接载入存档 2，跳过标题页
function getSaveSlot() {
  const params = new URLSearchParams(location.search);
  return params.has('debug') ? parseInt(params.get('debug'), 10) || 1 : null;
}

initStage();
initScaleButtons();
initResizeHandle();
startGame({ saveSlot: getSaveSlot(), onReady: initPanels });
