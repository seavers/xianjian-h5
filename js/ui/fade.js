import { state } from '../engine/state.js';
import { loadPal } from '../resources/pal.js';
import { renderScreen } from './draw.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// 全屏渐变过渡动画执行器，仅负责设定渐变透明度 fadeAlpha 并刷新屏幕
export async function startFadeTransition(type, speed = 1, color = '0, 0, 0', updateSceneFn = null, duration = 12) {
  state.fadeColor = color;
  const sleepTime = 600 * speed / duration;

  // 步骤 1.1：根据渐变类型设定初始帧的黑色遮罩透明度，重绘底层画面并应用遮罩
  if (type === 'fadeOut') {
    state.fadeAlpha = 0;
  } else {
    state.fadeAlpha = 1;
  }
  
  if (updateSceneFn) {
    await updateSceneFn();
  }
  renderScreen(type);

  // 步骤 1.2：在过渡期间步进淡入淡出画面，每帧等待后更新场景并重新渲染
  for (let frame = 1; frame <= duration; frame++) {
    await sleep(sleepTime);

    if (type === 'fadeOut') {
      state.fadeAlpha = frame / duration;
    } else {
      state.fadeAlpha = 1 - frame / duration;
    }
    
    if (updateSceneFn) {
      await updateSceneFn();
    }
    renderScreen(type);
  }

  // 步骤 1.3：强制设置过渡终态的遮罩透明度，做最终的底层画面更新与遮罩绘制
  if (type === 'fadeOut') {
    state.fadeAlpha = 1;
  } else {
    state.fadeAlpha = 0;
  }
  
  if (updateSceneFn) {
    await updateSceneFn();
  }
  renderScreen(type);
}

// 全屏淡出
export async function fadeOut(speed, updateSceneFn) {
  state.isPaused = true;
  state.needToFadeIn = true;
  speed = speed || 1;
  
  await startFadeTransition('fadeOut', speed, '0, 0, 0', updateSceneFn);
}

// 检查全屏淡出
export async function checkAndFadeOut() {
  if (!state.needToFadeIn) {
    await fadeOut();
  }
}

// 全屏淡入
export async function fadeIn(speed, updateSceneFn) {
  speed = speed || 1;
  
  await startFadeTransition('fadeIn', speed, '0, 0, 0', updateSceneFn);
  state.needToFadeIn = false;
  state.isPaused = false;
}

// 检查全屏淡入
export async function checkAndFadeIn() {
  if (state.needToFadeIn) {
    await fadeIn();
  }
}

// 画面渐变到调色板里的一种颜色，或从该颜色渐变回来（0x8C）。变成纯色后保持不动，直到再次渐变或换调色板
export async function fadeColor(colorIndex, delay, isFrom) {
  const color = loadPal(state.paletteId)[colorIndex];
  const rgb = [16, 8, 0].map((shift) => (color >> shift) & 0xff).join(', ');
  const totalTime = 64 * (delay * 10 || 10); // 原版分 64 步
  await startFadeTransition(isFrom ? 'fadeIn' : 'fadeOut', totalTime / 600, rgb, null, 32);
  state.needToFadeIn = false;
  state.isPaused = false;
}

// 撤掉渐变遮罩，露出画面
export function resetFade() {
  state.fadeAlpha = 0;
  renderScreen('fadeIn');
}

const RED_STEPS = 32;
const approach = (value, target, distance) => value + Math.sign(target - value) * Math.min(distance, Math.abs(target - value));

// 战败变红的第 step 步：每步各通道最多变 8，红色趋向亮度，绿与蓝趋向 0
export function tintRed(source, step) {
  const pixels = new Uint8ClampedArray(source.length);
  for (let i = 0; i < source.length; i += 4) {
    const [r, g, b] = [source[i], source[i + 1], source[i + 2]];
    pixels[i] = approach(r, Math.floor((r + g + b) / 4) + 64, step * 8);
    pixels[i + 1] = approach(g, 0, step * 8);
    pixels[i + 2] = approach(b, 0, step * 8);
    pixels[i + 3] = 255;
  }
  return pixels;
}

// 战败：当前画面逐渐变红。直接改画面本身，之后淡出时也是从红色变黑
export async function fadeScreenToRed() {
  const { back, main } = state.contexts;
  if (!back || !main) return;
  const { width, height } = main.canvas;
  const snapshot = document.createElement('canvas');
  Object.assign(snapshot, { width, height });
  const ctx = snapshot.getContext('2d');
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(back.canvas, 0, 0);
  ctx.drawImage(main.canvas, 0, 0);
  const source = ctx.getImageData(0, 0, width, height).data;

  for (let step = 1; step <= RED_STEPS; step++) {
    const image = main.createImageData(width, height);
    image.data.set(tintRed(source, step));
    main.putImageData(image, 0, 0);
    await sleep(75);
  }
}
