// 伤害预估测试：结果必须落在规则允许的范围内，且每次都一样
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calcBaseDamage } from '../js/rules/battleRules.js';
import { estimateEnemyAttack, estimateMagic, estimatePlayerAttack } from '../js/rules/estimate.js';
import { createRng } from '../js/utils/random.js';

const hero = (extra) => ({ index: 0, hp: 100, maxHp: 100, attackStrength: 100, magicStrength: 80, defense: 50, dexterity: 40, ...extra });
const foe = (extra) => ({ hp: 500, maxHp: 500, attackStrength: 160, defense: 10, dexterity: 30, level: 4, physicalResistance: 1, wElemResistance: [5, 5, 5, 5, 5], wPoisonResistance: 5, ...extra });

test('同一个种子得到同一串随机数，并均匀落在 0 到 1 之间', () => {
  const [a, b, c] = [createRng(7), createRng(7), createRng(8)];
  const values = Array.from({ length: 1000 }, a);
  assert.deepEqual(values, Array.from({ length: 1000 }, b));
  assert.notEqual(values[0], c());
  assert.ok(values.every((value) => value >= 0 && value < 1));
  const average = values.reduce((sum, value) => sum + value, 0) / values.length;
  assert.ok(Math.abs(average - 0.5) < 0.05);
});

test('普通攻击：倒下的敌人不列出，防御高的伤害低', () => {
  const input = { player: hero({ index: 2 }), status: {}, attackAll: false, enemies: [foe(), foe({ hp: 0 }), foe({ defense: 80 })] };
  const result = estimatePlayerAttack(input);
  assert.deepEqual([...result.keys()], [0, 2]);
  assert.ok(result.get(0).average > result.get(2).average);
  assert.ok(result.get(0).max >= calcBaseDamage(100, 10 + (4 + 6) * 4) && result.get(0).min > 0);
  assert.deepEqual(estimatePlayerAttack(input), result);
});

test('全体攻击一次打到所有活着的敌人', () => {
  const result = estimatePlayerAttack({ player: hero(), status: {}, attackAll: true, enemies: [foe(), foe()] });
  assert.deepEqual([...result.values()].map(({ hitRate }) => hitRate), [1, 1]);
});

test('仙术：抗性高的敌人受到的伤害低', () => {
  const magic = { id: 1, wType: 1, wElemental: 1, wBaseDamage: 100 };
  const result = estimateMagic({ strength: 80, magic, enemies: [foe(), foe({ wElemResistance: [9, 5, 5, 5, 5] })], battlefield: { rgsMagicEffect: [0, 0, 0, 0, 0] } });
  assert.ok(result.get(0).average > result.get(1).average);
});

test('敌人的攻击计入格挡：命中率低于 1', () => {
  const guard = { status: {}, coveredBy: 0, stats: { defense: 50, dexterity: 40, fleeRate: 30, poisonResistance: 0, elementalResistance: [0, 0, 0, 0, 0] } };
  const { hitRate, average } = estimateEnemyAttack({ enemy: foe(), players: [hero()], getGuard: () => guard }).get(0);
  assert.ok(hitRate > 0.3 && hitRate < 0.95);
  assert.ok(average > 0);
});
