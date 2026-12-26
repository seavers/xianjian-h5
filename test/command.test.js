// 剧情指令测试：用记录调用顺序的假 ctx 执行真实的指令与脚本引擎，不需要浏览器
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import './helpers/browserEnv.js';

const { state } = await import('../js/engine/state.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes } = await import('../js/engine/command.js');

const END = { code: 0x00 };
let calls, answers, services, heldKey;

// 任何方法都只记录“名字 + 参数”；需要返回值时在 answers 里指定
function recorder(prefix, extra = {}) {
  return new Proxy(extra, {
    get: (target, key) => key in target ? target[key] : (...args) => {
      calls.push([`${prefix}.${key}`, ...args.filter((arg) => typeof arg !== 'function')]);
      return answers[`${prefix}.${key}`];
    }
  });
}

beforeEach(() => {
  calls = [];
  answers = { 'screen.canWalk': 0 };
  heldKey = null;
  services = {
    screen: recorder('screen'),
    ui: { talk: recorder('talk', { isWaiting: false }), shop: recorder('shop'), confirm: recorder('confirm') },
    audio: recorder('audio'),
    clock: recorder('clock', { tick: 80 }),
    battle: recorder('battle', { enemies: [], players: [] }),
    input: { take: () => heldKey },
    loadArchive: (slot, done) => { calls.push(['loadArchive', slot]); done(); }
  };
  Script.init(scriptCodes, services);
  Script.activeThread = null;
  Script.nextThreads = [];

  const hero = { type: 'role', index: 0, x: 320, y: 160, dir: 0, frame: 0, frameWalkCount: 3 };
  Object.assign(state, {
    currentMode: 'game', uiMode: 'operate', needToFadeIn: false, nextSceneId: -1, nextTriggerScriptObject: null,
    sceneId: 1, startEventId: 0, endEventId: 0, money: 100, ownItems: [], roles: [hero], party: [hero],
    scenes: [null, { sceneId: 1, mapId: 1 }, { sceneId: 2, mapId: 7, enterScriptId: 40, startEventId: 0, endEventId: 0 }],
    eventObjects: [null], scriptLogs: [], followers: [], isPaused: false, mx: 10, my: 10, mhalf: 0, mapX: 320, mapY: 160,
    shakeTime: 0, shakeLevel: 4, screenWave: 0, waveProgression: 0
  });
});

const names = () => calls.map(([name]) => name);
const row = (code, param1 = 0, param2 = 0, param3 = 0) => ({ code, param1, param2, param3 });

function run(scripts, { obj = state.roles[0], type = 'trig' } = {}) {
  state.scripts = scripts.map((script) => ({ param1: 0, param2: 0, param3: 0, ...script }));
  return Script.runTriggerScript(0, obj, type);
}

test('指令按顺序逐条执行，前一条的画面结束后才执行下一条', async () => {
  answers['screen.fadeOut'] = new Promise((resolve) => setTimeout(() => { calls.push(['淡出结束']); resolve(); }, 5));
  await run([row(0x50, 1), row(0x43, 9, 1), row(0xFFFF, 123), END]);
  assert.deepEqual(calls, [['screen.fadeOut', 1], ['淡出结束'], ['audio.playMusic', 9, false, 0], ['talk.drawTalk', 123]]);
});

test('确认框选“否”跳到失败分支，选“是”继续', async () => {
  const scripts = [row(0x0A, 3), row(0x1E, 50), END, row(0x1E, 1), END];
  answers['confirm.open'] = false;
  await run(scripts);
  assert.equal(state.money, 101);

  answers['confirm.open'] = true;
  await run(scripts);
  assert.equal(state.money, 151);
});

test('战斗按胜、败、逃跑进入不同分支', async () => {
  // 胜利 +1，战败 +10，逃跑 +100
  const scripts = [row(0x07, 5, 3, 5), row(0x1E, 1), END, row(0x1E, 10), END, row(0x1E, 100), END];
  for (const [result, gain] of [[3, 1], [1, 10], [0xFFFF, 100]]) {
    state.money = 0;
    answers['battle.start'] = result;
    await run(scripts);
    assert.equal(state.money, gain);
  }
  assert.deepEqual(calls[0], ['battle.start', 5, 3, 5]);
});

test('剧情里的行走走到终点才继续，每走一步推进一帧', async () => {
  await run([row(0x70, 10, 11), row(0x47, 8), END]);
  assert.deepEqual([state.mapX, state.mapY], [320, 176]);
  assert.deepEqual(calls.at(-1), ['audio.playSound', 8]);
  const steps = names().filter((name) => name === 'clock.wait').length;
  assert.equal(steps, 7); // 16 像素，每帧 2 像素，最后一步到达时不再等待
  assert.equal(names().filter((name) => name === 'screen.update').length, steps);
});

test('自动脚本里的行走每帧只走一步，不等待', async () => {
  const npc = { type: 'npc', id: 1, x: 320, y: 160, state: 1, nouse: 0, autoScr: 0, frameWalkCount: 3, frame: 0 };
  state.scripts = [row(0x82, 10, 12), END];
  assert.equal(await Script.stepOneInstruction(npc), 0, '未到终点，下一帧仍执行这一条');
  assert.equal(npc.y, 168);
  assert.deepEqual(calls, []);
});

test('自动脚本不会弹出对话，否则会打断玩家', async () => {
  state.scripts = [row(0xFFFF, 123), END];
  await Script.stepOneInstruction({ type: 'npc', id: 1, autoScr: 0 });
  assert.deepEqual(calls, []);
});

test('子脚本执行完后回到原处继续', async () => {
  await run([row(0x04, 3), row(0x47, 2), END, row(0x47, 1), END]);
  assert.deepEqual(calls, [['audio.playSound', 1], ['audio.playSound', 2]]);
});

test('切换场景在脚本结束后由主循环执行，并启动新场景的进入脚本', async () => {
  state.scripts = Object.assign([], { 0: row(0x59, 2), 1: row(0x47, 1), 2: END, 40: row(0x47, 9), 41: END });
  Script.start(0, state.roles[0], 'trig');
  await Script.tick();
  assert.deepEqual([state.sceneId, state.mapId, state.nextSceneId], [2, 7, -1]);
  const sounds = calls.filter(([name]) => name === 'audio.playSound').map(([, id]) => id);
  assert.deepEqual(sounds, [1, 9]);
});

test('对话进行时主循环挂起，只闪烁等待箭头', async () => {
  state.uiMode = 'talk';
  services.ui.talk = recorder('talk', { isWaiting: true });
  Script.start(0, state.roles[0], 'trig');
  await Script.tick();
  assert.deepEqual(calls, [['talk.tickArrow']]);
  assert.equal(Script.nextThreads.length, 1);
});

test('战斗伤害只作用于存活敌人，阵亡时播放音效', async () => {
  state.currentMode = 'battle';
  const enemies = [{ hp: 30, deathSound: 7 }, { hp: 0 }, { hp: 100 }];
  services.battle = recorder('battle', { enemies, players: [] });
  await run([row(0x21, 1, 40), END], { type: 'magic' });
  assert.deepEqual(enemies.map((enemy) => enemy.hp), [0, 0, 60]);
  assert.deepEqual(names(), ['battle.addDamagePopup', 'audio.playSound', 'battle.addDamagePopup']);
});

test('读档指令：淡出后才读档，读完再淡入', async () => {
  Object.assign(state, { currentSaveSlot: 3, wNumMusic: 0, mx: 5, my: 6, mhalf: 0 });
  await run([row(0x4E), END]);
  assert.deepEqual(names(), ['screen.fadeOut', 'loadArchive', 'screen.update', 'screen.fadeIn']);
  assert.deepEqual([state.mapX, state.mapY], [160, 96]);
});

test('体力指令不能救活倒下的角色，没有效果时脚本算失败', async () => {
  const [hero, fallen] = state.party = state.roles = [0, 1].map((index) => ({ type: 'role', index, hp: index ? 0 : 50, maxHp: 100, mp: 5, maxMp: 10 }));
  state.scriptSuccess = true;
  await run([row(0x1B, 0, 75), END], { obj: fallen });
  await run([row(0x1D, 0, 75), END], { obj: fallen });
  assert.deepEqual([fallen.hp, fallen.mp, state.scriptSuccess], [0, 5, false]);

  await run([row(0x1B, 1, 75), END]);
  assert.deepEqual([hero.hp, fallen.hp, state.scriptSuccess], [100, 0, true]);
  await run([row(0x1B, 1, 75), END]);
  assert.equal(state.scriptSuccess, false, '全员满血，道具不应消耗');
});

test('卸下装备：角色编号从 0 开始', async () => {
  state.roles = [0, 1, 2].map((index) => ({ type: 'role', index, equipments: { 0: 100 + index, 5: 200 + index } }));
  await run([row(0x23, 1, 6), row(0x23, 2, 0), END]);
  assert.deepEqual(state.roles.map((role) => role.equipments), [{ 0: 100, 5: 200 }, { 0: 101, 5: 0 }, { 0: 0, 5: 0 }]);
  assert.deepEqual(state.ownItems, [201, 102, 202]);
});

const monster = (extra) => ({ type: 'npc', id: 1, index: 0, x: 400, y: 160, layer: 0, state: 2, nouse: 0, autoScr: 0, mgoId: 9, frame: 2, frameWalkCount: 3, ...extra });
async function tick(times = 1) {
  Object.assign(state, { currentMode: 'game', uiMode: 'operate', mapX: 320, mapY: 160, mapId: 1 });
  for (let i = 0; i < times; i++) await Script.tick();
}

test('打败的怪物隐藏一段时间，离开画面后才重新出现', async () => {
  const npc = monster();
  Object.assign(state, { eventObjects: [null, npc], startEventId: 0, endEventId: 1 });
  await run([row(0x52, 3), END], { obj: npc });
  assert.deepEqual([npc.state, npc.nouse], [-2, 3]);
  await tick(5);
  assert.deepEqual([npc.state, npc.nouse], [-2, 0], '仍在画面内，继续隐藏');
  npc.x = 800;
  await tick();
  assert.deepEqual([npc.state, npc.frame], [2, 0]);
});

test('驱魔香使怪物停止追赶，到时间后恢复', async () => {
  const npc = monster({ autoScr: 1 });
  Object.assign(state, { eventObjects: [null, npc], startEventId: 0, endEventId: 1 });
  services.screen.canWalk = () => 0;
  await run([row(0x62, 3), row(0x4C, 8, 4, 1), row(0x02), END]);
  assert.equal(state.chaseRange, 0);
  await scriptCodes[0x4C].func.call(npc, 8, 4, 1, { ...services });
  assert.deepEqual([npc.x, npc.y], [400, 160]);
  npc.autoScr = 0;
  await tick(3);
  assert.equal(state.chaseRange, 1);
  await scriptCodes[0x4C].func.call(npc, 8, 4, 1, { ...services });
  assert.notEqual(npc.x, 400);
});

test('地图上使用群体道具：成功才扣除，非消耗品不扣', async () => {
  const [CONSUMING, REUSABLE] = [1 | 8 | 16, 1 | 16];
  state.items = [null, { useScr: 0, flags: CONSUMING }, { useScr: 0, flags: REUSABLE }, { useScr: 2, flags: CONSUMING }];
  state.scripts = [row(0x1E, 1), END, row(0x38, 4), END, END];
  state.ownItems = [1, 1, 2, 3];
  for (const itemId of [1, 2, 3]) {
    Script.startItemScript(itemId);
    await tick();
  }
  assert.equal(state.money, 102);
  assert.deepEqual(state.ownItems, [1, 2, 3], '第 3 件在没有传送脚本的场景使用，失败不扣');
});

test('0xA2 从指令自身往下随机跳，与主线程停在哪里无关（战斗中的敌人脚本不在主线程上）', async () => {
  const { random } = Math;
  Math.random = () => 0.99;
  try {
    state.scripts = Array.from({ length: 60 }, () => END);
    state.scripts[50] = { code: 0xA2, param1: 3 };
    state.scripts[53] = { code: 0x01 };
    for (const activeThread of [null, { scriptId: 7 }]) {
      Script.activeThread = activeThread;
      assert.equal(await Script.runTriggerScript(50, { index: 0 }, 'enemy'), 54);
    }
  } finally {
    Math.random = random;
    Script.activeThread = null;
  }
});

test('改场景脚本：参数为 0 的一项保留原来的，两项都为 0 时一起清空', async () => {
  const scene = state.scenes[2];
  const change = async (enterScriptId, exitScriptId) => {
    Object.assign(scene, { enterScriptId: 40, exitScriptId: 50 });
    await run([row(0x6D, 2, enterScriptId, exitScriptId), END]);
    return [scene.enterScriptId, scene.exitScriptId];
  };
  assert.deepEqual(await change(41, 51), [41, 51]);
  assert.deepEqual(await change(41, 0), [41, 50]);
  assert.deepEqual(await change(0, 51), [40, 51]);
  assert.deepEqual(await change(0, 0), [0, 0]);
});

test('复活：没有倒下的人时算失败，道具与真气不应消耗', async () => {
  const [hero, fallen] = state.party = state.roles = [0, 1].map((index) => ({ type: 'role', index, hp: index ? 0 : 50, maxHp: 100 }));
  const revive = async (toAll, obj) => {
    state.scriptSuccess = true;
    await run([row(0x22, toAll, 3), END], { obj });
    return state.scriptSuccess;
  };
  assert.equal(await revive(0, hero), false);
  assert.equal(hero.hp, 50);
  assert.equal(await revive(0, fallen), true);
  assert.equal(fallen.hp, 30);
  assert.equal(await revive(1, hero), false);
  fallen.hp = 0;
  assert.equal(await revive(1, hero), true);
});

test('传送出迷宫：战斗中或没有出口时失败，转到提示不能使用的脚本', async () => {
  const leave = async () => {
    Object.assign(state, { scriptSuccess: true, money: 0 });
    Script.nextThreads = [];
    await run([row(0x38, 2), END, row(0x1E, 7), END]);
    return [state.scriptSuccess, state.money, Script.nextThreads.map(({ scriptId }) => scriptId)];
  };
  assert.deepEqual(await leave(), [false, 7, []], '没有出口');
  state.scenes[1].exitScriptId = 40;
  assert.deepEqual(await leave(), [true, 0, [40]]);
  state.currentMode = 'battle';
  assert.deepEqual(await leave(), [false, 7, []], '战斗中');
});

test('交出物品：背包里不够时从身上脱；数量不足并有失败分支时一件也不扣', async () => {
  const [hero, friend] = state.party = state.roles = [0, 1].map((index) => ({ type: 'role', index, equipments: { 3: 166 } }));
  const worn = () => [hero, friend].map(({ equipments }) => equipments[3]);
  const give = async (count, failScriptId) => {
    state.money = 0;
    await run([row(0x20, 166, count, failScriptId), END, row(0x1E, 7), END]);
    return state.money === 7 ? '不够' : '交出';
  };
  state.ownItems = [166, 5];
  assert.equal(await give(4, 2), '不够');
  assert.deepEqual([worn(), state.ownItems], [[166, 166], [166, 5]]);
  assert.equal(await give(0, 2), '交出');
  assert.deepEqual([worn(), state.ownItems], [[166, 166], [5]], '先拿背包里的');
  assert.equal(await give(1, 2), '交出');
  assert.deepEqual(worn(), [0, 166]);
  assert.equal(await give(3, 0), '交出', '没有失败分支时有多少交多少');
  assert.deepEqual([worn(), state.ownItems], [[0, 0], [5]]);
});

test('同一种物品最多 99 件', async () => {
  state.ownItems = [5, ...Array(98).fill(9)];
  await run([row(0x1F, 9, 3), row(0x1F, 5, 2), END]);
  assert.deepEqual([9, 5].map((itemId) => state.ownItems.filter((id) => id === itemId).length), [99, 3]);
});

test('直升等级后经验从零累计', async () => {
  const stats = { maxHp: 100, maxMp: 50, attackStrength: 20, magicStrength: 20, defense: 20, dexterity: 20, fleeRate: 20 };
  Object.assign(state.roles[0], { level: 3, ...stats });
  state.exp = { rgPrimaryExp: [{ wExp: 77, wLevel: 3 }] };
  await run([row(0x8D, 1), END]);
  assert.deepEqual([state.roles[0].level, state.exp.rgPrimaryExp[0]], [4, { wExp: 0, wLevel: 4 }]);
});

test('减半与即死都显示损失的体力', async () => {
  const enemy = { index: 1, hp: 301, deathSound: 8 };
  services.battle = recorder('battle', { enemies: [{ index: 0, hp: 50 }, enemy], players: [] });
  Script.init(scriptCodes, services);
  await run([row(0x5B, 1000), row(0x60), END], { obj: enemy, type: 'item' });
  assert.deepEqual(calls.map(([name, ...args]) => [name, args.at(-2)]), [['battle.addDamagePopup', 151], ['battle.addDamagePopup', 150], ['audio.playSound', undefined]]);
  assert.equal(enemy.hp, 0);
});

test('自动战斗只管下一场', async () => {
  const seen = [];
  services.battle = { start: async () => { seen.push(state.fAutoBattle); return 3; } };
  Script.init(scriptCodes, services);
  await run([row(0x8A), row(0x07, 1), row(0x07, 1), END]);
  assert.deepEqual(seen, [true, false]);
});
