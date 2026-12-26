// studio.html 的入口：游戏，加上围绕它的研究工具
import { startGame } from '../js/app.js';
import { initStage, setStageScale } from '../js/ui/stage.js';
import { initOverlay } from './studio/overlay.js';
import { initShell } from './studio/shell.js';
import { getStudio, setStudio } from './studio/store.js';


const STAGE_WIDTH = 320;
const RIGHT = { min: 260, normal: 380, narrow: 330 };
const MIN_CENTER = 320;

// 没有选过大小时，按窗口宽度取一个，保证中间和右边够用
const getDefaultScale = () => (window.innerWidth < 1440 ? 1.5 : window.innerWidth < 2100 ? 2 : 3);

function applySizes() {
  const { scale: savedScale, right } = getStudio().sizes;
  const scale = savedScale ?? getDefaultScale();
  setStageScale(scale);
  document.querySelectorAll('[data-scale]').forEach((button) => button.classList.toggle('is-on', Number(button.getAttribute('data-scale')) === scale));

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
    applySizes();
  };
  for (const button of document.querySelectorAll('[data-scale]')) {
    button.addEventListener('click', () => setSizes({ scale: Number(button.getAttribute('data-scale')) }));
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
