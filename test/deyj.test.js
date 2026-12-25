// YJ_1 解压测试：校验值由 sdlpal 的 YJ1_Decompress 对同一数据算出
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { deyj } from '../js/utils/deyj.js';
import { ByteArray } from '../js/utils/view.js';

const getChunk = (mkf, index) => mkf.slice(mkf.getInt(index * 4), mkf.getInt(index * 4 + 4));

test('含未压缩数据块的动画帧能完整解出', () => {
  const rng = new ByteArray(new Uint8Array(readFileSync(new URL('../pal/rng.mkf', import.meta.url))));
  const frame = deyj(getChunk(getChunk(rng, 5), 46));
  const md5 = createHash('md5').update(Uint8Array.from(frame.buffer)).digest('hex');
  assert.deepEqual([frame.length, md5], [32865, '3e369af0a9e0b9de14921fcd853d7804']);
});
