// 探针测试：旁观者出错不影响引擎；真实脚本与战斗会按顺序报告
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';

const { emit, onProbe, passGate, setGate, setHeld } = await import('../js/engine/probe.js');
const { Script } = await import('../js/engine/script.js');
const { scriptCodes } = await import('../js/engine/command.js');
const { state } = await import('../js/engine/state.js');
const { clock } = await import('../js/engine/clock.js');
const { sleep, timing } = await import('../js/utils/timer.js');

const offs = [];
const watch = (type, listener) => offs.push(onProbe(type, listener));
afterEach(() => {
  offs.splice(0).forEach((off) => off());
  setGate('instruction', null);
});

test('监听者出错不影响引擎和其他监听者，取消后不再通知', () => {
  const seen = [];
  const { error } = console;
  console.error = () => {};
  watch('frame', () => { throw new Error('面板出错'); });
  const off = onProbe('frame', () => seen.push('ok'));
  emit('frame');
  off();
  emit('frame');
  console.error = error;
  assert.deepEqual(seen, ['ok']);
});

test('没有闸门时直接放行', () => {
  assert.equal(passGate('instruction', {}), undefined);
});

test('按住时每道闸门都停下，放开后仍要过原来的闸门', async () => {
  const seen = [];
  setGate('instruction', () => { seen.push('gate'); return 'stop'; });
  setHeld(true);
  setHeld(true); // 重复按住不影响
  const frame = passGate('frame')?.then(() => seen.push('frame'));
  const instruction = passGate('instruction');
  await sleep(5);
  assert.deepEqual(seen, []);
  setHeld(false);
  await frame;
  assert.equal(await instruction, 'stop');
  assert.deepEqual(seen.sort(), ['frame', 'gate']);
  assert.equal(passGate('frame'), undefined);
});

test('脚本逐条报告指令，被中断时保持原来的入口', async () => {
  Script.init(scriptCodes, { clock, audio: {}, screen: {} });
  const start = state.scripts.length;
  state.scripts.push({ id: start, code: 0x1E, param1: 5 }, { id: start + 1, code: 0x1E, param1: 7 }, { id: start + 2, code: 0 });
  const seen = [];
  watch('instruction', ({ scriptId, type }) => seen.push(`${type} ${scriptId - start} 前 ${state.money}`));
  watch('instructionEnd', ({ scriptId }) => seen.push(`${scriptId - start} 后 ${state.money}`));

  state.money = 0;
  await Script.runTriggerScript(start, null, 'trig');
  assert.deepEqual(seen, ['trig 0 前 0', '0 后 5', 'trig 1 前 5', '1 后 12', 'trig 2 前 12', '2 后 12']);

  setGate('instruction', ({ scriptId }) => (scriptId === start + 1 ? Promise.resolve('stop') : undefined));
  state.money = 0;
  assert.equal(await Script.runTriggerScript(start, null, 'trig'), start);
  assert.equal(state.money, 5);
  state.scripts.length = start;
});

test('时间倍率作用于所有等待', async () => {
  const { setTimeout: original } = globalThis;
  const waits = [];
  globalThis.setTimeout = /** @type {any} */ ((callback, ms) => { waits.push(ms); return original(callback, 0); });
  timing.speed = 4;
  await sleep(80);
  timing.speed = 1;
  await clock.wait(80);
  globalThis.setTimeout = original;
  assert.deepEqual(waits, [20, 80]);
});
