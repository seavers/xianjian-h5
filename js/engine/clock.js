import { sleep } from '../utils/timer.js';

// 游戏时钟：tick 是主循环每帧的毫秒数，调整它即可改变游戏速度
export const clock = {
  tick: 80,
  wait: sleep
};
