// 快照：存下整局游戏，之后可以回来，也可以比较两份差在哪里。与存档分开存放，不占存档编号
// 内容用存档格式保存，因此与存档一样，只能在空闲时存取
import { diffProgress, diffValues, readProgress, readValues } from './values.js';

const DB_NAME = 'PAL_STUDIO';
const STORE_NAME = 'snapshots';

const toPromise = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

// 存在浏览器的 IndexedDB 里
export function createBrowserStore() {
  let opening = null;
  function open() {
    if (!opening) {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME, { keyPath: 'id', autoIncrement: true });
      opening = toPromise(request);
    }
    return opening;
  }
  const run = async (mode, action) => {
    const db = await open();
    return toPromise(action(db.transaction([STORE_NAME], mode).objectStore(STORE_NAME)));
  };
  return {
    list: () => run('readonly', (store) => store.getAll()),
    get: (id) => run('readonly', (store) => store.get(id)),
    put: (snapshot) => run('readwrite', (store) => store.put(snapshot)),
    remove: (id) => run('readwrite', (store) => store.delete(id))
  };
}

// 存在内存里，测试与不能使用 IndexedDB 时用
export function createMemoryStore() {
  const snapshots = new Map();
  let nextId = 1;
  return {
    list: async () => [...snapshots.values()],
    get: async (id) => snapshots.get(id),
    put: async (snapshot) => {
      const id = snapshot.id ?? nextId++;
      snapshots.set(id, { ...snapshot, id });
      return id;
    },
    remove: async (id) => { snapshots.delete(id); }
  };
}

// 除了存档内容，还带着当时的全部数值，比较时不必真的读回来
export const captureValues = (state) => ({ sceneId: state.sceneId, values: [...readValues(state, null)], progress: readProgress(state) });

// 从 before 到 after 的全部变化
export const compareSnapshots = (before, after, state) => [
  ...diffValues(new Map(before.values), new Map(after.values)), ...diffProgress(before.progress, after.progress, state)
];
