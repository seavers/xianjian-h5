// 战斗规则测试：纯函数，随机数由测试指定，不需要浏览器
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as rules from '../js/rules/battleRules.js';

const { STATUS } = rules;

// 依次给出指定的随机数；用完后再取会报错，因此也能检查随机数的使用次数
function sequence(...values) {
  const rng = () => {
    assert.ok(values.length > 0, '随机数使用次数超出预期');
    return values.shift();
  };
  rng.remaining = () => values.length;
  return rng;
}
const LOW = 0, HIGH = 0.999;

const hero = (extra) => ({ index: 0, hp: 100, attackStrength: 100, magicStrength: 80, defense: 50, dexterity: 40, ...extra });
const ally = (extra) => hero({ index: 1, ...extra });
const foe = (extra) => ({ hp: 500, attackStrength: 60, defense: 10, dexterity: 30, level: 4, ...extra });

test('基础伤害按攻防差距分三档', () => {
  assert.equal(rules.calcBaseDamage(100, 50), 120);
  assert.equal(rules.calcBaseDamage(80, 100), 20);
  assert.equal(rules.calcBaseDamage(60, 100), 0);
});

test('出手顺序按身法由快到慢，倒下的不出手，双动的敌人出手两次', () => {
  const order = rules.rollTurnOrder(
    [hero({ dexterity: 50 }), ally({ hp: 0 })],
    [foe({ dexterity: 100, wDualMove: 1 }), foe({ dexterity: 10 })],
    () => 0.5);
  assert.deepEqual(order.map(({ type, index }) => type + index), ['enemy0', 'enemy0', 'player0', 'enemy1']);
});

test('目标倒下时顺延到第一个活着的敌人', () => {
  const enemies = [foe({ hp: 0 }), foe(), foe()];
  assert.equal(rules.retarget(enemies, 2), 2);
  assert.equal(rules.retarget(enemies, 0), 1);
  assert.equal(rules.retarget([foe({ hp: 0 })], 0), -1);
});

test('随机目标不会选中倒下的和自己', () => {
  const players = [hero(), ally({ hp: 0 }), ally()];
  assert.equal(rules.pickRandomTarget(players, () => LOW, 0), 2);
  assert.equal(rules.pickRandomTarget(players, () => HIGH), 2);
  assert.equal(rules.pickRandomTarget([hero()], sequence(), 0), -1);
});

test('普通攻击：等级计入防御，加一到两点浮动', () => {
  // 防御 10 + (4 + 6) * 4 = 50，基础伤害 120
  const rng = sequence(LOW, HIGH, LOW);
  const strikes = rules.rollPlayerAttack({ player: ally(), enemies: [foe()], targetIndex: 0 }, rng);
  assert.deepEqual(strikes, [{ critical: false, hits: [{ index: 0, damage: 121, hp: 379 }] }]);
  assert.equal(rng.remaining(), 0);
});

test('天罡战气必定暴击，李逍遥还可能再翻倍', () => {
  const status = { [STATUS.bravery]: 2 };
  const [strike] = rules.rollPlayerAttack({ player: hero(), status, enemies: [foe({ hp: 9999 })], targetIndex: 0 }, sequence(LOW, LOW, LOW));
  assert.deepEqual(strike, { critical: true, hits: [{ index: 0, damage: 121 * 6, hp: 9999 - 726 }] });
});

test('双击：第一击打倒目标后不再出第二击', () => {
  const attack = (hp) => rules.rollPlayerAttack({ player: ally(), status: { [STATUS.dualAttack]: 1 }, enemies: [foe({ hp })], targetIndex: 0 }, () => 0.5);
  assert.equal(attack(500).length, 2);
  assert.equal(attack(500)[1].hits[0].hp, 500 - attack(500)[0].hits[0].damage * 2);
  assert.equal(attack(50).length, 1);
});

test('群攻武器按 2、1、0 的顺序命中，伤害依次减半，不修改敌人', () => {
  const enemies = [foe(), foe({ hp: 0 }), foe()];
  const [{ hits }] = rules.rollPlayerAttack({ player: ally(), attackAll: true, enemies, targetIndex: 0 }, sequence(HIGH));
  assert.deepEqual(hits, [{ index: 2, damage: 120, hp: 380 }, { index: 0, damage: 60, hp: 440 }]);
  assert.equal(enemies[0].hp, 500);
});

test('防御使敌人的物理伤害减半，伤害至少为 1', () => {
  // 攻击 60 + (4 + 6) * 6 = 120，防御 50，基础伤害 160
  const damage = (target) => rules.rollEnemyAttack(foe(), [target], 0, () => LOW).damage;
  assert.equal(damage(hero()), 80);
  assert.equal(damage(hero({ isDefending: true })), 40);
  assert.equal(damage(hero({ defense: 9999 })), 1);
});

test('混乱时误伤防御中的队友，防御按两倍计', () => {
  const damage = (isDefending) => rules.rollConfusedAttack(hero(), [ally({ isDefending })], 0, () => LOW).damage;
  assert.equal(damage(false), 121);
  assert.equal(damage(true), 41);
});

test('仙术伤害受五灵抗性与战场影响，没有抗性数据时按 5 计', () => {
  const magic = { wBaseDamage: 100, wElemental: 1 };
  const cast = (enemy, battlefield) => rules.rollMagicHits(
    { strength: 0, enemies: [foe(enemy)], targetIndexes: [0], magic, battlefield }, () => LOW)[0].damage;
  assert.equal(cast({}), 100);
  assert.equal(cast({ wElemResistance: [0, 0, 0, 0, 0] }), 200);
  assert.equal(cast({}, { rgsMagicEffect: [5, 0, 0, 0, 0] }), 150);
});

test('敌方仙术：防御与真元护体各减半', () => {
  const stats = { elementalResistance: [0, 0, 0, 0, 0], poisonResistance: 0 };
  const cast = (target, status) => rules.rollEnemyMagicHits({
    enemy: foe({ wMagicStrength: 0, level: 1 }), players: [hero({ hp: 999, defense: 999, ...target })], targetIndexes: [0],
    getGuard: () => ({ status, stats }), magic: { wBaseDamage: 200, wElemental: 0 }
  }, () => LOW)[0].damage;
  assert.equal(cast({}), 200);
  assert.equal(cast({ isDefending: true }), 100);
  assert.equal(cast({ isDefending: true }, { [STATUS.protect]: 1 }), 50);
});

test('异常状态决定能否操作与合击', () => {
  assert.equal(rules.canControl(100, { [STATUS.silence]: 1 }), true);
  assert.equal(rules.canCooperate(100, { [STATUS.silence]: 1 }), false);
  assert.equal(rules.canControl(100, { [STATUS.sleep]: 1 }), false);
  assert.deepEqual(rules.getForcedAction(100, { [STATUS.confused]: 1, [STATUS.sleep]: 1 }), { type: 'confused' });
  assert.deepEqual(rules.getForcedAction(100, { [STATUS.paralyzed]: 1 }), { type: 'pass' });
  assert.equal(rules.getForcedAction(100, undefined), null);
});

test('状态每回合减一，归零后消失', () => {
  assert.deepEqual(rules.tickStatus({ 1: 1, 5: 3 }), { 5: 2 });
});

test('逃跑：吉运足够才成功，首领战必定失败', () => {
  // 难度 30 + (4 + 6) * 4 = 70
  assert.equal(rules.rollFlee(35, [foe(), foe({ hp: 0 })], false, () => 0.5), true);
  assert.equal(rules.rollFlee(34, [foe()], false, () => 0.5), false);
  assert.equal(rules.rollFlee(999, [foe()], true, () => LOW), false);
});

test('复活判定扫描使用脚本，遇到结束指令为止', () => {
  const scripts = [null, { code: 0x10 }, { code: 0x22 }, { code: 0 }, { code: 0x10 }, { code: 0 }, { code: 0x22 }];
  const data = { scripts, items: [null, { useScr: 1 }, { useScr: 4 }, { useScr: 0 }] };
  assert.deepEqual([1, 2, 3, 9].map((id) => rules.canRevive(id, data)), [true, false, false, false]);
});
