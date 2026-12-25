// 调试接口测试：用记录调用顺序的假引擎验证参数校验、时机检查与执行顺序
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { CommandError, createGame } from '../js/debug/createGame.js';

let state, calls, ctx, game, probes, gates;

beforeEach(() => {
  calls = [];
  probes = {};
  gates = {};
  state = {
    currentMode: 'game', uiMode: 'operate', mapId: 12, items: [], party: [], isPaused: false, needToFadeIn: false,
    sceneId: 1, mx: 5, my: 6, mhalf: 1, ownItems: [], scripts: [],
    scenes: [null, { mapId: 12 }, { mapId: 12 }, { mapId: 10 }]
  };
  const record = (name) => (...args) => { calls.push([name, ...args]); };
  ctx = {
    state,
    timing: { speed: 1 },
    getLive: () => ({ battle: null }),
    onProbe: (type, listener) => { (probes[type] ??= []).push(listener); return () => { probes[type] = probes[type].filter((l) => l !== listener); }; },
    setGate: (kind, gate) => { gates[kind] = gate; },
    builtInSaves: 5,
    listSaveSlots: async () => [7],
    saveArchive: async (slot) => { calls.push(['saveArchive', slot]); return true; },
    loadArchive: async (slot) => { calls.push(['loadArchive', slot]); return true; },
    isScriptRunning: () => false,
    setRolePos: record('setRolePos'),
    enterScene: record('enterScene'),
    redraw: record('redraw'),
    fadeOut: record('fadeOut'),
    fadeIn: record('fadeIn'),
    obtain: (id, count) => { for (let i = 0; i < count; i++) state.ownItems.push(id); },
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

test('查询命令能否执行，并说明原因', () => {
  assert.equal(game.whyNot('teleport'), null);
  state.currentMode = 'battle';
  assert.match(game.whyNot('teleport'), /请先结束战斗/);
  assert.equal(game.whyNot('pause'), null);
  state.currentMode = 'startup';
  assert.match(game.whyNot('pause'), /请先进入游戏/);
  assert.equal(game.whyNot('setSpeed'), null);
});

test('移到指定格子：允许不能站立的格子并说明情况，拒绝超出地图', async () => {
  ctx.inspectTile = () => 'wall';
  assert.deepEqual(await game.run('moveTo', { x: 3, y: 4, half: 1 }), { x: 3, y: 4, half: 1, tile: 'wall' });
  assert.deepEqual(calls, [['setRolePos', 3, 4, 1], ['redraw']]);
  ctx.inspectTile = () => 'outside';
  await rejects(game.run('moveTo', { x: 99, y: 4 }), /超出地图/);
});

test('走到物件旁边：先移动，再转向它；没有这个物件时拒绝', async () => {
  ctx.describeNpc = (id) => (id === 7 ? { sceneId: 3, tile: { x: 1, y: 2, half: 0 }, trigMode: 5 } : null);
  ctx.findLandingBeside = (...args) => { calls.push(['beside', ...args]); return { x: 4, y: 5, half: 1, dir: 2 }; };
  ctx.turnLeader = (dir) => { calls.push(['turn', dir]); };
  game = createGame(ctx);
  assert.deepEqual(await game.run('visitObject', { id: 7 }), { id: 7, sceneId: 3, position: { x: 4, y: 5, half: 1 } });
  assert.deepEqual(calls, [
    ['beside', 10, { x: 1, y: 2, half: 0 }, 48], ['fadeOut'], ['setRolePos', 4, 5, 1], ['enterScene', 3], ['fadeIn'], ['turn', 2], ['redraw']
  ]);
  await rejects(game.run('visitObject', { id: 8 }), /没有编号为 #8/);
});

test('存档列表标明哪些是自带的、哪些存在本机；金钱有上限', async () => {
  assert.deepEqual((await game.listSaves()).filter(({ slot }) => slot > 4), [{ slot: 5, isLocal: false }, { slot: 7, isLocal: true }]);
  await game.run('setMoney', { amount: 500 });
  assert.equal(state.money, 500);
  await rejects(game.run('setMoney', { amount: -1 }), /金钱必须是/);
});

test('使用道具：只接受行囊里能用的；全体的交给主循环，单体的立即生效', async () => {
  state.items[62] = { flags: 1 | 8 };
  state.items[91] = { flags: 1 | 8 | 16 };
  state.items[166] = { flags: 2 };
  state.party = [{ index: 0 }, { index: 2 }];
  const used = [];
  ctx.startItemScript = (itemId) => used.push(['queue', itemId]);
  ctx.useItemOn = async (itemId, role) => { used.push([itemId, role.index]); return itemId === 62; };
  game = createGame(ctx);

  await rejects(game.run('useItem', { itemId: 62 }), /行囊里没有/);
  state.ownItems = [62, 91, 166];
  await game.run('useItem', { itemId: 62 });
  await game.run('useItem', { itemId: 62, roleIndex: 2 });
  assert.equal((await game.run('useItem', { itemId: 91 })).isQueued, true);
  assert.deepEqual(used, [[62, 0], [62, 2], ['queue', 91]]);
  await rejects(game.run('useItem', { itemId: 166 }), /不能使用/);
  await rejects(game.run('useItem', { itemId: 62, roleIndex: 1 }), /不在队伍/);
});

test('存读档：新存档用没占用的编号，读不存在的存档会拒绝', async () => {
  assert.deepEqual(await game.run('saveNewGame'), { slot: 8 });
  await game.run('loadGame', { slot: 7 });
  await game.run('loadGame', { slot: 2 });
  await rejects(game.run('loadGame', { slot: 6 }), /没有存档 #6/);
  assert.deepEqual(calls.filter(([name]) => name.endsWith('Archive')), [['saveArchive', 8], ['loadArchive', 7], ['loadArchive', 2]]);
  ctx.saveArchive = async () => false;
  game = createGame(ctx);
  await rejects(game.run('saveGame', { slot: 1 }), /保存失败/);
});

test('变速只接受给定的倍数', async () => {
  await game.run('setSpeed', { speed: 4 });
  assert.equal(game.read((_state, live) => live.speed), 4);
  await rejects(game.run('setSpeed', { speed: 0 }), /速度只能是/);
});

test('暂停等当前这件事做完才停，继续后放行', async () => {
  const getDebug = () => game.read((_state, live) => live.debug);
  assert.equal(gates.frame(), undefined);
  await game.run('pause');
  assert.equal(getDebug().isPaused, false);
  assert.equal(gates.instruction({ type: 'auto' }), undefined, '自动脚本不停');

  const info = { type: 'trig', scriptId: 9 };
  const stopped = gates.instruction(info);
  assert.equal(getDebug().stoppedAt.info, info);
  assert.equal(gates.frame(), undefined, '已停在别处时不再拦截');
  await game.run('resume');
  assert.equal(await stopped, undefined);
  assert.equal(getDebug().isPaused, false);
});

test('单步停在下一个同类事件；中断脚本只能在指令处', async () => {
  await rejects(game.run('abortScript'), /停在指令上/);
  await game.run('step', { kind: 'instruction' });
  assert.equal(gates.frame(), undefined);
  const first = gates.instruction({ type: 'trig' });
  await game.run('step', { kind: 'instruction' });
  assert.equal(await first, undefined);
  const second = gates.instruction({ type: 'trig' });
  await game.run('abortScript');
  assert.equal(await second, 'stop');
  assert.equal(gates.instruction({ type: 'trig' }), undefined);
});

test('变化通知合并发送，取消监听后不再收到', async () => {
  let updates = 0;
  const off = game.on('update', () => { updates++; });
  const commands = [];
  game.on('command', ({ name }) => commands.push(name));
  probes.frame.forEach((listener) => { listener(); listener(); });
  await game.run('setSpeed', { speed: 2 });
  await new Promise((resolve) => setTimeout(resolve, 130));
  assert.equal(updates, 1);
  assert.deepEqual(commands, ['setSpeed']);
  off();
  probes.frame.forEach((listener) => listener());
  await new Promise((resolve) => setTimeout(resolve, 130));
  assert.equal(updates, 1);
});
