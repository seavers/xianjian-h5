// 实验室测试：自动出招、批量模拟、沙盒战斗。用原版数据打真实的战斗
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { onProbe } = await import('../js/engine/probe.js');
const { scriptCodes } = await import('../js/engine/command.js');
const { Script } = await import('../js/engine/script.js');
const battle = await import('../js/battle/battle.js');
const { field } = await import('../js/battle/field.js');
const { loadBattleFields, loadEnemies, loadEnemyTeam } = await import('../js/battle/battleData.js');
const { confirmPanel } = await import('../js/battle/victoryView.js');
const { applySaveData, createSaveData } = await import('../js/esc/saveData.js');
const { createGame } = await import('../js/debug/createGame.js');
const { CommandError } = await import('../js/debug/errors.js');
const { canEquip } = await import('../js/debug/setup.js');
const { createMemoryStore } = await import('../js/debug/snapshots.js');
const { readValues } = await import('../js/debug/values.js');
const { STATUS } = await import('../js/rules/battleRules.js');
const { getHealing, planTurn } = await import('../js/rules/strategy.js');
const { createBattleSim } = await import('../js/sim/battleSim.js');
const { createSimulator } = await import('../js/sim/simulator.js');
const { getInterval, summarize } = await import('../js/sim/summary.js');
const { createRng } = await import('../js/utils/random.js');

const TEAM = 3; // 三只灯笼
const HERB = 99; // 止血草
const HEAL = 296; // 观音咒，用来治疗
const contexts = state.contexts; // 模拟器会换成不绘制的，之后要换回来
const realRandom = Math.random;

const layer = { ...contexts };
const setUpParty = () => {
  Object.assign(state, { currentMode: 'game', uiMode: 'operate', isPaused: false, needToFadeIn: false, sceneId: 1, mx: 20, my: 20, mhalf: 0,
    ownItems: [HERB, HERB], money: 100, wNumMusic: 0, wNumBattleMusic: 0, battlefieldId: 1, collectValue: 0 });
  state.party = [0, 1].map((index) => Object.assign(state.roles[index], { type: 'role', index, level: 1, hp: 200, maxHp: 200, mp: 100, maxMp: 100, status: {}, poisons: [] }));
};

let offs = [];
beforeEach(() => {
  offs = [];
  state.contexts = { ...layer };
  setUpParty();
});
afterEach(() => {
  Math.random = realRandom;
  battle.setAutoPlay(null);
  field.running = false;
  field.showCommandUI = false;
  offs.forEach((off) => off());
});

const until = async (condition) => {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${condition}`);
    await new Promise(setImmediate);
  }
};
const forAll = (strategy) => Object.fromEntries([0, 1, 2].map((index) => [index, strategy]));
const makeJob = (schemes, rest = {}) => ({ save: createSaveData(), patch: [], teamId: TEAM, battlefieldId: 1, isBoss: false, seed: 7, count: 20, schemes, ...rest });
const attack = { changes: [], strategies: forAll({ action: 'attack' }) };

// ---- 自动出招 ----

const plan = (strategy, { players = {}, enemies = [30, 5, 0], status = {} } = {}) => {
  const team = state.party.map((role, i) => ({ index: role.index, hp: 200, maxHp: 200, mp: 100, magics: [], ...players[i] }));
  team.forEach((player) => { state.roles[player.index].status = status[player.index] ?? {}; });
  return planTurn({ players: team, enemies: enemies.map((hp) => ({ hp })), data: state }, () => strategy);
};

test('打法：按站位从头打，或先打体力最少的；倒下的敌人不选', () => {
  assert.deepEqual(plan({ action: 'attack' }).map(({ type, target }) => [type, target]), [['attack', 0], ['attack', 0]]);
  assert.deepEqual(plan({ action: 'attack', target: 'weakest' })[0], { type: 'attack', target: 1 });
  assert.equal(plan({ action: 'attack' }, { enemies: [0, 9] })[0].target, 1);
});

test('打法：不能操作的队员交给系统决定', () => {
  assert.deepEqual(plan({ action: 'defend' }, { players: { 0: { hp: 0 } } }), [null, { type: 'defend' }]);
  assert.equal(plan({ action: 'defend' }, { status: { 1: { [STATUS.sleep]: 2 } } })[1], null);
});

test('打法：放威力最大且真气够用的仙术，不够或被封时普通攻击', () => {
  const magics = state.items.flatMap((item, id) => (id >= 295 && id <= 397 ? [{ id, ...state.magics[item.roleId] }] : []))
    .filter((magic) => [0, 1, 2, 3].includes(magic.wType) && magic.wCostMP > 1 && magic.wBaseDamage > 0 && magic.wBaseDamage < 0x8000);
  const weak = magics.reduce((a, b) => (a.wBaseDamage < b.wBaseDamage ? a : b));
  const strong = magics.reduce((a, b) => (a.wBaseDamage > b.wBaseDamage ? a : b));
  const players = { 0: { magics: [weak.id, strong.id], mp: strong.wCostMP } };
  assert.equal(plan({ action: 'strongest' }, { players })[0].magicId, strong.id);
  assert.equal(plan({ action: 'strongest' }, { players: { 0: { ...players[0], mp: 0 } } })[0].type, 'attack');
  assert.equal(plan({ action: weak.id }, { players })[0].magicId, weak.id);
  assert.equal(plan({ action: strong.id })[0].type, 'attack'); // 没有学会
  assert.equal(plan({ action: 'strongest' }, { players, status: { 0: { 3: 2 } } })[0].type, 'attack');
});

test('打法：体力低时救治，同一个人不重复救，药不会多用', () => {
  assert.ok(getHealing(HERB, state).amount > 0);
  const players = { 0: { hp: 20 }, 1: { hp: 150 } };
  const actions = plan({ action: 'attack', healBelow: 50 }, { players });
  assert.deepEqual(actions[0], { type: 'useItem', itemId: HERB, target: 0 });
  assert.equal(actions[1].type, 'attack');
  assert.equal(plan({ action: 'attack', healBelow: 0 }, { players })[0].type, 'attack');
  state.ownItems = [HERB];
  const both = plan({ action: 'attack', healBelow: 50 }, { players: { 0: { hp: 20 }, 1: { hp: 30 } } });
  assert.deepEqual(both.map(({ type }) => type), ['useItem', 'attack']);
});

test('打法：会治疗的先用仙术，留着药', () => {
  assert.ok(getHealing(HEAL, state).amount > 0);
  const [action] = plan({ action: 'attack', healBelow: 50 }, { players: { 0: { magics: [HEAL] }, 1: { hp: 30 } } });
  assert.deepEqual(action, { type: 'magic', magicId: HEAL, target: 1 });
});

// ---- 批量模拟 ----

test('模拟：同样的种子结果相同，与先后次序、分几批打都无关', async () => {
  const sim = createBattleSim();
  const job = makeJob([attack, { changes: [], strategies: forAll({ action: 'strongest', healBelow: 50 }) }]);
  const whole = await sim.run(job, 0, 0, 12);
  await sim.run(job, 1, 0, 5);
  const parts = [...await sim.run(job, 0, 6, 6), ...await sim.run(job, 0, 0, 6)];
  assert.deepEqual([...parts.slice(6), ...parts.slice(0, 6)], whole);
  assert.ok(new Set(whole.map((fight) => JSON.stringify(fight))).size > 6, '不同的种子应有不同的过程');
  assert.notDeepEqual(await createBattleSim().run({ ...job, seed: 1000 }, 0, 0, 12), whole);
});

test('模拟：与带画面的真实战斗逐场一致', async () => {
  const job = makeJob([attack]);
  const simulated = await createBattleSim().run(job, 0, 0, 5);
  state.contexts = { ...layer };
  const real = [];
  offs.push(onProbe('battleDecided', () => { real.push([field.turn, ...battle.players.map(({ hp }) => hp)]); }));
  for (let i = 0; i < 5; i++) {
    applySaveData(job.save);
    Object.assign(state, { battlefieldId: 1, currentMode: 'game', needToFadeIn: true });
    Math.random = createRng(job.seed + i);
    battle.setAutoPlay(() => ({ action: 'attack' }));
    let isEnded = false;
    battle.start(TEAM, 0, 1).then(() => { isEnded = true; });
    await until(() => { confirmPanel(); return isEnded; });
  }
  assert.deepEqual(real, simulated.map(({ turns, party }) => [turns, ...party.map(({ hp }) => hp)]));
});

test('模拟：方案可以换装备、改数值、改原版数据，互不影响', async () => {
  const sim = createBattleSim();
  const config = state.items[loadEnemyTeam(TEAM)[0]].roleId;
  const weapon = state.items.findIndex((_, id) => id > 166 && canEquip(id, 0, 3, state));
  const schemes = [
    attack,
    { ...attack, changes: [{ key: 'role 0 equip3', value: weapon }, { key: 'role 0 attackStrength', value: 900 }] },
    { ...attack, changes: [{ key: `data enemy ${config} wHealth`, value: 1 }] },
    { ...attack, changes: [{ key: 'party', value: '0,1,2' }, { key: 'item 100', value: 5 }] }
  ];
  const job = makeJob(schemes);
  const results = [];
  for (let i = 0; i < schemes.length; i++) results.push(summarize(await sim.run(job, i, 0, 20)));
  const [plain, armed, weakened, joined] = results;
  assert.ok(armed.turns.average < plain.turns.average);
  assert.ok(weakened.turns.average < plain.turns.average);
  assert.equal(joined.members.length, 3);
  assert.deepEqual(summarize(await sim.run(job, 0, 0, 20)), plain);
  assert.equal(results[0].total, 20);
  await assert.rejects(sim.run(makeJob([{ ...attack, changes: [{ key: 'role 0 equip3', value: HERB }] }]), 0, 0, 1), CommandError);
});

test('统计：胜率、置信区间与分布', () => {
  const fight = (outcome, turns, hp) => ({ outcome, turns, party: [{ index: 0, hp, maxHp: 100, mp: 10 }], items: [[HERB, 1]] });
  const summary = summarize([fight('won', 3, 100), fight('won', 5, 40), fight('lost', 9, 0), fight('stopped', 2, 90)]);
  assert.deepEqual([summary.won, summary.lost, summary.other, summary.winRate], [2, 1, 1, 0.5]);
  assert.deepEqual([summary.turns.average, summary.hpRate.average, summary.hpCounts[4], summary.hpCounts[9]], [4, 0.7, 1, 1]);
  assert.deepEqual(summary.items, [{ id: HERB, average: 1 }]);
  const [low, high] = getInterval(50, 100);
  assert.ok(low > 0.4 && low < 0.41 && high > 0.59 && high < 0.6);
  assert.deepEqual(getInterval(0, 0), [0, 1]);
  assert.equal(summarize([]).turns, null);
});

// ---- 后台线程的管理 ----

test('后台线程：转交进度，停止后重新启动，出错时说明原因', async () => {
  const workers = [];
  const simulator = createSimulator(() => {
    const worker = { sent: [], isStopped: false, postMessage(message) { worker.sent.push(message.type); }, terminate() { worker.isStopped = true; } };
    workers.push(worker);
    return worker;
  }, () => ({}));
  const progress = [];
  const run = () => simulator.run({}, (...args) => progress.push(args));

  const first = run();
  assert.throws(() => run(), CommandError);
  workers[0].onmessage({ data: { type: 'progress', schemeIndex: 1, fights: ['a'] } });
  workers[0].onmessage({ data: { type: 'done' } });
  assert.equal(await first, true);
  assert.deepEqual(progress, [[1, ['a']]]);

  const second = run();
  simulator.stop();
  assert.equal(await second, false);
  assert.equal(workers[0].isStopped, true);
  assert.deepEqual(workers[0].sent, ['init', 'run', 'run']);

  const third = run();
  workers[0].onmessage({ data: { type: 'done' } }); // 旧线程迟到的消息不算数
  workers[1].onmessage({ data: { type: 'error', message: '坏了' } });
  await assert.rejects(third, /坏了/);
});

// ---- 沙盒 ----

function createSandboxGame() {
  Script.init(scriptCodes, { battle, audio: { playSound() {} }, screen: { canWalk: () => 0, checkNeedDraw() {}, update() {} },
    ui: { talk: new Proxy({}, { get: () => () => {} }) }, clock: { wait: async () => {} } });
  return createGame({
    state, timing: { speed: 1 }, builtInSaves: 5, snapshotStore: createMemoryStore(), setGate() {}, redraw() {}, setRolePos() {}, async fadeIn() { state.needToFadeIn = false; },
    getLive: () => ({ battle: field.running ? { field, players: battle.players, enemies: battle.enemies } : null }),
    onProbe: (type, listener) => { const off = onProbe(type, listener); offs.push(off); return off; },
    isScriptRunning: () => false, createSave: createSaveData, restoreSave: applySaveData,
    hasTeam: (id) => id < 380, battlefieldCount: () => loadBattleFields().length,
    startBattle: (teamId, isBoss) => battle.start(teamId, 0, isBoss ? 0 : 1), setAutoPlay: battle.setAutoPlay, setBattleResult: battle.setBattleResult
  });
}
const readAll = () => [...readValues(state, null)];
const getSandbox = (game) => game.read((_state, live) => live.sandbox);

test('沙盒：自动打完后回到开战之前，修改的清单还在', async () => {
  const game = createSandboxGame();
  await game.run('setValue', { key: 'money', value: 500 });
  const before = readAll();
  const config = state.items[loadEnemyTeam(TEAM)[0]].roleId;
  const health = loadEnemies()[config].wHealth;
  await game.run('startBattle', { teamId: TEAM, battlefieldId: 2, strategies: forAll({ action: 'attack' }), changes: [{ key: `data enemy ${config} wHealth`, value: 5 }, { key: 'role 0 hp', value: 150 }] });
  assert.deepEqual(getSandbox(game), { teamId: TEAM, isAuto: true, willReturn: true });
  assert.equal(battle.enemies[0].maxHp, 5);
  assert.equal(state.battlefieldId, 2);
  await until(() => { confirmPanel(); return getSandbox(game) === null; });
  assert.deepEqual(readAll(), before);
  assert.equal(state.battlefieldId, 1);
  assert.equal(loadEnemies()[config].wHealth, health);
  assert.deepEqual(game.read((_state, live) => live.getEdits()), [{ key: 'money', from: 100, to: 500 }]);
  assert.equal(game.whyNot('startBattle'), null);
});

test('沙盒：自己打到一半可以不打了', async () => {
  const game = createSandboxGame();
  const before = readAll();
  await game.run('startBattle', { teamId: TEAM });
  assert.equal(getSandbox(game).isAuto, false);
  await until(() => field.showCommandUI);
  await assert.rejects(game.run('startBattle', { teamId: TEAM }), CommandError);
  battle.onInput('a');
  await until(() => field.phase === 'action');
  await game.run('stopBattle');
  await until(() => getSandbox(game) === null);
  assert.deepEqual(readAll(), before);
  assert.equal(state.currentMode, 'game');
});

test('沙盒：可以留下打赢的结果；布置有误时不开战', async () => {
  const game = createSandboxGame();
  await assert.rejects(game.run('startBattle', { teamId: TEAM, changes: [{ key: 'role 0 hp', value: 9999 }] }), CommandError);
  assert.equal(getSandbox(game), null);
  await assert.rejects(game.run('startBattle', { teamId: 9999 }), CommandError);
  await assert.rejects(game.run('setAutoPlay', { strategies: null }), CommandError);
  state.roles[0].attackStrength += 500;
  await game.run('startBattle', { teamId: TEAM, strategies: forAll({ action: 'attack' }), isReturning: false });
  await until(() => { confirmPanel(); return getSandbox(game) === null; });
  state.roles[0].attackStrength -= 500;
  assert.ok(state.money > 100);
});

test('沙盒：结算时点“不打了”，不会影响下一场', async () => {
  const game = createSandboxGame();
  await game.run('startBattle', { teamId: TEAM, changes: [{ key: 'role 0 attackStrength', value: 999 }], strategies: forAll({ action: 'attack' }) });
  await until(() => field.phase === 'end' || getSandbox(game) === null);
  await game.run('stopBattle');
  await until(() => { confirmPanel(); return getSandbox(game) === null; });

  const results = [];
  const off = game.on('battleDecided', ({ result }) => results.push(result));
  await game.run('startBattle', { teamId: TEAM, changes: [{ key: 'role 0 maxHp', value: 999 }, { key: 'role 0 hp', value: 999 }], strategies: forAll({ action: 'attack' }) });
  await until(() => { confirmPanel(); return getSandbox(game) === null; });
  off();
  assert.deepEqual(results, [3]); // 3 为打赢
});
