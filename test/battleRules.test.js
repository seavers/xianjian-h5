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

test('出手顺序由快到慢：敌人的等级计入身法，双动的敌人出手两次，倒下的我方排在最后', () => {
  // 敌人身法 = 自身身法 + (4 + 6) * 3
  const order = rules.rollTurnOrder(
    [hero({ dexterity: 50 }), ally({ hp: 0 })],
    [foe({ dexterity: 100, wDualMove: 1 }), foe({ dexterity: 10 }), foe({ dexterity: 25 }), foe({ hp: 0 })],
    () => 0.5);
  assert.deepEqual(order.map(({ type, index, speed }) => `${type}${index}:${speed}`),
    ['enemy0:130', 'enemy0:130', 'enemy2:55', 'player0:50', 'enemy1:40', 'player1:0']);
});

test('我方身法随指令与状态变化', () => {
  const speed = (extra) => rules.getPlayerSpeed(hero({ maxHp: 100, ...extra }));
  assert.equal(speed({ action: { type: 'attack' } }), 40);
  assert.equal(speed({ action: { type: 'coop' } }), 400);
  assert.equal(speed({ action: { type: 'defend' } }), 200);
  assert.equal(speed({ action: { type: 'useItem' } }), 120);
  assert.equal(speed({ action: { type: 'flee' } }), 20);
  assert.equal(speed({ action: { type: 'magic' } }), 40);
  assert.equal(speed({ action: { type: 'magic' }, isSupport: true }), 120);
  assert.equal(speed({ status: { [STATUS.haste]: 2 } }), 120);
  assert.equal(speed({ status: { [STATUS.haste]: 2 }, dexterity: 500 }), 999);
  assert.equal(speed({ status: { [STATUS.sleep]: 2 } }), 0);
  assert.equal(speed({ hp: 19 }), 20, '濒死减半');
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

// 不会触发自动格挡的攻击：第一个随机数决定格挡
const strike = (target, guard = {}, ...rolls) => rules.rollEnemyAttack(
  { enemy: foe(), players: [hero({ maxHp: 100, ...target })], targetIndex: 0, getGuard: () => guard }, sequence(LOW, ...(rolls.length ? rolls : [LOW, LOW])));

test('敌人的物理攻击：防御使防御力加倍，真元护体减半，伤害至少为 1', () => {
  // 攻击 60 + (4 + 6) * 6 = 120，防御 50，基础伤害 160
  assert.equal(strike().hit.damage, 80);
  assert.equal(strike({ isDefending: true }).hit.damage, 40);
  assert.equal(strike({}, { status: { [STATUS.protect]: 1 } }).hit.damage, 40);
  assert.equal(strike({ defense: 9999 }).hit.damage, 1);
});

test('我方有 7/17 的机会挡下物理攻击，乱、定、眠时挡不了', () => {
  const attack = (first, status) => rules.rollEnemyAttack(
    { enemy: foe(), players: [hero({ maxHp: 100 })], targetIndex: 0, getGuard: () => ({ status }) }, sequence(first, LOW, LOW));
  assert.deepEqual(attack(10 / 17 + 0.001), { coverIndex: -1, isGuarded: true, hit: null });
  assert.equal(attack(9.9 / 17).isGuarded, false);
  for (const id of [STATUS.confused, STATUS.paralyzed, STATUS.sleep]) assert.ok(attack(HIGH, { [id]: 1 }).hit);
});

test('队友濒死或昏睡时由指定的人掩护，掩护者自己也得行动自如', () => {
  const attack = ({ target = {}, cover = {}, statuses = [] }) => rules.rollEnemyAttack({
    enemy: foe(), targetIndex: 0, getGuard: (index) => ({ status: statuses[index], coveredBy: index === 0 ? 2 : 0 }),
    players: [hero({ maxHp: 100, ...target }), hero({ index: 2, maxHp: 100, ...cover })]
  }, () => HIGH);
  const asleep = { [STATUS.sleep]: 1 };
  assert.equal(attack({}).coverIndex, -1, '行动自如时自己挡');
  assert.equal(attack({ target: { hp: 10 } }).coverIndex, 1);
  assert.equal(attack({ statuses: [asleep] }).coverIndex, 1);
  assert.ok(attack({ statuses: [asleep, asleep] }).hit);
  assert.ok(attack({ statuses: [asleep], cover: { hp: 10 } }).hit);
});

test('普通攻击的附带效果看出现几率与避毒', () => {
  const enemy = foe({ wAttackEquivItem: 117, wAttackEquivItemRate: 4 });
  assert.equal(rules.rollAttackEffect(enemy, 0, sequence(0.39, LOW)), true);
  assert.equal(rules.rollAttackEffect(enemy, 0, sequence(0.4)), false);
  assert.equal(rules.rollAttackEffect(enemy, 100, sequence(LOW, HIGH)), false);
  assert.equal(rules.rollAttackEffect(foe(), 0, sequence()), false);
});

test('混乱时误伤队友，防御与真元护体有效', () => {
  const damage = (target, status) => rules.calcConfusedAttack(hero(), [ally(target)], 0, status).damage;
  assert.equal(damage({}), 60);
  assert.equal(damage({ isDefending: true }), 20);
  assert.equal(damage({}, { [STATUS.protect]: 1 }), 30);
});

test('混乱的敌人攻击同伴：双方等级都计入', () => {
  // 攻击 120，防御 50，基础伤害 160 的两倍再除以物抗
  assert.equal(rules.calcEnemyAttackOnAlly(foe(), [foe()], 0).damage, 320);
  assert.equal(rules.calcEnemyAttackOnAlly(foe(), [foe({ physicalResistance: 2 })], 0).damage, 160);
});

test('敌人按几率施法，被封时不能施法', () => {
  const uses = (extra, value) => rules.rollEnemyUsesMagic(foe({ wMagic: 300, wMagicRate: 5, ...extra }), () => value);
  assert.equal(uses({}, 0.49), true);
  assert.equal(uses({}, 0.5), false);
  assert.equal(uses({ status: { [STATUS.silence]: 1 } }, 0), false);
  assert.equal(uses({ wMagicRate: 0 }, 0), false);
});

test('法术伤害计入敌人等级带来的防御', () => {
  const damage = (level) => rules.rollMagicHits(
    { strength: 200, enemies: [foe({ level })], targetIndexes: [0], magic: { wBaseDamage: 100, wElemental: 0 } }, () => LOW)[0].damage;
  assert.equal(damage(4), 180); // 防御 50：基础伤害 320 的四分之一
  assert.equal(damage(29), 140); // 防御 150：基础伤害 160 的四分之一
});

test('仙术伤害受五灵抗性与战场影响，没有抗性数据时按 5 计', () => {
  const magic = { wBaseDamage: 100, wElemental: 1 };
  const cast = (enemy, battlefield) => rules.rollMagicHits(
    { strength: 0, enemies: [foe(enemy)], targetIndexes: [0], magic, battlefield }, () => LOW)[0].damage;
  assert.equal(cast({}), 100);
  assert.equal(cast({ wElemResistance: [0, 0, 0, 0, 0] }), 200);
  assert.equal(cast({}, { rgsMagicEffect: [5, 0, 0, 0, 0] }), 150);
});

test('敌方仙术：防御与真元护体各减半，自动防御使除数加一，抗性满时免伤', () => {
  const cast = (target, status, { guardIndexes, resistance = 0 } = {}) => rules.rollEnemyMagicHits({
    enemy: foe({ wMagicStrength: 0, level: 1 }), players: [hero({ hp: 999, defense: 999, ...target })], targetIndexes: [0], guardIndexes,
    getGuard: () => ({ status, stats: { elementalResistance: Array(5).fill(resistance), poisonResistance: 0 } }),
    magic: { wBaseDamage: 240, wElemental: resistance ? 1 : 0 }
  }, () => LOW)[0].damage;
  assert.equal(cast({}), 240);
  assert.equal(cast({}, {}, { guardIndexes: [0] }), 120);
  assert.equal(cast({ isDefending: true }), 120);
  assert.equal(cast({ isDefending: true }, { [STATUS.protect]: 1 }), 60);
  assert.equal(cast({ isDefending: true }, { [STATUS.protect]: 1 }, { guardIndexes: [0] }), 48);
  assert.equal(cast({}, {}, { resistance: 100 }), 0);
});

test('异常状态决定能否操作与合击', () => {
  assert.equal(rules.canControl(100, { [STATUS.silence]: 1 }), true);
  const canCooperate = (hp, status) => rules.canCooperate({ hp, maxHp: 400, status });
  assert.equal(canCooperate(80, {}), true);
  assert.equal(canCooperate(79, {}), false, '体力不足两成为濒死');
  assert.equal(canCooperate(400, { [STATUS.silence]: 1 }), false);
  assert.equal(canCooperate(400, { [STATUS.puppet]: 1 }), false);
  assert.equal(rules.canControl(100, { [STATUS.sleep]: 1 }), false);
  assert.deepEqual(rules.getForcedAction(100, { [STATUS.paralyzed]: 1 }), { type: 'attack', target: 0 });
  assert.equal(rules.getForcedAction(100, undefined), null);
});

test('出手时按当时的状态决定实际行动', () => {
  const attack = { type: 'attack', target: 1 };
  const magic = { type: 'magic', magicId: 300, target: 1 };
  const type = (extra) => rules.resolveAction({ hp: 100, maxHp: 100, action: attack, ...extra }).type;
  assert.equal(type({}), 'attack');
  assert.equal(type({ status: { [STATUS.sleep]: 1 } }), 'pass');
  assert.equal(type({ status: { [STATUS.paralyzed]: 1 } }), 'pass');
  assert.equal(type({ status: { [STATUS.confused]: 1 } }), 'confused');
  assert.equal(type({ status: { [STATUS.confused]: 1 }, hp: 10 }), 'pass');
  assert.equal(type({ hp: 0 }), 'pass');
  assert.equal(type({ hp: 0, status: { [STATUS.puppet]: 3 } }), 'attack', '傀儡继续普通攻击');
  assert.equal(type({ action: magic }), 'magic');
  assert.equal(type({ action: magic, canCast: false }), 'attack');
  assert.equal(type({ action: magic, canCast: false, isSupport: true }), 'defend');
  assert.equal(type({ action: { type: 'useItem' }, hasItem: false }), 'defend', '道具已经用完');
  assert.equal(type({ action: { type: 'throwItem' }, hasItem: false }), 'attack');
});

test('附加状态：异常不叠加，增益取较长回合且只给活人，傀儡只给死者', () => {
  const add = rules.getAddedRounds;
  assert.equal(add({}, STATUS.sleep, 3, 100), 3);
  assert.equal(add({ [STATUS.sleep]: 1 }, STATUS.sleep, 3, 100), 1);
  assert.equal(add({ [STATUS.protect]: 2 }, STATUS.protect, 7, 100), 7);
  assert.equal(add({ [STATUS.protect]: 9 }, STATUS.protect, 7, 100), 9);
  assert.equal(add({}, STATUS.haste, 9, 0), 0);
  assert.equal(add({}, STATUS.puppet, 9, 0), 9);
  assert.equal(add({}, STATUS.puppet, 9, 100), null);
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

test('复活与傀儡可以对倒下的队友使用', () => {
  const scripts = [null, { code: 0x10 }, { code: 0x22 }, { code: 0 }, { code: 0x10 }, { code: 0 }, { code: 0x22 },
    { code: 0x2D, param1: 4 }, { code: 0 }, { code: 0x2D, param1: 6 }, { code: 0 }];
  const data = { scripts, items: [null, { useScr: 1 }, { useScr: 4 }, { useScr: 0 }, { useScr: 7 }, { useScr: 9 }] };
  assert.deepEqual([1, 2, 3, 9, 4, 5].map((id) => rules.canTargetFallen(id, data)), [true, false, false, false, true, false]);
});
