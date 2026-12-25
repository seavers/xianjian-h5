// 传送落点测试：直接使用仓库里的原版地图与脚本数据
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import './helpers/browserEnv.js';

const { ByteArray } = await import('../js/utils/view.js');
const { save } = await import('../js/resources/loader.js');
const { loadSss } = await import('../js/resources/pal.js');
const { findLanding, findSceneEntries, inspectTile } = await import('../js/debug/landing.js');

for (const file of ['sss.mkf', 'map.mkf', 'gop.mkf']) {
  save(file, new ByteArray(new Uint8Array(readFileSync(new URL(`../pal/${file}`, import.meta.url)))));
}

const sceneData = loadSss(1);
const mapIds = [null, ...Array.from({ length: sceneData.length / 8 }, (_, i) => sceneData.getShort(i * 8))];
const scriptData = loadSss(4);
const scripts = Array.from({ length: scriptData.length / 8 }, (_, i) => {
  const [code, param1, param2, param3] = [0, 2, 4, 6].map((offset) => scriptData.getShort(i * 8 + offset));
  return { code, param1, param2, param3 };
});
const land = (sceneId, preferred) => findLanding({ mapId: mapIds[sceneId], sceneId, scripts, preferred });

test('能区分可站立、障碍、空白与地图之外', () => {
  const map = mapIds[1];
  assert.equal(inspectTile(map, { x: 37, y: 22, half: 1 }), 'ok');      // 原版入口
  assert.equal(inspectTile(map, { x: 30, y: 30, half: 0 }), 'blank');   // 没有画面的黑色区域
  assert.equal(inspectTile(mapIds[12], { x: 30, y: 30, half: 0 }), 'wall');
  assert.equal(inspectTile(map, { x: 64, y: 30, half: 0 }), 'outside');
  assert.equal(inspectTile(map, { x: 30, y: -1, half: 0 }), 'outside');
  assert.equal(inspectTile(map, { x: 30.5, y: 30, half: 0 }), 'outside');
});

test('指定坐标能站时直接使用，不能站时改用原版入口', () => {
  assert.deepEqual(land(1, { x: 39, y: 69, half: 0 }), { x: 39, y: 69, half: 0 });
  assert.deepEqual(land(1, { x: 30, y: 30, half: 0 }), findSceneEntries(scripts, 1)[0]);
});

test('脚本里没有入口的场景，落在最近的可站立位置', () => {
  assert.deepEqual(findSceneEntries(scripts, 59), []);
  assert.equal(inspectTile(mapIds[59], land(59)), 'ok');
});

test('除无地图的最后一个占位场景外，每个场景都能找到可站立的落点', () => {
  const failed = [];
  for (let sceneId = 1; sceneId < mapIds.length; sceneId++) {
    const landing = mapIds[sceneId] === 0 ? null : land(sceneId);
    if (!landing || inspectTile(mapIds[sceneId], landing) !== 'ok') failed.push(sceneId);
  }
  assert.deepEqual(failed, [294]);
});
