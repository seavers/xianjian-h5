// 后台线程的入口：接收资源与任务，分批送回结果。消息的另一头见 simulator.js
//   收：{ type: 'init', files }　{ type: 'run', job }
//   发：{ type: 'progress', schemeIndex, fights }　{ type: 'done' }　{ type: 'error', message }
import './headless.js';
import { loadGameTables } from '../data/gameTables.js';
import { save } from '../resources/loader.js';
import { ByteArray } from '../utils/view.js';
import { createBattleSim } from './battleSim.js';

const BATCH_TIME = 100; // 毫秒，大约每隔这么久送回一次
const FIRST_BATCH = 5;
const MAX_BATCH = 200;

// 引擎的过程日志太多，会拖慢模拟
console.log = () => {};
console.warn = () => {};

let sim = null;
const post = (message) => /** @type {any} */ (globalThis).postMessage(message);

function init(files) {
  for (const [name, bytes] of Object.entries(files)) save(name, new ByteArray(bytes, 0, bytes.length));
  loadGameTables();
  sim = createBattleSim();
}

// 各方案轮流打，这样中途就能看出高下；每批的场数按速度调整
async function run(job) {
  let first = 0;
  let size = FIRST_BATCH;
  while (first < job.count) {
    const count = Math.min(size, job.count - first);
    const start = performance.now();
    for (let schemeIndex = 0; schemeIndex < job.schemes.length; schemeIndex++) {
      post({ type: 'progress', schemeIndex, fights: await sim.run(job, schemeIndex, first, count) });
    }
    first += count;
    const perFight = (performance.now() - start) / count;
    size = Math.min(MAX_BATCH, Math.max(1, Math.round(BATCH_TIME / perFight)));
  }
  post({ type: 'done' });
}

globalThis.addEventListener('message', async (event) => {
  const { type, files, job } = /** @type {MessageEvent} */ (event).data;
  try {
    if (type === 'init') init(files);
    else await run(job);
  } catch (error) {
    post({ type: 'error', message: error.message });
  }
});
