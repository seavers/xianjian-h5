// 场景逻辑测试：行走、碰触触发、自动脚本与画面效果指令，用真实的主循环逐帧推进
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import './helpers/browserEnv.js';

const { state } = await import('../js/engine/state.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes } = await import('../js/engine/command.js');
const { heldDirection } = await import('../js/ui/heldDirection.js');
const { applyWave, getWaveShifts, stepShake } = await import('../js/ui/screenEffects.js');
const { tintRed } = await import('../js/ui/fade.js');

const END = { code: 0x00 };
const row = (code, param1 = 0, param2 = 0, param3 = 0) => ({ code, param1, param2, param3 });
let sounds, blocked, hero, onLoad;

const nothing = () => {};
const screen = {
  update: nothing, checkNeedDraw: nothing, fadeIn: nothing, fadeOut: nothing, fadeColor: nothing, resetFade: nothing,
  canWalk: () => blocked ? 1 : 0
};

beforeEach(() => {
  sounds = [];
  blocked = false;
  onLoad = nothing;
  heldDirection.releaseAll();
  Script.init(scriptCodes, {
    screen, input: heldDirection, clock: { tick: 80, wait: nothing }, audio: { playSound: (id) => sounds.push(id), playMusic: nothing },
    ui: { talk: { isWaiting: false } }, loadArchive: (_slot, done) => { onLoad(); done(); }
  });
  Script.activeThread = null;
  Script.nextThreads = [];
  hero = { type: 'role', index: 0, count: 0, x: 320, y: 160, dir: 0, frame: 0, frameWalkCount: 3 };
  Object.assign(state, {
    currentMode: 'game', uiMode: 'operate', isPaused: false, needToFadeIn: false, nextSceneId: -1, nextTriggerScriptObject: null,
    sceneId: 1, startEventId: 0, endEventId: 0, roles: [hero], party: [hero], followers: [], eventObjects: [null], scriptLogs: [], scripts: [END],
    scenes: [null, { mapId: 1 }, { mapId: 7, enterScriptId: 40, startEventId: 0, endEventId: 0 }],
    mx: 10, my: 10, mhalf: 0, mapX: 320, mapY: 160, shakeTime: 0, shakeLevel: 4, screenWave: 0, waveProgression: 0
  });
});

function addNpc(props) {
  const npc = { type: 'npc', id: state.eventObjects.length, x: 0, y: 0, state: 1, nouse: 0, autoScr: 0, trigScr: 0, trigMode: 0, dir: 0, frame: 0, frameWalkCount: 3, ...props };
  state.eventObjects.push(npc);
  state.endEventId = npc.id;
  return npc;
}
const tick = async (times = 1) => { for (let i = 0; i < times; i++) await Script.tick(); };
const position = () => [state.mapX, state.mapY];

// ---- 行走 ----

test('按住方向键时每帧走一步，松开即停并收脚', async () => {
  heldDirection.press('right', true);
  await tick(3);
  assert.deepEqual(position(), [320 + 48, 160 + 24]);
  assert.notEqual(hero.frame % 3, 0, '第三步正迈着脚');
  heldDirection.release('right');
  await tick(2);
  assert.deepEqual(position(), [320 + 48, 160 + 24]);
  assert.deepEqual([hero.dir, hero.frame], [3, 9]);
});

test('四个方向的位移与瓦片坐标一致', async () => {
  for (const [direction, dx, dy] of [['down', -16, 8], ['left', -16, -8], ['up', 16, -8], ['right', 16, 8]]) {
    for (let i = 0; i < 2; i++) { // 整格与半格各走一次
      const [x, y] = position();
      heldDirection.press(direction, true);
      heldDirection.release(direction);
      await tick();
      assert.deepEqual(position(), [x + dx, y + dy], direction);
      assert.deepEqual([state.mx * 32 + state.mhalf * 16, state.my * 16 + state.mhalf * 8], position());
    }
  }
});

test('一帧之内按下又松开也走一步，且只走一步', async () => {
  heldDirection.press('up', true);
  heldDirection.release('up');
  await tick(3);
  assert.deepEqual(position(), [336, 152]);
});

test('同时按住两个方向以后按的为准，松开后回到先按的', async () => {
  heldDirection.press('up', true);
  heldDirection.press('left', true);
  assert.equal(heldDirection.take(), 'left');
  heldDirection.release('left');
  assert.equal(heldDirection.take(), 'up');
});

test('撞到障碍时只转身，站姿面向障碍', async () => {
  blocked = true;
  heldDirection.press('up', true);
  await tick(2);
  assert.deepEqual(position(), [320, 160]);
  assert.deepEqual([hero.dir, hero.frame], [2, 6]);
});

test('淡出或打开界面时不会行走', async () => {
  heldDirection.press('up', true);
  state.isPaused = true;
  await tick();
  Object.assign(state, { isPaused: false, uiMode: 'menu' });
  await tick();
  assert.deepEqual(position(), [320, 160]);
});

test('站着不动时，剧情摆好的姿势不会被改掉', async () => {
  hero.frame = 7;
  await tick(3);
  assert.equal(hero.frame, 7);
});

// ---- 碰触 ----

test('主角站着不动，怪物走到身边也会触发', async () => {
  state.scripts = Object.assign([END], { 1: row(0x82, 10, 10), 2: END, 5: row(0x47, 9), 6: row(0x4B), 7: END });
  const monster = addNpc({ x: 320 - 64, y: 160 - 32, autoScr: 1, trigScr: 5, trigMode: 4 });
  await tick(2);
  assert.deepEqual(sounds, []);
  await tick(4);
  assert.deepEqual(sounds, [9], '触发后暂停活动 15 帧，期间不再触发');
  assert.equal(monster.nouse < 0, true, '负数表示只是暂停，仍然看得见');
});

test('触发范围随模式变大，按键调查的物件不会因碰触触发', async () => {
  state.scripts = [END, row(0x47, 1), END];
  addNpc({ x: 320 + 48, y: 160, trigScr: 1, trigMode: 5 });
  addNpc({ x: 320, y: 160, trigScr: 1, trigMode: 2 });
  await tick();
  assert.deepEqual(sounds, []);
  state.eventObjects[1].x -= 1;
  await tick();
  assert.deepEqual(sounds, [1]);
});

test('踩到出口在同一帧内切换场景并执行进入脚本', async () => {
  state.scripts = Object.assign([END], { 1: row(0x59, 2), 2: END, 40: row(0x47, 3), 41: END });
  addNpc({ x: 320, y: 160, trigScr: 1, trigMode: 4, frameWalkCount: 0 });
  await tick();
  assert.deepEqual([state.sceneId, sounds], [2, [3]]);
});

test('战败读档后，触发战斗的怪物保持存档里的脚本', async () => {
  state.scripts = [END, row(0x4E), END];
  const monster = addNpc({ x: 320, y: 160, trigScr: 1, trigMode: 4 });
  onLoad = () => Object.assign(monster, { trigScr: 77, x: 0 });
  await tick();
  assert.equal(monster.trigScr, 77);
  assert.equal(Script.isExec(), false);
});

// ---- 自动脚本 ----

test('随机指令没有跳转目标时，下一帧继续尝试而不是停下', async (t) => {
  state.scripts = [END, row(0x06, 50, 0), row(0x47, 4), row(0x47, 5), END];
  const npc = addNpc({ autoScr: 1 });
  const random = t.mock.method(Math, 'random', () => 0.9);
  await tick(3);
  assert.equal(npc.autoScr, 1);
  random.mock.mockImplementation(() => 0.1);
  await tick(2);
  assert.deepEqual(sounds, [4]);
});

test('循环次数每个物件各计各的，用完后清零', async () => {
  // 音效 1 之后跳回开头，共执行 3 次；再等一帧从头来过
  state.scripts = [END, row(0x47, 1), row(0x03, 1, 3), row(0x02, 1)];
  addNpc({ autoScr: 1 });
  addNpc({ autoScr: 1 });
  await tick(20);
  const each = sounds.length / 2;
  assert.ok(each > 6, `只执行了 ${each} 次`);
  assert.equal(state.eventObjects[1].scriptIdleFrameCountAuto, state.eventObjects[2].scriptIdleFrameCountAuto);
});

test('触发脚本的循环每次都执行满次数', async () => {
  state.scripts = [row(0x47, 1), row(0x03, 0, 4), END];
  await Script.runTriggerScript(0, hero, 'trig');
  await Script.runTriggerScript(0, hero, 'trig');
  assert.equal(sounds.length, 8);
});

test('0x6F 只在目标达到指定状态时跟着变', async () => {
  const door = addNpc({ state: 2 });
  const other = addNpc({ state: 2 });
  state.scripts = [row(0x6F, 1, 0), END];
  await Script.runTriggerScript(0, other, 'trig');
  assert.equal(other.state, 2);
  door.state = 0;
  await Script.runTriggerScript(0, other, 'trig');
  assert.equal(other.state, 0);
});

test('跟随者单独存放，不算参战队员', async () => {
  state.scripts = [row(0x98, 82), END];
  await Script.runTriggerScript(0, hero, 'trig');
  assert.deepEqual([state.party.length, state.followers.map(({ tileId }) => tileId)], [1, [82]]);
  state.scripts = [row(0x98), END];
  await Script.runTriggerScript(0, hero, 'trig');
  assert.deepEqual(state.followers, []);
});

// ---- 画面效果 ----

test('震屏每次重绘上下交替，次数用完后复位', () => {
  const style = { transform: '' };
  state.contexts.main = /** @type {any} */ ({ canvas: { style } });
  Object.assign(state, { shakeTime: 2, shakeLevel: 4 });
  const seen = [];
  for (let i = 0; i < 4; i++) { stepShake(); seen.push(style.transform); }
  assert.deepEqual(seen, ['translateY(2%)', 'translateY(-2%)', 'none', 'none']);
  state.contexts.main = null;
});

test('水波纹逐行循环移动像素，不丢失也不增加', () => {
  const width = 320;
  const pixels = new Uint32Array(width * 200).map((_, i) => i % width);
  let result;
  const ctx = { getImageData: () => ({ data: new Uint8ClampedArray(pixels.slice().buffer) }), putImageData: (image) => { result = new Uint32Array(image.data.buffer); } };
  Object.assign(state, { screenWave: 128, waveProgression: 0 });
  assert.equal(applyWave(ctx), true);
  const shifts = getWaveShifts(128);
  assert.equal(result[width], shifts[1], '第二行从 shifts[1] 处开始');
  for (let y = 0; y < 32; y++) {
    assert.deepEqual([...result.subarray(y * width, (y + 1) * width)].sort((a, b) => a - b), [...pixels.subarray(0, width)]);
  }
});

test('水波纹按每帧变化量减弱，减到 0 后停止', () => {
  Object.assign(state, { screenWave: 8, waveProgression: -4 });
  const ctx = { getImageData: () => ({ data: new Uint8ClampedArray(320 * 200 * 4) }), putImageData: nothing };
  assert.deepEqual([applyWave(ctx), applyWave(ctx), state.waveProgression], [true, false, 0]);
});

test('战败变红：最后只剩红色，中间逐步过渡', () => {
  const source = [200, 100, 60, 255];
  assert.deepEqual([...tintRed(source, 1)], [192, 92, 52, 255]);
  assert.deepEqual([...tintRed(source, 32)], [154, 0, 0, 255]);
});
