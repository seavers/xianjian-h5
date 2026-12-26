// 仙术特效的播放安排：先把全部画面放一遍，再从第 wFireDelay 帧起重复 wEffectTimes 遍，最后停在一帧上震屏 wShake 步
import { intToShort } from '../utils/number.js';

/**
 * @param {number} frameCount 特效共有几帧
 * @param {{ wFireDelay: number, wEffectTimes: number, wShake: number }} magic
 * @returns {{ frameIndex: number, isShaking: boolean }[]}
 */
export function getEffectSteps(frameCount, { wFireDelay, wEffectTimes, wShake }) {
  const loopLength = Math.max(0, frameCount - wFireDelay);
  const playCount = frameCount + loopLength * Math.max(0, intToShort(wEffectTimes));
  return Array.from({ length: playCount + wShake }, (_, step) => {
    if (step >= playCount) return { frameIndex: (playCount - 1) % frameCount, isShaking: true };
    const frameIndex = step < frameCount ? step : wFireDelay + (step - wFireDelay) % loopLength;
    return { frameIndex, isShaking: false };
  });
}
