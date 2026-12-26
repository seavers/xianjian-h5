// 仙术特效的播放安排：与原版的步数、帧序一致
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getEffectSteps } from '../js/battle/effectSteps.js';

const frames = (count, magic) => getEffectSteps(count, { wFireDelay: 0, wEffectTimes: 0, wShake: 0, ...magic }).map(({ frameIndex, isShaking }) => (isShaking ? `震${frameIndex}` : frameIndex));

test('不重复时从头到尾放一遍', () => {
  assert.deepEqual(frames(4, {}), [0, 1, 2, 3]);
});

test('重复时从出手的那一帧开始', () => {
  assert.deepEqual(frames(4, { wFireDelay: 2, wEffectTimes: 2 }), [0, 1, 2, 3, 2, 3, 2, 3]);
  assert.deepEqual(frames(3, { wEffectTimes: 1 }), [0, 1, 2, 0, 1, 2]);
});

test('放完后停在最后一帧上震屏', () => {
  assert.deepEqual(frames(3, { wShake: 2 }), [0, 1, 2, '震2', '震2']);
});

test('重复次数为负、出手帧超出总帧数的数据也能放完一遍', () => {
  assert.deepEqual(frames(2, { wEffectTimes: 0xFFFE }), [0, 1]);
  assert.deepEqual(frames(2, { wFireDelay: 13 }), [0, 1]);
});
