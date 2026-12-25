// 为战斗流程测试准备环境：载入仓库自带的原版数据，画布只收不画，等待时间缩到最短
import { readFileSync, readdirSync } from 'node:fs';
import './browserEnv.js';

const PAL = new URL('../../pal/', import.meta.url);

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (callback, ms, ...args) => realSetTimeout(callback, 0, ...args);

const { createContext } = await import('../../js/sim/headless.js');

const { save } = await import('../../js/resources/loader.js');
const { ByteArray } = await import('../../js/utils/view.js');
for (const name of readdirSync(PAL).filter((file) => /\.(mkf|msg|dat|asc|fon)$/i.test(file))) {
  const bytes = new Uint8Array(readFileSync(new URL(name, PAL)));
  save(name, new ByteArray(bytes, 0, bytes.length));
}

const { state } = await import('../../js/engine/state.js');
state.contexts = Object.fromEntries(['back', 'main', 'battle', 'talk', 'startup', 'esc'].map((name) => [name, createContext()]));
(await import('../../js/data/gameTables.js')).loadGameTables();
