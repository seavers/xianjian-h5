// 为战斗流程测试准备环境：载入仓库自带的原版数据，画布只收不画，等待时间缩到最短
import { readFileSync, readdirSync } from 'node:fs';
import './browserEnv.js';

const PAL = new URL('../../pal/', import.meta.url);

const realSetTimeout = globalThis.setTimeout;
globalThis.setTimeout = (callback, ms, ...args) => realSetTimeout(callback, 0, ...args);

// 任何绘图方法都可以调用，创建图像数据的方法返回够大的缓冲区
function createContext() {
  const createImageData = (width, height) => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });
  const members = {
    canvas: { width: 320, height: 200, style: {} }, createImageData,
    getImageData: (_x, _y, width, height) => createImageData(width, height), measureText: () => ({ width: 0 })
  };
  return new Proxy(members, {
    get: (target, key) => key in target ? target[key] : () => {},
    set: (target, key, value) => { target[key] = value; return true; }
  });
}
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, style: {}, getContext: createContext }),
  getElementById: () => null
};

const { save } = await import('../../js/resources/loader.js');
const { ByteArray } = await import('../../js/utils/view.js');
for (const name of readdirSync(PAL).filter((file) => /\.(mkf|msg|dat|asc|fon)$/i.test(file))) {
  const bytes = new Uint8Array(readFileSync(new URL(name, PAL)));
  save(name, new ByteArray(bytes, 0, bytes.length));
}

const { state } = await import('../../js/engine/state.js');
state.contexts = Object.fromEntries(['back', 'main', 'battle', 'talk', 'startup', 'esc'].map((name) => [name, createContext()]));
(await import('../../js/data/gameTables.js')).loadGameTables();
