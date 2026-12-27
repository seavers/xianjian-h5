// 整屏图画与结局动画（对应 sdlpal 的 ending.c）。都直接画在主画布上，期间没有别的重绘
import { state } from '../engine/state.js';
import { loadFbp, loadMgo, loadMgoCount } from '../resources/pal.js';
import { sleep } from '../utils/timer.js';
import { createCanvas, dissolve, takeSnapshot } from './dissolve.js';
import { clearDrawToBlack, update } from './draw.js';
import { checkAndFadeIn } from './fade.js';
import { applyWave } from './screenEffects.js';

const WIDTH = 320;
const HEIGHT = 200;
const KEEP_SPRITE_FBP = 49; // 这张图画完后人物还留在上面，由下一条指令溶解掉

let effectSprite = 0; // 叠在图画上的人物动画，0 表示没有

const getMain = () => state.contexts.main;

function drawEffectSprite(ctx) {
  if (!effectSprite) return;
  const frame = Math.floor(Date.now() / 150) % loadMgoCount(effectSprite);
  const image = loadMgo(effectSprite, frame);
  if (image) ctx.drawImage(image, 0, 0);
}

// 0x76、0xA5：显示整屏图画。fade 大于 0 时从当前画面溶解过去；spriteId 为 undefined 时沿用原来的人物动画
export async function showFbp(fbpId, fade = 0, spriteId = undefined) {
  if (spriteId !== undefined) effectSprite = spriteId;
  if (fbpId === 0xFFFF) {
    state.currentFbpId = -1;
    clearDrawToBlack();
    return;
  }

  const main = getMain();
  if (fade > 0) {
    await dissolve(takeSnapshot(), loadFbp(fbpId), {
      rounds: 16, delay: (fade + 1) * 10, show: (canvas) => {
        main.drawImage(canvas, 0, 0);
        drawEffectSprite(main);
      }
    });
  }
  state.currentFbpId = fbpId;
  if (fade === 0 || fbpId !== KEEP_SPRITE_FBP) update();
}

// 0xA4：新图画从上方滚入，把旧画面推下去
export async function scrollFbp(fbpId, speed) {
  const before = takeSnapshot();
  const image = loadFbp(fbpId);
  if (!image) return;

  const main = getMain();
  const delay = 800 / (speed || 1);
  for (let step = 0; step < 220; step++) {
    const offset = Math.min(step, HEIGHT);
    main.drawImage(before, 0, offset);
    main.drawImage(image, 0, offset - HEIGHT);
    applyWave(main);
    drawEffectSprite(main);
    await checkAndFadeIn(); // 之前淡出过的画面，画好第一帧后才亮起来
    await sleep(delay);
  }
  state.currentFbpId = fbpId;
  update();
}

const ENDING = { upper: 61, lower: 62, beast: 571, girl: 572, steps: 400 };

// 0x96：天空缓缓下移，巨兽从天而降，少女升起
export async function playEnding() {
  const main = getMain();
  const buffer = createCanvas().getContext('2d'); // 只有背景起波纹，先单独画好
  const [upper, lower] = [loadFbp(ENDING.upper), loadFbp(ENDING.lower)];
  let girlY = 180;
  state.screenWave = 2;
  for (let step = 0; step < ENDING.steps; step++) {
    const offset = Math.floor(step / 2);
    buffer.drawImage(lower, 0, offset);
    buffer.drawImage(upper, 0, offset - HEIGHT);
    applyWave(buffer);
    main.drawImage(buffer.canvas, 0, 0, WIDTH, HEIGHT);
    main.drawImage(loadMgo(ENDING.beast, 0), 0, step - 400);
    main.drawImage(loadMgo(ENDING.beast, 1), 0, step - 200);
    girlY = Math.max(80, girlY - (step & 1));
    main.drawImage(loadMgo(ENDING.girl, Math.floor(Date.now() / 50) % 4), 220, girlY);
    await checkAndFadeIn();
    await sleep(50);
  }
  state.screenWave = 0;
}
