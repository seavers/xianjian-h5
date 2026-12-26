// 音乐测试：用原版乐曲和真实的合成器，只替换浏览器的音频接口
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, mock, test } from 'node:test';
import './helpers/browserEnv.js';

const BUFFER = 4096;
const nodes = [];

// 记下音量安排的假音频环境；render 相当于浏览器来要下一段声音
class FakeAudioContext {
  sampleRate = 44100;
  currentTime = 0;
  state = 'running';
  destination = {};

  createGain() {
    const ramps = [];
    const gain = {
      value: 0, ramps,
      setValueAtTime(value) { this.value = value; },
      linearRampToValueAtTime: (value, time) => ramps.push([value, time]),
      cancelScheduledValues() { ramps.length = 0; }
    };
    return { gain, connect() {}, disconnect() {} };
  }

  createScriptProcessor() {
    const node = {
      isConnected: false, onaudioprocess: null,
      connect(gainNode) { this.isConnected = true; this.gain = gainNode.gain; },
      disconnect() { this.isConnected = false; },
      render() {
        const channels = [new Float32Array(BUFFER), new Float32Array(BUFFER)];
        this.onaudioprocess({ outputBuffer: { length: BUFFER, getChannelData: (i) => channels[i] } });
        return Math.max(...channels[0].map(Math.abs));
      }
    };
    nodes.push(node);
    return node;
  }
}
Object.assign(globalThis, { AudioContext: FakeAudioContext });
const music = readFileSync(new URL('../pal/mus.mkf', import.meta.url));
/** @type {any} */ (globalThis).fetch = async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(music).buffer });

const { playMusic, stopMusic } = await import('../js/resources/music.js');

mock.timers.enable({ apis: ['setTimeout'] });
afterEach(() => { stopMusic(0); nodes.length = 0; });

const hear = (node, count) => Array.from({ length: count }, () => node.render()).some((peak) => peak > 0.001);

test('淡出期间继续出声，音量降到 0，时间到了才断开', async () => {
  await playMusic(1);
  const [node] = nodes;
  assert.ok(hear(node, 40), '先有声音');

  stopMusic(2);
  assert.ok(hear(node, 20), '淡出时乐曲接着演奏，不报错');
  assert.deepEqual(node.gain.ramps, [[0, 2]]);
  mock.timers.tick(1999);
  assert.equal(node.isConnected, true);
  mock.timers.tick(1);
  assert.equal(node.isConnected, false);
});

test('还在淡入时就停止：取消淡入，直接淡出', async () => {
  await playMusic(1, true, 3);
  stopMusic(1);
  assert.deepEqual(nodes[0].gain.ramps, [[0, 1]]);
});

test('上一首淡出时换下一首，两首各奏各的', async () => {
  const getPeaks = (node) => Array.from({ length: 40 }, () => node.render());
  await playMusic(1);
  const alone = [getPeaks(nodes[0])];
  await playMusic(2);
  alone.push(getPeaks(nodes[1]));
  stopMusic(0);
  nodes.length = 0;

  await playMusic(1);
  stopMusic(2);
  await playMusic(2);
  const [previous, next] = nodes;
  assert.deepEqual([getPeaks(previous), getPeaks(next)], alone);
  mock.timers.tick(2000);
  assert.deepEqual([previous.isConnected, next.isConnected], [false, true]);
});

test('只播一遍的乐曲在淡出中奏完时安静下来，不会停掉下一首', async () => {
  const SHORTEST = 3; // 约 3 秒
  await playMusic(SHORTEST, false);
  const [previous] = nodes;
  stopMusic(9999);
  await playMusic(1);
  hear(previous, 60);
  assert.equal(hear(previous, 20), false);
  assert.equal(nodes[1].isConnected, true);
});
