// 为 Node 测试提供存档模块所需的最小浏览器环境：localStorage、内存版 IndexedDB
function createLocalStorage() {
  const data = new Map();
  return {
    get length() { return data.size; },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, String(value)); }
  };
}

// 与真实 IndexedDB 一致：回调异步触发，写入时保存副本而不是引用
export const savedSlots = new Map();

function createIndexedDB() {
  const request = (result) => {
    const req = { result, onsuccess: null, onerror: null };
    queueMicrotask(() => req.onsuccess?.({ target: req }));
    return req;
  };
  const objectStore = () => ({
    get: (key) => request(structuredClone(savedSlots.get(key))),
    put: (value, key) => { savedSlots.set(key, structuredClone(value)); return request(key); },
    getAllKeys: () => request([...savedSlots.keys()])
  });
  const transaction = () => {
    const tx = { objectStore, oncomplete: null, onerror: null };
    setTimeout(() => tx.oncomplete?.({ target: tx }));
    return tx;
  };
  return { open: () => request({ transaction }) };
}

const define = (name, value) => Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
define('window', globalThis);
define('localStorage', createLocalStorage());
define('indexedDB', createIndexedDB());
// 音乐资源在测试中视为不存在，playMusic 会按"资源未载入"的正常分支返回
define('fetch', async () => ({ ok: false, status: 404 }));

// 被测模块的过程日志与断言无关，静音以保持测试输出可读
console.log = () => {};
console.warn = () => {};
