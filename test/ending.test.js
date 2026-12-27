// 结局测试：用到的图画与人物动画都能取到
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers/battleEnv.js';

const { state } = await import('../js/engine/state.js');
const { loadFbp, loadMgo } = await import('../js/resources/pal.js');

test('结局动画的每一帧都能取到，巨兽第二帧的位置记录有误也要读对', () => {
  state.paletteId = 4;
  const getSize = (id, frame) => { const image = loadMgo(id, frame); return image && [image.width, image.height]; };
  assert.deepEqual([getSize(571, 0), getSize(571, 1)].map((size) => size?.[0]), [320, 320]);
  for (let frame = 0; frame < 4; frame++) assert.ok(getSize(572, frame), `少女第 ${frame} 帧`);
  assert.ok(loadFbp(61) && loadFbp(62));
});
