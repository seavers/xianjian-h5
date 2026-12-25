// 存档读写测试：以仓库自带的 6 个原版 DOS 存档为样本，保证读写不丢数据
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';
import { savedSlots } from './helpers/browserEnv.js';

const { state } = await import('../js/engine/state.js');
const { loadArchive, saveArchive } = await import('../js/esc/archive.js');

const SAVE_SIZE = 183488;
const slotKey = (slot) => `PAL_SAVE_SLOT_${slot}`;
const readDosSave = (n) => new Uint8Array(readFileSync(new URL(`../pal/${n}.RPG`, import.meta.url)));
const save = (slot) => new Promise((resolve) => saveArchive(slot, resolve));

// 读档后主角坐标由 app.js 的 setRolePos 换算成地图坐标，这里只模拟这一步
async function load(slot) {
  await new Promise((resolve) => loadArchive(slot, resolve));
  state.party[0].x = state.mapX;
  state.party[0].y = state.mapY;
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
  [16, 18],     // 战斗音乐，未保存
  [22, 24],     // 战斗速度，固定写 2
  [44, 94],     // 队伍的屏幕坐标与空位，本项目改存地图坐标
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
const NOT_SAVED = new Set(['index', 'count', 'x', 'y', 'layer', 'frame', 'dir', 'tileId', 'frameWalkCount', 'endEventId']);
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
  Object.assign(state.party[0], { x: 640, y: 480 });

  const roleFields = () => state.roles.map((role) => Object.fromEntries(
    Object.entries(role).filter(([key]) => typeof role[key] !== 'string' && !NOT_SAVED.has(key))));
  const sceneFields = () => state.scenes.slice(1).map(({ endEventId, ...rest }) => rest);
  const snapshot = () => structuredClone({
    roles: roleFields(), exp: state.exp, scenes: sceneFields(), items: state.items, eventObjects: state.eventObjects,
    money: state.money, ownItems: state.ownItems, night: state.fNightPalette, paletteId: state.paletteId,
    battlefieldId: state.battlefieldId, chaseRange: state.chaseRange, chaseCycles: state.chasespeedChangeCycles, collectValue: state.collectValue,
    position: [state.party[0].x, state.party[0].y], sceneId: state.sceneId
  });

  const expected = snapshot();
  await save(9);
  await loadDosSave(2);
  assert.notDeepEqual(snapshot(), expected);
  await load(9);
  assert.deepEqual(snapshot(), expected);
});

test('队伍成员与随行角色能存下来', async () => {
  await loadDosSave(1);
  const [leader, second] = [state.roles[0], state.roles[2]];
  Object.assign(leader, { x: 640, y: 480, layer: 16, frame: 4, tileId: 2 });
  Object.assign(second, { x: 624, y: 472, layer: 16, frame: 1, tileId: 7 });
  const follower = { type: 'role', x: 608, y: 464, layer: 16, frame: 2, tileId: 82, index: 5 };
  state.party = [leader, second];
  state.followers = [follower];

  const snapshot = () => [state.party, state.followers].map((members) =>
    members.map(({ index, x, y, layer, frame, tileId }) => ({ index, x, y, layer, frame, tileId })));
  const expected = snapshot();
  await save(9);
  await loadDosSave(2);
  await load(9);
  assert.deepEqual(snapshot(), expected);
});

test('早期存档里的跟随者没有形象，读入后按编号补上', async () => {
  await loadDosSave(1);
  state.followers = [{ type: 'role', x: 0, y: 0, layer: 0, frame: 0, tileId: 0, index: 81 }];
  await save(9);
  await load(9);
  assert.deepEqual([state.party.length, state.followers.length, state.followers[0].tileId], [1, 1, 82]);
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

// ---- 以下是已知缺陷，先用 todo 记录期望行为；修好后去掉 todo 即成为正式测试 ----

test('读入原版存档后主角形象正确', { todo: '误把 wImageOffset 当成精灵号' }, async () => {
  await loadDosSave(1);
  assert.equal(state.party[0].tileId, state.roles[0].spriteNum);
});

test('读入原版存档后主角位置正确', { todo: '误把屏幕左上角坐标当成主角坐标' }, async () => {
  await loadDosSave(1);
  // 原版的主角地图坐标 = 屏幕左上角 (880, 1560) + 屏幕内坐标 (160, 112)，与存档自带的行走轨迹吻合
  assert.deepEqual([state.mapX, state.mapY], [1040, 1672]);
});

test('战斗音乐能存下来', { todo: '固定写 0' }, async () => {
  await loadDosSave(1);
  const battleMusic = new DataView(readDosSave(1).buffer).getUint16(16, true);
  await save(9);
  assert.equal(new DataView(savedSlots.get(slotKey(9))).getUint16(16, true), battleMusic);
});

test('中毒状态能存下来', { todo: 'rgPoisonStatus 未读写' }, async () => {
  await loadDosSave(1);
  state.roles[0].poisons = [551];
  await save(9);
  state.roles[0].poisons = [];
  await load(9);
  assert.deepEqual(state.roles[0].poisons, [551]);
});
