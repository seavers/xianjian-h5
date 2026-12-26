// 战斗规则（纯函数）：只计算结果，不修改传入的数据，也不涉及画面与音效
//
// 随机数一律由参数 rng 传入（用法同 Math.random），因此测试可以给定固定结果。
// 命中结果统一为 { index: 目标序号, damage: 伤害, hp: 受击后的体力 }，由战斗流程在动画命中的那一刻生效。

// 异常与增益状态编号，对应 status 的键，值为剩余回合数
export const STATUS = { confused: 0, paralyzed: 1, sleep: 2, silence: 3, puppet: 4, bravery: 5, protect: 6, haste: 7, dualAttack: 8 };

export const hasStatus = (status, id) => status?.[id] > 0;
const isAlive = (actor) => actor.hp > 0;
const roll = (rng, count) => Math.floor(rng() * count); // 0 到 count - 1 的整数

// ---- 行动能力 ----

// 处于乱、定、眠之一
export const isDisabled = (status) => [STATUS.confused, STATUS.paralyzed, STATUS.sleep].some((id) => hasStatus(status, id));

// 未死亡，且没有处于乱、定、眠
export const canControl = (hp, status) => hp > 0 && !isDisabled(status);

// 濒死：体力不足两成，且不到 100
export const isDying = ({ hp, maxHp }) => hp < Math.min(100, Math.floor(maxHp / 5));

// 可参与合击：在 canControl 的基础上，还不能濒死、被封或是傀儡
export function canCooperate({ hp, maxHp, status }) {
  return canControl(hp, status) && !isDying({ hp, maxHp }) && !hasStatus(status, STATUS.silence) && !hasStatus(status, STATUS.puppet);
}

// 不能自己选择时预先安排普通攻击，到出手时恢复了就照常出手；可以自由选择时返回 null
export function getForcedAction(hp, status) {
  return canControl(hp, status) ? null : { type: 'attack', target: 0 };
}

// 轮到出手时实际执行的行动：选好指令之后，体力、真气和状态可能又变了
// canCast 表示没有被封且真气足够，isSupport 表示所选仙术是对己方使用的，hasItem 表示所选道具还有
export function resolveAction({ hp, maxHp, status, action, canCast = true, isSupport = false, hasItem = true }) {
  const pass = { type: 'pass' };
  if (hp <= 0) return hasStatus(status, STATUS.puppet) ? { type: 'attack', target: 0 } : pass; // 傀儡只会普通攻击
  if (hasStatus(status, STATUS.sleep) || hasStatus(status, STATUS.paralyzed)) return pass;
  if (hasStatus(status, STATUS.confused)) return isDying({ hp, maxHp }) ? pass : { type: 'confused' };
  if (action?.type === 'magic' && !canCast) return isSupport ? { type: 'defend' } : { type: 'attack', target: action.target };
  if (action?.type === 'useItem' && !hasItem) return { type: 'defend' };
  if (action?.type === 'throwItem' && !hasItem) return { type: 'attack', target: action.target };
  return action || pass;
}

const HARMFUL_STATUSES = [STATUS.confused, STATUS.paralyzed, STATUS.sleep, STATUS.silence];

// 给我方附加状态，返回新的回合数；null 表示附加失败
// 异常状态不会叠加；增益只给活人，傀儡只给死者，都取较长的回合
export function getAddedRounds(status, id, rounds, hp) {
  const current = status?.[id] || 0;
  if (HARMFUL_STATUSES.includes(id)) return current || rounds;
  if (id === STATUS.puppet && hp > 0) return null;
  if (id !== STATUS.puppet && hp <= 0) return current;
  return Math.max(current, rounds);
}

// 过了一回合后的状态：回合数减一，减到 0 的消失
export function tickStatus(status) {
  const next = {};
  for (const [id, rounds] of Object.entries(status)) {
    const left = rounds > 0 ? rounds - 1 : rounds;
    if (left > 0 || !(rounds > 0)) next[id] = left;
  }
  return next;
}

// ---- 出手与目标 ----

const MAX_DEXTERITY = 999;
const ACTION_SPEED = { coop: 10, defend: 5, useItem: 3, flee: 0.5 }; // 各种指令对身法的倍数，未列出的为 1
const SUPPORT_MAGIC_SPEED = 3;

// 我方出手的身法：随指令与状态而变；倒下、昏睡、定身的排在最后，那时已经恢复就还能出手
export function getPlayerSpeed({ hp, maxHp, dexterity, status, action, isSupport = false }) {
  if (hp <= 0 || hasStatus(status, STATUS.sleep) || hasStatus(status, STATUS.paralyzed)) return 0;
  let speed = hasStatus(status, STATUS.haste) ? Math.min(MAX_DEXTERITY, dexterity * 3) : dexterity;
  if (!hasStatus(status, STATUS.confused)) {
    speed = Math.floor(speed * (action?.type === 'magic' && isSupport ? SUPPORT_MAGIC_SPEED : ACTION_SPEED[action?.type] ?? 1));
  }
  return isDying({ hp, maxHp }) ? Math.floor(speed / 2) : speed;
}

const levelSpeed = (enemy) => enemy.dexterity + (enemy.level + 6) * 3;

// 本回合的出手顺序：身法带 ±10% 波动，由快到慢；敌人的等级计入身法，双动的敌人出手两次
// players 的每一项为 getPlayerSpeed 的参数
export function rollTurnOrder(players, enemies, rng) {
  const order = [];
  const enter = (type, index, speed) => order.push({ type, index, speed: Math.floor(speed * (0.9 + rng() * 0.2)) });
  enemies.forEach((enemy, index) => {
    if (!isAlive(enemy)) return;
    const speed = levelSpeed(enemy);
    enter('enemy', index, speed);
    if (enemy.wDualMove) enter('enemy', index, speed);
  });
  players.forEach((player, index) => enter('player', index, getPlayerSpeed(player)));
  return order.sort((a, b) => b.speed - a.speed);
}

export function getAliveIndexes(actors) {
  return actors.flatMap((actor, index) => isAlive(actor) ? [index] : []);
}

// 随机挑一个活着的目标，可排除自己；没有可选目标时返回 -1
export function pickRandomTarget(actors, rng, excludedIndex = -1) {
  const candidates = getAliveIndexes(actors).filter((index) => index !== excludedIndex);
  return candidates.length > 0 ? candidates[roll(rng, candidates.length)] : -1;
}

// 目标已倒下时顺延到第一个活着的；全部倒下时返回 -1
export function retarget(actors, index) {
  return actors[index]?.hp > 0 ? index : actors.findIndex(isAlive);
}

const FLAG_APPLY_TO_ALL = 16;

// ---- 法术分类（wType：0 敌单体 1 敌全体 2 敌整队 3 战场 4 我单体 5 我全体 9 召唤） ----

export const isAttackMagic = (magic) => [0, 1, 2, 3, 9].includes(magic.wType);
export const isSummonMagic = (magic) => magic.wType === 9; // 先请出神将，画面与伤害随后结算
export const hitsEveryone = (magic) => [1, 2, 3, 6, 9].includes(magic.wType); // 结算时伤害对方全体

// 选择时不需要指定目标的仙术：对全体的，以及只作用于自己的“梦蛇”“金蝉脱壳”
export const needsNoTarget = (magicId, { items }) => (items[magicId].flags & FLAG_APPLY_TO_ALL) !== 0;

// 仙术或道具能否对倒下的队友使用：其使用脚本中含有复活（0x22）或傀儡（0x2D）指令
export function canTargetFallen(itemId, { items, scripts }) {
  const start = items[itemId]?.useScr;
  if (!start) return false;
  for (let i = start; i < start + 50; i++) {
    if (!scripts[i]?.code) return false;
    if (scripts[i].code === 0x22 || (scripts[i].code === 0x2D && scripts[i].param1 === STATUS.puppet)) return true;
  }
  return false;
}

// ---- 伤害公式 ----

// 基础伤害（还原自 sdlpal 的 PAL_CalcBaseDamage）
export function calcBaseDamage(attack, defense) {
  if (attack > defense) return Math.floor(attack * 2 - defense * 1.6 + 0.5);
  if (attack > defense * 0.6) return Math.floor(attack - defense * 0.6 + 0.5);
  return 0;
}

// 仙术伤害（还原自 sdlpal 的 PAL_CalcMagicDamage）
// resistance 为 { elemental: 五灵抗性数组, poison: 毒抗性, scale: 抗性的刻度 }，battlefield 提供战场的五灵加成
export function calcMagicDamage(strength, defense, resistance, magic, battlefield, rng) {
  const wavedStrength = Math.floor(strength * (1.0 + rng() * 0.1));
  const damage = Math.floor(calcBaseDamage(wavedStrength, defense) / 4) + magic.wBaseDamage;

  const element = magic.wElemental; // 0 无属性，1-5 风雷水火土，更大为毒
  if (element === 0) return damage;
  if (element > 5) return Math.floor(damage * (10 - resistance.poison / resistance.scale) / 5);

  const resisted = Math.floor(damage * (10 - (resistance.elemental?.[element - 1] ?? 5) / resistance.scale) / 5);
  const bonus = battlefield?.rgsMagicEffect?.[element - 1];
  return bonus === undefined ? resisted : Math.floor(resisted * (10 + bonus) / 10);
}

const toHit = (index, hp, rawDamage, minDamage = 1) => {
  const damage = Math.max(minDamage, rawDamage);
  return { index, damage, hp: Math.max(0, hp - damage) };
};

const levelDefense = (enemy) => enemy.defense + (enemy.level + 6) * 4;
const levelAttack = (enemy, strength) => Math.max(0, strength + ((enemy.level || 1) + 6) * 6);

// 敌人在战斗中的实际能力：数据表里的数值再加上等级的部分
export const getEnemyStats = (enemy) => ({
  attack: levelAttack(enemy, enemy.attackStrength), magic: levelAttack(enemy, enemy.wMagicStrength),
  defense: levelDefense(enemy), speed: levelSpeed(enemy)
});

// ---- 物理攻击 ----

const SWEEP_ORDER = [2, 1, 0, 4, 3]; // 群攻的受击先后，伤害依次减半

function calcPlayerPhysicalDamage(player, enemy) {
  const damage = calcBaseDamage(player.attackStrength, levelDefense(enemy));
  return enemy.physicalResistance ? Math.floor(damage / enemy.physicalResistance) : damage;
}

// 我方普通攻击，返回每一击的 { critical, hits }；“双击”状态下最多两击，目标全部倒下则提前结束
export function rollPlayerAttack({ player, status, attackAll, enemies, targetIndex }, rng) {
  const maxStrikes = hasStatus(status, STATUS.dualAttack) ? 2 : 1;
  const hasBravery = hasStatus(status, STATUS.bravery);
  const isHero = player.index === 0; // 李逍遥有额外的 1/12 爆发机会
  const remainingHp = enemies.map((enemy) => enemy.hp);
  const strikes = [];

  const rollSweep = () => {
    const targets = SWEEP_ORDER.filter((index) => remainingHp[index] > 0);
    if (targets.length === 0) return { critical: false, hits: [] };

    let critical = hasBravery || roll(rng, 6) === 0;
    if (isHero && roll(rng, 12) === 0) critical = true;
    const hits = targets.map((index, order) => {
      const damage = calcPlayerPhysicalDamage(player, enemies[index]) * (critical ? 3 : 1);
      return toHit(index, remainingHp[index], Math.floor(damage / 2 ** order));
    });
    return { critical, hits };
  };

  const rollSlash = () => {
    let damage = calcPlayerPhysicalDamage(player, enemies[targetIndex]) + roll(rng, 2) + 1;
    let critical = hasBravery || roll(rng, 6) === 0;
    if (critical) damage *= 3;
    if (isHero && roll(rng, 12) === 0) {
      damage *= 2;
      critical = true;
    }
    damage = Math.floor(damage * (1.0 + rng() * 0.125));
    return { critical, hits: [toHit(targetIndex, remainingHp[targetIndex], damage)] };
  };

  while (strikes.length < maxStrikes) {
    const isOver = attackAll ? !remainingHp.some((hp) => hp > 0) : strikes.length > 0 && remainingHp[targetIndex] <= 0;
    if (isOver) break;
    const strike = attackAll ? rollSweep() : rollSlash();
    strike.hits.forEach(({ index, hp }) => { remainingHp[index] = hp; });
    strikes.push(strike);
  }
  return strikes;
}

// 混乱的我方角色误伤队友，status 为队友的状态
export function calcConfusedAttack(player, targets, targetIndex, status) {
  const target = targets[targetIndex];
  let damage = Math.floor(calcBaseDamage(player.attackStrength, target.defense * (target.isDefending ? 2 : 1)) / 2);
  if (hasStatus(status, STATUS.protect)) damage = Math.floor(damage / 2);
  return toHit(targetIndex, target.hp, damage);
}

// 敌人对我方的物理攻击，返回 { coverIndex: 掩护者序号或 -1, isGuarded: 是否挡下, hit: 挡下时为 null }
// 目标有 7/17 的机会自动挡下。乱、定、眠时自己挡不了，濒死时也可以由指定的队友（coveredBy）上前掩护
// getGuard(index) 返回该角色的 { status, coveredBy: 掩护者的角色编号 }
export function rollEnemyAttack({ enemy, players, targetIndex, getGuard }, rng) {
  const target = players[targetIndex];
  const { status, coveredBy } = getGuard(targetIndex);
  const canCover = (player, index) => player.index === coveredBy && index !== targetIndex && player.hp > 0
    && !isDying(player) && !isDisabled(getGuard(index).status);

  let isGuarded = roll(rng, 17) >= 10;
  const coverIndex = isGuarded && (isDying(target) || isDisabled(status)) ? players.findIndex(canCover) : -1;
  if (coverIndex === -1 && isDisabled(status)) isGuarded = false;
  if (isGuarded) return { coverIndex, isGuarded, hit: null };

  const strength = levelAttack(enemy, enemy.attackStrength) + roll(rng, 3);
  let damage = Math.floor(calcBaseDamage(strength, target.defense * (target.isDefending ? 2 : 1)) / 2) + roll(rng, 2);
  if (hasStatus(status, STATUS.protect)) damage = Math.floor(damage / 2);
  return { coverIndex, isGuarded, hit: toHit(targetIndex, target.hp, damage) };
}

// 混乱的敌人攻击同伴
export function calcEnemyAttackOnAlly(enemy, allies, targetIndex) {
  const target = allies[targetIndex];
  const damage = calcBaseDamage(levelAttack(enemy, enemy.attackStrength), levelDefense(target)) * 2;
  return toHit(targetIndex, target.hp, Math.floor(damage / (target.physicalResistance || 1)));
}

// 敌人的普通攻击命中后，是否附带中毒、昏睡等效果；避毒越高越不容易中招
export function rollAttackEffect(enemy, poisonResistance, rng) {
  return !!enemy.wAttackEquivItem && enemy.wAttackEquivItemRate > roll(rng, 10) && poisonResistance < roll(rng, 100) + 1;
}

// ---- 法术 ----

// 敌人本次行动是否施法，被封时不能施法
export function rollEnemyUsesMagic(enemy, rng) {
  return !!enemy.wMagic && !hasStatus(enemy.status, STATUS.silence) && roll(rng, 10) < enemy.wMagicRate;
}

// 法术命中敌人，敌人的等级计入防御
export function rollMagicHits({ strength, enemies, targetIndexes, magic, battlefield }, rng) {
  return targetIndexes.map((index) => {
    const enemy = enemies[index];
    const resistance = { elemental: enemy.wElemResistance, poison: enemy.wPoisonResistance || 0, scale: 1 };
    return toHit(index, enemy.hp, calcMagicDamage(strength, levelDefense(enemy), resistance, magic, battlefield, rng));
  });
}

// 合击的灵力：参与者武术与灵力总和的四分之一
export function calcCoopStrength(contributors) {
  return Math.floor(contributors.reduce((sum, player) => sum + player.attackStrength + player.magicStrength, 0) / 4);
}

// 敌方施法时，行动自如的目标有三分之一的机会自动防御，返回这些目标的序号
export function rollMagicGuards(targetIndexes, getGuard, rng) {
  return targetIndexes.filter((index) => !isDisabled(getGuard(index).status) && roll(rng, 3) === 0);
}

// 敌方法术命中我方；guardIndexes 为自动防御的目标
// getGuard(index) 返回该角色的 { status, stats }，stats 为 getRoleStats 的结果。抗性满时可以完全免伤
export function rollEnemyMagicHits({ enemy, players, targetIndexes, guardIndexes = [], getGuard, magic, battlefield }, rng) {
  const strength = levelAttack(enemy, enemy.wMagicStrength);
  return targetIndexes.map((index) => {
    const player = players[index];
    const { status, stats } = getGuard(index);
    const resistance = {
      elemental: stats.elementalResistance.map((value) => 100 + value),
      poison: 100 + stats.poisonResistance,
      scale: 20
    };
    const divisor = (player.isDefending ? 2 : 1) * (hasStatus(status, STATUS.protect) ? 2 : 1) + (guardIndexes.includes(index) ? 1 : 0);
    const damage = calcMagicDamage(strength, player.defense, resistance, magic, battlefield, rng);
    return toHit(index, player.hp, Math.floor(damage / divisor), 0);
  });
}

// ---- 逃跑 ----

// 吉运与敌方身法、等级总和比较；首领战必定失败
export function rollFlee(fleeRate, enemies, isBoss, rng) {
  const difficulty = enemies.filter(isAlive).reduce((sum, enemy) => sum + enemy.dexterity + ((enemy.level || 1) + 6) * 4, 0);
  return fleeRate >= rng() * Math.max(0, difficulty) && !isBoss;
}
