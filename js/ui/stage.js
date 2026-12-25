// 游戏画面在页面上的部分：显示大小与声音开关。play.html 与 studio.html 共用。
import { state } from '../engine/state.js';
import { updateVolume } from '../resources/music.js';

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

export function initStage() {
  const soundButton = document.getElementById('btn-sound-toggle');
  const isSoundEnabled = () => localStorage.getItem('sound_enabled') !== 'false';
  const showSoundState = () => {
    soundButton.textContent = isSoundEnabled() ? '🔊 声音: 开启' : '🔇 声音: 关闭';
    soundButton.classList.toggle('is-muted', !isSoundEnabled());
  };

  soundButton.addEventListener('click', () => {
    localStorage.setItem('sound_enabled', isSoundEnabled() ? 'false' : 'true');
    showSoundState();
    updateVolume();
  });
  showSoundState();

  // 点过的按钮和链接要让出焦点，否则回到游戏按空格或回车时会再次触发
  document.getElementById('game-section').addEventListener('click', (ev) => {
    /** @type {HTMLElement} */ (/** @type {Element} */ (ev.target).closest('a, button'))?.blur();
  });
}
