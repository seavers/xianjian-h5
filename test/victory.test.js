// 胜利结算测试：经验、升级、修行、领悟与休整
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { restParty, settleVictory } from '../js/battle/victory.js';
import { clearAfterBattle } from '../js/rules/battleReward.js';

let data, players;

beforeEach(() => {
  const role = (nameId) => ({
    nameId, level: 1, hp: 50, maxHp: 100, mp: 10, maxMp: 50, magics: [], equipments: {},
    attackStrength: 20, magicStrength: 20, defense: 20, dexterity: 20, fleeRate: 20
  });
  const roles = [role(36), role(37)];
  data = { roles, party: [{ index: 0 }, { index: 1 }], money: 5, items: [], scripts: [], levelUpExp: [0, 15, 25, 9999], levelUpMagic: [] };
  players = [{ index: 0, hp: 50, mp: 10 }, { index: 1, hp: 0, mp: 10 }];
});

const settle = (exp, rng = () => 0) => settleVictory({ players, enemies: [{ exp, cash: 30 }, {}] }, data, rng);

test('经验不足时只累计，金钱照常获得', () => {
  const result = settle(10);
  assert.deepEqual(result, { exp: 10, cash: 30, members: [{ levelUp: null, growths: [], learned: [] }] });
  assert.equal(data.money, 35);
  assert.equal(data.exp.rgPrimaryExp[0].wExp, 10);
});

test('经验足够时连升多级，保留升级前后的数值', () => {
  const [{ levelUp: up }] = settle(45).members;
  assert.deepEqual([up.orig.level, up.orig.hp, up.orig.maxHp], [1, 50, 100]);
  assert.deepEqual([up.curr.level, up.curr.hp, up.curr.maxHp, up.curr.fleeRate], [3, 120, 120, 24]);
  assert.equal(data.exp.rgPrimaryExp[0].wExp, 5);
});

test('倒下的角色没有经验也不领悟法术，但同样得到休整', () => {
  data.roles[1].hp = 0;
  data.levelUpMagic = [[{ wLevel: 1, wMagic: 300 }, { wLevel: 1, wMagic: 301 }]];
  assert.equal(settle(45).members.length, 1);
  restParty(data);
  assert.deepEqual(data.roles.map(({ magics }) => magics), [[300], []]);
  assert.equal(data.roles[1].level, 1);
  assert.equal(data.roles[1].hp, 50);
});

test('修行经验按使用次数分配，成长不超过 999', () => {
  Object.assign(players[0], { rgAttackExp: 3, rgDefenseExp: 1 });
  data.roles[0].attackStrength = 998;
  data.levelUpExp = [0, 15, 9999];
  const [{ growths }] = settle(10, () => 0.9).members; // 武术分到 15 点，防御分到 5 点
  assert.deepEqual(growths, [{ nameId: 36, wordId: 51, amount: 1 }]);
  assert.equal(data.roles[0].attackStrength, 999);
  assert.equal(data.exp.rgDefenseExp[0].wExp, 5);
});

test('达到等级后领悟法术，已会的不重复', () => {
  data.levelUpMagic = [[{ wLevel: 1, wMagic: 300 }], [{ wLevel: 1, wMagic: 301 }], [{ wLevel: 9, wMagic: 302 }], [{ wLevel: 0, wMagic: 0 }]];
  data.roles[0].magics = [300];
  assert.deepEqual(settle(1).members[0].learned, [{ nameId: 36, magicId: 301 }]);
  assert.deepEqual(data.roles[0].magics, [300, 301]);
});

test('打赢后回复损失的一半', () => {
  settle(1);
  restParty(data);
  assert.deepEqual([data.roles[0].hp, data.roles[0].mp], [75, 30]);
});

test('升级时修行又提高了体力上限，体力同样补满', () => {
  Object.assign(players[0], { rgHealthExp: 1 });
  const [{ levelUp, growths }] = settle(15).members;
  assert.equal(levelUp.curr.maxHp + growths[0].amount, data.roles[0].maxHp);
  assert.equal(data.roles[0].hp, data.roles[0].maxHp);
});

test('战斗结束后解除临时状态，保留装备赋予的永久状态；只解除 3 级及以下的毒', () => {
  const items = { 551: { roleId: 0 }, 556: { roleId: 3 }, 563: { roleId: 99 } };
  assert.deepEqual(clearAfterBattle({ status: { 1: 3, 8: 0xFFFF }, poisons: [551, 563, 556] }, items), { status: { 8: 0xFFFF }, poisons: [563] });
  assert.deepEqual(clearAfterBattle({}, items), { status: {}, poisons: [] });
});
