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

const DB_NAME = 'PAL_DB';
const STORE_NAME = 'PAL_SAVES';
const DB_VERSION = 1;

const SLOT_KEY = /^PAL_SAVE_SLOT_(\d+)$/;
const getSlotKey = (slotId) => `PAL_SAVE_SLOT_${slotId}`;

let dbPromise = null;

// 打开数据库。浏览器可能中途断开连接（长时间切到后台、清理空间等），断开后下次使用时重新打开
function openDatabase() {
  dbPromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => {
      const database = request.result;
      database.onclose = forgetDatabase;
      database.onversionchange = () => { database.close(); forgetDatabase(); };
      resolve(database);
    };
    request.onerror = () => reject(request.error);
  });
  return dbPromise;
}

function forgetDatabase() {
  dbPromise = null;
}

// 执行一次读写，得到 run 返回的请求的结果。整个事务完成才算成功：请求成功之后，写入仍可能因空间不足等原因作废
async function runTransaction(mode, run) {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction([STORE_NAME], mode);
    const request = run(transaction.objectStore(STORE_NAME));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error ?? request.error);
  });
}

// 失败时重新连接，再试一次
async function accessStore(mode, run) {
  try {
    return await runTransaction(mode, run);
  } catch (error) {
    console.warn('[Archive] 存取失败，重新连接后再试:', error);
    forgetDatabase();
    return runTransaction(mode, run);
  }
}

async function migrateSlot(key) {
  let buffer;
  try {
    buffer = base64ToArrayBuffer(localStorage.getItem(key));
  } catch (error) {
    console.error(`[Archive] 早期存档已损坏，跳过: ${key}`, error);
    return;
  }
  await accessStore('readwrite', (store) => store.put(buffer, key));
  console.log(`[Archive] 已搬移早期存档: ${key}`);
}

// 早期存档放在 localStorage，搬到 IndexedDB。只补上还没有的，否则会用旧存档盖掉后来存的进度
async function migrate() {
  if (localStorage.getItem('PAL_SAVEDB_MIGRATED') === 'true') return;
  try {
    const existing = await accessStore('readonly', (store) => store.getAllKeys());
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
    for (const key of keys.filter((name) => SLOT_KEY.test(name) && !existing.includes(name))) {
      await migrateSlot(key);
    }
    localStorage.setItem('PAL_SAVEDB_MIGRATED', 'true');
  } catch (error) {
    console.error('[Archive] 搬移早期存档失败:', error);
  }
}

// 每次打开页面只搬一次，存取都等它完成
let migration = null;
const ensureMigrated = () => (migration ??= migrate());

async function readSlot(slotId) {
  await ensureMigrated();
  return accessStore('readonly', (store) => store.get(getSlotKey(slotId)));
}

async function writeSlot(slotId, buffer) {
  await ensureMigrated();
  await accessStore('readwrite', (store) => store.put(buffer, getSlotKey(slotId)));
}

// 本地已有的全部存档槽位，从小到大
export async function listSaveSlots() {
  await ensureMigrated();
  const keys = await accessStore('readonly', (store) => store.getAllKeys());
  return keys.flatMap((key) => String(key).match(SLOT_KEY)?.[1] ?? []).map(Number).sort((a, b) => a - b);
}

ensureMigrated();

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

// 读档，返回是否成功。本地没有这个进度时才用服务器上自带的；读取出错时要告诉玩家，不能悄悄换成别的进度
export async function loadArchive(slotId, callback) {
  state.currentSaveSlot = slotId;
  try {
    const local = await readSlot(slotId);
    const buffer = local ?? await downloadArchive(slotId);
    if (!buffer) throw new Error(`服务器上没有进度 #${slotId}`);
    restoreSave(buffer);
    console.log(`[Archive] 已读取${local ? '本地' : '自带的'}进度 #${slotId}`);
  } catch (error) {
    console.error('[Archive] 读取进度失败:', error);
    alert('读取进度失败，请刷新页面后再试。');
    return false;
  }
  callback?.();
  return true;
}

// 存档，返回是否成功
export async function saveArchive(slotId, callback) {
  state.currentSaveSlot = slotId;
  try {
    await writeSlot(slotId, createSaveData());
  } catch (error) {
    console.error('[Archive] 保存进度失败:', error);
    alert('保存进度失败，原来的进度没有变。请先不要关闭或刷新页面，检查浏览器的存储空间后再存一次。');
    return false;
  }
  console.log(`[Archive] 已保存到本地进度 #${slotId}`);
  callback?.();
  return true;
}
