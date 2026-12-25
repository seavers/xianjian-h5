import { sleep } from '../utils/timer.js';

// 游戏时钟：tick 是主循环每帧的毫秒数，也是原版的计时单位，不要改动。调整快慢见 utils/timer.js 的 timing.speed
export const clock = {
  tick: 80,
  wait: sleep
};
