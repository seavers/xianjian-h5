// 场景、物件、角色资料测试：与原版数据核对
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { describeBag, describeNpc, describeRole, describeScene, findSceneOfObject, listLevelUpMagics, toPixel, toTile } = await import('../js/data/world.js');
const { findLandingBeside, inspectTile } = await import('../js/debug/landing.js');

test('格子与像素坐标互换', () => {
  for (const tile of [{ x: 0, y: 0, half: 0 }, { x: 46, y: 104, half: 1 }, { x: 63, y: 127, half: 1 }]) {
    const { x, y } = toPixel(tile);
    assert.deepEqual(toTile(x, y), tile);
  }
});

test('物件归属的场景与场景列出的物件一致', () => {
  for (let sceneId = 1; sceneId < state.scenes.length - 1; sceneId++) {
    for (const id of describeScene(sceneId).objectIds) assert.equal(findSceneOfObject(id), sceneId);
  }
  assert.equal(describeNpc(999999), null);
  assert.equal(describeScene(999), null);
});

test('走到物件旁边：落点能站、离得够远、面向它', () => {
  for (const id of [83, 84, 98]) {
    const { sceneId, tile } = describeNpc(id);
    const { mapId } = describeScene(sceneId);
    const landing = findLandingBeside(mapId, tile, 32);
    assert.equal(inspectTile(mapId, landing), 'ok');
    const [from, to] = [toPixel(landing), toPixel(tile)];
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    assert.ok(Math.abs(dx) + Math.abs(dy) * 2 >= 32);
    if (dx !== 0) assert.equal(landing.dir >= 2, dx > 0);
    if (dy !== 0) assert.equal(landing.dir === 0 || landing.dir === 3, dy > 0);
  }
});

test('角色：属性等于各项来源之和，经验门槛与升级仙术来自原版', () => {
  const role = describeRole(0);
  assert.equal(role.nextExp, 15);
  for (const { total, base, bonuses } of role.stats) assert.equal(total, base + bonuses.reduce((sum, { value }) => sum + value, 0));
  const levels = listLevelUpMagics(0).map(({ level }) => level);
  assert.ok(levels.length > 0);
  assert.deepEqual(levels, [...levels].sort((a, b) => a - b));
});

test('行囊合并同样的物品，保留得到的先后', () => {
  const saved = state.ownItems;
  state.ownItems = [166, 99, 166];
  assert.deepEqual(describeBag().map(({ id, count }) => [id, count]), [[166, 2], [99, 1]]);
  state.ownItems = saved;
});
