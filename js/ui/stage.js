// 游戏画面在页面上的部分：显示大小与声音开关。play.html 与 studio.html 共用。
import { state } from '../engine/state.js';
import { isAnyAudioOn, onAudioChange, setAllAudioOn } from '../resources/audioSettings.js';

// 能放进给定区域的最大倍数；每个游戏像素占整数个屏幕像素，避免像素大小不一
export function fitScale(width, height, pixelRatio = 1) {
  const screenPixels = Math.floor(Math.min(width / state.WIDTH, height / state.HEIGHT) * pixelRatio);
  return Math.max(1, screenPixels) / pixelRatio;
}

export function setStageScale(scale) {
  const { style } = document.getElementById('canvas-container');
  style.width = `${state.WIDTH * scale}px`;
  style.height = `${state.HEIGHT * scale}px`;
}

let layout = () => {};

// 画面大小由哪套布局来定：立即套用，窗口变化时重新计算。返回换下的那一套
export function setStageLayout(next) {
  const previous = layout;
  layout = next;
  layout();
  return previous;
}

export function initStage() {
  window.addEventListener('resize', () => layout());

  const soundButton = document.getElementById('btn-sound-toggle');
  const showSoundState = () => {
    soundButton.textContent = isAnyAudioOn() ? '🔊 声音: 开启' : '🔇 声音: 关闭';
    soundButton.classList.toggle('is-muted', !isAnyAudioOn());
  };

  soundButton.addEventListener('click', () => setAllAudioOn(!isAnyAudioOn()));
  onAudioChange(showSoundState); // 游戏内的系统菜单也能开关
  showSoundState();

  // 点过的按钮和链接要让出焦点，否则回到游戏按空格或回车时会再次触发
  document.getElementById('game-section').addEventListener('click', (ev) => {
    /** @type {HTMLElement} */ (/** @type {Element} */ (ev.target).closest('a, button'))?.blur();
  });
}
