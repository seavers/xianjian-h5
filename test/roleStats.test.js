// 角色属性测试：装备与临时加成实时算出，基础属性和存档不受影响
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { savedSlots } from './helpers/browserEnv.js';

const { state } = await import('../js/engine/state.js');
const { getRoleStats, getEquipPart, getEquipEffects } = await import('../js/rules/roleStats.js');
const { loadArchive, saveArchive } = await import('../js/esc/archive.js');

// 直接从原版资源读出物品表与脚本表
function readSss(index) {
  const file = readFileSync(new URL('../pal/sss.mkf', import.meta.url));
  return file.subarray(file.readUInt32LE(index * 4), file.readUInt32LE(index * 4 + 4));
}
const shorts = (buffer, offset, count) => Array.from({ length: count }, (_, i) => buffer.readUInt16LE(offset + i * 2));

const scriptData = readSss(4);
const scripts = Array.from({ length: scriptData.length / 8 }, (_, i) => {
  const [code, param1, param2, param3] = shorts(scriptData, i * 8, 4);
  return { code, param1, param2, param3 };
});
const itemData = readSss(2);
const createItems = () => Array.from({ length: itemData.length / 12 }, (_, i) => {
  const [roleId, gold, useScr, equScr, dropScr, flags] = shorts(itemData, i * 12, 6);
  return { id: i, roleId, gold, useScr, equScr, dropScr, flags };
});

const data = { items: createItems(), scripts };
const createRole = (extra = {}) => ({
  attackStrength: 33, magicStrength: 20, defense: 32, dexterity: 28, fleeRate: 32,
  poisonResistance: 0, elementalResistance: [0, 0, 0, 0, 0], equipments: {}, ...extra
});

test('没有装备时等于基础属性', () => {
  const { equipments, ...base } = createRole();
  assert.deepEqual(getRoleStats(createRole(), data), base);
});

test('李逍遥的初始装备：各部位加成相加', () => {
  const role = createRole({ equipments: { 0: 196, 1: 225, 2: 208, 3: 166, 4: 235, 5: 249 } });
  const stats = getRoleStats(role, data);
  // 木剑 武术+2 身法+3；其余五件防御 +1 +2 +3 +1 +2
  assert.deepEqual([stats.attackStrength, stats.defense, stats.dexterity], [35, 41, 31]);
});

test('负加成按有符号数计算，结果不低于 0', () => {
  assert.equal(getRoleStats(createRole({ equipments: { 3: 167 } }), data).dexterity, 23);
  assert.equal(getRoleStats(createRole({ dexterity: 3, equipments: { 3: 167 } }), data).dexterity, 0);
});

test('避毒与五灵抗性也受装备影响，上限 100', () => {
  assert.equal(getRoleStats(createRole({ equipments: { 5: 262 } }), data).poisonResistance, 100);
  assert.equal(getRoleStats(createRole({ poisonResistance: 30, equipments: { 5: 262 } }), data).poisonResistance, 100);
  assert.deepEqual(getRoleStats(createRole({ equipments: { 5: 265 } }), data).elementalResistance, [0, 0, 50, 0, 0]);
});

test('装备特效：造型、全体攻击、连击、合击法术与每回合回复', () => {
  const effects = (...itemIds) => getEquipEffects(createRole({ equipments: { ...itemIds } }), data);
  const none = { battleSprite: 0, attackAll: false, dualAttack: false, cooperativeMagic: 0, poisons: [] };
  assert.deepEqual(effects(166, 262), none);
  for (const whip of [163, 164, 165]) assert.deepEqual(effects(whip), { ...none, battleSprite: 6, attackAll: true });
  for (const swords of [170, 176, 177, 181]) assert.deepEqual(effects(swords), { ...none, dualAttack: true });
  for (const blade of [179, 185, 188]) assert.deepEqual(effects(blade), { ...none, battleSprite: 7 });
  assert.deepEqual(effects(187), { ...none, battleSprite: 7, attackAll: true, dualAttack: true }); // 玄冥宝刀
  assert.deepEqual([260, 263, 264, 265, 266, 267, 274].map((pearl) => effects(pearl).cooperativeMagic), [351, 315, 320, 325, 389, 336, 383]);
  assert.deepEqual(effects(163, 269), { ...none, battleSprite: 6, attackAll: true, poisons: [563, 564] }); // 长鞭与寿葫芦
});

test('战斗中的临时加成与装备叠加，去掉后恢复', () => {
  const role = createRole({ equipments: { 3: 166 }, tempEffects: { stats: { 17: 33 } } });
  assert.equal(getRoleStats(role, data).attackStrength, 68);
  delete role.tempEffects;
  assert.equal(getRoleStats(role, data).attackStrength, 35);
});

test('计算不修改角色', () => {
  const role = createRole({ equipments: { 3: 166, 5: 249 }, tempEffects: { stats: { 17: 5 } } });
  const before = structuredClone(role);
  getRoleStats(role, data);
  assert.deepEqual(role, before);
});

test('识别装备部位，非装备返回 -1', () => {
  assert.deepEqual([196, 225, 208, 166, 235, 249, 61, 0].map((id) => getEquipPart(id, data)), [0, 1, 2, 3, 4, 5, -1, -1]);
});

// 曾经的缺陷：加成写进基础属性并存盘，每次"存档 → 刷新 → 读档"都会再加一遍
test('反复存读档，属性不会叠加', async () => {
  savedSlots.clear();
  state.items = createItems();
  state.scripts = scripts;
  state.scenes = [null, ...Array.from({ length: 300 }, () => ({}))];
  state.eventObjects = [null, ...Array.from({ length: 5332 }, () => ({}))];
  const load = (slot) => new Promise((resolve) => loadArchive(slot, resolve));
  const save = (slot) => new Promise((resolve) => saveArchive(slot, resolve));

  savedSlots.set('PAL_SAVE_SLOT_1', new Uint8Array(readFileSync(new URL('../pal/1.RPG', import.meta.url))).buffer);
  await load(1);
  const expected = state.roles.map((role) => getRoleStats(role, state));
  const base = state.roles[0].attackStrength;
  assert.ok(expected[0].attackStrength > base, '样本存档应当带有加成的武器');

  for (let i = 0; i < 3; i++) {
    state.roles[0].tempEffects = { stats: { 17: 50 }, battleSprite: 5 };
    await save(9);
    // 模拟刷新页面：角色对象重新创建，只留下存档里的内容
    state.roles = state.roles.map(({ index }) => ({ type: 'role', index, count: 0 }));
    await load(9);
    assert.deepEqual(state.roles.map((role) => getRoleStats(role, state)), expected);
    assert.equal(state.roles[0].attackStrength, base);
    assert.equal(state.roles[0].spriteNumInBattle, 0);
  }
});
