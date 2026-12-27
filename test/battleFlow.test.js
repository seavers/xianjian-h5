// 战斗流程测试：用原版数据打真实的战斗，只替换画布与等待时间
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import './helpers/battleEnv.js';

const { state } = await import('../js/engine/state.js');
const { onProbe } = await import('../js/engine/probe.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes, setRoleGroup } = await import('../js/engine/command.js');
const battle = await import('../js/battle/battle.js');
const { field } = await import('../js/battle/field.js');
const { loadEnemies, loadEnemySlots } = await import('../js/battle/battleData.js');
const { confirmPanel } = await import('../js/battle/victoryView.js');
const { screens } = await import('../js/ui/screenStack.js');
const { UseItemMenu } = await import('../js/ui/useItemMenu.js');

const realRandom = Math.random;
const { enemies, players } = battle;
const talkCalls = [];

beforeEach(() => {
  talkCalls.length = 0;
  Script.init(scriptCodes, { battle, audio: { playSound() {} }, screen: { canWalk: () => 0, checkNeedDraw() {}, update() {} },
    ui: { talk: new Proxy({}, { get: (_, name) => (...args) => { talkCalls.push([name, ...args]); } }) }, clock: { wait: async () => {} } });
  Object.assign(state, { currentMode: 'game', needToFadeIn: true, ownItems: [], money: 0, wNumMusic: 0, wNumBattleMusic: 0, battlefieldId: 1, collectValue: 0 });
  state.party = [state.roles[0], state.roles[1]].map((role, index) => Object.assign(role, {
    type: 'role', index, hp: 500, maxHp: 500, mp: 300, maxMp: 300, status: {}, poisons: [], fleeRate: 100
  }));
});
afterEach(() => {
  Math.random = realRandom;
  field.showCommandUI = false;
  field.running = false; // 用例失败时也要停下战斗循环，否则进程不会退出
});

const until = async (condition) => {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${condition}`);
    await new Promise(setImmediate);
  }
};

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
  const harmless = { hp: 9000, wAttackEquivItem: 0, maxHp: 9000, attackStrength: 0, wMagic: 0, wScriptOnReady: 0, wScriptOnTurnStart: 0, wScriptOnBattleEnd: 0 };
  enemies.forEach((enemy) => Object.assign(enemy, harmless));
  return { result };
}

const freezeEnemies = () => enemies.forEach((enemy) => { enemy.status = { 1: 99 }; }); // 定身，不再行动
const losses = () => enemies.map((enemy) => 9000 - enemy.hp);
const TEAM = (() => { // 任取一支三人以上的敌队
  for (let id = 1; ; id++) if (loadEnemySlots(id).filter(Boolean).length >= 3 && !loadEnemySlots(id).includes(0)) return id;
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
  freezeEnemies();
  for (const player of players) player.hp = state.roles[player.index].hp = 100;
  await cast(MAGIC.heal, 1);
  assert.equal(players[0].hp, 100);
  assert.equal(players[1].hp, 175, '只回复脚本给的 75 点，不再额外加灵力');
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

test('我方中三尸蛊毒同样逐回合发作，换队伍时解除', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  roleOf(0).poisons = [555];
  const history = [];
  for (let turn = 0; turn < 6; turn++) {
    await playTurn({ type: 'defend' });
    history.push(roleOf(0).hp);
  }
  assert.deepEqual(history, [500, 500, 499, 497, 494, 294], '前两回合潜伏，最后一次最重');
  assert.deepEqual(roleOf(0).poisons, [], '发作完毕后毒性解除');
  await finish(result);

  roleOf(0).poisons = [551];
  setRoleGroup(1, 0, 0);
  assert.deepEqual(roleOf(0).poisons, []);
});

// 换上装备，从菜单选攻击或合击打一回合，返回各敌人损失的体力，以及是否需要先选一个敌人；随机数固定，便于比较
async function hitWith(equipments, menuKey = 'up') {
  roleOf(0).equipments = equipments;
  freezeEnemies();
  enemies.forEach((enemy) => { enemy.hp = 9000; });
  Math.random = () => 0.5;
  const turn = field.turn;
  battle.onInput(menuKey);
  battle.onInput('blank');
  const needsTarget = field.menuState.endsWith('target');
  if (needsTarget) battle.onInput('blank');
  players[1].lastAction = { type: 'defend' };
  if (field.phase === 'select') battle.onInput('r'); // 合击不需要第二人再下指令
  await until(() => field.phase === 'select' && field.turn > turn);
  return { hits: losses(), needsTarget };
}

test('鞭子打全体，双剑连打两次，玄冥宝刀两者兼有', async () => {
  const { result } = await begin(TEAM);
  const role = roleOf(0);
  const { equipments, attackStrength } = role;
  role.attackStrength = 2000; // 盖过不同武器的武术加成，只比较次数与范围
  const attack = async (weapon) => {
    const { hits, needsTarget } = await hitWith({ 3: weapon });
    return { loss: hits[0], hurtCount: hits.filter((loss) => loss > 0).length, needsTarget };
  };

  const [single, dual, sweep, dualSweep] = [await attack(0), await attack(170), await attack(163), await attack(187)];
  assert.deepEqual([single, dual, sweep, dualSweep].map(({ hurtCount }) => hurtCount), [1, 1, enemies.length, enemies.length]);
  assert.deepEqual([single, dual, sweep, dualSweep].map(({ needsTarget }) => needsTarget), [true, true, false, false]);
  assert.ok(Math.abs(dual.loss / single.loss - 2) < 0.05, `连击约为两倍：${single.loss} → ${dual.loss}`);
  assert.ok(dualSweep.loss > sweep.loss * 1.8, `全体连击：${sweep.loss} → ${dualSweep.loss}`);

  Object.assign(role, { equipments, attackStrength });
  await finish(result);
});

test('装备灵珠后，合击改用灵珠的法术', async () => {
  const { result } = await begin(TEAM);
  const role = roleOf(0);
  const { equipments } = role;
  const costOf = (magicId) => state.magics[state.items[magicId].roleId].wCostMP;

  let { hits, needsTarget } = await hitWith({}, 'right');
  assert.deepEqual(hits.map((loss) => loss > 0), enemies.map((_, i) => i === 0), '合体气功只打一个');
  assert.equal(needsTarget, true);
  assert.equal(role.hp, 500 - costOf(386));

  role.hp = players[0].hp = 500;
  ({ hits, needsTarget } = await hitWith({ 5: 263 }, 'right')); // 风灵珠：风神，打全体
  assert.equal(needsTarget, false);
  assert.ok(hits.every((loss) => loss > 0));
  assert.equal(role.hp, 500 - costOf(315));

  role.equipments = equipments;
  await finish(result);
});

test('R 键重复上回合的合击，不用再选；只剩一人健康时改为普通攻击', async () => {
  const { result } = await begin(TEAM);
  const role = roleOf(0);
  const { equipments } = role;
  const cost = state.magics[state.items[386].roleId].wCostMP;
  await hitWith({}, 'right');
  const repeat = async () => {
    const turn = field.turn;
    enemies.forEach((enemy) => { enemy.hp = 9000; });
    battle.onInput('r');
    await until(() => field.phase === 'select' && field.turn > turn);
  };

  await repeat();
  assert.deepEqual([role.hp, roleOf(1).hp], [500 - cost * 2, 500 - cost * 2]);
  assert.ok(losses()[0] > 0);

  roleOf(1).status = { 3: 99 }; // 队友被封，不能合击
  await repeat();
  assert.deepEqual([role.hp, roleOf(1).hp], [500 - cost * 2, 500 - cost * 2], '普通攻击不耗体力');
  assert.ok(losses()[0] > 0);

  role.equipments = equipments;
  await finish(result);
});

// 记录 action 期间画到人物层的贴图，每次清屏算新的一帧
async function recordFrames(action) {
  const { main } = state.contexts;
  const frames = [[]];
  main.clearRect = () => { frames.push([]); };
  main.drawImage = (image, x, y) => { frames.at(-1).push({ size: `${image.width}x${image.height}`, x: x + image.width / 2, y: y + image.height }); };
  try {
    await action();
  } finally {
    main.clearRect = main.drawImage = () => {};
  }
  return frames;
}

test('普通攻击有刀光：单体划过目标，鞭子在每个敌人身上，图案随武器而变', async () => {
  const { result } = await begin(TEAM);
  const { equipments } = roleOf(0);
  const flashes = async (weapon, size) => {
    const frames = await recordFrames(() => hitWith({ 3: weapon }));
    return frames.map((frame) => frame.filter((image) => image.size === size)).filter((frame) => frame.length > 0);
  };

  const slash = (await flashes(0, '62x63')).map(([{ x, y }]) => [x, y]);
  assert.deepEqual([...new Set(slash.map(String))].map((point) => point.split(',')[0] - enemies[0].x), [0, -16, -32]);
  assert.equal(slash.at(-1)[1] - slash[0][1], 32);

  roleOf(0).equipments = { 3: 163 };
  battle.refreshPlayerSprite(0);
  const sweep = await flashes(163, '90x63');
  assert.ok(sweep.length >= 3);
  const toKeys = (points) => points.map(({ x, y }) => `${x},${y}`).sort();
  sweep.forEach((frame) => assert.deepEqual(toKeys(frame), toKeys(enemies)));

  roleOf(0).equipments = equipments;
  await finish(result);
});

test('召唤时神将代替全队出场，结算后离场，全队归位', async () => {
  const { result } = await begin(TEAM);
  const { equipments } = roleOf(0);
  const GOD = '203x138'; // 风神
  const positions = () => players.map(({ x, y, currentFrame }) => [x, y, currentFrame]);
  const before = positions();
  const isPlayerDrawn = (frame) => frame.some(({ x, y }) => x === before[1][0] && y === before[1][1]);

  const frames = await recordFrames(() => hitWith({ 5: 263 }, 'right'));
  const withGod = frames.filter((frame) => frame.some(({ size }) => size === GOD));
  assert.ok(withGod.length > 24);
  withGod.forEach((frame) => {
    assert.equal(isPlayerDrawn(frame), false);
    assert.deepEqual(frame.filter(({ size }) => size === GOD).map(({ x, y }) => [x, y]), [[240 - 16, 165 + 16]]);
  });
  assert.ok(isPlayerDrawn(frames.at(-1)));
  assert.deepEqual(positions(), before);
  assert.ok(losses().every((loss) => loss > 0));

  roleOf(0).equipments = equipments;
  await finish(result);
});

test('濒死的队员不能参与合击：菜单拒绝，体力恢复后可用', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  players[1].hp = roleOf(1).hp = 99;
  battle.onInput('right');
  assert.equal(field.selectedAction, 0);
  players[1].hp = roleOf(1).hp = 100;
  battle.onInput('right');
  battle.onInput('blank');
  assert.equal(field.menuState, 'coop_target');
  await finish(result);
});

// 施法闪光与队员的底边中点重合，叠在其上；返回每次画闪光时的位置
const findAuras = (frames, size) => frames.flatMap((frame) => frame.filter((image, i) =>
  image.size === size && frame.slice(0, i).some(({ x, y }) => x === image.x && y === image.y))).map(({ x, y }) => `${x},${y}`);

test('施法时只有施法者身上有闪光，召唤时没有', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  const getAuras = async (magicId) => findAuras(await recordFrames(() => cast(magicId)), '57x66');

  const auras = await getAuras(MAGIC.windStorm);
  assert.ok(auras.length >= 10);
  assert.deepEqual([...new Set(auras)], [`${players[0].x - 10},${players[0].y - 4}`]);
  assert.deepEqual(await getAuras(MAGIC.warGod), []);
  await finish(result);
});

test('0x92：施法后全队发亮，再复位', async () => {
  const { result } = await begin(TEAM);
  const before = players.map(({ x, y, currentFrame }) => [x, y, currentFrame]);
  roleOf(0).hp = 50; // 脚本改了体力，战斗成员在发亮之后才更新
  const auras = findAuras(await recordFrames(() => scriptCodes[0x92].func(2, 0, 0, { battle })), '56x69');
  assert.ok(auras.length >= 10, '第二名队员的施法闪光');
  before[0][2] = 1; // 濒死的姿势
  assert.deepEqual(players.map(({ x, y, currentFrame }) => [x, y, currentFrame]), before);
  assert.ok(players.every(({ filter }) => filter === undefined));
  await finish(result);
});

test('战斗造型随武器改变，变身优先于武器', async () => {
  const role = roleOf(0);
  const { equipments } = role;
  role.equipments = { 3: 163 };
  const { result } = await begin(TEAM);
  assert.equal(players[0].spriteNum, 6);
  role.tempEffects = { battleSprite: 5 };
  battle.refreshPlayerSprite(0);
  assert.equal(players[0].spriteNum, 5);
  role.equipments = equipments;
  await finish(result);
});

test('装备寿葫芦每回合回复体力与真气各 20，不算中毒，换下即失效', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  const role = roleOf(0);
  const originalEquipments = role.equipments;
  role.equipments = { 5: 269 };
  const setVitals = (hp, mp) => [role, players[0]].forEach((target) => Object.assign(target, { hp, mp }));
  const vitals = () => [role.hp, role.mp, players[0].hp, players[0].mp];

  setVitals(100, 50);
  await playTurn({ type: 'defend' });
  assert.deepEqual(vitals(), [120, 70, 120, 70]);
  assert.deepEqual([role.poisons, role.poisonScripts], [[], {}]);

  role.poisons = [551]; // 赤毒每回合扣 7 点，与回复互不影响
  await playTurn({ type: 'defend' });
  assert.deepEqual(vitals(), [133, 90, 133, 90]);
  role.poisons = [];

  setVitals(490, 295);
  await playTurn({ type: 'defend' });
  assert.deepEqual(vitals(), [500, 300, 500, 300], '不超过上限');

  setVitals(100, 50);
  role.equipments = {};
  await playTurn({ type: 'defend' });
  assert.deepEqual(vitals(), [100, 50, 100, 50]);
  role.equipments = originalEquipments;
  await finish(result);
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

// ---- 敌人的能力、状态与特殊道具 ----

const finish = async (result) => { await battle.setBattleResult(0); await result; };
const roleOf = (index) => state.roles[index];
const setHp = (index, hp) => { roleOf(index).hp = players[index].hp = hp; };
const giveStatus = (index, id, rounds) => { roleOf(index).status = { ...roleOf(index).status, [id]: rounds }; };
const STATUS = { confused: 0, paralyzed: 1, sleep: 2, silence: 3, puppet: 4, protect: 6, haste: 7 };
// 让第 index 个敌人用指定的脚本执行一条指令
const runAsEnemy = (code, params, index = 0) => scriptCodes[code].func.call(enemies[index], ...params, { battle, type: 'enemy' });

test('敌人带着原版的抗性、双动与附带效果上场，空站位保留', async () => {
  const result = battle.start(44, 0, 1); // 0,469,0,0,0：一个敌人站在五人队的第二位
  await until(() => field.showCommandUI);
  assert.deepEqual(enemies.map((enemy) => enemy.objId || 0), [0, 469, 0, 0, 0]);
  const cfg = loadEnemies()[enemies[1].id];
  for (const key of ['wElemResistance', 'wPoisonResistance', 'wDualMove', 'wAttackEquivItem', 'wAttackEquivItemRate', 'wCollectValue', 'wCallSound']) {
    assert.deepEqual(enemies[1][key], cfg[key], key);
  }
  await finish(result);
});

test('敌方法术执行脚本：鬼降使人昏睡，没有基础伤害的法术不会伤人', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  Object.assign(enemies[0], { status: {}, wMagic: 303, wMagicRate: 10 }); // 基础伤害记为 -999
  Math.random = () => 0; // 选中第一个人，几率判定全部成立
  await playTurn({ type: 'defend' });
  assert.deepEqual(roleOf(0).status, { [STATUS.sleep]: 2 }, '三回合，已过一回合');
  assert.deepEqual(players.map(({ hp }) => hp), [499, 500], '脚本固定扣 1 点');
  assert.equal(players[0].currentFrame, 1, '昏睡时蹲下');
  await finish(result);
});

test('法术编号为 0xFFFF 的敌人这一回合什么也不做', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  Object.assign(enemies[0], { status: {}, wMagic: 0xFFFF, wMagicRate: 10, attackStrength: 999 });
  await playTurn({ type: 'defend' });
  assert.deepEqual(players.map(({ hp }) => hp), [500, 500]);
  await finish(result);
});

test('普通攻击附带的效果会作用在我方身上', async () => {
  const { result } = await begin(TEAM);
  enemies.slice(1).forEach((enemy) => { enemy.hp = 0; });
  Object.assign(enemies[0], { wAttackEquivItem: 117, wAttackEquivItemRate: 10 }); // 117：赤毒
  Math.random = () => 0.5; // 不格挡，命中附带效果
  await playTurn({ type: 'defend' });
  assert.deepEqual(players.map((player) => roleOf(player.index).poisons.length).sort(), [0, 1]);
  await finish(result);
});

test('投掷武器按灵力公式结算，与敌人防御有关', async () => {
  const { result } = await begin(TEAM);
  const throwAt = async (defense) => {
    Object.assign(enemies[0], { hp: 9000, defense, wElemResistance: [0, 0, 0, 0, 0] });
    state.activePlayer = players[0];
    Math.random = () => 0;
    await scriptCodes[0x66].func.call(enemies[0], 344, 100, 0, { battle });
    return 9000 - enemies[0].hp;
  };
  const weak = await throwAt(-(enemies[0].level + 6) * 4); // 有效防御为 0
  const strong = await throwAt(9999);
  assert.equal(weak - strong, 500 * 2 / 4, '灵力为威力 100 的五倍，高防御时只剩法术自身的伤害');
  await finish(result);
});

test('隐蛊：我方隐身期间敌人不行动，期满恢复', async () => {
  const { result } = await begin(TEAM);
  state.ownItems = [141];
  let attacks = 0;
  enemies.forEach((enemy) => { enemy.wScriptOnReady = 0; });
  const count = async (action) => {
    const before = players.map((player) => player.hp);
    enemies.forEach((enemy) => { enemy.attackStrength = 0; enemy.level = 1; });
    Math.random = () => 0;
    await playTurn(action);
    attacks = players.some((player, i) => player.hp < before[i]) ? 1 : 0;
    return [field.hidingTime, attacks];
  };
  roleOf(0).dexterity = 900; // 先于所有敌人出手
  assert.deepEqual(await count({ type: 'useItem', itemId: 141, target: 0 }), [2, 0]);
  assert.deepEqual(await count({ type: 'defend' }), [1, 0]);
  assert.deepEqual(await count({ type: 'defend' }), [0, 0]);
  assert.deepEqual(await count({ type: 'defend' }), [0, 1]);
  roleOf(0).dexterity = 40;
  await finish(result);
});

test('傀儡虫：只能给倒下的队友，之后继续攻击；全队只剩傀儡时战败', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  state.ownItems = [152, 152];
  await playTurn({ type: 'useItem', itemId: 152, target: 1 });
  assert.equal(roleOf(1).status[STATUS.puppet], undefined, '活人不能成为傀儡');

  setHp(1, 0);
  const before = losses().reduce((sum, loss) => sum + loss);
  await playTurn({ type: 'useItem', itemId: 152, target: 1 });
  assert.equal(roleOf(1).status[STATUS.puppet], 8);
  assert.ok(losses().reduce((sum, loss) => sum + loss) > before, '当回合就由傀儡出手');
  assert.equal(players[1].currentFrame, 0, '傀儡站着');

  setHp(0, 1);
  Object.assign(enemies[0], { status: {}, attackStrength: 999 });
  Math.random = () => 0;
  await playTurn({ type: 'defend' });
  assert.equal(await result, 1);
});

test('被封时仙术改为普通攻击，不耗真气', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  players[0].lastAction = null;
  giveStatus(0, STATUS.silence, 3);
  await cast(MAGIC.swordArray);
  assert.equal(players[0].mp, 300);
  assert.equal(losses().filter((loss) => loss > 0).length, 1, '只打中一个目标');
  await finish(result);
});

test('灵葫咒收妖计入点数，紫金葫芦按点数炼出丹药', async () => {
  const { result } = await begin(TEAM);
  enemies[0].wCollectValue = 5;
  await runAsEnemy(0x33, [42088, 0, 0]);
  assert.equal(state.collectValue, 5);
  Math.random = () => 0.5;
  const ctx = { battle, ui: Script.services.ui };
  assert.equal(await scriptCodes[0x34].func(38793, 0, 0, ctx), undefined);
  assert.deepEqual([state.collectValue, state.ownItems], [2, [95]], '用掉 3 点，得到第三种丹药');
  assert.deepEqual(talkCalls, [['showObtained', 95]]);
  state.collectValue = 0;
  assert.equal(await scriptCodes[0x34].func(38793, 0, 0, ctx), 38793);
  await finish(result);
});

test('变身：换成另一种敌人的能力与造型，体力与状态不变；不能行动时失败', async () => {
  const { result } = await begin(TEAM);
  Object.assign(enemies[0], { hp: 321, status: { [STATUS.silence]: 3 } });
  const cfg = loadEnemies()[state.items[461].roleId];
  await runAsEnemy(0x9F, [461, 0, 0]);
  const { hp, status, objId, level, attackStrength, exp, maxIdleFrames, maxHp } = enemies[0];
  assert.deepEqual({ hp, status, objId, level, attackStrength, exp, maxIdleFrames, maxHp }, {
    hp: 321, status: { [STATUS.silence]: 3 }, objId: 461, level: cfg.wLevel, attackStrength: cfg.wAttackStrength,
    exp: cfg.wExp, maxIdleFrames: cfg.wIdleFrames, maxHp: cfg.wHealth
  });
  enemies[1].status = { [STATUS.sleep]: 2 };
  const before = enemies[1].objId;
  await runAsEnemy(0x9F, [461, 0, 0], 1);
  assert.equal(enemies[1].objId, before);
  await finish(result);
});

test('召唤只占用空站位，被占位的阵亡敌人仍给经验', async () => {
  const { result } = await begin(TEAM);
  assert.equal(await runAsEnemy(0x9E, [442, 1, 77]), 77, '没有空位时失败');
  const fallen = enemies[1];
  fallen.hp = 0;
  assert.equal(await runAsEnemy(0x9E, [442, 1, 77]), undefined);
  assert.equal(enemies.length, 3);
  assert.deepEqual([enemies[1].objId, enemies[1].hp], [442, enemies[1].maxHp]);
  assert.equal(enemies[1].exp, loadEnemies()[enemies[1].id].wExp);
  assert.deepEqual(field.defeated, [fallen]);
  await finish(result);
});

test('分身：最后一个敌人与分身平分体力，至多五个', async () => {
  const { result } = await begin(TEAM);
  assert.equal(await runAsEnemy(0x9C, [1, 88, 0]), 88, '还有同伴时不能分身');
  enemies[1].hp = enemies[2].hp = 0;
  enemies[0].hp = 100;
  await runAsEnemy(0x9C, [1, 88, 0]);
  assert.deepEqual(enemies.map(({ hp }) => hp), [50, 50, 0]);
  assert.notDeepEqual([enemies[0].x, enemies[0].y], [enemies[1].x, enemies[1].y]);
  await finish(result);
});

// ---- 队友倒下与濒死时的脚本 ----

// 角色脚本的入口：李逍遥、林月如在队友倒下时发怒，赵灵儿濒死时喊话
const REACTION = { liFriendDown: 42234, linFriendDown: 42263, zhaoDying: 42163 };

// 由 roleIndexes 组队，让第二人挨一下打，返回触发了哪些角色脚本
async function beginReactions(roleIndexes) {
  state.party = roleIndexes.map((index) => Object.assign(state.roles[index], {
    type: 'role', index, hp: 500, maxHp: 500, mp: 300, maxMp: 300, status: {}, poisons: []
  }));
  const { result } = await begin(TEAM);
  enemies.slice(1).forEach((enemy) => { enemy.hp = 0; });
  const strike = async (attackStrength) => {
    const entries = [];
    const off = onProbe('instruction', ({ scriptId }) => {
      if (!Object.values(REACTION).includes(scriptId)) return;
      entries.push(scriptId);
      Math.random = () => 0; // 脚本开头随机选一种反应，固定走第一种
    });
    enemies[0].attackStrength = attackStrength;
    Math.random = () => 0.5; // 打中间那个人，不会挡下
    await playTurn({ type: 'defend' });
    off();
    return entries;
  };
  return { result, strike };
}
const KILL = 30000;

test('队友倒下时，只有负责掩护的人发怒，体力当场恢复、武术提高', async () => {
  const { result, strike } = await beginReactions([0, 4, 2]); // 阿奴由李逍遥掩护
  setHp(0, 120);
  assert.deepEqual(await strike(KILL), [REACTION.liFriendDown]);
  assert.equal(roleOf(4).hp, 0);
  assert.deepEqual([roleOf(0).hp, players[0].hp], [500, 500]);
  assert.ok(roleOf(0).tempEffects.stats[17] > 0);
  assert.equal(roleOf(2).tempEffects, undefined);
  await finish(result);
});

test('李逍遥倒下时由林月如发怒；她昏睡时没有反应', async () => {
  let { result, strike } = await beginReactions([2, 0, 1]);
  assert.deepEqual(await strike(KILL), [REACTION.linFriendDown]);
  await finish(result);

  ({ result, strike } = await beginReactions([2, 0, 1]));
  giveStatus(2, STATUS.sleep, 9);
  assert.deepEqual(await strike(KILL), []);
  await finish(result);
});

test('刚跌进濒死时喊话一次，治好后再受伤会再喊；掩护的人不在队里则不喊', async () => {
  let { result, strike } = await beginReactions([0, 1, 2]);
  setHp(1, 100);
  assert.deepEqual(await strike(0), [REACTION.zhaoDying]);
  assert.ok(roleOf(1).hp > 0 && roleOf(1).hp < 100);
  assert.deepEqual(await strike(0), [], '已经濒死，不再重复');
  setHp(1, 100);
  assert.deepEqual(await strike(0), [REACTION.zhaoDying]);
  await finish(result);

  ({ result, strike } = await beginReactions([2, 1, 4]));
  setHp(1, 100);
  assert.deepEqual(await strike(0), []);
  await finish(result);
});

test('毒发身亡不触发队友的脚本，与原版一致', async () => {
  const { result, strike } = await beginReactions([0, 1, 2]);
  freezeEnemies();
  setHp(1, 1);
  roleOf(1).poisons = [551];
  assert.deepEqual(await strike(0), []);
  assert.equal(roleOf(1).hp, 0);
  await finish(result);
});

test('全队一开始就不能行动：照常开战并由敌人先手，剧情等到战斗结束才继续', async () => {
  state.party.forEach((role) => { role.status = { [STATUS.sleep]: 2 }; });
  let isOver = false;
  const order = [];
  const offs = [onProbe('action', ({ side }) => order.push(side)), onProbe('frame', () => order.push('frame'))];
  const result = battle.start(TEAM, 0, 0).then((outcome) => { isOver = true; return outcome; });
  await until(() => field.phase === 'action');
  enemies.forEach((enemy) => Object.assign(enemy, { attackStrength: 0, wMagic: 0, wScriptOnReady: 0, wAttackEquivItem: 0 }));

  Math.random = () => 0.9; // 都被挡下，不会被打醒
  await until(() => field.showCommandUI);
  offs.forEach((off) => off());
  assert.equal(isOver, false);
  assert.ok(order.includes('enemy') && order.includes('frame'), '敌人行动过，画面也在刷新');
  assert.equal(field.phase, 'select', '醒来后轮到我方');
  await battle.setBattleResult(1);
  assert.equal(await result, 1);
});

test('只有一件的道具，前一个人选走后，后面的人选不到也用不出来', async () => {
  const JADE_CREAM = 103; // 紫菁玉蓉膏，恢复 1000 体力
  const NEEDLE = 161; // 无影神针，伤害 400
  const { getElementById } = document;
  /** @type {any} */ (document).getElementById = () => ({ style: {} }); // 道具菜单要显示菜单图层
  const { result } = await begin(TEAM);
  freezeEnemies();
  state.ownItems = [JADE_CREAM, NEEDLE, NEEDLE];
  battle.onInput('e');
  assert.deepEqual(UseItemMenu.getUsableItems().uniqueItems, [JADE_CREAM]);
  screens.onInput('blank');
  await until(() => field.menuState === 'target_player_item');
  battle.onInput('blank');
  assert.equal(field.activePlayerIndex, 1);
  battle.onInput('e');
  assert.deepEqual(UseItemMenu.getUsableItems().uniqueItems, [], '已被前一个人选走');
  screens.onInput('ESC');
  await until(() => field.menuState === 'more_item');
  for (const key of ['ESC', 'ESC', 'ESC', 'e']) battle.onInput(key); // 退回前一个人重选
  assert.equal(field.activePlayerIndex, 0);
  assert.deepEqual(UseItemMenu.getUsableItems().uniqueItems, [JADE_CREAM], '反悔后又能选');
  screens.onInput('ESC');
  await until(() => field.menuState === 'more_item');
  battle.onInput('ESC');
  battle.onInput('ESC');

  // 两人各投一根是够的；同一回合里道具被别的途径用掉时，改为普通攻击
  const turn = field.turn;
  players.forEach((player) => { player.lastAction = { type: 'throwItem', itemId: NEEDLE, target: 0 }; });
  for (const _ of players) battle.onInput('r');
  state.ownItems = [JADE_CREAM, NEEDLE];
  const actions = [];
  const off = onProbe('actionEnd', ({ side, action }) => { if (side === 'player') actions.push(action.type); });
  await until(() => field.phase === 'select' && field.turn > turn);
  off();
  assert.deepEqual(actions, ['throwItem', 'attack']);
  assert.deepEqual(state.ownItems, [JADE_CREAM]);
  await finish(result);
  document.getElementById = getElementById;
});

test('敌人的掉落物打赢才有，逃跑与战败都拿不到', async () => {
  const MADAM_KNIFE = 409; // 菜刀婆婆，必定掉落一个 97
  const teamId = Array.from({ length: 380 }, (_, id) => id).find((id) => id > 0 && loadEnemySlots(id).includes(MADAM_KNIFE));
  const { equScr } = state.items[MADAM_KNIFE];
  const drops = async (outcome) => {
    state.ownItems = [];
    const { result } = await begin(teamId, 1);
    enemies.forEach((enemy) => { enemy.wScriptOnBattleEnd = enemy.objId === MADAM_KNIFE ? equScr : 0; });
    battle.setBattleResult(outcome);
    let isOver = false;
    result.then(() => { isOver = true; });
    await until(() => { confirmPanel(); return isOver; });
    return state.ownItems;
  };
  assert.deepEqual(await drops(3), [97]);
  assert.deepEqual(await drops(1), [], '战败');
  assert.deepEqual(await drops(0xFFFF), [], '逃跑');
});

test('吸星锁：选中的敌人损失体力，投掷的人恢复同样多', async () => {
  const STAR_LOCK = 158;
  const { result } = await begin(TEAM);
  freezeEnemies();
  setHp(0, 100);
  setHp(1, 100);
  state.ownItems = [STAR_LOCK];
  const turn = field.turn;
  players[0].lastAction = { type: 'defend' };
  players[1].lastAction = { type: 'throwItem', itemId: STAR_LOCK, target: 2 };
  for (const _ of players) battle.onInput('r');
  await until(() => field.phase === 'select' && field.turn > turn);
  assert.deepEqual(losses(), enemies.map((_, i) => (i === 2 ? 180 : 0)));
  assert.deepEqual(players.map(({ hp }) => hp), [100, 280]);
  assert.deepEqual([roleOf(0).hp, roleOf(1).hp], [100, 280]);
  await finish(result);
});

test('“梦蛇”只作用于自己，“金蝉脱壳”不分目标，选好仙术就轮到下一个人', async () => {
  const DREAM_SNAKE = 295;
  const { result } = await begin(TEAM);
  freezeEnemies();
  Object.assign(roleOf(1), { magics: [DREAM_SNAKE, MAGIC.slipAway] });
  players[1].magics = roleOf(1).magics;
  const choose = async (position) => {
    battle.onInput('left');
    battle.onInput('blank');
    if (position === 1) battle.onInput('right');
    battle.onInput('blank');
  };
  battle.onInput('d');
  assert.equal(field.activePlayerIndex, 1);
  const turn = field.turn;
  await choose(0);
  assert.equal(field.phase, 'action', '没有停下来选队友');
  assert.deepEqual(players[1].action, { type: 'magic', magicId: DREAM_SNAKE, target: 1 });
  await until(() => field.phase === 'select' && field.turn > turn);
  assert.equal(roleOf(0).tempEffects, undefined);
  assert.ok(roleOf(1).tempEffects.battleSprite > 0 && Object.keys(roleOf(1).tempEffects.stats).length > 0);

  battle.onInput('d');
  await choose(1);
  assert.equal(field.phase, 'action', '没有停下来选敌人');
  assert.equal(await result, 0xFFFF);
});

test('逃跑后也解除临时状态与低级毒；倒下的人下一场以 1 点体力参战', async () => {
  const { result } = await begin(TEAM, 1);
  roleOf(0).status = { [STATUS.sleep]: 3 };
  roleOf(0).poisons = [551];
  setHp(1, 0);
  roleOf(1).status = { [STATUS.puppet]: 5 };
  battle.setBattleResult(0xFFFF);
  await result;
  assert.deepEqual([roleOf(0).status, roleOf(0).poisons, roleOf(1).status], [{}, [], {}]);
  assert.equal(roleOf(1).hp, 0, '逃跑不休整');

  roleOf(1).status = { [STATUS.puppet]: 5 };
  const next = await begin(TEAM);
  assert.deepEqual([roleOf(1).hp, players[1].hp, roleOf(1).status], [1, 1, {}]);
  await finish(next.result);
});

test('大蒜：本场战斗避毒提高 30，再吃不叠加，战后恢复', async () => {
  const GARLIC = 84;
  const { result } = await begin(TEAM);
  freezeEnemies();
  state.ownItems = [GARLIC, GARLIC];
  const before = players[1].poisonResistance;
  await playTurn({ type: 'useItem', itemId: GARLIC, target: 1 });
  assert.equal(players[1].poisonResistance, before + 30);
  await playTurn({ type: 'useItem', itemId: GARLIC, target: 1 });
  assert.equal(players[1].poisonResistance, before + 30);
  await finish(result);
  assert.equal(players[1].poisonResistance, before);
});

test('剧情自动战斗：不等玩家出招，用攻击仙术并且不耗真气', async () => {
  state.fAutoBattle = true;
  roleOf(0).magics = [MAGIC.heal, 312]; // 气疗术、风咒
  roleOf(1).magics = [];
  const actions = [];
  const off = onProbe('actionEnd', ({ side, action }) => { if (side === 'player') actions.push([action.type, action.magicId]); });
  const result = battle.start(TEAM, 0, 0);
  await until(() => enemies.length > 0);
  enemies.forEach((enemy) => Object.assign(enemy, { hp: 9000, maxHp: 9000, status: { 1: 99 }, wScriptOnTurnStart: 0, wScriptOnBattleEnd: 0 }));
  await until(() => field.turn > 2);
  off();
  state.fAutoBattle = false;
  assert.equal(field.showCommandUI, false);
  assert.deepEqual(actions.slice(0, 4).map(String).sort(), ['attack,', 'attack,', 'magic,312', 'magic,312']);
  assert.equal(roleOf(0).mp, 300);
  await finish(result);
});

test('快捷键只在主菜单有效', async () => {
  const { result } = await begin(TEAM);
  battle.onInput('down');
  battle.onInput('blank');
  assert.equal(field.menuState, 'more');
  battle.onInput('d');
  assert.deepEqual([field.menuState, field.activePlayerIndex, players[0].action], ['more', 0, null]);
  battle.onInput('ESC');
  battle.onInput('d');
  assert.deepEqual([field.activePlayerIndex, players[0].action], [1, { type: 'defend' }]);
  await finish(result);
});

// ---- 回合末、合击与快捷键 ----

test('中毒在双方行动之后才发作，毒死最后一个敌人也算打赢', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  enemies.slice(1).forEach((enemy) => { enemy.hp = 0; });
  Object.assign(enemies[0], { hp: 5, poisons: [551] });
  const order = [];
  const off = onProbe('action', ({ side }) => order.push(side));
  battle.onInput('d');
  battle.onInput('d');
  let outcome;
  result.then((value) => { outcome = value; });
  await until(() => { confirmPanel(); return outcome !== undefined; });
  off();
  assert.equal(outcome, 3);
  assert.deepEqual([order.at(-1), order.filter((side) => side === 'poison').length], ['poison', 1]);
});

test('合击放出后，本回合其余的人都不再行动；下一回合恢复', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  const actions = [];
  const off = onProbe('actionEnd', ({ side, index, action }) => { if (side === 'player') actions.push([index, action.type]); });
  battle.onInput('d'); // 第一人先选了防御，第二人放合击
  battle.onInput('right');
  battle.onInput('blank');
  battle.onInput('blank');
  await until(() => field.phase === 'select' && field.turn === 2);
  assert.deepEqual(actions, [[1, 'coop'], [0, 'pass']]);
  battle.onInput('d');
  battle.onInput('d');
  await until(() => field.phase === 'select' && field.turn === 3);
  assert.deepEqual(actions.slice(2).map(([, type]) => type), ['defend', 'defend']);
  off();
  await finish(result);
});

test('混乱的敌人随机挑己方目标，挑中自己就不行动', async () => {
  const { result } = await begin(TEAM);
  enemies.slice(1).forEach((enemy) => { enemy.hp = 0; });
  enemies[0].status = { [STATUS.confused]: 9 };
  await playTurn({ type: 'defend' });
  assert.equal(enemies[0].hp, 9000);
  assert.deepEqual(players.map(({ hp }) => hp), [500, 500]);
  await finish(result);
});

test('只剩一个敌人时直接出手，不用再选目标', async () => {
  const { result } = await begin(TEAM);
  enemies[0].hp = enemies[2].hp = 0;
  battle.onInput('blank');
  assert.equal(field.activePlayerIndex, 1);
  assert.deepEqual(players[0].action, { type: 'attack', target: 1 });
  await finish(result);
});

test('选目标时左与下往前，右与上往后，跳过倒下的敌人', async () => {
  const { result } = await begin(TEAM);
  enemies[1].hp = 0;
  battle.onInput('blank');
  const visited = ['right', 'up', 'left', 'down'].map((key) => { battle.onInput(key); return field.targetEnemyIndex; });
  assert.deepEqual(visited, [2, 0, 2, 0]);
  battle.onInput('ESC');
  assert.equal(field.menuState, 'main');
  await finish(result);
});

test('Q 逃跑时，后面的人也跟着逃', async () => {
  const { result } = await begin(TEAM, 0);
  freezeEnemies();
  battle.onInput('q');
  assert.deepEqual(players.map(({ action }) => action.type), ['flee', 'flee']);
  await until(() => field.phase === 'select');
  await finish(result);
});

test('围攻每回合自动攻击，按取消键后重新由玩家选；R 键继续围攻', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  battle.onInput('a');
  await until(() => field.turn >= 3);
  assert.equal(field.showCommandUI, false);
  battle.onInput('ESC');
  await until(() => field.showCommandUI);
  assert.ok(losses()[0] > 0);
  battle.onInput('r');
  assert.equal(field.isAutoAttack, true);
  battle.onInput('ESC');
  await until(() => field.showCommandUI);
  await finish(result);
});

test('强攻：各人自动用威力大的仙术，没有仙术就普通攻击', async () => {
  const { result } = await begin(TEAM);
  freezeEnemies();
  players[0].magics = [MAGIC.heal, 312];
  players[1].magics = [];
  battle.onInput('f');
  assert.deepEqual(players.map(({ action }) => [action.type, action.magicId]), [['magic', 312], ['attack', undefined]]);
  await until(() => field.phase === 'select');
  await finish(result);
});
