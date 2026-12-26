// 存档的存取测试：浏览器断开连接、空间不足、搬移早期存档时，都不能让老进度冒充新进度
import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { readFileSync } from 'node:fs';
import './helpers/battleEnv.js';
import { savedSlots, storageFaults } from './helpers/browserEnv.js';

const readDosSave = (n) => readFileSync(new URL(`../pal/${n}.RPG`, import.meta.url));
const FLAG = 'PAL_SAVEDB_MIGRATED';
const alerts = [];
Object.assign(globalThis, { alert: (message) => alerts.push(message) });
/** @type {any} */ (document).getElementById = () => ({ style: {} });

// 第一次存取之前就放好早期存档，并让搬移标记写不进去，如同 localStorage 已满
const { setItem } = localStorage;
localStorage.setItem('PAL_SAVE_SLOT_1', readDosSave(1).toString('base64'));
localStorage.setItem('PAL_SAVE_SLOT_2', readDosSave(2).toString('base64'));
localStorage.setItem('PAL_SAVE_SLOT_3', '不是存档');
savedSlots.set('PAL_SAVE_SLOT_2', new Uint8Array(readDosSave(3)).buffer);
localStorage.setItem = (key, value) => { if (key === FLAG) throw new Error('QuotaExceededError'); setItem(key, value); };

const { state } = await import('../js/engine/state.js');
const { listSaveSlots, loadArchive, saveArchive } = await import('../js/esc/archive.js');
const { ESC } = await import('../js/esc/esc.js');
const { screens } = await import('../js/ui/screenStack.js');

const moneyOf = (slot) => new DataView(savedSlots.get(`PAL_SAVE_SLOT_${slot}`)).getUint32(40, true);
const readMoney = (n) => readDosSave(n).readUInt32LE(40);

beforeEach(() => { alerts.length = 0; });
afterEach(() => { Object.assign(storageFaults, { isBroken: () => false, isAborted: false }); });

test('搬移早期存档时，不盖掉已有的进度，跳过损坏的', async () => {
  assert.deepEqual(await listSaveSlots(), [1, 2]);
  assert.deepEqual([moneyOf(1), moneyOf(2)], [readMoney(1), readMoney(3)]);
});

test('搬移标记写不进去时，覆盖的进度仍然有效', async () => {
  await loadArchive(1);
  state.money = 111;
  assert.equal(await saveArchive(1), true);
  state.money = 222;
  assert.equal(await saveArchive(1), true);
  state.money = 0;
  assert.equal(await loadArchive(1), true);
  assert.equal(state.money, 222);
});

test('连接被浏览器断开后，重新连接再存取', async () => {
  let latest = 0;
  const lost = new Set();
  const breakCurrent = () => { lost.clear(); latest = 0; storageFaults.isBroken = (id) => { latest ||= id; if (id === latest) lost.add(id); return lost.has(id); }; };
  breakCurrent();
  state.money = 333;
  assert.equal(await saveArchive(1), true);
  assert.equal(moneyOf(1), 333);
  state.money = 0;
  breakCurrent();
  assert.equal(await loadArchive(1), true);
  assert.equal(state.money, 333);
  assert.deepEqual(alerts, []);
});

test('写入最后作废时算保存失败，并提示玩家，原来的进度不变', async () => {
  const before = moneyOf(1);
  storageFaults.isAborted = true;
  state.money = 444;
  assert.equal(await saveArchive(1), false);
  assert.equal(moneyOf(1), before);
  assert.equal(alerts.length, 1);
});

test('本地进度读不出来时提示玩家，不换成服务器上自带的', async () => {
  storageFaults.isBroken = () => true;
  state.money = 555;
  assert.equal(await loadArchive(1), false);
  assert.equal(state.money, 555);
  assert.equal(alerts.length, 1);
});

test('存档与读档菜单停在上次存取的进度', async () => {
  const press = async (...keys) => { for (const key of keys) await screens.onInput(key); };
  const waitFor = async (condition) => { for (let i = 0; i < 500 && !condition(); i++) await new Promise((resolve) => { setTimeout(resolve, 2); }); assert.ok(condition()); };
  Object.assign(state, { currentMode: 'game', uiMode: 'operate', currentSaveSlot: 1, money: 666 });
  ESC.onSaveGameMenu();
  await press('down', 'down', 'blank');
  await waitFor(() => savedSlots.has('PAL_SAVE_SLOT_3'));
  assert.deepEqual([moneyOf(3), state.currentSaveSlot, state.uiMode], [666, 3, 'operate']);
  state.money = 0;
  await new Promise((resolve) => { ESC.onLoadGameMenu(resolve); press('blank'); });
  assert.equal(state.money, 666);
  screens.closeAll();
});
