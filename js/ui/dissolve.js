// 画面之间的过渡：把当前画面拍下来，再逐渐变成新画面
import { state } from '../engine/state.js';
import { loadPal } from '../resources/pal.js';
import { sleep } from '../utils/timer.js';
import { update } from './draw.js';

const WIDTH = 320;
const HEIGHT = 200;
const PIXEL_ORDER = [0, 3, 1, 5, 2, 4]; // 每 6 个像素为一组，依此次序更换

export function createCanvas() {
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: WIDTH, height: HEIGHT });
  return canvas;
}

// 把眼前各层画布合成一张不透明的图
export function takeSnapshot({ hasTalk = true } = {}) {
  const canvas = createCanvas();
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  const { back, main, battle, talk } = state.contexts;
  const layers = [back, main, state.currentMode === 'battle' && battle, hasTalk && talk];
  layers.forEach((layer) => { if (layer) ctx.drawImage(layer.canvas, 0, 0); });
  return canvas;
}

// 盖在游戏画面最上层，返回移除它的函数
export function coverScreen(canvas) {
  const container = state.contexts.main.canvas.parentElement;
  Object.assign(canvas.style, { imageRendering: 'pixelated', position: 'absolute', top: '0', left: '0', width: '100%', height: '100%', zIndex: '999' });
  container.appendChild(canvas);
  return () => canvas.remove();
}

const getPixels = (canvas) => canvas.getContext('2d').getImageData(0, 0, WIDTH, HEIGHT);

// 把 RGB 像素换算成调色板编号，找不到完全相同的就取最接近的
function toIndices({ data }, palette) {
  const cache = new Map();
  const findClosest = (r, g, b) => {
    let [closest, minDiff] = [0, Infinity];
    for (let i = 0; i < 256 && minDiff > 0; i++) {
      const diff = (((palette[i] >> 16) & 0xff) - r) ** 2 + (((palette[i] >> 8) & 0xff) - g) ** 2 + ((palette[i] & 0xff) - b) ** 2;
      if (diff < minDiff) [closest, minDiff] = [i, diff];
    }
    return closest;
  };
  const indices = new Uint8Array(WIDTH * HEIGHT);
  for (let k = 0; k < indices.length; k++) {
    const [r, g, b] = [data[4 * k], data[4 * k + 1], data[4 * k + 2]];
    const key = (r << 16) | (g << 8) | b;
    if (!cache.has(key)) cache.set(key, findClosest(r, g, b));
    indices[k] = cache.get(key);
  }
  return indices;
}

// 一个像素向目标靠近一步：色系直接换成目标的，明暗每轮只差 1 级
function blend(from, to, round) {
  const step = round > 0 ? Math.sign((to & 0x0F) - (from & 0x0F)) : 0;
  return (to & 0xF0) | ((from & 0x0F) + step);
}

// 从 fromCanvas 溶解成 toCanvas：共 rounds 轮，每轮分 6 次，每次把中间画面交给 show 显示
export async function dissolve(fromCanvas, toCanvas, { rounds, delay, show }) {
  const palette = loadPal(state.paletteId);
  const image = getPixels(fromCanvas);
  const current = toIndices(image, palette);
  const target = toIndices(getPixels(toCanvas), palette);
  const canvas = createCanvas();
  const ctx = canvas.getContext('2d');

  for (let round = 0; round < rounds; round++) {
    for (const start of PIXEL_ORDER) {
      for (let k = start; k < current.length; k += PIXEL_ORDER.length) {
        current[k] = blend(current[k], target[k], round);
        const color = palette[current[k]];
        image.data[4 * k] = (color >> 16) & 0xff;
        image.data[4 * k + 1] = (color >> 8) & 0xff;
        image.data[4 * k + 2] = color & 0xff;
      }
      ctx.putImageData(image, 0, 0);
      show(canvas);
      await sleep(delay);
    }
  }
}

// 0x73、0x9B：从眼前的画面（连同对话框）溶解到重画后的场景，speed 越大越慢
export async function clearWithEffect(speed = 2) {
  if (!state.contexts.main?.canvas.parentElement) return update(true);
  const before = takeSnapshot();
  const cover = createCanvas();
  const coverCtx = cover.getContext('2d');
  coverCtx.drawImage(before, 0, 0);
  const uncover = coverScreen(cover);

  state.contexts.talk?.clearRect(0, 0, WIDTH, HEIGHT);
  update(true);
  await dissolve(before, takeSnapshot({ hasTalk: false }), {
    rounds: 12, delay: (speed + 1) * 10, show: (canvas) => coverCtx.drawImage(canvas, 0, 0)
  });
  uncover();
}

// 进入战斗：新画面每次替换六分之一的像素，直接换成目标颜色
export async function switchScreen(before, after) {
  if (!state.contexts.main?.canvas.parentElement) return;
  const cover = createCanvas();
  const ctx = cover.getContext('2d');
  ctx.drawImage(before, 0, 0);
  const uncover = coverScreen(cover);
  const image = getPixels(before);
  const from = new Uint32Array(image.data.buffer);
  const to = new Uint32Array(getPixels(after).data.buffer);
  for (const start of PIXEL_ORDER) {
    for (let k = start; k < from.length; k += PIXEL_ORDER.length) from[k] = to[k];
    ctx.putImageData(image, 0, 0);
    await sleep(60);
  }
  uncover();
}

const FADE_STEPS = 32;

// 昼夜交替（0x80）：旧画面逐渐隐去，露出重画后的场景
export async function crossFade(duration) {
  if (!state.contexts.main?.canvas.parentElement) return update(true);
  const cover = takeSnapshot({ hasTalk: false });
  const uncover = coverScreen(cover);
  update(true);
  for (let step = 1; step <= FADE_STEPS; step++) {
    await sleep(duration / FADE_STEPS);
    cover.style.opacity = String(1 - step / FADE_STEPS);
  }
  uncover();
}
