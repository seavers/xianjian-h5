// 修改数值与补丁测试：用原版数据表、真实的存档格式与真实的战斗
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { onProbe } = await import('../js/engine/probe.js');
const { Script } = await import('../js/engine/script.js');
const { equipItem, obtain, scriptCodes } = await import('../js/engine/command.js');
const battle = await import('../js/battle/battle.js');
const { loadEnemies, loadEnemySlots, loadEnemyTeam } = await import('../js/battle/battleData.js');
const { field } = await import('../js/battle/field.js');
const { applySaveData, createSaveData } = await import('../js/esc/saveData.js');
const { getRoleStats } = await import('../js/rules/roleStats.js');
const { loadStores } = await import('../js/data/stores.js');
const { getTableEditor, readTable } = await import('../js/data/tables.js');
const { getUsers, getFacts } = await import('../js/data/xref.js');
const { CommandError, createGame } = await import('../js/debug/createGame.js');
const { formatPatchFile, parsePatchFile } = await import('../js/debug/patcher.js');
const { createMemoryStore } = await import('../js/debug/snapshots.js');
const { describeKey, formatValue } = await import('../js/debug/values.js');

let game, offs;

beforeEach(() => {
  offs = [];
  Script.init(scriptCodes, { battle, audio: { playSound() {} }, screen: { canWalk: () => 0, checkNeedDraw() {}, update() {} },
    ui: { talk: new Proxy({}, { get: () => () => {} }) }, clock: { wait: async () => {} } });
  Object.assign(state, { currentMode: 'game', uiMode: 'operate', isPaused: false, needToFadeIn: false, sceneId: 1, mx: 20, my: 20, mhalf: 0,
    ownItems: [], money: 100, wNumMusic: 0, wNumBattleMusic: 0, battlefieldId: 1, collectValue: 0 });
  state.party = [Object.assign(state.roles[0], { type: 'role', index: 0, hp: 100, maxHp: 150, mp: 50, maxMp: 100, status: {}, poisons: [] })];
  game = createGame({
    state, timing: { speed: 1 }, builtInSaves: 5, snapshotStore: createMemoryStore(), setGate() {}, redraw() {}, setRolePos() {},
    getLive: () => ({ battle: field.running ? { field, players: battle.players, enemies: battle.enemies } : null }),
    onProbe: (type, listener) => { const off = onProbe(type, listener); offs.push(off); return off; },
    isScriptRunning: () => false, obtain, createSave: createSaveData, restoreSave: applySaveData,
    equipItem: (role, part, itemId) => equipItem.call(role, part + 0x0B, itemId)
  });
});
afterEach(async () => {
  field.showCommandUI = false;
  field.running = false;
  await setPatch([]);
  offs.forEach((off) => off());
});

const setPatch = (changes, isEnabled = true) => game.run('setPatch', { isEnabled, changes: changes.map(([key, value, isOn = true]) => ({ key, value, isOn })) });
const getEdits = () => game.read((_state, live) => live.getEdits());
const getPatch = () => game.read((_state, live) => live.getPatch().changes);
const until = async (condition) => {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${condition}`);
    await new Promise(setImmediate);
  }
};
const lanternConfig = state.items[399].roleId;
const lanternHp = `data enemy ${lanternConfig} wHealth`;

const rejects = (promise, pattern) => assert.rejects(promise, (error) => {
  assert.ok(error instanceof CommandError, String(error));
  assert.match(error.message, pattern);
  return true;
});

// ---- 改这一局 ----

test('改数值后进入清单，改多次只留一条，撤销回到最初', async () => {
  await game.run('setValue', { key: 'money', value: 500 });
  await game.run('setValue', { key: 'money', value: 900 });
  assert.deepEqual(getEdits(), [{ key: 'money', from: 100, to: 900 }]);
  await game.run('undoEdit', { key: 'money' });
  assert.equal(state.money, 100);
  assert.deepEqual(getEdits(), []);
  await rejects(game.run('undoEdit', { key: 'money' }), /没有改过/);
});

test('改回原来的值，清单里就没有它了；游戏里自己又变了也能撤销', async () => {
  await game.run('setValue', { key: 'money', value: 500 });
  await game.run('setValue', { key: 'money', value: 100 });
  assert.deepEqual(getEdits(), []);
  await game.run('setValue', { key: 'money', value: 500 });
  state.money = 420;
  await game.run('undoEdit', { key: 'money' });
  assert.equal(state.money, 100);
});

test('改属性时调整基础值，装备加成不变', async () => {
  const before = getRoleStats(state.roles[0], state).defense;
  const { defense: base } = state.roles[0];
  await game.run('setValue', { key: 'role 0 defense', value: before + 60 });
  assert.equal(getRoleStats(state.roles[0], state).defense, before + 60);
  assert.equal(state.roles[0].defense, base + 60);
  await game.run('undoEdit', { key: 'role 0 defense' });
  assert.equal(state.roles[0].defense, base);
});

test('不合规则的值被拒绝，不改动游戏', async () => {
  await rejects(game.run('setValue', { key: 'role 0 hp', value: 151 }), /体力应为 0～150/);
  await rejects(game.run('setValue', { key: 'item 99', value: 100 }), /数量应为/);
  await rejects(game.run('setValue', { key: 'npc 83 state', value: 9 }), /没有这个选项/);
  await rejects(game.run('setValue', { key: 'npc 83 trigScr', value: 60000 }), /没有编号/);
  await rejects(game.run('setValue', { key: 'role 0 magics', value: '99' }), /不存在/);
  await rejects(game.run('setValue', { key: 'role 0 statuses', value: 1 }), /不能改/);
  assert.equal(state.roles[0].hp, 100);
  assert.deepEqual(getEdits(), []);
});

test('物品数量、仙术、经验、物件状态都能改与撤销', async () => {
  state.ownItems = [100, 99, 101];
  const { magics } = state.roles[0];
  const original = { state: state.eventObjects[83].state, magics: [...magics] };
  await game.run('setValue', { key: 'item 99', value: 3 });
  assert.deepEqual(state.ownItems, [100, 99, 99, 99, 101]);
  await game.run('setValue', { key: 'role 0 magics', value: '296,297' });
  assert.deepEqual(state.roles[0].magics, [296, 297]);
  await game.run('setValue', { key: 'role 0 exp', value: 7 });
  await game.run('setValue', { key: 'npc 83 state', value: original.state === 0 ? 1 : 0 });
  assert.equal(getEdits().length, 4);
  for (const { key } of getEdits()) await game.run('undoEdit', { key });
  assert.deepEqual(state.ownItems, [100, 99, 101]);
  assert.deepEqual(state.roles[0].magics, original.magics);
  assert.equal(state.eventObjects[83].state, original.state);
  assert.equal(state.exp.rgPrimaryExp[0].wExp, 0);
});

test('获得物品与换装备也进清单，撤销后装备与行囊都还原', async () => {
  await game.run('obtainItem', { itemId: 99, count: 2 });
  assert.deepEqual(getEdits(), [{ key: 'item 99', from: 0, to: 2 }]);
  await game.run('undoEdit', { key: 'item 99' });

  const worn = state.roles[0].equipments[3];
  await game.run('unequipItem', { roleIndex: 0, part: 3 });
  assert.deepEqual(getEdits(), [{ key: 'role 0 equip3', from: worn, to: 0 }]);
  await game.run('undoEdit', { key: 'role 0 equip3' });
  assert.equal(state.roles[0].equipments[3], worn);
  assert.deepEqual(state.ownItems, []);
  assert.deepEqual(getEdits(), []);
});

test('读档或回到快照后，之前的修改不再列出', async () => {
  const { id } = await game.run('takeSnapshot');
  await game.run('setValue', { key: 'money', value: 777 });
  await game.run('restoreSnapshot', { id });
  assert.equal(state.money, 100);
  assert.deepEqual(getEdits(), []);
});

// ---- 改原版数据 ----

test('改敌人体力后开战生效，撤销后恢复', async () => {
  const { wHealth } = loadEnemies()[lanternConfig];
  await setPatch([[lanternHp, 77]]);
  battle.start(3, 0, 0);
  await until(() => field.showCommandUI);
  assert.deepEqual(battle.enemies.map(({ hp }) => hp), [77, 77, 77]);

  // 战斗里直接改这一只
  await game.run('setValue', { key: 'enemy 1 399 hp', value: 5 });
  assert.equal(battle.enemies[0].hp, 5);
  await rejects(game.run('setValue', { key: 'role 0 defense', value: 5 }), /结束战斗/);
  await game.run('setValue', { key: 'role 0 hp', value: 33 });
  assert.equal(battle.players[0].hp, 33);

  field.running = false;
  assert.deepEqual(getPatch(), [{ key: lanternHp, value: 77, isOn: true, original: wHealth, isActive: true }]);
  await setPatch([]);
  assert.equal(loadEnemies()[lanternConfig].wHealth, wHealth);
});

test('敌队、商店、指令参数、仙术都能改，反向引用跟着变，停用后还原', async () => {
  const magicId = state.items[297].roleId;
  const before = [loadEnemySlots(3), [...loadStores()[0]], state.scripts[2034].param1, state.magics[magicId].wCostMP];
  const changes = [['data team 3 members', '400,0,400'], ['data store 0 items', '99,91'], ['data script 2034 param1', 99], [`data magic ${magicId} wCostMP`, 1]];
  await setPatch(changes);
  assert.deepEqual(loadEnemyTeam(3), [400, 400]);
  assert.deepEqual(loadStores()[0], [99, 91]);
  assert.ok(getUsers('item', 99).some(({ scriptId }) => scriptId === 2034));
  assert.ok(getFacts('enemy', 400).some(({ kind, id }) => kind === 'team' && id === 3));
  await setPatch(changes, false);
  assert.deepEqual([loadEnemySlots(3), loadStores()[0], state.scripts[2034].param1, state.magics[magicId].wCostMP], before);
  assert.equal(getPatch().every(({ isActive }) => !isActive), true);
});

test('单独停用一项，不影响其他项', async () => {
  await setPatch([[lanternHp, 77, false], ['data object 99 gold', 1]]);
  assert.notEqual(readTable(lanternHp), 77);
  assert.equal(state.items[99].gold, 1);
});

test('存档里不留下补丁的内容，读档后补丁仍有效', async () => {
  const { gold } = state.items[99];
  await setPatch([['data object 99 gold', 3]]);
  const save = createSaveData();
  assert.equal(new DataView(save).getUint16(5664 + 99 * 12 + 2, true), gold);
  assert.equal(state.items[99].gold, 3, '存完换回补丁的值');

  applySaveData(save);
  assert.equal(state.items[99].gold, 3);
  await setPatch([]);
  assert.equal(state.items[99].gold, gold);
});

test('剧情改过的脚本，读档后不会被补丁盖掉', async () => {
  const { useScr } = state.items[99];
  state.items[99].useScr = 120;
  const save = createSaveData();
  state.items[99].useScr = useScr;
  await setPatch([['data object 99 useScr', 130]]);
  assert.equal(state.items[99].useScr, 130);
  applySaveData(save);
  assert.equal(state.items[99].useScr, 120);
  assert.equal(getPatch()[0].isActive, false);
  assert.equal(getPatch()[0].original, useScr);
  await setPatch([]);
  assert.equal(state.items[99].useScr, 120);
  state.items[99].useScr = useScr;
});

test('导出再导入，内容相同；不合格的文件说明原因', async () => {
  const changes = [{ key: lanternHp, value: 77, isOn: true }, { key: 'data team 3 members', value: '399', isOn: false }];
  const text = formatPatchFile(changes);
  assert.match(text, /灯笼 体力：77/);
  assert.deepEqual(parsePatchFile(text), changes);
  const parse = (value) => () => parsePatchFile(typeof value === 'string' ? value : JSON.stringify({ format: 'pal-patch', version: 1, changes: value }));
  assert.throws(parse('不是 JSON'), /不是补丁文件/);
  assert.throws(parse('{"format":"x"}'), /不是补丁文件/);
  assert.throws(parse([{ key: 'data enemy 9999 wHealth', value: 1 }]), /不认识/);
  assert.throws(parse([{ key: 'data __proto__ 1 x', value: 1 }]), /不认识/);
  assert.throws(parse([{ key: lanternHp, value: 0 }]), /灯笼的“体力”应为/);
  assert.throws(parse([{ key: lanternHp, value: 5 }, { key: lanternHp, value: 6 }]), /重复/);
});

test('指令参数有负数时，读写都按正负数处理', async () => {
  const scriptId = state.scripts.findIndex(({ code, param2 }) => code === 0x1B && param2 > 0x7FFF);
  const key = `data script ${scriptId} param2`;
  assert.ok(readTable(key) < 0);
  assert.equal(getTableEditor(key).min, -32768);
  await setPatch([[key, -5]]);
  assert.equal(state.scripts[scriptId].param2, 0x10000 - 5);
});

test('每一种可以改的数据都能读出，且原值合乎编辑方式', async () => {
  const keys = [
    ...['gold', 'useScr', 'equScr', 'dropScr'].map((name) => `data object 166 ${name}`),
    ...['wCostMP', 'wBaseDamage', 'wElemental'].map((name) => `data magic 5 ${name}`),
    ...['wHealth', 'wLevel', 'wExp', 'wCash', 'wAttackStrength', 'wMagicStrength', 'wDefense', 'wDexterity', 'wMagic', 'wMagicRate', 'wAttackEquivItem',
      'wAttackEquivItemRate', 'wStealItem', 'nStealItem', 'wPhysicalResistance', 'wPoisonResistance', 'wCollectValue', 'wDualMove', 'resist0', 'resist4'
    ].map((name) => `data enemy 20 ${name}`),
    'data team 5 members', 'data store 1 items', 'data script 2034 param1'
  ];
  await setPatch(keys.map((key) => [key, readTable(key)])); // 改成原值，等于检查全部原值
  for (const key of keys) {
    const { name, label } = describeKey(key);
    assert.ok(name && label && formatValue(key, readTable(key)) !== '', key);
  }
});
