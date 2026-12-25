// 存档的存取：优先读写浏览器本地的 IndexedDB，本地没有时用服务器上自带的存档。格式见 saveData.js
import { state } from '../engine/state.js';
import { playMusic } from '../resources/music.js';
import { Lang } from '../utils/lang.js';
import { applySaveData, createSaveData } from './saveData.js';

function base64ToArrayBuffer(base64) {
  const binaryString = window.atob(base64);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  
  return bytes.buffer;
}

// 抽取 byteArray 中的物理 ArrayBuffer 视图切片，保证无缝兼容
function extractArrayBuffer(byteArray) {
  return byteArray.buffer.buffer.slice(
    byteArray.byteOffset,
    byteArray.byteOffset + byteArray.length
  );
}

// ==================== 💽 IndexedDB 存档引擎核心实现 ====================
const DB_NAME = 'PAL_DB';
const STORE_NAME = 'PAL_SAVES';
const DB_VERSION = 1;

let db = null;
let dbPromise = null;

// 步骤 1：初始化并打开 IndexedDB 数据库
function initDB() {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = (event) => {
      const database = event.target.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      resolve(db);
    };

    request.onerror = (event) => {
      console.error('[IndexedDB] 数据库打开失败:', event.target.error);
      reject(event.target.error);
    };
  });

  return dbPromise;
}

// 步骤 2：检查并从 localStorage 迁移已有存档数据至 IndexedDB
async function checkAndMigrate() {
  if (localStorage.getItem('PAL_SAVEDB_MIGRATED') === 'true') {
    return;
  }

  try {
    const database = await initDB();
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);

    // 遍历 localStorage 查找所有符合命名规则的存档槽位并复制迁移
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith('PAL_SAVE_SLOT_')) {
        const base64Data = localStorage.getItem(key);
        if (base64Data) {
          try {
            const buffer = base64ToArrayBuffer(base64Data);
            store.put(buffer, key);
            console.log(`[IndexedDB Migration] 成功迁移存档: ${key}`);
          } catch (e) {
            console.error(`[IndexedDB Migration] 迁移存档失败: ${key}`, e);
          }
        }
      }
    }

    // 等待迁移事务顺利全部提交完成
    await new Promise((resolve, reject) => {
      transaction.oncomplete = resolve;
      transaction.onerror = (event) => reject(event.target.error);
    });

    localStorage.setItem('PAL_SAVEDB_MIGRATED', 'true');
    console.log('[IndexedDB Migration] 所有 localStorage 存档成功复制到 indexedDB！');
  } catch (e) {
    console.error('[IndexedDB Migration] 迁移过程发生错误:', e);
  }
}

// 步骤 3：获取指定槽位存档的异步数据封装
async function getArchiveData(slotId) {
  await checkAndMigrate();
  const database = await initDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readonly');
    const store = transaction.objectStore(STORE_NAME);
    const key = `PAL_SAVE_SLOT_${slotId}`;
    const request = store.get(key);

    request.onsuccess = () => {
      resolve(request.result);
    };

    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
}

// 步骤 4：保存指定槽位存档的异步数据封装
async function saveArchiveData(slotId, buffer) {
  await checkAndMigrate();
  const database = await initDB();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], 'readwrite');
    const store = transaction.objectStore(STORE_NAME);
    const key = `PAL_SAVE_SLOT_${slotId}`;
    const request = store.put(buffer, key);

    request.onsuccess = () => {
      resolve();
    };

    request.onerror = (event) => {
      reject(event.target.error);
    };
  });
}

// 步骤 5：本地已有的全部存档槽位，从小到大
export async function listSaveSlots() {
  await checkAndMigrate();
  const database = await initDB();

  return new Promise((resolve, reject) => {
    const request = database.transaction([STORE_NAME], 'readonly').objectStore(STORE_NAME).getAllKeys();
    request.onsuccess = () => {
      const slots = request.result.flatMap((key) => String(key).match(/^PAL_SAVE_SLOT_(\d+)$/)?.[1] ?? []);
      resolve(slots.map(Number).sort((a, b) => a - b));
    };
    request.onerror = (event) => reject(event.target.error);
  });
}

// 触发首次运行的后台数据库检查与自动迁移
checkAndMigrate();

// 从服务器下载自带的存档
const downloadArchive = (slotId) => new Promise((resolve) => {
  Lang.ajaxByteArray(`${slotId}.RPG`, ({ buffer, byteOffset, length }) => {
    resolve(length > 0 ? buffer.buffer.slice(byteOffset, byteOffset + length) : null);
  });
});

// 用一份存档内容替换当前的游戏，并换上当时的音乐
export function restoreSave(buffer) {
  applySaveData(buffer);
  playMusic(state.wNumMusic, true, 1.0); // 编号为 0 时停止播放
}

// 还原本地存档，返回是否成功
async function restoreLocal(slotId) {
  try {
    const buffer = await getArchiveData(slotId);
    if (buffer) restoreSave(buffer);
    return !!buffer;
  } catch (error) {
    console.error('[Archive] 本地存档读取失败，改用服务器上的:', error);
    return false;
  }
}

// 读档：本地没有或已损坏时，改用服务器上的。返回是否成功
export async function loadArchive(slotId, callback) {
  state.currentSaveSlot = slotId;
  if (await restoreLocal(slotId)) {
    console.log(`[Archive] 已读取本地进度 #${slotId}`);
    callback?.();
    return true;
  }

  const buffer = await downloadArchive(slotId);
  if (!buffer) {
    console.error(`[Archive] 服务器上没有进度 #${slotId}`);
    return false;
  }
  restoreSave(buffer);
  console.log(`[Archive] 已下载并读取进度 #${slotId}`);
  callback?.();
  return true;
}

// 存档，返回是否成功
export async function saveArchive(slotId, callback) {
  state.currentSaveSlot = slotId;
  try {
    await saveArchiveData(slotId, createSaveData());
  } catch (error) {
    console.error('[Archive] 保存进度失败:', error);
    return false;
  }
  console.log(`[Archive] 已保存到本地进度 #${slotId}`);
  callback?.();
  return true;
}
