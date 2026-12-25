// 随画面逐帧推进的效果：震屏（0x35）与水波纹（0x71），场景与战斗共用。剧情指令只写 state，由每次重绘推进一步
import { state } from '../engine/state.js';

const WIDTH = 320;
const HEIGHT = 200;
const WAVE_ROWS = 32; // 每 32 行为一个波

let waveRow = 0;

// 一个波内每行向左循环移动的像素数，先向左、再对称向右
export function getWaveShifts(level) {
  const shifts = [];
  let sum = 0;
  for (let i = 0; i < WAVE_ROWS / 2; i++) {
    sum += 60 - i * 8;
    shifts[i] = Math.floor(sum * level / 256);
    shifts[i + WAVE_ROWS / 2] = (WIDTH - shifts[i]) % WIDTH;
  }
  return shifts;
}

// 让已经画好的背景泛起水波，返回本帧是否有波纹
export function applyWave(ctx) {
  state.screenWave += state.waveProgression;
  if (state.screenWave <= 0 || state.screenWave >= 256) {
    state.screenWave = 0;
    state.waveProgression = 0;
    return false;
  }

  const shifts = getWaveShifts(state.screenWave);
  const image = ctx.getImageData(0, 0, WIDTH, HEIGHT);
  const pixels = new Uint32Array(image.data.buffer);
  for (let y = 0; y < HEIGHT; y++) {
    const row = pixels.subarray(y * WIDTH, (y + 1) * WIDTH);
    const shift = shifts[(waveRow + y) % WAVE_ROWS];
    const head = row.slice(0, shift);
    row.copyWithin(0, shift);
    row.set(head, WIDTH - shift);
  }
  ctx.putImageData(image, 0, 0);
  waveRow = (waveRow + 1) % WAVE_ROWS;
  return true;
}

let isShifted = false;

// 震屏：画面一帧上移、一帧下移，次数用完后复位
export function stepShake() {
  const isShaking = state.shakeTime > 0;
  if (!isShaking && !isShifted) return;

  const offset = state.shakeTime % 2 === 1 ? -state.shakeLevel : state.shakeLevel;
  for (const layer of ['back', 'main', 'battle']) {
    const style = state.contexts[layer]?.canvas?.style;
    if (style) style.transform = isShaking ? `translateY(${offset / HEIGHT * 100}%)` : 'none';
  }
  isShifted = isShaking;
  if (isShaking) state.shakeTime--;
}
