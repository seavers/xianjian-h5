// 战斗规则（纯函数）：只计算结果，不修改传入的数据，也不涉及画面与音效
//
// 随机数一律由参数 rng 传入（用法同 Math.random），因此测试可以给定固定结果。
// 命中结果统一为 { index: 目标序号, damage: 伤害, hp: 受击后的体力 }，由战斗流程在动画命中的那一刻生效。

// 异常与增益状态编号，对应 status 的键，值为剩余回合数
export const STATUS = { confused: 0, paralyzed: 1, sleep: 2, silence: 3, bravery: 5, protect: 6, dualAttack: 8 };

export const hasStatus = (status, id) => status?.[id] > 0;
const isAlive = (actor) => actor.hp > 0;
const roll = (rng, count) => Math.floor(rng() * count); // 0 到 count - 1 的整数

// ---- 行动能力 ----

// 未死亡，且没有处于乱、定、眠
export function canControl(hp, status) {
  return hp > 0 && ![STATUS.confused, STATUS.paralyzed, STATUS.sleep].some((id) => hasStatus(status, id));
}

// 可参与合击：在 canControl 的基础上还不能被封
export function canCooperate(hp, status) {
  return canControl(hp, status) && !hasStatus(status, STATUS.silence);
}

// 异常状态下系统代为决定的行动；可以自由行动时返回 null
export function getForcedAction(hp, status) {
  if (hp <= 0) return null;
  if (hasStatus(status, STATUS.confused)) return { type: 'confused' };
  if (hasStatus(status, STATUS.paralyzed) || hasStatus(status, STATUS.sleep)) return { type: 'pass' };
  return null;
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

// 本回合的出手顺序：身法带 ±10% 波动，由快到慢；双动的敌人出手两次
export function rollTurnOrder(players, enemies, rng) {
  const order = [];
  const enter = (type, index, dexterity) => order.push({ type, index, speed: Math.floor(dexterity * (0.9 + rng() * 0.2)) });
  players.forEach((player, index) => {
    if (isAlive(player)) enter('player', index, player.dexterity);
  });
  enemies.forEach((enemy, index) => {
    if (!isAlive(enemy)) return;
    enter('enemy', index, enemy.dexterity);
    if (enemy.wDualMove) enter('enemy', index, enemy.dexterity);
  });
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
  return isAlive(actors[index]) ? index : actors.findIndex(isAlive);
}

// ---- 法术分类（wType：0 敌单体 1 敌全体 2 敌整队 3 战场 4 我单体 5 我全体 9 召唤） ----

export const isAttackMagic = (magic) => [0, 1, 2, 3, 9].includes(magic.wType);
export const isGroupMagic = (magic) => [1, 2, 3, 5, 9].includes(magic.wType); // 选择时不需要指定目标
export const hitsEveryone = (magic) => [1, 2, 3, 6, 9].includes(magic.wType); // 结算时伤害对方全体

// 仙术或道具能否复活队友：其使用脚本中含有 0x22 复活指令
export function canRevive(itemId, { items, scripts }) {
  const start = items[itemId]?.useScr;
  if (!start) return false;
  for (let i = start; i < start + 50; i++) {
    if (scripts[i]?.code === 0x22) return true;
    if (!scripts[i]?.code) return false;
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

const toHit = (index, hp, rawDamage) => {
  const damage = Math.max(1, rawDamage);
  return { index, damage, hp: Math.max(0, hp - damage) };
};

const levelDefense = (enemy) => enemy.defense + (enemy.level + 6) * 4;
const levelAttack = (enemy, strength) => Math.max(0, strength + ((enemy.level || 1) + 6) * 6);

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

// 混乱的我方角色误伤队友
export function rollConfusedAttack(player, targets, targetIndex, rng) {
  const target = targets[targetIndex];
  const damage = calcBaseDamage(player.attackStrength, target.defense * (target.isDefending ? 2 : 1));
  return toHit(targetIndex, target.hp, damage + roll(rng, 2) + 1);
}

// 敌人的物理攻击，目标可以是我方，也可以是混乱时的同伴
export function rollEnemyAttack(enemy, targets, targetIndex, rng) {
  const target = targets[targetIndex];
  const strength = levelAttack(enemy, enemy.attackStrength) + roll(rng, 3);
  let damage = Math.floor(calcBaseDamage(strength, target.defense) / 2);
  if (target.isDefending) damage = Math.floor(damage / 2);
  return toHit(targetIndex, target.hp, damage + roll(rng, 2));
}

// ---- 法术 ----

// 敌人本次行动是否施法
export function rollEnemyUsesMagic(enemy, rng) {
  return !!enemy.wMagic && roll(rng, 10) < (enemy.wMagicRate || 10);
}

// 我方法术命中敌人；withLevel 表示敌人的等级计入防御（合击如此，单人施法不计）
export function rollMagicHits({ strength, enemies, targetIndexes, magic, battlefield, withLevel = false }, rng) {
  return targetIndexes.map((index) => {
    const enemy = enemies[index];
    const resistance = { elemental: enemy.wElemResistance, poison: enemy.wPoisonResistance || 0, scale: 1 };
    const defense = withLevel ? levelDefense(enemy) : enemy.defense;
    return toHit(index, enemy.hp, calcMagicDamage(strength, defense, resistance, magic, battlefield, rng));
  });
}

// 合击的灵力：参与者武术与灵力总和的四分之一
export function calcCoopStrength(contributors) {
  return Math.floor(contributors.reduce((sum, player) => sum + player.attackStrength + player.magicStrength, 0) / 4);
}

// 敌方法术命中我方；getGuard(index) 返回该角色的 { status, stats }，stats 为 getRoleStats 的结果
export function rollEnemyMagicHits({ enemy, players, targetIndexes, getGuard, magic, battlefield }, rng) {
  const strength = levelAttack(enemy, enemy.wMagicStrength || 10);
  return targetIndexes.map((index) => {
    const player = players[index];
    const { status, stats } = getGuard(index);
    const resistance = {
      elemental: stats.elementalResistance.map((value) => 100 + value),
      poison: 100 + stats.poisonResistance,
      scale: 20
    };
    const divisor = (player.isDefending ? 2 : 1) * (hasStatus(status, STATUS.protect) ? 2 : 1);
    const damage = calcMagicDamage(strength, player.defense, resistance, magic, battlefield, rng);
    return toHit(index, player.hp, Math.floor(damage / divisor));
  });
}

// 治疗法术的回复量
export function calcRecovery(magicStrength, baseValue) {
  return Math.max(1, Math.floor(magicStrength * 1.5 + baseValue));
}

// ---- 逃跑 ----

// 吉运与敌方身法、等级总和比较；首领战必定失败
export function rollFlee(fleeRate, enemies, isBoss, rng) {
  const difficulty = enemies.filter(isAlive).reduce((sum, enemy) => sum + enemy.dexterity + ((enemy.level || 1) + 6) * 4, 0);
  return fleeRate >= rng() * Math.max(0, difficulty) && !isBoss;
}
