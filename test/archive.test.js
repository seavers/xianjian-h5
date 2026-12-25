// 存档读写测试：以仓库自带的 6 个原版 DOS 存档为样本，保证读写不丢数据
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { savedSlots } from './helpers/browserEnv.js';

const { state } = await import('../js/engine/state.js');
const { loadArchive, saveArchive } = await import('../js/esc/archive.js');
const { setRolePos } = await import('../js/engine/actor.js');

const SAVE_SIZE = 183488;
const slotKey = (slot) => `PAL_SAVE_SLOT_${slot}`;
const readDosSave = (n) => new Uint8Array(readFileSync(new URL(`../pal/${n}.RPG`, import.meta.url)));
const save = (slot) => new Promise((resolve) => saveArchive(slot, resolve));

// 与界面读档时一致：读完后按瓦片坐标重新站位
async function load(slot) {
  await new Promise((resolve) => loadArchive(slot, resolve));
  setRolePos(state.mx, state.my, state.mhalf);
}

async function loadDosSave(n) {
  savedSlots.set(slotKey(n), readDosSave(n).buffer);
  await load(n);
}

// 读档只会覆盖已存在的条目，因此先准备好与原版资源等量的空表
beforeEach(() => {
  savedSlots.clear();
  state.scenes = [null, ...Array.from({ length: 300 }, () => ({}))];
  state.items = Array.from({ length: 600 }, () => ({}));
  state.eventObjects = [null, ...Array.from({ length: 5332 }, () => ({}))];
});

// 目前允许与原版不同的区域 [起点, 终点)，其余字节必须完全一致
const KNOWN_DIFFERENCES = [
  [0, 2],       // 存档次数，固定写 1
  [22, 24],     // 战斗速度，固定写 2
  [36, 38],     // 存档布局标记，原版未使用
  [54, 94],     // 队伍的空位，这几个存档都只有主角一人
  [892, 1276],  // 法术列表，会去掉中间的空位（法术本身另行比较）
  [1728, 3264]  // 背包，会去掉数量为 0 的条目（物品本身另行比较）
];

for (let n = 0; n <= 5; n++) {
  test(`原版存档 ${n}.RPG 读入再保存，数据不变`, async () => {
    await loadDosSave(n);
    const before = structuredClone({ magics: state.roles.map((r) => r.magics), items: state.ownItems });
    await save(9);

    const source = readDosSave(n);
    const saved = new Uint8Array(savedSlots.get(slotKey(9)));
    assert.equal(saved.length, SAVE_SIZE);
    const changed = [];
    for (let i = 0; i < SAVE_SIZE; i++) {
      const known = KNOWN_DIFFERENCES.some(([from, to]) => i >= from && i < to);
      if (!known && source[i] !== saved[i]) changed.push(i);
    }
    assert.deepEqual(changed, [], '以上偏移处的数据在保存后发生了变化');

    await load(9);
    assert.deepEqual(state.roles.map((r) => r.magics), before.magics);
    assert.deepEqual([...state.ownItems].sort(), [...before.items].sort());
  });
}

// 把对象里的每个数值都加 1（按 16 位回绕），排除不进存档或由其他字段推导的项
const NOT_SAVED = new Set(['index', 'count', 'x', 'y', 'layer', 'frame', 'dir', 'frameWalkCount', 'endEventId']);
function changeEveryNumber(target, skip = NOT_SAVED) {
  for (const [key, value] of Object.entries(target)) {
    if (skip.has(key)) continue;
    if (typeof value === 'number') target[key] = (value + 1) & 0xFFFF;
    else if (value && typeof value === 'object') changeEveryNumber(value, skip);
  }
}

// saveArchive 以上次读入的原始字节打底，漏写的字段在"原样读写"时看不出来，所以必须改动后再比较
test('每一个存档字段修改后都能存下来', async () => {
  await loadDosSave(1);
  for (const table of ['roles', 'exp', 'scenes', 'items']) changeEveryNumber(state[table]);
  changeEveryNumber(state.eventObjects, new Set());
  Object.assign(state.roles[0], { hp: 0, mp: 0 });
  Object.assign(state, {
    money: 123456, ownItems: [61, 100, 100], fNightPalette: true, paletteId: 3,
    battlefieldId: 7, chaseRange: 4, chasespeedChangeCycles: 9, collectValue: 12
  });
  Object.assign(state, { wNumMusic: 55, wNumBattleMusic: 40 });
  setRolePos(20, 30, 1);

  const roleFields = () => state.roles.map((role) => Object.fromEntries(
    Object.entries(role).filter(([key]) => typeof role[key] !== 'string' && !NOT_SAVED.has(key))));
  const sceneFields = () => state.scenes.slice(1).map(({ endEventId, ...rest }) => rest);
  const snapshot = () => structuredClone({
    roles: roleFields(), exp: state.exp, scenes: sceneFields(), items: state.items, eventObjects: state.eventObjects,
    money: state.money, ownItems: state.ownItems, night: state.fNightPalette, paletteId: state.paletteId,
    battlefieldId: state.battlefieldId, chaseRange: state.chaseRange, chaseCycles: state.chasespeedChangeCycles, collectValue: state.collectValue,
    music: [state.wNumMusic, state.wNumBattleMusic], position: [state.party[0].x, state.party[0].y], sceneId: state.sceneId
  });

  const expected = snapshot();
  await save(9);
  await loadDosSave(2);
  assert.notDeepEqual(snapshot(), expected);
  await load(9);
  assert.deepEqual(snapshot(), expected);
});

test('队员与跟随者的位置、形象能存下来', async () => {
  await loadDosSave(1);
  setRolePos(20, 30, 0);
  const [leader, second] = [state.roles[0], state.roles[2]];
  Object.assign(leader, { layer: 16, frame: 4, tileId: 9 });
  Object.assign(second, { x: 624, y: 472, layer: 16, frame: 1, tileId: 7 });
  state.party = [leader, second];
  state.followers = [{ type: 'role', x: 608, y: 464, layer: 16, frame: 2, tileId: 82 }];

  const snapshot = () => [state.party, state.followers].map((members) =>
    members.map(({ index, x, y, layer, frame, tileId }) => ({ index, x, y, layer, frame, tileId })));
  const expected = snapshot();
  await save(9);
  await loadDosSave(2);
  await load(9);
  assert.deepEqual(snapshot(), expected);
});

test('存档按原版布局写入：屏幕左上角坐标、屏幕内坐标，跟随者不计入人数', async () => {
  await loadDosSave(1);
  setRolePos(2, 3, 0); // 靠近地图左上角，屏幕左上角坐标为负
  state.roles[0].dir = 1;
  Object.assign(state.roles[2], { x: 80, y: 40 });
  state.party = [state.roles[0], state.roles[2]];
  state.followers = [{ type: 'role', x: 96, y: 32, layer: 0, frame: 0, tileId: 82 }];
  state.roleHistory = [{ x: 64, y: 48, dir: 1 }, { x: 80, y: 40, dir: 1 }];
  await save(9);

  const view = new DataView(savedSlots.get(slotKey(9)));
  const read = (offset, count) => Array.from({ length: count }, (_, i) => view.getInt16(offset + i * 2, true));
  assert.deepEqual(read(2, 3), [64 - 160, 48 - 112, 1]);
  assert.equal(view.getUint16(32, true), 1);
  assert.deepEqual([read(44, 3), read(54, 3), read(64, 3)], [[0, 160, 112], [2, 176, 104], [82, 192, 96]]);
  assert.deepEqual([read(94, 3), read(100, 3)], [[80, 40, 1], [96, 48, 1]]);
});

test('读入原版存档后沿用行走轨迹，轨迹不相连时重新排队', async () => {
  await loadDosSave(5);
  assert.deepEqual(state.roleHistory.map(({ x, y }) => [x, y]),
    [[1056, 1312], [1040, 1304], [1024, 1312], [1008, 1304], [992, 1296], [976, 1288]]);

  const source = readDosSave(5);
  new DataView(source.buffer).setUint16(94, 0, true);
  savedSlots.set(slotKey(8), source.buffer);
  await load(8);
  assert.deepEqual(state.roleHistory, []);
});

// 本项目早期存档的写法：坐标都是地图坐标，形象写在 wImageOffset，跟随者计入人数，没有战斗音乐
function toEarlySave(members, followerCount) {
  const bytes = readDosSave(1);
  const view = new DataView(bytes.buffer);
  const write = (offset, values) => values.forEach((value, i) => view.setUint16(offset + i * 2, value, true));
  write(0, [1, members[0][1], members[0][2], members.length - 1]);
  write(16, [0]);
  write(32, [followerCount]);
  members.forEach((member, i) => write(44 + i * 10, member));
  return bytes.buffer;
}

test('本项目的早期存档照常读入，重新保存后不变', async () => {
  // 编号、横坐标、纵坐标、动作、形象；跟随者没有形象时是更早的写法，编号等于形象减一
  savedSlots.set(slotKey(8), toEarlySave([[0, 640, 480, 4, 2], [2, 624, 472, 1, 9], [81, 608, 464, 0, 0]], 1));
  await load(8);
  const snapshot = () => ({
    position: [state.mx, state.my, state.mhalf, state.mapX, state.mapY], battleMusic: state.wNumBattleMusic,
    party: state.party.map(({ index, x, y, frame, tileId }) => [index, x, y, frame, tileId]),
    followers: state.followers.map(({ x, y, tileId }) => [x, y, tileId])
  });
  const expected = {
    position: [20, 30, 0, 640, 480], battleMusic: 37,
    party: [[0, 640, 480, 4, 2], [2, 624, 472, 1, 9]], followers: [[608, 464, 82]]
  };
  assert.deepEqual(snapshot(), expected);

  await save(9);
  await loadDosSave(2);
  await load(9);
  assert.deepEqual(snapshot(), expected);
});

test('水波纹存入存档，读档后不沿用读档前的震屏', async () => {
  await loadDosSave(1);
  state.screenWave = 2;
  await save(9);
  Object.assign(state, { screenWave: 90, waveProgression: 3, shakeTime: 99 });
  await load(9);
  assert.deepEqual([state.screenWave, state.waveProgression, state.shakeTime], [2, 0, 0]);
  state.screenWave = 0;
});

test('读入原版存档后，主角的形象与位置正确', async () => {
  await loadDosSave(1);
  assert.equal(state.party[0].tileId, 2);
  // 主角地图坐标 = 屏幕左上角 (880, 1560) + 屏幕内坐标 (160, 112)，与存档自带的行走轨迹吻合
  assert.deepEqual([state.mapX, state.mapY], [1040, 1672]);
});

test('中毒与发作进度能存下来，读档前的中毒和状态不残留', async () => {
  await loadDosSave(1);
  state.party = [state.roles[0], state.roles[2]];
  Object.assign(state.items[551], { roleId: 0, useScr: 39878 });
  Object.assign(state.roles[2], { poisons: [555, 551], poisonScripts: { 555: 39896 } });
  await save(9);

  Object.assign(state.roles[0], { poisons: [552], poisonScripts: { 552: 1 }, status: { 1: 3 } });
  state.roles[2].poisons = [];
  await load(9);
  assert.deepEqual([state.roles[0].poisons, state.roles[0].poisonScripts, state.roles[0].status], [[], {}, {}]);
  assert.deepEqual([state.roles[2].poisons, state.roles[2].poisonScripts], [[555, 551], { 555: 39896, 551: 39878 }]);
});

test('原版存档里寿葫芦的回复效果不当作中毒读入', async () => {
  const source = readDosSave(1);
  const view = new DataView(source.buffer);
  view.setUint16(5664 + 563 * 12, 99, true); // 毒的等级
  view.setUint16(1408, 563, true);
  view.setUint16(1408 + 20, 551, true);
  savedSlots.set(slotKey(8), source.buffer);
  await load(8);
  assert.deepEqual(state.roles[0].poisons, [551]);
});
