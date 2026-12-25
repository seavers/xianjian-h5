// 调试接口测试：用记录调用顺序的假引擎验证参数校验、时机检查与执行顺序
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { CommandError, createGame } from '../js/debug/createGame.js';

let state, calls, ctx, game;

beforeEach(() => {
  calls = [];
  state = {
    currentMode: 'game', uiMode: 'operate', isPaused: false, needToFadeIn: false,
    sceneId: 1, mx: 5, my: 6, mhalf: 1, ownItems: [], scripts: [],
    scenes: [null, { mapId: 12 }, { mapId: 12 }, { mapId: 10 }]
  };
  const record = (name) => (...args) => { calls.push([name, ...args]); };
  ctx = {
    state,
    isScriptRunning: () => false,
    setRolePos: record('setRolePos'),
    enterScene: record('enterScene'),
    redraw: record('redraw'),
    fadeOut: record('fadeOut'),
    fadeIn: record('fadeIn'),
    obtain: (id) => state.ownItems.push(id),
    findLanding: () => ({ x: 7, y: 8, half: 0 }),
    inspectTile: () => 'ok'
  };
  game = createGame(ctx);
});

const rejects = (promise, pattern) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof CommandError, String(error));
  assert.match(error.message, pattern);
  return true;
});

test('传送：黑屏后先定坐标再进场景，并返回实际落点', async () => {
  const result = await game.run('teleport', { sceneId: 3, position: { x: 1, y: 2 } });
  assert.deepEqual(result, { sceneId: 3, position: { x: 7, y: 8, half: 0 } });
  assert.deepEqual(calls, [['fadeOut'], ['setRolePos', 7, 8, 0], ['enterScene', 3], ['fadeIn']]);
});

test('传送到当前场景：只移动主角，不重新进入场景', async () => {
  await game.run('teleport', { sceneId: 1 });
  assert.deepEqual(calls, [['setRolePos', 7, 8, 0], ['redraw']]);
});

test('传送：找不到落点时拒绝，不改动游戏', async () => {
  ctx.findLanding = () => null;
  await rejects(game.run('teleport', { sceneId: 3 }), /没有可以站立的位置/);
  assert.deepEqual(calls, []);
});

test('切换：不改主角坐标，并说明脚下情况', async () => {
  let inspected;
  ctx.inspectTile = (...args) => { inspected = args; return 'blank'; };
  assert.deepEqual(await game.run('switchScene', { sceneId: 3 }), { sceneId: 3, tile: 'blank' });
  assert.deepEqual(inspected, [10, { x: 5, y: 6, half: 1 }]);
  assert.deepEqual(calls, [['fadeOut'], ['enterScene', 3], ['fadeIn']]);
  await rejects(game.run('switchScene', { sceneId: 1 }), /已经在场景/);
});

test('进入场景出错时仍会恢复画面', async () => {
  ctx.enterScene = () => { throw new Error('场景损坏'); };
  await assert.rejects(game.run('switchScene', { sceneId: 3 }), /场景损坏/);
  assert.deepEqual(calls, [['fadeOut'], ['fadeIn']]);
});

test('获得物品：返回名下数量', async () => {
  await game.run('obtainItem', { itemId: 166 });
  assert.deepEqual(await game.run('obtainItem', { itemId: 166 }), { itemId: 166, count: 2 });
});

test('非法编号一律拒绝', async () => {
  for (const sceneId of [0, 4, -1, 1.5, NaN, '2', undefined]) {
    await rejects(game.run('teleport', { sceneId }), /1～3/);
    await rejects(game.run('switchScene', { sceneId }), /1～3/);
  }
  for (const itemId of [0, 60, 295, 1.5, NaN, undefined]) {
    await rejects(game.run('obtainItem', { itemId }), /61～294/);
  }
  assert.deepEqual([calls, state.ownItems], [[], []]);
});

test('标题页、战斗、剧情、菜单、转场期间拒绝执行', async () => {
  const attempt = () => game.run('obtainItem', { itemId: 166 });
  const cases = [
    [{ currentMode: 'startup' }, /请先进入游戏/],
    [{ currentMode: 'battle' }, /请先结束战斗/],
    [{ uiMode: 'menu' }, /请先关闭/],
    [{ isPaused: true }, /正在切换场景/],
    [{ needToFadeIn: true }, /正在切换场景/]
  ];
  const normal = { ...state };
  for (const [change, pattern] of cases) {
    Object.assign(state, normal, change);
    await rejects(attempt(), pattern);
  }
  Object.assign(state, normal);
  ctx.isScriptRunning = () => true;
  await rejects(attempt(), /剧情正在执行/);
  assert.deepEqual(state.ownItems, []);
});

test('未知命令属于调用方写错，不是普通拒绝', async () => {
  await assert.rejects(game.run('toString'), (error) => !(error instanceof CommandError) && /未知/.test(error.message));
});
