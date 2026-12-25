// 剧情指令测试：用记录调用顺序的假 ctx 执行真实的指令与脚本引擎，不需要浏览器
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import './helpers/browserEnv.js';

const { state } = await import('../js/engine/state.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes } = await import('../js/engine/command.js');

const END = { code: 0x00 };
let calls, answers, services;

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
  answers = {};
  services = {
    screen: recorder('screen'),
    ui: { talk: recorder('talk', { isWaiting: false }), shop: recorder('shop'), confirm: recorder('confirm') },
    audio: recorder('audio'),
    clock: recorder('clock', { tick: 80 }),
    battle: recorder('battle', { enemies: [], players: [] }),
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
    eventObjects: [null], scriptLogs: []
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
  const enemies = [{ hp: 30, wDeathSound: 7 }, { hp: 0 }, { hp: 100 }];
  services.battle = recorder('battle', { enemies, players: [] });
  await run([row(0x21, 1, 40), END], { type: 'magic' });
  assert.deepEqual(enemies.map((enemy) => enemy.hp), [0, 0, 60]);
  assert.deepEqual(names(), ['battle.addDamagePopup', 'audio.playSound', 'battle.addDamagePopup']);
});

test('读档指令：淡出后才读档，读完再淡入', async () => {
  Object.assign(state, { currentSaveSlot: 3, wNumMusic: 0, mx: 5, my: 6, mhalf: 0 });
  await run([row(0x4E), END]);
  assert.deepEqual(names(), ['screen.fadeOut', 'loadArchive', 'screen.fadeIn', 'screen.update']);
  assert.deepEqual([state.mapX, state.mapY], [160, 96]);
});
