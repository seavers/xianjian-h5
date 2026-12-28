// 图片缓存测试：重画时不重复解码，占用有上限
import assert from 'node:assert/strict';
import { test } from 'node:test';
import './helpers/battleEnv.js';

const { createCache } = await import('../js/resources/imageCache.js');
const { loadAbc, loadBall, loadFbp, loadPic } = await import('../js/resources/pal.js');
const { loadSpriteFrame } = await import('../js/battle/battleData.js');
const { loadMkf } = await import('../js/resources/loader.js');
const { state } = await import('../js/engine/state.js');

test('同一张图只解码一次，换了调色板才重新解码', () => {
  state.paletteId = 0;
  const flashes = loadMkf('data.mkf', 10);
  const loaders = { 界面: () => loadPic(70), 物品: () => loadBall(1), 敌人: () => loadAbc(1), 黑屏: () => loadFbp(-1), 战斗贴图: () => loadSpriteFrame(flashes, 0) };
  for (const [name, load] of Object.entries(loaders)) {
    assert.ok(load() || name === '敌人', name);
    assert.equal(load(), load(), name);
  }
  const before = loadPic(70);
  state.paletteId = 1;
  assert.notEqual(loadPic(70), before);
  state.paletteId = 0;
  assert.equal(loadPic(70), before);
});

test('不同的贴图数据、不同的帧互不混淆', () => {
  const [a, b] = [loadMkf('data.mkf', 10), loadMkf('data.mkf', 10)];
  assert.notEqual(loadSpriteFrame(a, 0), loadSpriteFrame(b, 0));
  assert.notEqual(loadSpriteFrame(a, 0), loadSpriteFrame(a, 1));
});

test('超出上限时丢掉最久没用的，刚用过的留下', () => {
  const cache = createCache(120 * 1024);
  const made = [];
  const load = (key) => cache.get(key, () => { made.push(key); return { width: 100, height: 80 }; }); // 每张约 55 KB，放得下两张
  ['a', 'b', 'a', 'c', 'a', 'b'].forEach(load);
  assert.deepEqual(made, ['a', 'b', 'c', 'b']);
  assert.ok(cache.getSize().bytes <= 120 * 1024);
});

test('图片被浏览器清空后重新解码，不再拿出空白的那张', () => {
  const cache = createCache(1024 * 1024);
  const create = () => Object.assign(new EventTarget(), { width: 10, height: 10 });
  const first = cache.get('a', create);
  cache.get('b', create);
  const { bytes } = cache.getSize();
  first.dispatchEvent(new Event('contextlost'));
  assert.deepEqual(cache.getSize(), { count: 1, bytes: bytes / 2 });
  const second = cache.get('a', create);
  assert.notEqual(second, first);
  first.dispatchEvent(new Event('contextlost')); // 旧的那张再报告一次，不影响新的
  assert.equal(cache.get('a', create), second);
});

test('比上限还大的一张照样能用，生成不出来的也不反复尝试', () => {
  const cache = createCache(1024);
  let count = 0;
  const image = { width: 320, height: 200 };
  assert.equal(cache.get('big', () => image), image);
  assert.equal(cache.get('none', () => { count++; return undefined; }), undefined);
  cache.get('none', () => { count++; return undefined; });
  assert.equal(count, 1);
});
