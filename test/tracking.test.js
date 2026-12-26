// 变化追踪、盯住、断点与快照测试：用原版数据执行真实的剧情与战斗
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes } = await import('../js/engine/command.js');
const { emit, onProbe, setGate } = await import('../js/engine/probe.js');
const battle = await import('../js/battle/battle.js');
const { field } = await import('../js/battle/field.js');
const { createTracker } = await import('../js/debug/tracker.js');
const { captureValues, compareSnapshots } = await import('../js/debug/snapshots.js');
const { describeKey, diffProgress, diffValues, formatChange, formatValue, readProgress, readValue, readValues } = await import('../js/debug/values.js');
const { ANY_ID, describeChange, findEventBreakpoint, findInstructionBreakpoint, findMetWatches } = await import('../js/debug/watches.js');

const { describeAction } = await import('../dashboard/studio/describeAction.js');

const TEAM = 3; // 三个灯笼
const LANTERN = 399;
const getBattle = () => (state.currentMode === 'battle' ? { players: battle.players, enemies: battle.enemies } : null);

/** @type {{ cause: any, changes: any[] }[]} */
let seen;
let offs, tracker;

beforeEach(() => {
  seen = [];
  offs = [];
  Script.init(scriptCodes, { battle, audio: { playSound() {} }, screen: { canWalk: () => 0, checkNeedDraw() {}, update() {}, async fadeIn() {}, async fadeOut() {} },
    ui: { talk: new Proxy({}, { get: () => () => {} }) }, clock: { wait: async () => {} } });
  Object.assign(state, { currentMode: 'game', uiMode: 'operate', needToFadeIn: true, ownItems: [], money: 0, wNumMusic: 0, wNumBattleMusic: 0, battlefieldId: 1, collectValue: 0 });
  state.party = [Object.assign(state.roles[0], { type: 'role', index: 0, hp: 500, maxHp: 500, mp: 300, maxMp: 300, status: {}, poisons: [] })];
  tracker = createTracker({
    state, isScriptRunning: () => Script.isExec(), getBattle,
    onProbe: (type, listener) => { const off = onProbe(type, listener); offs.push(off); return off; },
    readAll: () => ({ values: readValues(state, getBattle()), progress: readProgress(state) }),
    diffAll: (before, after) => [...diffValues(before.values, after.values), ...diffProgress(before.progress, after.progress, state)]
  }, (cause, changes) => seen.push({ cause, changes }));
});
afterEach(() => {
  offs.forEach((off) => off());
  setGate('instruction', null);
  field.showCommandUI = false;
  field.running = false;
});

const until = async (condition) => {
  const deadline = Date.now() + 10000;
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`等待超时：${condition}`);
    await new Promise(setImmediate);
  }
};

test('剧情里得到物品：归到那一条指令，说明是谁的脚本', async () => {
  await Script.runTriggerScript(2033, null, 'trig');
  const { cause, changes } = seen.find(({ changes: list }) => list.some(({ key }) => key === 'item 91'));
  assert.deepEqual([cause.kind, cause.scriptId], ['instruction', 2034]);
  assert.deepEqual(changes, [{ key: 'item 91', from: 0, to: 1 }]);
});

test('战斗里的伤害：归到出手的一方，并说明敌人做了什么', async () => {
  battle.start(TEAM, 0, 0);
  await until(() => field.showCommandUI);
  battle.enemies.forEach((enemy) => Object.assign(enemy, { hp: 9000, maxHp: 9000, attackStrength: 300, wMagic: 0, wScriptOnReady: 0 }));
  seen.length = 0;
  battle.players[0].lastAction = { type: 'attack', target: 0 };
  battle.onInput('r');
  await until(() => !field.running || (field.phase === 'select' && field.turn > 1));

  const findCause = (prefix) => seen.find(({ cause, changes }) => cause.kind === 'action' && changes.some(({ key }) => key.startsWith(prefix)))?.cause;
  const byPlayer = findCause('enemy ');
  assert.deepEqual([byPlayer.side, byPlayer.actor, byPlayer.action.type], ['player', { kind: 'role', id: 0 }, 'attack']);
  const byEnemy = findCause('role 0 hp');
  assert.deepEqual([byEnemy.side, byEnemy.actor, byEnemy.action.type], ['enemy', { kind: 'enemy', id: LANTERN }, 'attack']);
});

test('剧情演出期间，别的物件自己的变化归到它的自动脚本', async () => {
  const scene = state.scenes[125];
  Object.assign(state, { sceneId: 125, startEventId: scene.startEventId, endEventId: scene.endEventId });
  await Script.runTriggerScript(scene.enterScriptId, scene, 'scene');
  const { cause } = seen.find(({ changes }) => changes.some(({ key, to }) => key === 'npc 2290 state' && to === 0));
  assert.deepEqual([cause.kind, cause.scriptId, cause.source, cause.actor], ['instruction', 23460, 'auto', { kind: 'npc', id: 2290 }]);
  const own = seen.find(({ changes }) => changes.some(({ key }) => key === 'npc 2241 state'));
  assert.deepEqual([own.cause.scriptId, own.cause.source], [23450, 'scene']); // 剧情自己做的仍归剧情
});

// 开一场打不完的战斗，让主角按 action 行动一回合
async function playRound(action, changes = {}) {
  battle.start(TEAM, 0, 0);
  await until(() => field.showCommandUI);
  battle.enemies.forEach((enemy) => Object.assign(enemy, { hp: 9000, maxHp: 9000, attackStrength: 0, wMagic: 0, wScriptOnReady: 0 }));
  Object.assign(state.roles[0], changes);
  Object.assign(battle.players[0], changes);
  seen.length = 0;
  battle.players[0].lastAction = action;
  battle.onInput('r');
  await until(() => !field.running || (field.phase === 'select' && field.turn > 1));
}

test('仙术放不出来改为普攻时，记的是普攻', async () => {
  const actions = [];
  offs.push(onProbe('action', () => { state.roles[0].mp = 0; battle.players[0].mp = 0; })); // 选好之后真气才没了
  offs.push(onProbe('actionEnd', ({ side, action }) => { if (side === 'player') actions.push(action.type); }));
  await playRound({ type: 'magic', magicId: 321, target: 0 }, { magics: [321] });
  assert.deepEqual(actions, ['attack']);
  const { cause } = seen.find((entry) => entry.cause.kind === 'action' && entry.changes.some(({ key }) => /^enemy .* hp$/.test(key)));
  assert.equal(describeAction(cause.action), '攻击');
});

test('毒发扣的体力：说明是哪一种毒', async () => {
  await playRound({ type: 'defend' }, { poisons: [552, 551] });
  const causes = seen.filter(({ changes }) => changes.some(({ key }) => key === 'role 0 hp')).map(({ cause }) => cause).filter(({ action }) => action?.side === 'poison');
  assert.deepEqual(causes.map(({ action }) => action.action.poisonId), [552, 551]);
  assert.equal(describeAction(causes[0].action.action), '回合开头（尸毒）');
});

test('打赢后的金钱与经验归到战斗结算，不归到敌人的战后脚本', async () => {
  battle.start(51, 0, 0); // 蛹有战后脚本
  await until(() => field.showCommandUI);
  battle.enemies.forEach((enemy) => Object.assign(enemy, { hp: 0 }));
  seen.length = 0;
  battle.players[0].lastAction = { type: 'defend' };
  battle.onInput('r');
  await until(() => { battle.onInput('blank'); return !field.running; });
  const { cause } = seen.find(({ changes }) => changes.some(({ key }) => key === 'role 0 exp' || key === 'money'));
  assert.deepEqual(cause, { kind: 'battle', isDecided: true });
});

test('命令要等几帧才完成时，变化仍归到它', async () => {
  await tracker.during({ kind: 'command', name: 'loadGame' }, async () => {
    emit('frame');
    state.money = 77;
  });
  assert.deepEqual(seen.map(({ cause }) => cause), [{ kind: 'command', name: 'loadGame' }]);
});

test('命令造成的变化归到命令，出错时也不影响之后的归因', async () => {
  await tracker.during({ kind: 'command', name: 'setMoney' }, () => { state.money = 9; });
  assert.deepEqual(seen, [{ cause: { kind: 'command', name: 'setMoney' }, changes: [{ key: 'money', from: 0, to: 9 }] }]);
  await assert.rejects(tracker.during({ kind: 'command', name: 'x' }, () => { throw new Error('失败'); }), /失败/);
  state.money = 10;
  await Script.runTriggerScript(2035, null, 'trig');
  assert.equal(seen[1].cause.kind, 'auto');
});

test('数值的键都能读回来，并有叫法', () => {
  state.ownItems = [99, 99];
  for (const [key, value] of readValues(state, null)) {
    assert.equal(readValue(key, state, null), value, key);
    const { name, label } = describeKey(key);
    assert.ok(name || label, key);
    assert.ok(formatValue(key, value) !== '', key);
  }
  assert.equal(readValue('item 100', state, null), 0);
  assert.equal(readValue('enemy 1 399 hp', state, null), undefined);
  assert.deepEqual(describeKey('role 0 hp'), { owner: { kind: 'role', id: 0 }, name: '李逍遥', label: '体力' });
  assert.equal(describeKey('enemy 1 399 hp').name, '灯笼 1');
});

test('变化写成一句话', () => {
  assert.equal(formatChange({ key: 'item 99', from: 0, to: 3 }), '＋3，现有 3');
  assert.equal(formatChange({ key: 'npc 83 state', from: 2, to: -2 }), '挡路 → 暂时消失（回来后挡路）');
  assert.equal(describeChange({ key: 'enemy 1 399 hp', from: 30, to: 18 }), '灯笼 1 体力 30 → 18');
  assert.equal(formatChange({ key: 'role 0 magics', from: '296', to: '296,297' }), `＋${state.items[297].name ?? formatValue('role 0 magics', '297')}`);
});

test('剧情进度的变化对应到物件与场景', () => {
  const before = readProgress(state);
  const original = [state.eventObjects[83].state, state.scenes[3].enterScriptId];
  state.eventObjects[83].state += 1;
  state.scenes[3].enterScriptId = 7;
  const changes = diffProgress(before, readProgress(state), state);
  [state.eventObjects[83].state, state.scenes[3].enterScriptId] = original;
  assert.deepEqual(changes.map(({ key }) => key), ['npc 83 state', 'scene 3 enterScriptId']);
  const last = state.scenes.length - 1; // 数组两端都不能错位
  state.scenes[last].exitScriptId += 1;
  assert.deepEqual(diffProgress(before, readProgress(state), state).map(({ key }) => key), [`scene ${last} exitScriptId`]);
  state.scenes[last].exitScriptId -= 1;
});

test('盯住：降到、升到只在越过界线时算数', () => {
  const met = (when, value, from, to) => findMetWatches([{ key: 'money', when, value }], [{ key: 'money', from, to }]).length;
  assert.deepEqual([met('atMost', 10, 11, 10), met('atMost', 10, 10, 9), met('atMost', 10, 12, 11)], [1, 0, 0]);
  assert.deepEqual([met('atLeast', 10, 9, 10), met('atLeast', 10, 10, 11), met('change', null, 1, 2)], [1, 0, 1]);
  assert.equal(findMetWatches([{ key: 'collect', when: 'change' }], [{ key: 'money', from: 1, to: 2 }]).length, 0);
});

test('断点：指令种类不拦自动脚本，编号都拦；物件只拦触发脚本的开头', () => {
  const info = { scriptId: 20, script: { code: 0x1F }, type: 'trig', obj: { type: 'npc', id: 5, trigScr: 20 } };
  const isHit = (point, changes = {}) => findInstructionBreakpoint([point], { ...info, ...changes }) !== null;
  assert.ok(isHit({ kind: 'script', id: 20 }) && isHit({ kind: 'script', id: 20 }, { type: 'auto' }));
  assert.ok(isHit({ kind: 'code', id: 0x1F }) && !isHit({ kind: 'code', id: 0x1F }, { type: 'auto' }));
  assert.ok(isHit({ kind: 'npc', id: 5 }) && !isHit({ kind: 'npc', id: 5 }, { scriptId: 21 }) && !isHit({ kind: 'npc', id: 6 }));
  assert.ok(findEventBreakpoint([{ kind: 'scene', id: ANY_ID.scene }], 'scene', 9));
  assert.equal(findEventBreakpoint([{ kind: 'battle', id: 4 }], 'battle', 3), null);
});

test('两份快照的差别', () => {
  const before = captureValues(state);
  state.money += 8;
  state.ownItems.push(166);
  const changes = compareSnapshots(before, captureValues(state), state);
  assert.deepEqual(changes.map(({ key }) => key).sort(), ['item 166', 'money']);
});
