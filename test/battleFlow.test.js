// 战斗流程测试：用原版数据打真实的战斗，只替换画布与等待时间
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import './helpers/battleEnv.js';

const { state } = await import('../js/engine/state.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes } = await import('../js/engine/command.js');
const battle = await import('../js/battle/battle.js');
const { field } = await import('../js/battle/field.js');
const { loadEnemyTeam } = await import('../js/battle/battleData.js');

const realRandom = Math.random;
const { enemies, players } = battle;

beforeEach(() => {
  Script.init(scriptCodes, { battle, audio: { playSound() {} }, screen: { canWalk: () => 0, checkNeedDraw() {}, update() {} },
    ui: { talk: new Proxy({}, { get: () => () => {} }) }, clock: { wait: async () => {} } });
  Object.assign(state, { currentMode: 'game', needToFadeIn: true, ownItems: [], money: 0, wNumMusic: 0, wNumBattleMusic: 0, battlefieldId: 1 });
  state.party = [state.roles[0], state.roles[1]].map((role, index) => Object.assign(role, {
    type: 'role', index, hp: 500, maxHp: 500, mp: 300, maxMp: 300, status: {}, poisons: [], fleeRate: 100
  }));
});
afterEach(() => {
  Math.random = realRandom;
  field.running = false; // 用例失败时也要停下战斗循环，否则进程不会退出
});

const until = async (condition) => { while (!condition()) await new Promise(setImmediate); };

// 打一回合：第一人执行 action，其余人防御；敌人打不死也打不动人，便于观察一个行动的效果
async function playTurn(action) {
  const turn = field.turn;
  players.forEach((player, i) => { player.lastAction = i === 0 ? action : { type: 'defend' }; });
  for (const _ of players) battle.onInput('r');
  await until(() => !field.running || (field.phase === 'select' && field.turn > turn));
}

// 返回 { result }，result 在战斗结束后才有结果
async function begin(teamId, fleeScriptId) {
  const result = battle.start(teamId, 0, fleeScriptId);
  await until(() => field.showCommandUI);
  const harmless = { hp: 9000, maxHp: 9000, attackStrength: 0, wMagic: 0, wScriptOnReady: 0, wScriptOnTurnStart: 0, wScriptOnBattleEnd: 0 };
  enemies.forEach((enemy) => Object.assign(enemy, harmless));
  return { result };
}

const losses = () => enemies.map((enemy) => 9000 - enemy.hp);
const TEAM = (() => { // 任取一支三人以上的敌队
  for (let id = 1; ; id++) if (loadEnemyTeam(id).length >= 3) return id;
})();
const MAGIC = { heal: 296, windStorm: 314, swordArray: 346, warGod: 351, drunkGod: 370, slipAway: 392, throwMoney: 394 };
const cast = (magicId, target = 0) => playTurn({ type: 'magic', magicId, target });

test('逃跑成功返回“逃跑”，剧情据此走逃跑分支', async () => {
  const { result } = await begin(TEAM, 40089);
  Math.random = () => 0;
  await playTurn({ type: 'flee' });
  assert.equal(await result, 0xFFFF);
});

test('首领战不能逃跑，“金蝉脱壳”也不行', async () => {
  const { result } = await begin(TEAM, 0);
  Math.random = () => 0;
  await playTurn({ type: 'flee' });
  assert.equal(field.running, true);
  await scriptCodes[0x3A].func(0, 0, 0, { battle });
  assert.equal(field.running, true);
  await battle.setBattleResult(1);
  assert.equal(await result, 1);
});

test('“金蝉脱壳”逃离普通战斗，之后不再画战场', async () => {
  const { result } = await begin(TEAM, 40089);
  await cast(MAGIC.slipAway);
  assert.equal(await result, 0xFFFF);
  assert.equal(state.currentMode, 'game');
});

test('敌人逃走不算我方逃跑，剧情照常继续', async () => {
  const { result } = await begin(TEAM, 40089);
  await battle.enemyEscapeAnim();
  assert.equal(await result, 0);
});

test('战场类与召唤类法术伤害全体敌人', async () => {
  const { result } = await begin(TEAM);
  for (const magicId of [MAGIC.swordArray, MAGIC.warGod]) {
    const before = losses();
    await cast(magicId);
    losses().forEach((loss, i) => assert.ok(loss > before[i], `${magicId} 应伤到第 ${i} 个敌人`));
  }
  await battle.setBattleResult(0);
  await result;
});

test('风卷残云把敌人吹退后归位，只造成正常伤害', async () => {
  const { result } = await begin(TEAM);
  const positions = () => enemies.map(({ x, y }) => [x, y]);
  const before = positions();
  let farthest = 0;
  const watcher = setInterval(() => { farthest = Math.max(farthest, before[0][0] - enemies[0].x); });
  await cast(MAGIC.windStorm);
  clearInterval(watcher);
  assert.ok(farthest > 10, '播放期间敌人应明显后退');
  assert.deepEqual(positions(), before);
  losses().forEach((loss) => assert.ok(loss > 0 && loss < 9000));
  await battle.setBattleResult(0);
  await result;
});

test('酒神：耗一壶酒与全部真气，伤害随真气而定；没有酒则施法失败', async () => {
  const { result } = await begin(TEAM);
  state.ownItems = [86];
  await cast(MAGIC.drunkGod);
  assert.deepEqual([state.ownItems, state.roles[0].mp, players[0].mp], [[], 0, 0]);
  assert.equal(state.magics[state.items[MAGIC.drunkGod].roleId].wBaseDamage, 299 * 8);
  losses().forEach((loss) => assert.ok(loss > 500));

  const before = losses();
  state.roles[0].mp = players[0].mp = 300;
  await cast(MAGIC.drunkGod);
  assert.deepEqual(losses(), before, '没有酒时不出招');
  assert.equal(players[0].mp, 299);
  await battle.setBattleResult(0);
  await result;
});

test('乾坤一掷：伤害随花掉的钱而定，至多 5000 文', async () => {
  const { result } = await begin(TEAM);
  state.money = 6000;
  await cast(MAGIC.throwMoney);
  assert.equal(state.money, 1000);
  assert.equal(state.magics[state.items[MAGIC.throwMoney].roleId].wBaseDamage, 2000);
  losses().forEach((loss) => assert.ok(loss > 500));
  await battle.setBattleResult(0);
  await result;
});

test('治疗法术作用于目标，不作用于施法者', async () => {
  const { result } = await begin(TEAM);
  for (const player of players) player.hp = state.roles[player.index].hp = 100;
  await cast(MAGIC.heal, 1);
  assert.equal(players[0].hp <= 100, true);
  assert.ok(players[1].hp >= 175);
  await battle.setBattleResult(0);
  await result;
});

test('敌人中毒每回合掉血，三尸蛊毒逐回合加重', async () => {
  const { result } = await begin(TEAM);
  enemies[0].poisons = [551]; // 赤毒：每回合 7 点
  enemies[1].poisons = [555]; // 三尸蛊毒：第二回合起连续发作三次
  const history = [];
  for (let turn = 0; turn < 6; turn++) {
    await playTurn({ type: 'defend' });
    history.push(losses().slice(0, 2));
  }
  assert.deepEqual(history.map(([loss]) => loss), [7, 14, 21, 28, 35, 42]);
  assert.deepEqual(history.map(([, loss]) => loss), [0, 111, 333, 666, 666, 666]);
  assert.deepEqual(enemies[1].poisons, [], '发作完毕后毒性解除');
  await battle.setBattleResult(0);
  await result;
});

test('战斗中只有消耗品会用掉', async () => {
  const { result } = await begin(TEAM);
  state.ownItems = [62, 263]; // 圣灵符、风灵珠
  await playTurn({ type: 'useItem', itemId: 263, target: 0 });
  assert.deepEqual(state.ownItems, [62, 263]);
  await playTurn({ type: 'useItem', itemId: 62, target: 0 });
  assert.deepEqual(state.ownItems, [263]);
  await battle.setBattleResult(0);
  await result;
});
