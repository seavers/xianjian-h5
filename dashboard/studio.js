// studio.html 的入口：游戏，加上围绕它的研究工具
import { startGame } from '../js/app.js';
import { fitScale, initStage, setStageScale } from '../js/ui/stage.js';
import { initOverlay } from './studio/overlay.js';
import { initShell } from './studio/shell.js';
import { getStudio, setStudio, subscribeStudio } from './studio/store.js';


const STAGE_WIDTH = 320;
const RIGHT = { min: 260, normal: 380, narrow: 330 };
const MIN_CENTER = 320;

// 检查器并入标签时，画面取放得下的最大倍数：右边至少留一栏的宽度，下面留出工具栏与时间线
const RESERVED = { width: 446, height: 290 };
const MIN_SCALE = 1.5;

function getAutoScale(isSplit) {
  const { innerWidth, innerHeight, devicePixelRatio } = window;
  if (isSplit) return innerWidth < 1440 ? MIN_SCALE : innerWidth < 2100 ? 2 : 3; // 保证中间和右边够用
  return Math.max(MIN_SCALE, fitScale(innerWidth - RESERVED.width, innerHeight - RESERVED.height, devicePixelRatio || 1));
}

function applySizes() {
  const { sizes, isInspectorSplit } = getStudio();
  const { right } = sizes;
  const chosen = isInspectorSplit ? sizes.scale : sizes.tabScale;
  const scale = chosen ?? getAutoScale(isInspectorSplit);
  setStageScale(scale);
  document.getElementById('studio').classList.toggle('is-split', isInspectorSplit);
  document.querySelectorAll('[data-scale]').forEach((button) => button.classList.toggle('is-on', button.getAttribute('data-scale') === String(chosen ?? 'auto')));

  const left = STAGE_WIDTH * scale;
  const widest = Math.max(RIGHT.min, window.innerWidth - left - MIN_CENTER);
  const wanted = right ?? (window.innerWidth < 1440 ? RIGHT.narrow : RIGHT.normal);
  const { style } = document.documentElement;
  style.setProperty('--left-width', `${left}px`);
  style.setProperty('--right-width', `${Math.min(widest, Math.max(RIGHT.min, wanted))}px`);
}

function initSizes() {
  const setSizes = (changes) => {
    setStudio({ sizes: { ...getStudio().sizes, ...changes } });
  };
  for (const button of document.querySelectorAll('[data-scale]')) {
    const value = button.getAttribute('data-scale');
    button.addEventListener('click', () => setSizes({ [getStudio().isInspectorSplit ? 'scale' : 'tabScale']: value === 'auto' ? null : Number(value) }));
  }
  const splitter = document.getElementById('right-splitter');
  splitter.addEventListener('pointerdown', (ev) => {
    splitter.setPointerCapture(ev.pointerId);
    splitter.classList.add('is-dragging');
  });
  splitter.addEventListener('pointermove', (ev) => {
    if (splitter.hasPointerCapture(ev.pointerId)) setSizes({ right: Math.round(window.innerWidth - ev.clientX) });
  });
  splitter.addEventListener('lostpointercapture', () => splitter.classList.remove('is-dragging'));
  splitter.addEventListener('dblclick', () => setSizes({ right: null }));
  window.addEventListener('resize', applySizes);
  let applied = getStudio();
  subscribeStudio(() => {
    const studio = getStudio();
    if (studio.sizes === applied.sizes && studio.isInspectorSplit === applied.isInspectorSplit) return;
    applied = studio;
    applySizes();
  });
  applySizes();
}

// studio.html?debug=2 直接载入存档 2，跳过标题页
function getSaveSlot() {
  const slot = new URLSearchParams(location.search).get('debug');
  return slot === null ? null : parseInt(slot, 10) || 1;
}

initStage();
initSizes();
startGame({
  saveSlot: getSaveSlot(),
  onReady: () => {
    initShell();
    initOverlay();
  }
});
