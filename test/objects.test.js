// 物件资料测试：全部与原版数据核对，避免面板再出现编造的数值
import './helpers/battleEnv.js';
import assert from 'node:assert/strict';
import { test } from 'node:test';

const { state } = await import('../js/engine/state.js');
const { getDescText, getMessageText, getWordText } = await import('../js/data/words.js');
const { describeEnemy, describeItem, describeMagic, getObjectKind, getRoleName, listObjects } = await import('../js/data/objects.js');
const { explainStat, getRoleStats } = await import('../js/rules/roleStats.js');
const { createEnemy } = await import('../js/battle/createEnemy.js');

test('词条、说明与对白', () => {
  assert.equal(getWordText(166), '木剑');
  assert.equal(getWordText(394), '乾坤一掷');
  assert.equal(getDescText(166), '用木材雕刻的剑，小孩玩具。\n武术+2 身法+3');
  assert.equal(getMessageText(6), '获得１００文钱');
  assert.equal(getWordText(99999), '');
  assert.equal(getMessageText(99999), '');
});

test('编号按种类分段', () => {
  assert.deepEqual([60, 61, 294, 295, 397, 398, 550, 551, 564, 565].map(getObjectKind),
    [null, 'item', 'item', 'magic', 'magic', 'enemy', 'enemy', 'poison', 'poison', null]);
  assert.equal(listObjects('item').length, 234);
});

test('六名角色的名字与编号对应', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 5].map(getRoleName), ['李逍遥', '赵灵儿', '林月如', '巫后', '阿奴', '盖罗娇']);
});

test('装备：价格、部位、加成、可装备者', () => {
  const { name, price, sellPrice, flags, equip } = describeItem(166);
  assert.deepEqual({ name, price, sellPrice, flags }, { name: '木剑', price: 50, sellPrice: 25, flags: ['可装备', '可投掷', '用后消耗', '可卖出'] });
  assert.equal(equip.part, 3);
  assert.deepEqual(equip.roles, [0, 2]);
  assert.deepEqual(equip.bonuses.map(({ statId, value }) => [statId, value]), [[17, 2], [20, 3]]);
  equip.bonuses.forEach(({ value, scriptId }) => assert.equal(state.scripts[scriptId].param3, value)); // 加成写在这条指令里
  assert.equal(describeItem(181).equip.effects.dualAttack, true, '双龙剑攻击两次');
});

// 金缕衣是原版自己的笔误：说明写防御 +7，数据是 +47
const WRONG_DESCRIPTIONS = new Set(['218 防御']);

test('每件装备的说明文字与解出的加成一致', () => {
  const STATS = { 武术: 17, 灵力: 18, 防御: 19, 身法: 20, 吉运: 21 };
  let checked = 0;
  for (const id of listObjects('item')) {
    const { desc, equip } = describeItem(id);
    if (!equip) continue;
    for (const [, label, sign, digits] of desc.matchAll(/(武术|灵力|防御|身法|吉运)([+-])(\d+)/g)) {
      if (WRONG_DESCRIPTIONS.has(`${id} ${label}`)) continue;
      const actual = equip.bonuses.find(({ statId }) => statId === STATS[label])?.value;
      assert.equal(actual, Number(sign + digits), `${id} ${getWordText(id)} ${label}`);
      checked++;
    }
  }
  assert.ok(checked > 80, `只核对了 ${checked} 项`);
});

test('道具与仙术', () => {
  const { price, flags, equip } = describeItem(91);
  assert.deepEqual({ price, flags, equip }, { price: 640, flags: ['可使用', '用后消耗', '作用于全体', '可卖出'], equip: null });
  const magic = describeMagic(316);
  assert.equal(magic.name, '雷咒');
  assert.equal(magic.config.wElemental, 2);
});

test('敌人：名字与配置', () => {
  const { name, configId, config } = describeEnemy(399);
  assert.deepEqual({ name, configId, hp: config.wHealth }, { name: '灯笼', configId: 2, hp: 30 });
  assert.equal(createEnemy(399, 0, 3).name, '灯笼');
});

test('属性拆解：基础值加各件装备等于实际值', () => {
  const role = state.roles[0];
  assert.deepEqual(explainStat(role, 19, state), {
    total: 41, base: 32,
    bonuses: [{ value: 1, itemId: 196 }, { value: 2, itemId: 225 }, { value: 3, itemId: 208 }, { value: 1, itemId: 235 }, { value: 2, itemId: 249 }]
  });
  const stats = getRoleStats(role, state);
  assert.equal(explainStat(role, 17, state).total, stats.attackStrength);
  assert.equal(explainStat(role, 24, state).total, stats.elementalResistance[1]);
});

test('战斗中的临时加成单独列出', () => {
  const role = { ...state.roles[0], tempEffects: { stats: { 17: 10 } } };
  const { bonuses } = explainStat(role, 17, state);
  assert.deepEqual(bonuses.at(-1), { value: 10 });
});
